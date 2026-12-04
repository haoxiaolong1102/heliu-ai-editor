import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { constants, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { BlockList, connect, isIPv4 } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { parseHTML } from 'linkedom';
import { atomicProjectSource, failure, hashFileStream, rememberCopiedFileHash, safeId, sourcePath } from './project-store.mjs';
import { ensureHfIds } from './hyperframes.mjs';

const exec = promisify(execFile);
const maxBytes = 512 * 1024 ** 2;
const maxSeconds = 3600;
const routes = {
  youtube: ['youtube.com', 'youtu.be', 'youtube-nocookie.com', 'googlevideo.com', 'ytimg.com', 'youtubei.googleapis.com'],
  bilibili: ['bilibili.com', 'b23.tv', 'biliapi.com', 'biliapi.net', 'hdslb.com', 'bilivideo.com', 'bilivideo.cn'],
  douyin: ['douyin.com', 'iesdouyin.com', 'douyinvod.com', 'douyinpic.com', 'amemv.com', 'snssdk.com', 'byteimg.com'],
  wikimedia: ['commons.wikimedia.org', 'upload.wikimedia.org'],
  archive: ['archive.org'],
  mdn: ['interactive-examples.mdn.mozilla.net', 'developer.mozilla.org'],
  w3c: ['media.w3.org'],
};
const restricted = new BlockList();
for (const [address, bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],
  ['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],
  ['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]]) restricted.addSubnet(address, bits);
const invalidLink = () => failure('public_video_link_invalid', '请输入受支持平台的一条公开作品或 MP4 链接。', 400);
const unavailable = () => failure('public_video_unavailable', '来源未提供可直接读取的公开 MP4。请换一条可下载的链接。', 422);
const policyDenied = () => failure('public_video_destination_denied', '链接指向了不受支持的媒体来源。', 403);
const tooLarge = () => failure('public_video_too_large', '公开链接导入支持 512 MiB、1 小时以内的视频。', 413);
const cleanText = value => typeof value === 'string' ? value.replace(/[\p{Cc}\p{Bidi_Control}]/gu, '').trim().slice(0, 120) : '';

function httpsURL(raw) {
  if (typeof raw !== 'string' || raw.length > 8192 || /[\p{Cc}\p{Bidi_Control}]/u.test(raw)) return null;
  const url = URL.parse(raw);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  return url;
}

export function normalizePublicVideo(raw) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  const url = httpsURL(text);
  if (!url || text.length > 1200) throw invalidLink();
  const { hostname: host, pathname: name } = url;
  if (['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(host)) {
    const id = host === 'youtu.be' ? name.slice(1) : name === '/watch' ? url.searchParams.get('v') : /^\/(?:shorts|live)\/([^/]+)\/?$/.exec(name)?.[1];
    if (/^[\w-]{11}$/.test(id || '')) return { provider: 'youtube', sourceURL: `https://www.youtube.com/watch?v=${id}` };
  }
  if (['bilibili.com','www.bilibili.com','m.bilibili.com','b23.tv'].includes(host)) {
    const id = /^\/video\/(BV[0-9A-Za-z]{10}|av[1-9]\d{0,15})\/?$/.exec(name)?.[1];
    if (id) return { provider: 'bilibili', sourceURL: `https://www.bilibili.com/video/${id}/` };
    if (host === 'b23.tv' && /^\/[0-9A-Za-z]{3,16}\/?$/.test(name)) return { provider: 'bilibili', sourceURL: `https://${host}${name}` };
  }
  if (['douyin.com','www.douyin.com','v.douyin.com'].includes(host)) {
    const id = /^\/video\/(\d{19})\/?$/.exec(name)?.[1];
    if (id) return { provider: 'douyin', sourceURL: `https://www.douyin.com/video/${id}` };
    if (host === 'v.douyin.com' && /^\/[0-9A-Za-z_-]{5,40}\/?$/.test(name)) return { provider: 'douyin', sourceURL: `https://${host}${name}` };
  }
  if ((host === 'commons.wikimedia.org' && /^\/wiki\/File:[^/]+\.(mp4|webm|ogv)$/i.test(name))
    || (host === 'upload.wikimedia.org' && /^\/wikipedia\/commons\/[^?]+\.mp4$/i.test(name))) {
    return { provider: 'wikimedia', sourceURL: `https://${host}${name}` };
  }
  if (host === 'archive.org' && (/^\/details\/[\w.-]+\/?$/.test(name) || /^\/download\/[\w.-]+\/[^/]+\.mp4$/i.test(name))) {
    return { provider: 'archive', sourceURL: `https://${host}${name}` };
  }
  if ((host === 'interactive-examples.mdn.mozilla.net' && /^\/media\/cc0-videos\/[\w-]+\.mp4$/i.test(name))
    || (host === 'developer.mozilla.org' && /^\/shared-assets\/videos\/flower\.mp4$/i.test(name))) {
    return { provider: 'mdn', sourceURL: `https://${host}${name}` };
  }
  if (host === 'media.w3.org' && /^\/2010\/05\/[\w/-]+\.mp4$/i.test(name)) return { provider: 'w3c', sourceURL: `https://${host}${name}` };
  throw invalidLink();
}

async function publicIPv4Records(host) {
  const servername = 'cloudflare-dns.com';
  const response = await new Promise((resolve, reject) => {
    const request = https.get({ hostname: '1.1.1.1', servername, agent: false,
      path: `/dns-query?name=${encodeURIComponent(host)}&type=A`, headers: { Host: servername, Accept: 'application/dns-json' },
      signal: AbortSignal.timeout(5000) }, resolve);
    request.once('error', reject);
  });
  if (response.statusCode !== 200) { response.destroy(); throw policyDenied(); }
  const chunks = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > 16 * 1024) throw policyDenied();
    chunks.push(chunk);
  }
  const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  return result.Status === 0 && Array.isArray(result.Answer)
    ? result.Answer.filter(item => item.type === 1).map(item => ({ address: item.data })) : [];
}

export async function resolvePublicVideoHost(provider, host, resolve = lookup) {
  // Use a resolved IPv4 literal at connect time. Every returned entry and
  // every later redirect must independently satisfy the same public boundary.
  if (!routes[provider]?.some(domain => host === domain || host.endsWith(`.${domain}`))) throw policyDenied();
  let answers = await resolve(host, { family: 4, all: true });
  // Some macOS network proxies synthesize benchmarking-range DNS addresses.
  // Never connect to them. Consult a fixed authenticated public resolver only
  // for an already allow-listed hostname whose entire answer uses that range.
  if (resolve === lookup && answers.length && answers.every(entry => /^198\.(?:18|19)\./.test(entry.address))) {
    answers = await publicIPv4Records(host).catch(() => { throw policyDenied(); });
  }
  if (!answers.length || answers.some(entry => !isIPv4(entry.address) || restricted.check(entry.address))) throw policyDenied();
  return answers[0].address;
}

async function extractionProxy(provider) {
  const server = http.createServer({ maxHeaderSize: 8192 }, (_req, response) => { response.writeHead(403); response.end(); });
  const connections = new Set();
  const remember = connection => { connections.add(connection); connection.on('close', () => connections.delete(connection)); };
  server.maxConnections = 16;
  server.on('connection', remember);
  server.on('connect', (req, client, head) => {
    client.on('error', () => client.destroy());
    const host = /^([a-z0-9.-]+):443$/i.exec(req.url)?.[1]?.toLowerCase();
    const refuse = () => { if (!client.destroyed) client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); };
    if (!host) return refuse();
    client.setTimeout(20_000, () => client.destroy());
    void resolvePublicVideoHost(provider, host).then(address => {
      if (client.destroyed) return;
      const upstream = connect({ host: address, port: 443, family: 4 });
      remember(upstream);
      upstream.setTimeout(20_000, () => upstream.destroy());
      client.on('close', () => upstream.destroy());
      upstream.on('error', () => client.destroy());
      upstream.on('close', () => client.destroy());
      upstream.once('connect', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        upstream.pipe(client); client.pipe(upstream);
      });
    }, refuse);
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => {
    for (const socket of connections) socket.destroy();
    server.close();
  } };
}

async function findYtDlp() {
  const name = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  const packaged = fileURLToPath(new URL(`./media/bin/${name}`, import.meta.url));
  const configured = process.env.BEEFTV_YTDLP_PATH;
  for (const executable of [...(configured && path.isAbsolute(configured) ? [configured] : []), packaged,
    '/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp', '/usr/bin/yt-dlp']) {
    if ((await fs.stat(executable).catch(() => null))?.isFile() && await fs.access(executable, constants.X_OK).then(() => true, () => false)) return executable;
  }
  throw failure('public_video_tool_missing', '本机未找到 yt-dlp，请在运行环境中安装官方 yt-dlp。', 503);
}

async function extractPublicFormat(link, directory, signal) {
  const executable = await findYtDlp();
  const proxy = await extractionProxy(link.provider);
  try {
    const env = { HOME: directory, USERPROFILE: directory, XDG_CONFIG_HOME: directory, XDG_CACHE_HOME: directory, TMPDIR: directory,
      PATH: process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32') : '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',
      PYTHONUTF8: '1', PYTHONNOUSERSITE: '1', https_proxy: proxy.url, http_proxy: proxy.url, no_proxy: '' };
    if (process.platform === 'win32' && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
    const { stdout } = await exec(executable, ['--ignore-config', '--no-plugin-dirs', '--no-cache-dir', '--no-update',
      '--no-js-runtimes', '--no-remote-components', '--no-cookies', '--no-cookies-from-browser', '--no-playlist',
      '--playlist-items', '1', '--proxy', proxy.url, '--no-progress', '--socket-timeout', '9', '--extractor-retries', '0', '--retries', '0',
      '--skip-download', '--dump-single-json', '-f', 'best[ext=mp4][protocol=https][vcodec^=avc1]/best[ext=mp4][protocol=https]', '--', link.sourceURL],
    { encoding: 'utf8', timeout: 30_000, maxBuffer: 4 * 1024 ** 2, signal, cwd: directory, env, windowsHide: true });
    const result = JSON.parse(stdout);
    if (result._type === 'playlist' || result._type === 'multi_video' || result.is_live || result.has_drm
      || ['is_live','is_upcoming'].includes(result.live_status)
      || ['private','premium_only','subscriber_only','needs_auth','unlisted'].includes(result.availability)
      || result.ext !== 'mp4' || result.protocol !== 'https' || !httpsURL(result.url)) throw unavailable();
    if (Number(result.filesize) > maxBytes || Number(result.duration) > maxSeconds) throw tooLarge();
    return result;
  } catch (error) {
    if (error.reason) throw error;
    if (signal.aborted || error.killed) throw failure('public_video_timeout', '读取公开视频超时，请稍后重试。', 504);
    throw unavailable();
  } finally { proxy.close(); }
}

async function downloadMP4(raw, provider, file, signal, depth = 0) {
  const url = httpsURL(raw);
  if (!url || depth > 4) throw policyDenied();
  const address = await resolvePublicVideoHost(provider, url.hostname, lookup).catch(error => { throw error.reason ? error : unavailable(); });
  const response = await new Promise((resolve, reject) => {
    const request = https.get(url, { signal, family: 4, autoSelectFamily: false, agent: false,
      lookup: (_name, _options, done) => done(null, address, 4), headers: { Accept: 'video/mp4, application/octet-stream' } }, resolve);
    request.setTimeout(15_000, () => request.destroy(new Error('public_video_download_timeout')));
    request.once('error', () => reject(signal.aborted ? failure('public_video_timeout', '下载公开视频超时，请稍后重试。', 504) : unavailable()));
  });
  if ([301,302,303,307,308].includes(response.statusCode)) {
    response.destroy();
    const redirected = response.headers.location && URL.parse(response.headers.location, url);
    if (!redirected) throw unavailable();
    return downloadMP4(redirected.href, provider, file, signal, depth + 1);
  }
  const type = String(response.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
  const size = Number(response.headers['content-length']);
  if (size > maxBytes) { response.destroy(); throw tooLarge(); }
  if (response.statusCode !== 200 || (type && !['video/mp4','application/octet-stream','binary/octet-stream'].includes(type))) {
    response.destroy(); throw unavailable();
  }
  let bytes = 0;
  try {
    await pipeline(response, new Transform({ transform(data, _encoding, done) {
      bytes += data.length;
      if (bytes > maxBytes) done(tooLarge()); else done(null, data);
    } }), createWriteStream(file, { flags: 'wx', mode: 0o600 }), { signal });
  } catch (error) {
    if (error.reason || error.name === 'AbortError') throw error;
    if (['ENOSPC','EACCES','EPERM'].includes(error.code)) throw failure('public_video_storage_unavailable', '无法保存公开视频，请检查本机存储空间和文件权限。', 507);
    throw unavailable();
  }
  if (bytes <= 0 || Number.isFinite(size) && bytes !== size) throw unavailable();
  return bytes;
}

async function probePublicMP4(file, signal) {
  const ffmpeg = process.env.PRODUCER_FFMPEG_PATH;
  const ffprobe = process.env.PRODUCER_FFPROBE_PATH || (ffmpeg && path.isAbsolute(ffmpeg)
    ? path.join(path.dirname(ffmpeg), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe') : 'ffprobe');
  try {
    const { stdout } = await exec(ffprobe, ['-v', 'error', '-protocol_whitelist', 'file,pipe',
      '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2', '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height',
      '-of', 'json', file], { signal, timeout: 12_000, maxBuffer: 64 * 1024, windowsHide: true });
    const result = JSON.parse(stdout);
    const video = result.streams?.find(stream => stream.codec_type === 'video' && stream.codec_name === 'h264');
    const audio = result.streams?.find(stream => stream.codec_type === 'audio');
    const duration = Number(result.format?.duration);
    if (duration > maxSeconds) throw tooLarge();
    if (!video?.width || !video.height || (audio && audio.codec_name !== 'aac') || !Number.isFinite(duration) || duration <= 0) throw unavailable();
    return { width: video.width, height: video.height, hasAudio: Boolean(audio), duration };
  } catch (error) {
    if (error.reason) throw error;
    if (error.code === 'ENOENT') throw failure('public_video_probe_missing', '本机媒体识别组件无法启动。', 503);
    throw unavailable();
  }
}

export function createPublicVideoImport(store, gateway, runtime = { extractPublicFormat, downloadMP4, probePublicMP4 }) {
  const inflight = new Set();
  return {
    busy: () => inflight.size,
    async import(editId, input = {}, signal) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalidLink();
      const link = normalizePublicVideo(input.url);
      const operationId = safeId(input.operationId);
      const requestKey = crypto.createHash('sha256').update(`public-video\0${link.sourceURL}`).digest('hex');
      const state = await store.state(editId);
      const previous = state.receipts[operationId];
      if (previous) {
        if (previous.requestKey !== requestKey) throw failure('operation_reused', '这次导入的操作身份已用于另一链接。', 409);
        return { ...previous, replayed: true };
      }
      if (!Number.isSafeInteger(input.expectedRevision) || state.revision !== input.expectedRevision) {
        throw failure('revision_conflict', '时间线已有新版，请刷新后再导入。', 409);
      }
      if (inflight.has(editId) || inflight.size >= 2) throw failure('public_video_busy', '正在导入一条链接，请等待完成。', 409);
      inflight.add(editId);
      let directory;
      try {
        const incoming = path.join(store.editDir(editId), 'incoming');
        await fs.mkdir(incoming, { recursive: true });
        directory = await fs.mkdtemp(path.join(incoming, 'public-video-'));
        const deadline = AbortSignal.any([AbortSignal.timeout(90_000), ...(signal ? [signal] : [])]);
        const resolved = await runtime.extractPublicFormat(link, directory, deadline);
        const temporary = path.join(directory, 'video.mp4');
        const size = await runtime.downloadMP4(resolved.url, link.provider, temporary, deadline);
        const info = await runtime.probePublicMP4(temporary, deadline);
        const sha256 = await hashFileStream(temporary);
        const file = `assets/library/${sha256}.mp4`;
        const title = cleanText(resolved.title) || '公开视频';
        let sourceURL = link.sourceURL;
        try {
          const page = normalizePublicVideo(resolved.webpage_url);
          if (page.provider === link.provider) sourceURL = page.sourceURL;
        } catch { /* Keep the original validated public address. */ }
        const owned = await gateway.open(editId);
        deadline.throwIfAborted();
        return await store.transaction(editId, { operationId, requestKey, expectedRevision: input.expectedRevision }, async dir => {
          deadline.throwIfAborted();
          const { document } = parseHTML(await fs.readFile(sourcePath(dir, 'index.html'), 'utf8'));
          const head = document.querySelector('head');
          if (!head || !document.querySelector('[data-composition-id]')) throw failure('composition_missing', '没有找到当前时间线。', 409);
          const history = await owned.history.beginWindow({ kind: 'person', name: 'You' }, '导入公开视频');
          try {
            const target = sourcePath(dir, file);
            await fs.mkdir(path.dirname(target), { recursive: true });
            try {
              if (await hashFileStream(target) !== sha256) throw failure('media_copy_changed', '工程中的同名素材已变化。', 409);
            } catch (error) {
              if (error.code !== 'ENOENT') throw error;
              await fs.rename(temporary, target);
              await rememberCopiedFileHash(target, sha256, size);
            }
            let meta = head.querySelector(`meta[name="beeftv-asset-name"][content="${file}"]`);
            if (!meta) {
              meta = document.createElement('meta');
              meta.setAttribute('name', 'beeftv-asset-name'); meta.setAttribute('content', file);
              meta.setAttribute('data-label', `${title.replace(/\.mp4$/i, '')}.mp4`);
              head.appendChild(meta);
            }
            if (!meta.hasAttribute('data-beeftv-source-url')) {
              meta.setAttribute('data-beeftv-source-url', sourceURL);
              meta.setAttribute('data-beeftv-source-provider', link.provider);
            }
            await atomicProjectSource(store, editId, 'index.html', ensureHfIds(document.toString()));
            return { file, title, sourceURL, provider: link.provider, size, sha256, kind: 'video', ...info };
          } finally { await history.close(); }
        });
      } catch (error) {
        if (error.name === 'AbortError' || error.name === 'TimeoutError') throw failure('public_video_timeout', '导入公开视频已停止或超时。', 504);
        throw error;
      } finally {
        inflight.delete(editId);
        if (directory) await fs.rm(directory, { recursive: true, force: true });
      }
    },
  };
}
