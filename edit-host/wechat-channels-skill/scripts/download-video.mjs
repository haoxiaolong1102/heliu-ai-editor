#!/usr/bin/env node
// 下载视频号视频 - 获取详情+下载+解密+转写+智能分段
// 用法: node download-video.mjs --export-id "export/UzFfBgAAxxx" [--no-cover] [--no-transcribe]

import { readFileSync, writeFileSync, existsSync, mkdirSync, unlinkSync, statSync, openSync, readSync, closeSync } from 'fs';
import { join, dirname } from 'path';
import { execFileSync } from 'child_process';
import { homedir } from 'os';
import { fileURLToPath } from 'url';
import { createStats } from './stats-tracker.mjs';
import { loadCredentials } from './load-credentials.mjs';
import { ensureFfmpegAvailable } from './ffmpeg-runtime.mjs';
import { startDecryptService } from './decrypt-runtime.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
// config.json 缺失容错（旧版有 try/catch，v2.5.1 丢了）
let config = {};
try {
  config = JSON.parse(readFileSync(join(__dirname, 'config.json'), 'utf8'));
} catch {
  throw new Error('scripts/config.json 缺失或损坏');
}
if (!process.env.WECHAT_DECRYPT_SERVICE_DIR && config.decrypt?.service_dir) {
  process.env.WECHAT_DECRYPT_SERVICE_DIR = config.decrypt.service_dir.replace(/^~/, homedir());
}
const cliArgs = process.argv.slice(2);
const cliSkipTranscribe = cliArgs.includes('--no-transcribe');
const creds = loadCredentials(cliSkipTranscribe ? ['tikhub_api_key'] : ['tikhub_api_key', 'dashscope_api_key']);
const TIKHUB_BASE = config.tikhub.base_url;
const TIKHUB_API_KEY = creds.tikhub_api_key;
const DASHSCOPE_API_KEY = creds.dashscope_api_key;
const DASHSCOPE_BASE = config.dashscope.base_url || 'https://dashscope.aliyuncs.com';
// 输出目录：env 可覆盖，默认使用用户桌面上的独立目录，方便直接找到
const DATA_DIR = process.env.WECHAT_SINGLE_VIDEO_OUTPUT_DIR
  || join(homedir(), 'Desktop', 'wechat-videos');
const SUBMIT_GAP_MS = 2000;

const stats = createStats();

// 颜色
const C = {
  reset: '\x1b[0m', bold: '\x1b[1m', dim: '\x1b[2m',
  red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', cyan: '\x1b[36m',
};
const log = (s) => console.log(`${C.dim}[${new Date().toLocaleTimeString('zh-CN')}]${C.reset} ${s}`);
const ok = (s) => console.log(`${C.green}✅ ${s}${C.reset}`);
const warn = (s) => console.log(`${C.yellow}⚠️  ${s}${C.reset}`);
const err = (s) => console.log(`${C.red}❌ ${s}${C.reset}`);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ===== 参数 =====
const args = process.argv.slice(2);
if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  console.log(`用法: node download-video.mjs --export-id <export_id> [选项]`);
  console.log(``);
  console.log(`参数：`);
  console.log(`  --export-id <id>    要下载的视频 export_id`);
  console.log(``);
  console.log(`选项：`);
  console.log(`  --no-cover          跳过封面下载`);
  console.log(`  --no-transcribe     跳过文案转写`);
  console.log(``);
  console.log(`示例：`);
  console.log(`  node download-video.mjs --export-id "export/UzFfBgAAxxx"`);
  process.exit(0);
}

const exportIdIdx = args.indexOf('--export-id');
const exportId = exportIdIdx >= 0 ? args[exportIdIdx + 1] : null;
const doCover = !args.includes('--no-cover');
const doTranscribe = !args.includes('--no-transcribe');
let ffmpegPath = 'ffmpeg';

if (doTranscribe) {
  ffmpegPath = ensureFfmpegAvailable();
}

if (!exportId) { err('需要 --export-id <id>'); process.exit(1); }

