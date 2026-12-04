import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const platforms = {
  youtube: { prefix: 'ytsearch', identifier: /^[A-Za-z0-9_-]{11}$/, url: id => `https://www.youtube.com/watch?v=${id}` },
  bilibili: {
    prefix: 'bilisearch',
    identifier: /^(?:BV[A-Za-z0-9]{10}|[1-9]\d{0,15})$/,
    url: id => `https://www.bilibili.com/video/${id.startsWith('BV') ? id : `av${id}`}/`,
    indexHost: 'bilibili.com',
    indexPath: /^\/video\/(BV[A-Za-z0-9]{10})\/?$/,
  },
  douyin: {
    url: id => `https://www.douyin.com/video/${id}`,
    indexHost: 'douyin.com',
    indexPath: /^\/video\/(\d{19})\/?$/,
  },
};
const executablePaths = ['/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp', '/usr/bin/yt-dlp'];
const exaEndpoint = 'https://mcp.exa.ai/mcp';
const resultLimit = 8;
const citation = '仅收集公开作品元数据，未观看或下载成片。播放和点赞只代表已公开的热度，不等同于拍摄质量；具体画面、运镜、声音和留存未经核实。不同平台的数字不能直接比较。';

function invalidSearch() {
  return Object.assign(new Error('请输入一行公开的作品检索关键词。可选 YouTube、B站或抖音。'), { reason: 'invalid_public_video_search' });
}

function normalizeRequest(args) {
  const query = typeof args?.query === 'string' ? args.query.trim() : '';
  if (!query || Buffer.byteLength(query) > 280 || /https?:\/\/|[\p{Cc}\p{Bidi_Control}]/iu.test(query)) throw invalidSearch();
  const requested = args.platforms === undefined ? Object.keys(platforms) : args.platforms;
  if (!Array.isArray(requested) || !requested.length || requested.length > Object.keys(platforms).length
    || requested.some(platform => typeof platform !== 'string' || !Object.hasOwn(platforms, platform))
    || new Set(requested).size !== requested.length) throw invalidSearch();
  return { query, requested };
}

async function findYtDlp() {
  for (const file of executablePaths) {
    try { await access(file, constants.X_OK); return file; } catch { /* Try the next known installation path. */ }
  }
  throw Object.assign(new Error('未找到本机 yt-dlp。'), { code: 'YTDLP_NOT_INSTALLED' });
}

async function runYtDlp(platform, query, signal) {
  const file = await findYtDlp();
  const flags = ['--ignore-config', '--no-plugin-dirs', '--no-cache-dir', '--flat-playlist', '--skip-download', '--dump-json',
    '--no-update', '--no-progress', '--socket-timeout', '8', '--extractor-retries', '0', '--retries', '0'];
  const { stdout, stderr } = await exec(file, [...flags, '--', `${platforms[platform].prefix}${resultLimit}:${query}`], {
    signal, timeout: platform === 'bilibili' ? 7_000 : 12_000, maxBuffer: 1_048_576, encoding: 'utf8',
    env: { PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin', PYTHONUTF8: '1', PYTHONNOUSERSITE: '1' },
  });
  if (!stdout.trim() && /(?:\bERROR:|HTTP Error|sign in|login|captcha)/iu.test(stderr)) {
    throw Object.assign(new Error('公开搜索入口暂不可用。'), { stderr });
  }
  return stdout;
}

async function readIndexResponse(response) {
  if (!response.ok || !response.body) throw new Error('public_web_index_unavailable');
  const decoder = new TextDecoder();
  let size = 0;
  let body = '';
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > 262_144) throw new Error('public_web_index_response_too_large');
    body += decoder.decode(chunk, { stream: true });
  }
  body += decoder.decode();
  const messages = body.trimStart().startsWith('{') ? [body] : body.split(/\r?\n\r?\n/u).map(event => event.split(/\r?\n/u)
    .filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n')).filter(Boolean);
  const text = [];
  for (const message of messages) {
    const envelope = JSON.parse(message);
    if (envelope.id !== 1) continue;
    if (envelope.error || envelope.result?.isError) throw new Error('public_web_index_unavailable');
    for (const item of envelope.result?.content || []) {
      if (item?.type === 'text' && typeof item.text === 'string') text.push(item.text);
    }
  }
  if (!text.length) throw new Error('public_web_index_unavailable');
  return text;
}

