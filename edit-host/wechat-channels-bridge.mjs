import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.join(__dirname, 'wechat-channels-skill');
const SCRIPTS_DIR = path.join(SKILL_DIR, 'scripts');

export const WECHAT_CREDENTIALS_PATH = path.join(
  os.homedir(),
  '.config',
  'wechat-single-video',
  'credentials.json',
);

const LEGACY_CREDENTIALS_PATH = path.join(
  os.homedir(),
  '.config',
  'boss-workshop',
  'wechat-single-video',
  'credentials.json',
);

const DEFAULT_DECRYPT_DIRS = [
  path.join(os.homedir(), '.local', 'share', 'wechat-channel-tools', 'WeChat-Channels-Video-File-Decryption', 'api-service'),
  path.join(os.homedir(), '.wechat-decrypt-service', 'api-service'),
  path.join(os.homedir(), 'wechat-decrypt-service', 'api-service'),
];

async function readCredentialsSafe(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch { /* missing or unreadable */ }
  return {};
}

export async function getWechatChannelsStatus() {
  const legacy = await readCredentialsSafe(LEGACY_CREDENTIALS_PATH);
  const current = await readCredentialsSafe(WECHAT_CREDENTIALS_PATH);
  const tikhubKey = process.env.TIKHUB_API_KEY || current.tikhub_api_key || legacy.tikhub_api_key || '';
  const dashscopeKey = process.env.DASHSCOPE_API_KEY || current.dashscope_api_key || legacy.dashscope_api_key || '';

  let decryptServiceInstalled = false;
  const customDir = process.env.WECHAT_DECRYPT_SERVICE_DIR;
  const candidates = customDir ? [customDir, ...DEFAULT_DECRYPT_DIRS] : DEFAULT_DECRYPT_DIRS;
  for (const dir of candidates) {
    const st = await fs.stat(path.join(dir, 'package.json')).catch(() => null);
    if (st?.isFile()) {
      decryptServiceInstalled = true;
      break;
    }
  }

  return {
    skillName: 'jiamu-wechat-channels-downloader-skill',
    skillVersion: '2.10.1',
    upstream: 'github.com/jiamuAi/jiamu-wechat-channels-downloader-skill (MIT)',
    credentialsPath: WECHAT_CREDENTIALS_PATH,
    tikhubConfigured: Boolean(String(tikhubKey).trim()),
    dashscopeConfigured: Boolean(String(dashscopeKey).trim()),
    decryptServiceInstalled,
    readyForSearch: Boolean(String(tikhubKey).trim()),
    readyForTranscribe: Boolean(String(tikhubKey).trim() && String(dashscopeKey).trim()),
  };
}