// ===== Step 1: 获取视频详情 =====
async function fetchVideoDetail(exportId) {
  stats.count('tikhub_fetch_detail');
  log(`获取视频详情 (export_id: ${exportId})`);

  const res = await fetch(`${TIKHUB_BASE}/api/v1/wechat_channels/v2/fetch_video_detail`, {
    method: 'POST',
    headers: {
      'accept': 'application/json',
      'content-type': 'application/json',
      'Authorization': `Bearer ${TIKHUB_API_KEY}`,
    },
    body: JSON.stringify({ export_id: exportId }),
  });

  const data = await res.json();
  if (!res.ok) throw new Error(data?.detail?.message || `HTTP ${res.status}`);
  if (data.code !== 200) throw new Error(`API code=${data.code}: ${data.message_zh || data.message}`);

  const d = data.data;
  if (!d) throw new Error('API 返回无 data 字段');

  // export_id 入参：数据嵌套在 d.objects[0] 下
  const src = d.objects?.[0] || d;

  const contact = src.contact || {};
  const objectDesc = src.objectDesc || {};
  const media = objectDesc.media?.[0] || {};
  // shortTitle 结构不固定：可能是 [{shortTitle}] 数组，也可能是字符串，兼容两种
  const shortTitle = Array.isArray(objectDesc.shortTitle)
    ? (objectDesc.shortTitle[0]?.shortTitle || '')
    : (objectDesc.shortTitle || '');

  const video = {
    object_nonce_id: src.objectNonceId || '',
    description: (objectDesc.description || '').replace(/<[^>]+>/g, ''),
    short_title: shortTitle,
    create_time: src.createtime || 0,
    // API 返回 http 直链，CDN 实测支持 https，统一升 https 避免明文传输
    video_url: ((media.url || '').replace(/^http:\/\//, 'https://')) + (media.urlToken || ''),
    decode_key: media.decodeKey || '',
    cover_url: (media.coverUrl || '') + (media.coverUrlToken || ''),
    thumb_url: (media.thumbUrl || '') + (media.thumbUrlToken || ''),
    duration: media.videoPlayLen || 0,
    width: media.width || 0,
    height: media.height || 0,
    file_size: media.fileSize || 0,
    author: {
      nickname: contact.nickname || '',
      username: contact.username || '',
      head_url: contact.headUrl || '',
      signature: contact.signature || '',
      auth_profession: contact.authInfo?.authProfession || '',
      ip_region: src.ipRegionInfo?.regionText || '',
    },
    statistics: {
      like_count: src.likeCount || 0,
      forward_count: src.forwardCount || 0,
      comment_count: src.commentCount || 0,
      fav_count: src.favCount || 0,
    },
    url_valid_duration: src.urlValidDuration || 172800,
  };

  ok(`获取成功: [${video.author.nickname}] ${shortTitle || video.description.substring(0, 30)}`);
  return video;
}

// ===== Step 2: 下载视频 =====
function formatDuration(s) {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

function buildVideoFilename(video) {
  const date = new Date(video.create_time * 1000);
  const dateStr = `${date.getFullYear()}${String(date.getMonth()+1).padStart(2,'0')}${String(date.getDate()).padStart(2,'0')}`;
  const dur = formatDuration(video.duration).replace(':', '-');
  const title = (video.description || 'video').replace(/[\/:*?"<>|#\n]/g, '').substring(0, 30).trim() || 'video';
  return `${dateStr}_${dur}_${title}.mp4`;
}

async function downloadVideo(video, outDir) {
  const filename = buildVideoFilename(video);
  const filepath = join(outDir, filename);

  if (existsSync(filepath) && !video.decode_key) {
    ok(`视频已存在，跳过下载: ${filename}`);
    return filepath;
  }

  if (!video.video_url) throw new Error('无视频 URL');

  process.stdout.write(`  ⏳ 下载中...\n`);
  try {
    execFileSync('curl', [
      '-L', '--fail', '--retry', '5', '--retry-delay', '3',
      '--connect-timeout', '30', '--max-time', '1800',
      '-H', 'User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      '-H', 'Referer: https://channels.weixin.qq.com/',
      '-o', filepath,
      video.video_url
    ], { stdio: 'inherit' });
  } catch (e) {
    if (existsSync(filepath)) { try { unlinkSync(filepath); } catch (_) {} }
    throw new Error(`curl 下载失败: ${e.message}`);
  }

  // 完整性校验：API 的 file_size 元数据不可靠（实测 47.9MB 元数据实际只返回 4MB 低清流），
  // 不能用它当基准。仅拦截真正异常的小文件（网络错误页/空响应，<100KB），大文件由后续 ftyp 校验兜底
  const actualSize = statSync(filepath).size;
  if (actualSize < 1024 * 100) {
    try { unlinkSync(filepath); } catch (_) {}
    throw new Error(`下载文件过小 (${(actualSize/1024).toFixed(0)}KB)，已清理`);
  }

  const mb = (actualSize / 1024 / 1024).toFixed(1);
  console.log(` ✅ (${mb}MB)`);
  ok(`下载完成: ${filename} (${mb}MB)`);
  return filepath;
}

// ===== Step 3: 解密 =====
let decryptSession = null;

async function ensureDecryptService() {
  if (decryptSession) return;
  log('启动并验证共享解密服务...');
  decryptSession = await startDecryptService();
  ok('解密服务身份与 WASM 验证通过');
}

function stopDecryptService() {
  decryptSession?.stop();
  decryptSession = null;
}

async function decryptVideo(filepath, decodeKey) {
  log('解密中（通过 curl 调用解密服务）...');
  const outPath = filepath.replace(/\.mp4$/, '_decrypted.mp4');
  if (!decryptSession?.apiUrl) throw new Error('解密服务尚未通过身份验证');
  try {
    execFileSync('curl', [
      '-s', '--fail', decryptSession.apiUrl,
      '-X', 'POST',
      '-F', `video=@${filepath}`,
      '-F', `decode_key=${String(decodeKey)}`,
      '-o', outPath,
      '-w', 'HTTP:%{http_code}',
      '--max-time', '3600',
    ], { stdio: 'pipe' });
  } catch (e) {
    throw new Error(`curl 调用解密服务失败: ${e.message}`);
  }
  if (!existsSync(outPath)) throw new Error('解密输出文件不存在');
  const stat = statSync(outPath);
  if (stat.size < 1024) {
    const err = readFileSync(outPath, 'utf8');
    throw new Error(`解密失败: ${err}`);
  }
  const fd = openSync(outPath, 'r');
  const header = Buffer.alloc(8);
  readSync(fd, header, 0, 8, 0);
  closeSync(fd);
  const ftyp = header.toString('utf8', 4, 8);
  if (ftyp !== 'ftyp') throw new Error(`解密后 ftyp 不匹配: "${ftyp}"`);
  ok(`解密完成: ${outPath.split('/').pop()} (${(stat.size/1024/1024).toFixed(1)}MB)`);
  return outPath;
}

// ===== Step 4: 转写 =====
async function uploadFile(filePath) {
  const fileName = filePath.split('/').pop();
  log(`上传到 OSS: ${fileName}`);

  // Step 1: 获取 OSS 上传凭证
  const policyRes = await fetch(`${DASHSCOPE_BASE}/api/v1/uploads?action=getPolicy&model=fun-asr`, {
    headers: { 'Authorization': `Bearer ${DASHSCOPE_API_KEY}` },
  });
  const policyData = await policyRes.json();
  if (!policyRes.ok || !policyData.data) throw new Error(policyData.message || '获取上传凭证失败');
  const policy = policyData.data;

  // Step 2: 上传文件到 OSS
  const key = `${policy.upload_dir}/${fileName}`;
  const ossUrl = `oss://${key}`;
  const fileBuffer = readFileSync(filePath);
  // MIME 按扩展名映射（旧版逻辑：大视频提取音频后上传的是 aac，不能写死 video/mp4）
  const ext = filePath.split('.').pop().toLowerCase();
  const mimeMap = { mp4: 'video/mp4', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav' };
  const mimeType = mimeMap[ext] || 'application/octet-stream';

  const boundary = '----FormBoundary' + Math.random().toString(36).substring(2);
  const parts = [];
  const addField = (name, value) => parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  addField('OSSAccessKeyId', policy.oss_access_key_id);
  addField('Signature', policy.signature);
  addField('policy', policy.policy);
  addField('x-oss-object-acl', policy.x_oss_object_acl);
  addField('x-oss-forbid-overwrite', policy.x_oss_forbid_overwrite);
  addField('key', key);
  addField('success_action_status', '200');
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: ${mimeType}\r\n\r\n`));
  parts.push(fileBuffer);
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));

  // Blob 引用 buffer 不复制，避免大文件内存翻倍（不再 Buffer.concat 复制一份）
  const body = new Blob(parts, { type: `multipart/form-data; boundary=${boundary}` });

  // 带重试的 OSS 上传
  for (let attempt = 0; attempt < 3; attempt++) {
    const ossRes = await fetch(policy.upload_host, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      body,
    });
    if (ossRes.ok) return ossUrl;
    if (attempt < 2) { await new Promise(r => setTimeout(r, 5000)); continue; }
    throw new Error(`OSS 上传失败 HTTP ${ossRes.status}`);
  }
}

async function submitTask(fileUrl) {
  log('提交转写任务 (fun-asr)...');
  const headers = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${DASHSCOPE_API_KEY}`,
    'X-DashScope-Async': 'enable',
  };
  if (fileUrl.startsWith('oss://')) {
    headers['X-DashScope-OssResourceResolve'] = 'enable';
  }
  const res = await fetch(`${DASHSCOPE_BASE}/api/v1/services/audio/asr/transcription`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model: 'fun-asr', input: { file_urls: [fileUrl] }, parameters: { language_hints: ['zh', 'en'] } }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`提交转写失败: ${data.message || JSON.stringify(data)}`);
  const taskId = data.output?.task_id || data.data?.task_id;
  if (!taskId) throw new Error(`转写响应中无 task_id: ${JSON.stringify(data)}`);
  ok(`转写任务已提交: ${taskId}`);
  return taskId;
}

async function pollTask(taskId) {
  const maxWait = 30 * 60 * 1000;
  const start = Date.now();
  while (Date.now() - start < maxWait) {
    const res = await fetch(`${DASHSCOPE_BASE}/api/v1/tasks/${taskId}`, {
      headers: { 'Authorization': `Bearer ${DASHSCOPE_API_KEY}` },
    });
    if (!res.ok) { await new Promise(r => setTimeout(r, 5000)); continue; }
    const data = await res.json();
    const status = data?.output?.task_status;
    if (status === 'SUCCEEDED') {
      const url = data?.output?.results?.[0]?.transcription_url;
      if (!url) throw new Error('转写成功但无 transcription_url');
      const tRes = await fetch(url);
      ok('转写完成');
      return await tRes.json();
    }
    if (status === 'FAILED') {
      const code = data?.output?.code || data?.output?.results?.[0]?.code;
      if (code === 'SUCCESS_WITH_NO_VALID_FRAGMENT' || code === 'ASR_RESPONSE_HAVE_NO_WORDS') return 'NO_SPEECH';
      throw new Error(`转写失败: ${code || '未知错误'}`);
    }
    const elapsed = Math.floor((Date.now() - start) / 1000);
    process.stdout.write(`\r${C.dim}  等待转写... ${elapsed}s${C.reset}   `);
    await new Promise(r => setTimeout(r, 5000));
  }
  throw new Error('转写超时（30分钟）');
}

async function transcribeVideo(filePath, video) {
  stats.count('dashscope_upload');
  let uploadPath = filePath;

  // ⚠️ 大视频（>100MB）先提取音频再上传（旧版成熟逻辑，v2.5.1 重构丢失）：
  // 转写只需要音频，视频文件大（几百 MB）上传慢、DashScope 处理慢、内存翻倍
  const EXTRACT_AUDIO_THRESHOLD = 100 * 1024 * 1024;
  if (statSync(filePath).size > EXTRACT_AUDIO_THRESHOLD && filePath.match(/\.mp4$/i)) {
    process.stdout.write(`  ⏳ 提取音频...`);
    const audioPath = filePath.replace(/\.mp4$/i, '_audio_tmp.aac');
    try {
      execFileSync(ffmpegPath, ['-y', '-i', filePath, '-vn', '-acodec', 'aac', '-b:a', '128k', audioPath],
        { stdio: 'ignore' });
      if (existsSync(audioPath)) { uploadPath = audioPath; console.log(` ✅`); }
    } catch { warn('音频提取失败，使用原文件'); }
  }

  const ossUrl = await uploadFile(uploadPath);
  // 上传的是临时音频时，传完即删
  if (uploadPath !== filePath) { try { unlinkSync(uploadPath); } catch {} }
  await sleep(SUBMIT_GAP_MS);

  const taskId = await submitTask(ossUrl);
  const transcriptData = await pollTask(taskId);

  // 用 DashScope 返回的「实际音频时长」计费（旧版逻辑，比视频时长更准）
  const transcripts = Array.isArray(transcriptData?.transcripts) ? transcriptData.transcripts : [];
  const reportedMs = transcripts.reduce((max, t) => Math.max(max, Number(t.content_duration_in_milliseconds) || 0), 0);
  const sentenceMs = transcripts
    .flatMap(t => Array.isArray(t.sentences) ? t.sentences : [])
    .reduce((max, s) => Math.max(max, Number(s.end_time) || 0), 0);
  const durationSeconds = (reportedMs || sentenceMs) / 1000;
  stats.count('dashscope_transcribe', { seconds: Math.ceil(durationSeconds > 0 ? durationSeconds : video.duration) });

  return transcriptData;
}

// ===== Step 5: 智能分段 =====
function segmentTranscript(transcriptData) {
  const sentences = transcriptData?.transcripts?.[0]?.sentences || transcriptData?.sentences || [];
  if (sentences.length === 0) return '(无语音内容)';
  // 太短不分段（旧版成熟行为）
  if (sentences.length <= 3) return sentences.map(s => s.text || '').join('');

  // 口语标记词分段（旧版成熟算法，7/9 实测 5 个自然段；v2.5.1 重构时被丢弃，现恢复）
  const PARA_START = [
    /^第[一二三四五六七八九十\d百千]+/,
    /^[\d一二三四五六七八九十]+[、，,.\\)）] /,
    /^(另外|还有|最后|所以|但是|不过|然而|总之|额外|其实|首先|其次|接下来|然后)/,
    /^(先说|再说|接下来|再往后|再然后|回过头|分享给)/,
    /^(另外.*嘱咐|额外.*两句|千万|一定|注意|所以说|你.*千万|你.*一定)/,
  ];

  let md = '', para = [], lastEnd = 0;
  // begin_time/end_time 单位是毫秒（DashScope 返回），句间停顿 >2 秒才分段
  const GAP = 2000, MAX_LEN = 200, MAX_SENT = 6;

  const shouldBreak = (s, begin) => {
    if (para.length === 0) return false;
    if (lastEnd > 0 && (begin - lastEnd) > GAP) return true;      // 停顿 >2s
    if (para.length >= MAX_SENT) return true;                     // 每段最多 6 句（旧版约束）
    if (para.join('').length >= MAX_LEN) return true;             // 超长兜底
    return PARA_START.some(re => re.test(s.text || ''));          // 口语标记词（旧版算法）
  };

  for (const s of sentences) {
    const begin = s.begin_time || 0, end = s.end_time || 0;
    if (shouldBreak(s, begin)) { md += para.join('') + '\n\n'; para = []; }
    para.push(s.text || '');
    lastEnd = end;
  }
  if (para.length > 0) md += para.join('') + '\n';
  return md.trim();
}

// ===== 封面 =====
async function downloadCover(video, outDir) {
  // 封面 URL 为空时 fallback 到缩略图（旧版成熟逻辑，v2.5.1 重构丢失）
  const coverUrl = video.cover_url || video.thumb_url;
  if (!coverUrl) return '';
  const filename = buildVideoFilename(video).replace(/\.mp4$/, '_cover.jpg');
  const coverPath = join(outDir, filename);
  if (existsSync(coverPath)) return coverPath;
  try {
    execFileSync('curl', ['-L', '--fail', '-o', coverPath, '--connect-timeout', '15', '--max-time', '60',
      '-H', 'User-Agent: Mozilla/5.0', coverUrl], { stdio: 'pipe' });
    ok(`封面已下载: ${filename}`);
    return coverPath;
  } catch { warn('封面下载失败，跳过'); return ''; }
}

// ===== 保存 =====
function saveResult(video, transcript, outDir, coverPath) {
  const date = new Date(video.create_time * 1000);
  const dateStr = `${date.getFullYear()}${String(date.getMonth()+1).padStart(2,'0')}${String(date.getDate()).padStart(2,'0')}`;
  const safeTitle = (video.short_title || video.description || 'video').replace(/[\/\\:*?"<>|]/g, '').substring(0, 30).trim() || 'video';
  const jsonPath = join(outDir, `single_${dateStr}_${safeTitle}.json`);
  const mdPath = join(outDir, `single_${dateStr}_${safeTitle}.md`);

  // 归一化 transcript → JSON 可存结构 + md 正文（含转写失败原因落盘）
  let transcriptJson = null;
  let transcriptBody = '';
  if (typeof transcript === 'string') {
    if (transcript === '(无语音内容)') {
      // 无语音：JSON 标记 + md 写提示（旧版行为，v2.5.1 改成了不写 md）
      transcriptJson = { no_speech: true, sentences: [] };
      transcriptBody = '> ⚠️ 此视频未检测到有效语音内容\n';
    } else if (transcript) {
      transcriptJson = { error: transcript, sentences: [] };
      transcriptBody = `> ⚠️ 转写失败：${transcript}\n`;
    }
  } else if (transcript) {
    if (transcript.error) {
      transcriptJson = { error: transcript.error, sentences: [] };
      transcriptBody = `> ⚠️ 转写失败：${transcript.error}\n`;
    } else {
      transcriptJson = { sentences: transcript?.transcripts?.[0]?.sentences || [] };
      transcriptBody = segmentTranscript(transcript) + '\n';
    }
  }

  writeFileSync(jsonPath, JSON.stringify({ ...video, transcript: transcriptJson, cover_path: coverPath || undefined }, null, 2));

  if (transcriptJson) {
    const nick = video.author?.nickname || '未知';
    const dur = formatDuration(video.duration);
    const stats_ = video.statistics || {};
    // 字数：只统计成功转写的文本（去空白），失败/无语音为 0
    const chars = (transcriptJson.sentences || [])
      .map(s => s.text || '').join('').replace(/\s/g, '').length;

    let md = `# ${video.short_title || video.description?.substring(0, 40) || '视频号文案'}\n\n`;
    md += `| 项目 | 内容 |\n|------|------|\n`;
    md += `| 作者 | ${nick} |\n`;
    md += `| 日期 | ${date.toLocaleDateString('zh-CN')} |\n`;
    md += `| 时长 | ${dur} |\n`;
    md += `| ❤️ 点赞 | ${stats_.like_count || 0} |\n`;
    md += `| ↗️ 转发 | ${stats_.forward_count || 0} |\n`;
    md += `| 💬 评论 | ${stats_.comment_count || 0} |\n`;
    md += `| ⭐ 收藏 | ${stats_.fav_count || 0} |\n`;
    md += `| 字数 | ${chars} |\n\n`;
    md += `---\n\n`;
    if (coverPath) md += `![封面](${coverPath.split('/').pop()})\n\n---\n\n`;
    md += transcriptBody;
    writeFileSync(mdPath, md, 'utf-8');
    ok(`文案已保存: ${mdPath.split('/').pop()}`);
  }
  return { jsonPath, mdPath };
}

// ===== 主流程 =====
async function main() {
  console.log(`${C.bold}${C.cyan}╔══════════════════════════════════╗${C.reset}`);
  console.log(`${C.bold}${C.cyan}║  视频号单条下载+转写 v2.9      ║${C.reset}`);
  console.log(`${C.bold}${C.cyan}╚══════════════════════════════════╝${C.reset}\n`);

  try {
    // Step 1: 获取详情
    const fetchTimer = stats.startTimer('获取视频详情');
    const video = await fetchVideoDetail(exportId);
    fetchTimer();

    console.log('');
    console.log(`  标题: ${video.short_title || video.description?.substring(0, 60) || '无'}`);
    console.log(`  作者: ${video.author.nickname}${video.author.auth_profession ? ' (' + video.author.auth_profession + ')' : ''}`);
    console.log(`  时长: ${formatDuration(video.duration)}`);
    console.log(`  尺寸: ${video.width}x${video.height}`);
    console.log(`  文件: ${(video.file_size / 1024 / 1024).toFixed(1)}MB`);
    console.log(`  互动: ❤️${video.statistics.like_count} ↗️${video.statistics.forward_count} 💬${video.statistics.comment_count} ⭐${video.statistics.fav_count}`);
    console.log(`  下载有效期: ${Math.floor(video.url_valid_duration / 3600)} 小时`);
    console.log('');

    // 输出目录
    const nick = (video.author?.nickname || 'unknown').replace(/[/:*?"<>|]/g, '_');
    const outDir = join(DATA_DIR, `single_${nick}`);
    mkdirSync(outDir, { recursive: true });

    // Step 2+3: 下载+解密
    const encName = buildVideoFilename(video);
    const decCandidate = join(outDir, encName.replace(/\.mp4$/, '_decrypted.mp4'));
    let finalPath, videoPath;
    if (existsSync(decCandidate)) {
      ok(`检测到已解密文件，跳过下载+解密: ${decCandidate.split('/').pop()}`);
      finalPath = decCandidate;
    } else {
      const dlTimer = stats.startTimer('下载视频');
      videoPath = await downloadVideo(video, outDir);
      dlTimer();
      finalPath = videoPath;
      if (video.decode_key) {
        try {
          await ensureDecryptService();
          const decTimer = stats.startTimer('解密视频');
          finalPath = await decryptVideo(videoPath, video.decode_key);
          decTimer();
        } catch (e) {
          warn(`解密失败: ${e.message}，将使用未解密文件`);
        } finally {
          // 无论成败都回收解密服务进程，避免残留
          stopDecryptService();
        }
      }
    }

    // Step 4: 转写
    let transcript = '';
    if (doTranscribe) {
      try {
        await sleep(SUBMIT_GAP_MS);
        const tsTimer = stats.startTimer('转写文案');
        transcript = await transcribeVideo(finalPath, video);
        tsTimer();
        if (transcript === 'NO_SPEECH') { warn('视频无语音内容'); transcript = '(无语音内容)'; }
      } catch (e) {
        warn(`转写失败: ${e.message}`);
        transcript = { error: e.message, sentences: [] };
      }
    }

    // Step 5: 封面
    let coverPath = '';
    if (doCover) {
      try {
        const cvTimer = stats.startTimer('下载封面');
        coverPath = await downloadCover(video, outDir);
        cvTimer();
      } catch (e) { warn(`封面下载失败: ${e.message}`); }
    }

    // Step 6: 保存
    const saveTimer = stats.startTimer('保存结果');
    const { jsonPath, mdPath } = saveResult(video, transcript, outDir, coverPath);
    saveTimer();

    console.log('');
    console.log(`${C.bold}${C.green}━━━━━━━━━━━━━━━━━━━━━━━━━━━━${C.reset}`);
    console.log(`${C.bold}${C.green}  ✅ 全部完成！${C.reset}`);
    console.log(`${C.bold}${C.green}━━━━━━━━━━━━━━━━━━━━━━━━━━━━${C.reset}`);
    console.log(`  📹 视频: ${videoPath || finalPath}`);
    if (coverPath) console.log(`  🖼️  封面: ${coverPath}`);
    console.log(`  📄 文案: ${mdPath}`);
    console.log('');
    console.log(stats.report());
    console.log(`RESULT_JSON:${JSON.stringify({
      success: true,
      video_path: finalPath || videoPath,
      encrypted_video_path: videoPath || null,
      decrypted_video_path: finalPath || null,
      cover_path: coverPath || null,
      metadata_json_path: jsonPath,
      transcript_markdown_path: existsSync(mdPath) ? mdPath : null,
      title: video.short_title || video.description?.substring(0, 60) || '',
      author: video.author?.nickname || '',
      duration: video.duration || 0,
      width: video.width || 0,
      height: video.height || 0,
    })}`);

  } catch (e) {
    err(`运行失败: ${e.message}`);
    console.error(e);
    process.exit(1);
  }
}

main();