function indexedVideos(text, platform, limit) {
  const source = platforms[platform];
  const known = new Map();
  for (const record of text.flatMap(item => item.split(/^---\s*$/mu))) {
    const header = record.split(/^(?:Highlights|Text|Summary):/mu, 1)[0];
    const field = name => header.match(new RegExp(`^${name}: (.+)$`, 'mu'))?.[1].trim();
    const title = cleanText(field('Title'), 180);
    if (!title) continue;
    const link = URL.parse(field('URL') || '');
    if (!link || link.protocol !== 'https:' || link.username || link.password || link.port
      || ![source.indexHost, `www.${source.indexHost}`].includes(link.hostname)) continue;
    const id = link.pathname.match(source.indexPath)?.[1];
    if (!id) continue;
    const url = source.url(id);
    if (known.has(url)) continue;
    const author = cleanText(field('Author'), 100);
    const creator = /^(?:N\/A|Unknown|None|Null)$/iu.test(author) ? '' : author;
    const timestamp = field('Published');
    const parsed = timestamp && /^\d{4}-\d{2}-\d{2}(?:$|T)/u.test(timestamp) ? new Date(timestamp) : null;
    const day = parsed && Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === timestamp.slice(0, 10)
      ? timestamp.slice(0, 10) : undefined;
    known.set(url, { title, url, platform, discovery: 'public_web_index', ...(creator ? { creator } : {}), ...(day ? { publishedDate: day } : {}) });
    if (known.size === limit) break;
  }
  return [...known.values()];
}

async function searchWebIndex(platform, query, limit, signal, fetchIndex) {
  const deadline = AbortSignal.timeout(6_500);
  const response = await fetchIndex(exaEndpoint, {
    method: 'POST', credentials: 'omit', redirect: 'error',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
      name: 'web_search_exa', arguments: {
        query: `site:${platforms[platform].indexHost}/video ${query}`, numResults: 5,
        objective: '寻找与关键词相关的公开原始视频作品页面。返回作品标题、公开链接、作者和发布日期。',
      },
    } }),
  });
  return indexedVideos(await readIndexResponse(response), platform, limit);
}

function cleanText(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.replace(/<\/?[A-Za-z][^>]*>/gu, '').replace(/[\p{Cc}\p{Bidi_Control}\s]+/gu, ' ').trim().slice(0, maxLength);
}

function publishedDate(row) {
  if (typeof row.upload_date === 'string' && /^\d{8}$/u.test(row.upload_date)) {
    const text = `${row.upload_date.slice(0, 4)}-${row.upload_date.slice(4, 6)}-${row.upload_date.slice(6)}`;
    const parsed = new Date(`${text}T00:00:00Z`);
    if (Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === text) return text;
  }
  for (const time of [row.timestamp, row.release_timestamp]) {
    if (typeof time !== 'number' || !Number.isFinite(time) || time <= 0) continue;
    const date = new Date(time * 1000);
    if (Number.isFinite(date.valueOf()) && date.getUTCFullYear() >= 2005 && date.getUTCFullYear() < 2100) return date.toISOString().slice(0, 10);
  }
}