export async function saveWechatChannelsCredentials({ tikhubApiKey, dashscopeApiKey, clearTikhub = false, clearDashscope = false } = {}) {
  const dir = path.dirname(WECHAT_CREDENTIALS_PATH);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const existing = await readCredentialsSafe(WECHAT_CREDENTIALS_PATH);
  const next = { ...existing };

  if (clearTikhub) {
    delete next.tikhub_api_key;
  } else if (typeof tikhubApiKey === 'string' && tikhubApiKey.trim()) {
    next.tikhub_api_key = tikhubApiKey.trim();
  }

  if (clearDashscope) {
    delete next.dashscope_api_key;
  } else if (typeof dashscopeApiKey === 'string' && dashscopeApiKey.trim()) {
    next.dashscope_api_key = dashscopeApiKey.trim();
  }

  await fs.writeFile(WECHAT_CREDENTIALS_PATH, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
  await fs.chmod(WECHAT_CREDENTIALS_PATH, 0o600).catch(() => {});
  return getWechatChannelsStatus();
}

function discoverToolPathEntries() {
  const entries = [path.dirname(process.execPath)];
  const home = os.homedir();
  const staticDirs = [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    path.join(home, '.local', 'bin'),
    path.join(home, '.volta', 'bin'),
    path.join(home, '.fnm', 'current', 'bin'),
  ];
  for (const d of staticDirs) {
    if (existsSync(d)) entries.push(d);
  }
  // Discover nvm-installed Node/npm bins (newest version first) so Finder-launched .app always finds npm!
  const nvmDir = path.join(home, '.nvm', 'versions', 'node');
  try {
    if (existsSync(nvmDir)) {
      const vers = readdirSync(nvmDir).sort().reverse();
      for (const v of vers) {
        const bin = path.join(nvmDir, v, 'bin');
        if (existsSync(bin)) entries.push(bin);
      }
    }
  } catch { /* ignore */ }
  const existing = String(process.env.PATH || '/usr/bin:/bin:/usr/sbin:/sbin').split(path.delimiter).filter(Boolean);
  return Array.from(new Set([...entries, ...existing])).join(path.delimiter);
}

function buildChildEnv(extra = {}) {
  return {
    ...process.env,
    PATH: discoverToolPathEntries(),
    ...extra,
  };
}

export async function searchWechatChannelsVideos(keyword) {
  const cleanKeyword = String(keyword || '').trim();
  if (!cleanKeyword) {
    throw Object.assign(new Error('请输入要搜索的视频号关键词'), { status: 400, reason: 'keyword_required' });
  }
  const status = await getWechatChannelsStatus();
  if (!status.tikhubConfigured) {
    throw Object.assign(
      new Error('尚未配置 TikHub API Key：请前往左侧「连接 AI → 视频号下载与文案提取」填入 TikHub 密钥后重试。'),
      { status: 400, reason: 'wechat_tikhub_key_missing' },
    );
  }
  const scriptPath = path.join(SCRIPTS_DIR, 'search-videos.mjs');
  try {
    const { stdout } = await execFileAsync(process.execPath, [scriptPath, cleanKeyword], {
      cwd: SKILL_DIR,
      env: buildChildEnv(),
      timeout: 35_000,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    });
    const parsed = JSON.parse(String(stdout || '{}').trim());
    if (!parsed.success) {
      throw new Error(parsed.error || '视频号搜索失败');
    }
    return parsed;
  } catch (err) {
    const rawErr = String(err?.stderr || err?.stdout || err?.message || '视频号搜索失败').trim();
    let msg = rawErr;
    try {
      const parsed = JSON.parse(rawErr);
      if (parsed?.error) msg = parsed.error;
    } catch { /* keep rawErr */ }
    throw Object.assign(new Error(msg), { status: err?.status || 502, reason: 'wechat_search_failed' });
  }
}

export async function downloadWechatChannelVideo(workDir, options = {}) {
  const exportId = String(options.exportId || options.export_id || '').trim();
  if (!exportId) {
    throw Object.assign(new Error('请提供搜索结果中的 export_id'), { status: 400, reason: 'export_id_required' });
  }
  const status = await getWechatChannelsStatus();
  if (!status.tikhubConfigured) {
    throw Object.assign(
      new Error('尚未配置 TikHub API Key：请先前往「连接 AI → 视频号下载与文案提取」填入 TikHub 密钥。'),
      { status: 400, reason: 'wechat_tikhub_key_missing' },
    );
  }
  // If user didn't configure DashScope, gracefully skip cloud DashScope ASR (can use Heliu's built-in offline ASR!)
  const wantTranscribe = options.transcribe !== false && status.dashscopeConfigured;
  const wantCover = options.cover !== false;

  const args = [path.join(SCRIPTS_DIR, 'download-video.mjs'), '--export-id', exportId];
  if (!wantCover) args.push('--no-cover');
  if (!wantTranscribe) args.push('--no-transcribe');

  const outBaseDir = options.outputDir || path.join(os.homedir(), 'Desktop', 'wechat-videos');
  const ffmpegPath = options.ffmpegPath || process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';

  let stdout = '';
  let stderr = '';
  try {
    const res = await execFileAsync(process.execPath, args, {
      cwd: SKILL_DIR,
      env: buildChildEnv({
        FFMPEG_PATH: ffmpegPath,
        WECHAT_SINGLE_VIDEO_OUTPUT_DIR: outBaseDir,
      }),
      timeout: 420_000,
      maxBuffer: 12 * 1024 * 1024,
      windowsHide: true,
    });
    stdout = res.stdout || '';
    stderr = res.stderr || '';
  } catch (err) {
    const detail = String(err?.stderr || err?.stdout || err?.message || '视频号下载失败').slice(-600);
    throw Object.assign(new Error(`视频号下载执行失败：${detail}`), { status: 502, reason: 'wechat_download_failed' });
  }

  const markerLine = stdout
    .split(/\r?\n/)
    .reverse()
    .find(line => line.startsWith('RESULT_JSON:'));
  if (!markerLine) {
    throw Object.assign(
      new Error(`视频号脚本未返回 RESULT_JSON：${(stderr || stdout).slice(-400)}`),
      { status: 502, reason: 'wechat_result_missing' },
    );
  }

  const resultJson = JSON.parse(markerLine.slice('RESULT_JSON:'.length));
  const localVideoPath = resultJson.decrypted_video_path || resultJson.video_path;
  if (!localVideoPath) {
    throw Object.assign(new Error('未找到解密后的视频文件路径'), { status: 502, reason: 'wechat_video_missing' });
  }

  const destDir = path.join(workDir, 'assets', 'library');
  await fs.mkdir(destDir, { recursive: true });
  const slug = crypto.randomBytes(4).toString('hex');
  const safeAuthor = String(resultJson.author || '视频号').replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '').slice(0, 14) || 'wechat';
  const vidRel = `assets/library/wx-${slug}.mp4`;
  const vidDest = path.join(workDir, vidRel);
  await fs.copyFile(localVideoPath, vidDest);
  const vidStat = await fs.stat(vidDest);

  let coverRel = null;
  let coverSize = 0;
  if (resultJson.cover_path) {
    const cStat = await fs.stat(resultJson.cover_path).catch(() => null);
    if (cStat?.isFile() && cStat.size > 0) {
      const ext = path.extname(resultJson.cover_path).toLowerCase() || '.jpg';
      coverRel = `assets/library/wx-${slug}-cover${ext}`;
      await fs.copyFile(resultJson.cover_path, path.join(workDir, coverRel));
      coverSize = cStat.size;
    }
  }

  let transcriptMarkdown = '';
  if (resultJson.transcript_markdown_path) {
    transcriptMarkdown = await fs.readFile(resultJson.transcript_markdown_path, 'utf8').catch(() => '');
  }

  const titleText = String(resultJson.title || '').trim();
  const label = `视频号 · ${safeAuthor}${titleText ? ` · ${titleText.slice(0, 22)}` : ''}`.slice(0, 64);

  return {
    ok: true,
    file: vidRel,
    src: vidRel,
    kind: 'video',
    label,
    size: vidStat.size,
    duration: Number(resultJson.duration) || 0,
    width: Number(resultJson.width) || 0,
    height: Number(resultJson.height) || 0,
    coverFile: coverRel,
    coverSize,
    author: resultJson.author || '',
    title: titleText,
    transcribedByDashScope: wantTranscribe && Boolean(transcriptMarkdown),
    dashscopeSkippedHint: !wantTranscribe && options.transcribe !== false
      ? '未配置阿里云 DashScope Key，已跳过云端转写；你可直接调用本机离线转写 edit_transcribe 提取视频字幕和口播文案！'
      : null,
    transcriptMarkdown,
    desktopSavedPaths: {
      video: localVideoPath,
      cover: resultJson.cover_path || null,
      metadataJson: resultJson.metadata_json_path || null,
      transcriptMarkdown: resultJson.transcript_markdown_path || null,
    },
  };
}