function mapVideo(row, platform) {
  const source = platforms[platform];
  if (!row || typeof row.id !== 'string' || !source.identifier.test(row.id) || row.is_live === true
    || ['is_upcoming', 'is_live'].includes(row.live_status)
    || ['private', 'premium_only', 'subscriber_only', 'needs_auth', 'unlisted'].includes(row.availability)) return;
  const title = cleanText(row.title, 180);
  if (!title) return;
  const creator = cleanText(row.channel || row.uploader, 100);
  const excerpt = cleanText(row.description, 300);
  const day = publishedDate(row);
  return {
    title, url: source.url(row.id), platform, discovery: 'platform_search',
    ...(creator ? { creator } : {}), ...(excerpt ? { excerpt } : {}), ...(day ? { publishedDate: day } : {}),
    ...(Number.isFinite(row.duration) && row.duration > 0 ? { durationSeconds: Math.round(row.duration) } : {}),
    ...(Number.isSafeInteger(row.view_count) && row.view_count >= 0 ? { viewCount: row.view_count } : {}),
    ...(Number.isSafeInteger(row.like_count) && row.like_count >= 0 ? { likeCount: row.like_count } : {}),
  };
}

function uniqueVideos(stdout, platform, limit) {
  const known = new Map();
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue;
    const video = mapVideo(JSON.parse(line), platform);
    if (video && !known.has(video.url)) known.set(video.url, video);
  }
  const ranked = [...known.values()].sort((a, b) => (b.viewCount ?? -1) - (a.viewCount ?? -1));
  const names = new Set();
  const firstByCreator = [];
  const rest = [];
  for (const video of ranked) {
    const name = video.creator?.toLowerCase();
    if (name && names.has(name)) rest.push(video);
    else firstByCreator.push(video);
    if (name) names.add(name);
  }
  return [...firstByCreator, ...rest].slice(0, limit);
}

function unavailableReason(error) {
  if (error?.code === 'YTDLP_NOT_INSTALLED') return '未找到本机 yt-dlp。';
  if (error?.killed) return '公开搜索入口超时。';
  // Never expose upstream output or retry a platform's access restriction.
  if (/(?:HTTP Error (?:401|403|412|429)\b|sign in|login|captcha)/iu.test(String(error?.stderr || ''))) return '平台未开放当前的免登录访问。';
  return '公开搜索入口暂不可用。';
}

async function searchPlatform(platform, query, limit, { signal, runPlatformSearch, fetchIndex }) {
  let direct;
  if (platforms[platform].prefix) {
    try {
      const sources = uniqueVideos(await runPlatformSearch(platform, query, signal), platform, limit);
      direct = { sources, coverage: { platform, status: sources.length ? 'ok' : 'empty', returned: sources.length } };
    } catch (error) {
      signal?.throwIfAborted();
      direct = { sources: [], coverage: { platform, status: 'unavailable', returned: 0, reason: unavailableReason(error) } };
    }
    if (direct.sources.length || !platforms[platform].indexHost) return direct;
  }

  try {
    const sources = await searchWebIndex(platform, query, limit, signal, fetchIndex);
    if (!sources.length && direct) return direct;
    return { sources, coverage: {
      platform, status: sources.length ? 'ok' : 'empty', returned: sources.length, via: 'public_web_index',
      reason: direct ? '站内入口未返回可用作品，以下为公开索引结果。' : '来自公开索引，未观看视频。',
    } };
  } catch {
    signal?.throwIfAborted();
    return direct || { sources: [], coverage: { platform, status: 'unavailable', returned: 0,
      via: 'public_web_index', reason: '公开索引暂不可用。' } };
  }
}

export async function searchPublicVideos(args, { signal, runPlatformSearch = runYtDlp, fetchIndex = fetch } = {}) {
  signal?.throwIfAborted();
  const { query, requested } = normalizeRequest(args);
  const results = await Promise.all(requested.map(platform => {
    const limit = requested.length === 3 && platform !== 'youtube' ? 3 : Math.floor(resultLimit / requested.length);
    return searchPlatform(platform, query, limit, { signal, runPlatformSearch, fetchIndex });
  }));
  signal?.throwIfAborted();
  const indexUsed = results.some(result => result.coverage.via === 'public_web_index');
  const directUsed = requested.some(platform => platforms[platform].prefix);
  const provider = directUsed ? (indexUsed ? 'yt-dlp+exa' : 'yt-dlp') : 'exa';
  return { provider, sources: results.flatMap(result => result.sources), coverage: results.map(result => result.coverage), citation, untrusted: true };
}
