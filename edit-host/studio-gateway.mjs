import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { openStudio } from './hyperframes.mjs';
import { failure, atomicJson, sourcePath } from './project-store.mjs';
import { RENOISE_MOTION_RUNTIME_CODE } from './renoise-motion.mjs';
import { prepareRenderSnapshot } from './render-snapshots.mjs';
import { createRenderWorkers } from './render-workers.mjs';
import { nativeExportFile } from './saved-exports.mjs';
import { createReadStream } from 'node:fs';
import { localizeStudioBundle } from './studio-localization.mjs';
import { productStudioBundle } from './studio-product.mjs';
import { loadPrecompiledStudioBundle } from './studio-precompile.mjs';
import { addProductText, applyClipVisualStyle, deleteProductAsset, smartPolishTalkingHead, searchStockMediaCatalog, importStockMediaAsset, readBuiltInPreview } from './studio-product-source.mjs';
import { applyPlayableTemplate } from './playable-templates.mjs';
import { parseHTML } from 'linkedom';
import { atomicProjectSource } from './project-store.mjs';
import { ensureHfIds } from './hyperframes.mjs';
import { studioParentOrigin } from './studio-parent-origin.mjs';
import { nativeSessionPrefix, readNativeSessionPath, nativeHTMLResources, nativeCSSResources, nativeSessionBootstrap } from './studio-native-session.mjs';
import { warmStudioPreviewRuntime } from './studio-preview-warmup.mjs';
import { applyShotcraftFromStudio, readShotcraftPreview, shotcraftCatalog } from './shotcraft-library.mjs';
import { createProjectPosters, createVideoThumbnails } from './project-poster.mjs';
import { createMediaProxy } from './media-proxy.mjs';
import { createYue2Music } from './yue2-music.mjs';
import { applyTranscriptCut } from './fine-cut.mjs';
import { createMediaPoolFolders } from './media-pool-folders.mjs';
import { readCompositionContents, updateCompositionText } from './studio-composition-contents.mjs';
import { readUsedTimelineMedia } from './studio-used-media.mjs';
import { detectJianyingDraftsRoot, exportJianyingDraft } from './jianying-export.mjs';
import { listStyleDna, extractStyleDnaFromProjectVideo, deleteStyleDna, readStyleDnaThumb } from './style-dna.mjs';

const scriptLiteral = value => JSON.stringify(value).replaceAll('<', '\\u003c');
const clientScript = await fs.readFile(new URL('./studio-client.js', import.meta.url), 'utf8');
const productScript = await fs.readFile(new URL('./studio-product-client.js', import.meta.url), 'utf8');
const productStyle = await fs.readFile(new URL('./studio-product.css', import.meta.url), 'utf8');
const productIcons = JSON.parse(await fs.readFile(new URL('./studio-product-icons.json', import.meta.url),'utf8')).icons;
const uiFonts = new Map(await Promise.all(['sans','mono'].map(async name => [`/__beeftv/ui-${name}.woff2`,await fs.readFile(new URL(`./studio-ui-${name}.woff2`,import.meta.url))])));
const transformedBundleCache = new Map();
const precompiled = await loadPrecompiledStudioBundle();
if (precompiled) {
  transformedBundleCache.set(precompiled.pathname, precompiled.script);
} else try {
  // Source checkouts and older app bundles may not have the release artifact.
  const studioAssetsDir = new URL('./node_modules/hyperframes/dist/studio/assets/', import.meta.url);
  for (const name of await fs.readdir(studioAssetsDir)) {
    if (!/^index-[\w-]+\.js$/.test(name)) continue;
    const raw = await fs.readFile(new URL(name, studioAssetsDir), 'utf8');
    if (raw.includes('onAddAssetToTimeline')) {
      transformedBundleCache.set(`/assets/${name}`, productStudioBundle(localizeStudioBundle(raw)));
    }
  }
} catch { /* Fallback to lazy transformation on request if layout differs. */ }
const constantEqual = (a, b) => typeof a === 'string' && typeof b === 'string'
  && Buffer.byteLength(a) === Buffer.byteLength(b) && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

const PREVIEW_ASSET_MIME = Object.freeze({
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
});

export function deferPreviewMediaTags(html) {
  let out = html.replace(/<(video|audio)\b([^>]*)>/gi, (full, tag, attrs) => {
    if (/\bpreload\s*=/i.test(attrs)) return full;
    const startMatch = /\bdata-start\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    const startVal = startMatch ? Number(startMatch[1] ?? startMatch[2] ?? startMatch[3]) : NaN;
    if (Number.isFinite(startVal) && startVal > 0.05) {
      return `<${tag} preload="none"${attrs}>`;
    }
    return full;
  });
  if (out.includes('data-heliu-renoise-motion')) {
    out = out.replace(
      /<script\b[^>]*\bdata-heliu-renoise-motion\b[^>]*>[\s\S]*?<\/script>/gi,
      `<script data-heliu-renoise-motion="">${RENOISE_MOTION_RUNTIME_CODE}</script>`,
    );
  }
  return out;
}

async function sendStaticPreviewAsset(req, res, workDir, relativePath, { overrideFile } = {}) {
  const filePath = sourcePath(workDir, relativePath);
  const resolvedRoot = await fs.realpath(workDir).catch(() => null);
  const resolvedFile = await fs.realpath(filePath).catch(() => null);
  if (!resolvedRoot || !resolvedFile || !(resolvedFile === resolvedRoot || resolvedFile.startsWith(resolvedRoot + path.sep))) {
    return false;
  }
  const origStat = await fs.stat(resolvedFile).catch(() => null);
  if (!origStat?.isFile()) return false;
  let serveFile = resolvedFile;
  let stat = origStat;
  if (overrideFile) {
    const alt = await overrideFile(resolvedFile, origStat).catch(() => null);
    if (alt) {
      const altStat = await fs.stat(alt).catch(() => null);
      if (altStat?.isFile() && altStat.size > 0) {
        serveFile = alt;
        stat = altStat;
      }
    }
  }
  const ext = path.extname(serveFile).toLowerCase();
  const mime = PREVIEW_ASSET_MIME[ext];
  if (!mime) return false;
  const etag = `"${stat.size}-${Math.trunc(stat.mtimeMs)}"`;
  if (!req.headers.range && req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ETag: etag, 'Cache-Control': 'private, max-age=3600' });
    res.end();
    return true;
  }
  const size = stat.size;
  let start = 0, end = size > 0 ? size - 1 : 0;
  const range = req.headers.range;
  const rangeMatch = /^bytes=(\d*)-(\d*)$/.exec(range || '');
  if (range) {
    if (rangeMatch && (rangeMatch[1] || rangeMatch[2])) {
      if (rangeMatch[1]) {
        start = Number(rangeMatch[1]);
        if (rangeMatch[2]) end = Math.min(end, Number(rangeMatch[2]));
      } else start = Math.max(0, size - Number(rangeMatch[2]));
    }
    if (!rangeMatch || !(rangeMatch[1] || rangeMatch[2]) || size === 0 || start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      res.end();
      return true;
    }
  }
  const headers = {
    'Content-Type': mime,
    'Content-Length': size === 0 ? 0 : end - start + 1,
    'Accept-Ranges': 'bytes',
    ETag: etag,
    'Cache-Control': serveFile !== resolvedFile ? 'private, max-age=3600' : 'private, no-cache',
  };
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  res.writeHead(range ? 206 : 200, headers);
  if (req.method === 'HEAD' || size === 0) { res.end(); return true; }
  const stream = createReadStream(serveFile, { start, end, highWaterMark: 256 * 1024 });
  res.once('close', () => stream.destroy());
  stream.on('error', () => res.destroy());
  stream.pipe(res);
  return true;
}

async function sendBuiltInPreview(req, res, preview) {
  const size = preview.bytes?.length ?? (await fs.stat(preview.file)).size;
  let start = 0, end = size - 1;
  const range = req.headers.range;
  const rangeMatch = /^bytes=(\d*)-(\d*)$/.exec(range || '');
  if (range) {
    if (rangeMatch && (rangeMatch[1] || rangeMatch[2])) {
      if (rangeMatch[1]) {
        start = Number(rangeMatch[1]);
        if (rangeMatch[2]) end = Math.min(end, Number(rangeMatch[2]));
      } else start = Math.max(0, size - Number(rangeMatch[2]));
    }
    if (!rangeMatch || !(rangeMatch[1] || rangeMatch[2]) || start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      res.end();
      return;
    }
  }
  const headers = { 'Content-Type': preview.mime, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600' };
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  res.writeHead(range ? 206 : 200, headers);
  if (req.method === 'HEAD') { res.end(); return; }
  if (preview.bytes) { res.end(preview.bytes.subarray(start, end + 1)); return; }
  const stream = createReadStream(preview.file, { start, end });
  res.once('close', () => stream.destroy());
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

export async function readBody(req, limit = 32 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const bytes of req) {
    size += bytes.length;
    if (size > limit) throw failure('body_too_large', 'Request body exceeds limit', 413);
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

export function sendError(res, error) {
  const status = error.status || 500;
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ code: status, reason: error.reason || 'edit_failed', error: error.message, msg: error.message }));
}

export function createStudioGateway(store) {
  const studios = new Map();
  const opening = new Map();
  const mediaProxy = createMediaProxy(store);
  const projectPoster = createProjectPosters(store);
  const videoThumb = createVideoThumbnails(store, {
    resolveProxy: (id, rel, absFile, st) => mediaProxy.resolveOrQueue(id, rel, absFile, st),
  });
  const music = createYue2Music(store);
  const mediaPoolFolders = createMediaPoolFolders(store);

  async function open(editId) {
    if (studios.has(editId)) return studios.get(editId);
    if (opening.has(editId)) return opening.get(editId);
    const promise = (async () => {
      const state = await store.state(editId);
      await store.recover(editId);
      const studio = openStudio(store.workDir(editId), editId, path.join(store.root, 'history'));
      let activeExport = null;
      const renderWorkers = createRenderWorkers();
      studio.adapter.startRender = options => {
        if (!activeExport) throw failure('export_snapshot_required', 'Render must start through the product snapshot gateway', 409);
        activeExport.nativeFileName = path.basename(options.outputPath);
        return renderWorkers.start(activeExport, options);
      };
      const history = await studio.adapter.history({ id: editId, dir: store.workDir(editId) });
      if (!history) { await studio.shutdown(); throw failure('history_unavailable', 'Studio history could not be opened', 503); }
      const tickets = new Map();
      const sessions = new Map();
      const waveformInFlight = new Map();
      const waveformCache = new Map();
      const cookieName = `beeftv_edit_${crypto.randomBytes(12).toString('hex')}`;
      let origin = '';
      const server = http.createServer(async (req, res) => {
        try {
          if (req.headers.host !== new URL(origin).host) throw failure('host_rejected', 'Invalid local host', 403);
          const url = new URL(req.url, origin);
          const native = readNativeSessionPath(url.pathname);
          if (native) url.pathname = native.pathname;
          if (url.pathname === '/__session' && req.method === 'POST') {
            const body = new URLSearchParams((await readBody(req, 8192)).toString());
            const ticket = tickets.get(body.get('ticket'));
            tickets.delete(body.get('ticket'));
            const originMatches = req.headers.origin === ticket?.parentOrigin
              || (ticket?.parentOrigin === 'wails://wails' && (!req.headers.origin || req.headers.origin === 'null' || req.headers.origin === 'wails://' || req.headers.origin === 'wails://wails' || req.headers.origin === 'wails://wails.localhost'));
            if (!ticket || ticket.expires < Date.now() || !originMatches) {
              throw failure('ticket_rejected', 'Editor launch ticket expired or has a different origin', 403);
            }
            const session = crypto.randomBytes(32).toString('hex');
            sessions.set(session, { parentOrigin: ticket.parentOrigin, theme: ticket.theme, expires: Date.now() + 12 * 60 * 60 * 1000 });
            if (ticket.parentOrigin === 'wails://wails') {
              res.writeHead(303, { Location: `${nativeSessionPrefix(session)}/#project/${editId}`, 'Cache-Control': 'no-store' });
              res.end();
              return;
            }
            // Native desktop pages are cross-site with the loopback editor. Partition the
            // session by their top-level site; writes still require the editor Origin and CAS.
            const crossSite = new URL(ticket.parentOrigin).hostname !== new URL(origin).hostname;
            const cookiePolicy = crossSite ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Strict';
            res.writeHead(303, { Location: `/#project/${editId}`, 'Set-Cookie': `${cookieName}=${session}; HttpOnly; ${cookiePolicy}; Path=/; Max-Age=43200`, 'Cache-Control': 'no-store' });
            res.end();
            return;
          }
          const cookies = String(req.headers.cookie || '').split(';').map(part => part.trim().split('='));
          const rawSession = native ? native.token : cookies.find(([key]) => key === cookieName)?.[1];
          const session = [...sessions.entries()].find(([key]) => constantEqual(key, rawSession))?.[1];
          if (!session || session.expires < Date.now()) throw failure('editor_session_required', 'Open this editor through Seal', 403);
          const allowedOrigin = !req.headers.origin || req.headers.origin === origin
            || (native && (req.headers.origin === 'null' || req.headers.origin.startsWith('wails:')));
          if (!allowedOrigin) throw failure('origin_rejected', 'Cross-origin editor request rejected', 403);
          if (url.pathname === '/api/beeftv/media-pool-folders') {
            let result;
            if (req.method === 'GET') result = await mediaPoolFolders.read(editId);
            else if (req.method === 'POST') {
              const body = await readBody(req, 8 * 1024);
              let input;
              try { input = JSON.parse(body); }
              catch { throw failure('media_folder_action_invalid', '无法读取文件夹操作。'); }
              result = await mediaPoolFolders.update(editId, input);
            } else throw failure('media_folder_action_invalid', '请选择有效的文件夹操作。', 405);
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify(result));
            return;
          }
          const yue2Route = /^\/api\/beeftv\/yue2\/(status|jobs)(?:\/(ym_[a-f0-9]{32})(\/cancel)?)?$/.exec(url.pathname);
          if (yue2Route) {
            const [, action, jobId, cancel] = yue2Route;
            let result, status = 200;
            if (req.method === 'GET' && action === 'status' && !jobId) result = await music.status(editId);
            else if (req.method === 'GET' && action === 'jobs' && jobId && !cancel) result = { job: await music.find(editId, jobId) };
            else if (req.method === 'POST' && action === 'jobs' && jobId && cancel) result = await music.cancel(editId, jobId);
            else if (req.method === 'POST' && action === 'jobs' && !jobId) {
              const body = await readBody(req, 12 * 1024);
              let input;
              try { input = JSON.parse(body); } catch { throw failure('yue2_input_invalid', '无法读取配乐要求。'); }
              result = await music.start(editId, input);
              status = 202;
            } else throw failure('yue2_route_missing', '找不到此配乐操作。', 404);
            res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
              'X-Beeftv-Edit-Revision': String((await store.state(editId)).revision) });
            res.end(JSON.stringify(result));
            return;
          }
          if (req.method === 'GET' && uiFonts.has(url.pathname)) {
            res.writeHead(200, { 'Content-Type':'font/woff2','Cache-Control':'private, max-age=86400' });
            res.end(uiFonts.get(url.pathname)); return;
          }
          if (req.method === 'GET' && url.pathname === '/api/beeftv/project-poster') {
            const { etag, image, unchanged } = await projectPoster(editId, url.searchParams.get('path'), req.headers['if-none-match']);
            res.writeHead(unchanged ? 304 : 200, { ETag: etag, 'Cache-Control': 'private, no-cache',
              'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', ...(image ? { 'Content-Length': image.length } : {}) });
            res.end(image);
            return;
          }
          if (req.method === 'GET' && url.pathname === '/api/beeftv/video-thumb') {
            const { etag, image, width, height, unchanged } = await videoThumb(
              editId,
              url.searchParams.get('path'),
              url.searchParams.get('t'),
              req.headers['if-none-match'],
            );
            res.writeHead(unchanged ? 304 : 200, {
              ETag: etag,
              'Cache-Control': 'private, max-age=86400',
              'Content-Type': 'image/jpeg',
              'X-Content-Type-Options': 'nosniff',
              ...(width ? { 'X-Thumb-Width': String(width) } : {}),
              ...(height ? { 'X-Thumb-Height': String(height) } : {}),
              ...(image ? { 'Content-Length': image.length } : {}),
            });
            res.end(image);
            return;
          }
          const previewRoute = /^\/api\/beeftv\/(stock-preview|stock-poster|preset-audio)\/([a-z0-9-]{1,60})$/.exec(url.pathname);
          if (previewRoute && ['GET', 'HEAD'].includes(req.method)) {
            await sendBuiltInPreview(req, res, await readBuiltInPreview(previewRoute[1], previewRoute[2]));
            return;
          }
          const shotcraftPreview = /^\/api\/beeftv\/shotcraft-preview\/([a-z0-9-]{1,64})$/.exec(url.pathname);
          if (shotcraftPreview && ['GET', 'HEAD'].includes(req.method)) {
            await sendBuiltInPreview(req, res, await readShotcraftPreview(shotcraftPreview[1]));
            return;
          }
          if (req.method === 'GET' && url.pathname === '/api/beeftv/shotcraft') {
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=300' });
            res.end(JSON.stringify(shotcraftCatalog()));
            return;
          }
          if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname.startsWith('/__beeftv/mengyang-assets/')) {
            const relAsset = decodeURIComponent(url.pathname.slice('/__beeftv/mengyang-assets/'.length));
            if (/^(?:[a-zA-Z0-9_-]+\/){1,3}[a-zA-Z0-9._-]+$/.test(relAsset) && !relAsset.includes('..')) {
              const assetUrl = new URL(`./media/mengyang-assets/${relAsset}`, import.meta.url);
              const bytes = await fs.readFile(assetUrl).catch(() => null);
              if (bytes) {
                const ext = path.extname(relAsset).toLowerCase();
                const mime = ext === '.ogg' ? 'audio/ogg' : ext === '.mp3' ? 'audio/mpeg' : ext === '.png' ? 'image/png' : (ext === '.jpg' || ext === '.jpeg') ? 'image/jpeg' : ext === '.json' ? 'application/json' : 'text/plain; charset=utf-8';
                res.writeHead(200, { 'Content-Type': mime, 'Content-Length': bytes.length, 'Cache-Control': 'private, max-age=86400' });
                if (req.method === 'HEAD') { res.end(); return; }
                res.end(bytes); return;
              }
            }
          }
          const renderPrefix = `/api/projects/${editId}/renders/file/`;
          if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname.startsWith(renderPrefix)) {
            const output = await nativeExportFile(store, editId, decodeURIComponent(url.pathname.slice(renderPrefix.length)));
            res.writeHead(200, { 'Content-Type': output.mimeType, 'Content-Length': output.size, 'Cache-Control': 'no-store' });
            if (req.method === 'HEAD') { res.end(); return; }
            const stream = createReadStream(output.file); res.once('close', () => stream.destroy()); stream.on('error', () => res.destroy()); stream.pipe(res); return;
          }
          if (url.pathname === '/api/telemetry-identity') {
            res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"enabled":false}'); return;
          }
          const bytes = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBody(req);
          const request = new Request(url, { method: req.method, headers: req.headers, body: bytes, ...(bytes ? { duplex: 'half' } : {}) });
          let response;
          const readOnlyPost = (req.method === 'PUT' && url.pathname === `/api/projects/${editId}/selection`)
            || (req.method === 'POST' && url.pathname.startsWith(`/api/projects/${editId}/file-mutations/probe-elements/`))
            || (req.method === 'POST' && ['/api/beeftv/export-jianying', '/api/beeftv/style-dna/extract', '/api/beeftv/style-dna/delete'].includes(url.pathname));
          const writing = !['GET', 'HEAD'].includes(req.method) && url.pathname.startsWith('/api/') && !readOnlyPost;
          if (writing) {
            const requestKey = crypto.createHash('sha256').update(req.method + url.pathname).update(bytes || '').digest('hex');
            const receipt = await store.transaction(editId, {
              operationId: String(req.headers['x-beeftv-operation'] || ''),
              expectedRevision: Number(req.headers['x-beeftv-edit-revision']), requestKey,
            }, async (_dir, checkpoint) => {
              const rendering = req.method === 'POST' && url.pathname === `/api/projects/${editId}/render`;
              const frozen = rendering ? await prepareRenderSnapshot(store, editId, checkpoint, JSON.parse(bytes.toString() || '{}')) : null;
              activeExport = frozen;
              try {
                if (req.method === 'POST' && url.pathname === '/api/beeftv/add-text') {
                  response = Response.json(await addProductText(store, { history }, editId, JSON.parse(bytes.toString() || '{}')));
                } else if (req.method === 'POST' && url.pathname === '/api/beeftv/clip-style') {
                  response = Response.json(await applyClipVisualStyle(store, { history }, editId, JSON.parse(bytes.toString() || '{}')));
                } else if (req.method === 'POST' && url.pathname === '/api/beeftv/composition-contents') {
                  response = Response.json(await updateCompositionText(store, history, editId, JSON.parse(bytes.toString() || '{}')));
                } else if (req.method === 'POST' && url.pathname === '/api/beeftv/shotcraft') {
                  response = Response.json(await applyShotcraftFromStudio(store, { history }, editId, JSON.parse(bytes.toString() || '{}')));
                } else if (req.method === 'POST' && url.pathname === '/api/beeftv/apply-template') {
                  response = Response.json(await applyPlayableTemplate(store, { history }, editId, JSON.parse(bytes.toString() || '{}')));
                } else if (req.method === 'POST' && url.pathname === '/api/beeftv/delete-asset') {
                  response = Response.json(await deleteProductAsset(store, { history }, editId, JSON.parse(bytes.toString() || '{}')));
                } else if (req.method === 'POST' && url.pathname === '/api/beeftv/smart-talking-head') {
                  response = Response.json(await smartPolishTalkingHead(store, { history }, editId, JSON.parse(bytes.toString() || '{}')));
                } else if (req.method === 'POST' && url.pathname === '/api/beeftv/cut-transcript-words') {
                  response = Response.json(await applyTranscriptCut(store, { history }, editId, JSON.parse(bytes.toString() || '{}')));
                } else if (req.method === 'POST' && url.pathname === '/api/beeftv/import-stock-media') {
                  response = Response.json(await importStockMediaAsset(store, { history }, editId, JSON.parse(bytes.toString() || '{}')));
                } else if (req.method === 'POST' && url.pathname === '/api/beeftv/duplicate-clip') {
                  const { clipId, start } = JSON.parse(bytes.toString() || '{}');
                  if (typeof clipId !== 'string' || !clipId.trim()) throw failure('invalid_clip_id', '未指定要复用的片段', 400);
                  const indexPath = path.join(store.workDir(editId), 'index.html');
                  const source = await fs.readFile(indexPath, 'utf8');
                  const parsed = parseHTML(source);
                  const original = parsed.document.getElementById(clipId.trim());
                  if (!original) throw failure('clip_not_found', '时间线上找不到该动效或字卡，请刷新后再试', 404);
                  const cloned = original.cloneNode(true);
                  const newId = `dup_${crypto.randomBytes(6).toString('hex')}`;
                  cloned.setAttribute('id', newId);
                  const nextStart = Math.max(0, Number.isFinite(Number(start)) ? Number(start) : 0);
                  cloned.setAttribute('data-start', nextStart.toFixed(3));
                  cloned.removeAttribute('data-hf-id');
                  const parentNode = original.parentElement || parsed.document.querySelector('[data-composition-id]');
                  if (!parentNode) throw failure('composition_missing', '工程结构无效', 409);
                  const historyWindow = await history.beginWindow({ kind: 'person', name: 'You' }, '复用动效卡片');
                  try {
                    parentNode.appendChild(cloned);
                    const updated = ensureHfIds(parsed.document.toString());
                    await atomicProjectSource(store, editId, 'index.html', updated);
                  } finally { await historyWindow.close(); }
                  response = Response.json({ ok: true, id: newId, start: nextStart });
                } else if (req.method === 'POST' && url.pathname === '/api/beeftv/style-dna/apply-caption') {
                  const payload = JSON.parse(bytes.toString() || '{}');
                  const text = String(payload.text || '风格字卡示例').trim().slice(0, 200) || '风格字卡示例';
                  const start = Math.max(0, Number(payload.start) || 0);
                  const duration = Math.max(0.5, Math.min(30, Number(payload.duration) || 3.5));
                  const st = payload.captionStyle || {};
                  const color = /^#[0-9a-f]{3,8}$/i.test(st.color || '') ? st.color : '#FCFCF6';
                  const accent = /^#[0-9a-f]{3,8}$/i.test(st.accentColor || '') ? st.accentColor : '#F5C842';
                  const fontSize = Math.max(20, Math.min(96, Number(st.fontSize) || 46));
                  const bg = typeof st.background === 'string' && !/[;<>"]/.test(st.background) ? st.background : 'rgba(14,16,22,0.74)';
                  const shadow = typeof st.shadow === 'string' && !/[;<>"]/.test(st.shadow) ? st.shadow : '0 3px 12px rgba(0,0,0,0.85)';
                  const font = typeof st.fontFamily === 'string' && !/[;<>]/.test(st.fontFamily) ? st.fontFamily.replace(/"/g, "'") : "'PingFang SC', sans-serif";
                  const indexPath = path.join(store.workDir(editId), 'index.html');
                  const source = await fs.readFile(indexPath, 'utf8');
                  const parsed = parseHTML(source);
                  const rootEl = parsed.document.querySelector('[data-composition-id="main"]') || parsed.document.querySelector('[data-composition-id]');
                  if (!rootEl) throw failure('composition_missing', '工程结构无效', 409);
                  const newId = `text_${crypto.randomBytes(8).toString('hex')}`;
                  const el = parsed.document.createElement('div');
                  el.setAttribute('id', newId);
                  el.setAttribute('class', 'clip');
                  el.setAttribute('data-beeftv-template-text', 'true');
                  el.setAttribute('data-track-kind', 'graphics');
                  el.setAttribute('data-start', start.toFixed(3));
                  el.setAttribute('data-duration', duration.toFixed(3));
                  el.setAttribute('data-label', String(payload.styleName || text).slice(0, 80));
                  el.setAttribute('data-mengyang-visual-fade-in', '0.3');
                  el.setAttribute('data-mengyang-visual-fade-out', '0.3');
                  el.setAttribute('style', `position:absolute;left:72px;bottom:136px;padding:12px 20px;border-left:5px solid ${accent};background:${bg};border-radius:0 10px 10px 0;color:${color};font-family:${font};font-size:${fontSize}px;font-weight:750;text-shadow:${shadow};`);
                  el.textContent = text;
                  const historyWindow = await history.beginWindow({ kind: 'person', name: 'You' }, '套用风格 DNA 字卡');
                  try {
                    rootEl.appendChild(el);
                    const updated = ensureHfIds(parsed.document.toString());
                    await atomicProjectSource(store, editId, 'index.html', updated);
                  } finally { await historyWindow.close(); }
                  response = Response.json({ ok: true, id: newId, start });
                } else if (req.method === 'POST' && url.pathname === '/api/beeftv/composition-size') {
                  const { width, height } = JSON.parse(bytes.toString() || '{}');
                  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1
                    || width > 8192 || height > 8192 || width * height > 16_777_216) {
                    throw failure('invalid_composition_size', '画面宽高须为有效整数，且总像素不能超过 1677 万', 400);
                  }
                  const entry = path.join(store.workDir(editId), 'index.html');
                  const { document } = parseHTML(await fs.readFile(entry, 'utf8'));
                  const root = document.querySelector('[data-composition-id="main"]')
                    || document.querySelector('[data-composition-id]');
                  if (!root) throw failure('composition_missing', '工程中没有找到主画面', 409);
                  if (root.getAttribute('data-width') !== String(width) || root.getAttribute('data-height') !== String(height)) {
                    const historyWindow = await history.beginWindow({ kind: 'person', name: 'You' }, '修改画面比例');
                    try {
                      root.setAttribute('data-width', String(width));
                      root.setAttribute('data-height', String(height));
                      await atomicProjectSource(store, editId, 'index.html', ensureHfIds(document.toString()));
                    } finally { await historyWindow.close(); }
                  }
                  response = Response.json({ width, height });
                } else {
                  response = await studio.app.fetch(request);
                }
              }
              finally { activeExport = null; }
              if (!response.ok) {
                const text = await response.text();
                throw failure('studio_mutation_rejected', text.slice(0, 2000), response.status);
              }
              let body = await response.text();
              if (frozen) {
                const result = JSON.parse(body);
                await atomicJson(path.join(frozen.directory, 'job.json'), { jobId: result.jobId, fileName: frozen.nativeFileName, exportId: frozen.manifest.exportId,
                  inputRevision: frozen.manifest.revision, inputHash: frozen.manifest.inputHash });
                body = JSON.stringify({ ...result, exportId: frozen.manifest.exportId, inputRevision: frozen.manifest.revision });
              }
              return { status: response.status, body, headers: Object.fromEntries(response.headers) };
            });
            response = new Response(receipt.result.body, { status: receipt.result.status, headers: receipt.result.headers });
          } else {
            if (req.method === 'GET' && url.pathname === '/api/beeftv/used-media') {
              const content = await store.locked(editId, () => readUsedTimelineMedia(store, editId));
              res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
              res.end(JSON.stringify(content)); return;
            }
            if (req.method === 'GET' && url.pathname === '/api/beeftv/jianying-status') {
              const draftsRoot = await detectJianyingDraftsRoot();
              res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
              res.end(JSON.stringify({ detected: Boolean(draftsRoot), draftsRoot })); return;
            }
            if (req.method === 'POST' && url.pathname === '/api/beeftv/export-jianying') {
              const result = await store.locked(editId, () => exportJianyingDraft(store, editId, JSON.parse(bytes?.toString() || '{}')));
              res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
              res.end(JSON.stringify(result)); return;
            }
            if (req.method === 'GET' && url.pathname === '/api/beeftv/style-dna') {
              const items = await listStyleDna();
              res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
              res.end(JSON.stringify({ items })); return;
            }
            if (req.method === 'GET' && url.pathname.startsWith('/api/beeftv/style-dna-thumb/')) {
              const id = decodeURIComponent(url.pathname.slice('/api/beeftv/style-dna-thumb/'.length));
              const img = await readStyleDnaThumb(id);
              if (!img) { res.writeHead(404); res.end(); return; }
              res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=3600' });
              res.end(img); return;
            }
            if (req.method === 'POST' && url.pathname === '/api/beeftv/style-dna/extract') {
              const item = await store.locked(editId, () => extractStyleDnaFromProjectVideo(store, editId, JSON.parse(bytes?.toString() || '{}')));
              res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
              res.end(JSON.stringify({ item })); return;
            }
            if (req.method === 'POST' && url.pathname === '/api/beeftv/style-dna/delete') {
              const { id } = JSON.parse(bytes?.toString() || '{}');
              const result = await deleteStyleDna(id);
              res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
              res.end(JSON.stringify(result)); return;
            }
            if (req.method === 'GET' && url.pathname === '/api/beeftv/composition-contents') {
              const contents = await store.locked(editId, () => readCompositionContents(store, editId, url.searchParams.get('clipId')));
              res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
              res.end(JSON.stringify(contents)); return;
            }
            // Skip spawning headless Chromium for static fallback thumbnails; the live HyperFrames player renders directly.
            if (['GET', 'HEAD'].includes(req.method) && url.pathname.startsWith(`/api/projects/${editId}/thumbnail/`)) {
              res.writeHead(204, { 'Cache-Control': 'no-store' }); res.end(); return;
            }
            if (req.method === 'GET' && url.pathname === '/api/beeftv/stock-media') {
              const stockPayload = await searchStockMediaCatalog({
                q: url.searchParams.get('q') || '',
                kind: url.searchParams.get('kind') || 'all',
              });
              res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
              res.end(JSON.stringify(stockPayload));
              return;
            }
            // Fast-path static media/asset streaming directly from disk with Range support + automatic local editing proxy for large 4K videos.
            const previewAssetPrefix = `/api/projects/${editId}/preview/assets/`;
            if (['GET', 'HEAD'].includes(req.method) && url.pathname.startsWith(previewAssetPrefix) && !url.searchParams.has('hf-proxy')) {
              const relAsset = decodeURIComponent(`assets/${url.pathname.slice(previewAssetPrefix.length)}`);
              const useProxy = !url.searchParams.has('capture') && !url.searchParams.has('original');
              if (!relAsset.includes('..') && await sendStaticPreviewAsset(req, res, store.workDir(editId), relAsset, {
                overrideFile: useProxy ? (absFile, stat) => mediaProxy.resolveOrQueue(editId, relAsset, absFile, stat) : null,
              })) {
                return;
              }
            }
            // Coalesce duplicate waveform/peaks decode requests across multi-cut timelines sharing one media file.
            const isWaveformLike = req.method === 'GET' && (
              url.pathname.startsWith(`/api/projects/${editId}/waveform/`)
              || url.pathname.startsWith(`/api/projects/${editId}/peaks/`)
            );
            if (isWaveformLike) {
              const cacheKey = url.pathname;
              const now = Date.now();
              const cached = waveformCache.get(cacheKey);
              if (cached && cached.expires > now) {
                res.writeHead(cached.status, cached.headers);
                res.end(cached.body);
                return;
              }
              let pending = waveformInFlight.get(cacheKey);
              if (!pending) {
                pending = (async () => {
                  const inner = await studio.app.fetch(request);
                  const body = Buffer.from(await inner.arrayBuffer());
                  const hdrs = Object.fromEntries(inner.headers);
                  delete hdrs['content-length'];
                  hdrs['content-length'] = String(body.length);
                  hdrs['Cache-Control'] = 'private, max-age=60';
                  const entry = { status: inner.status, headers: hdrs, body, expires: Date.now() + 60_000 };
                  if (inner.ok) {
                    waveformCache.set(cacheKey, entry);
                    while (waveformCache.size > 64) waveformCache.delete(waveformCache.keys().next().value);
                  }
                  return entry;
                })().finally(() => waveformInFlight.delete(cacheKey));
                waveformInFlight.set(cacheKey, pending);
              }
              const resolved = await pending;
              res.writeHead(resolved.status, resolved.headers);
              res.end(resolved.body);
              return;
            }
            // Source reads stay exclusive. Immutable assets, media & read-only queries bypass writer-lock contention.
            const immutableRead = ['GET', 'HEAD'].includes(req.method) && (
              url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')
              || url.pathname === '/favicon.svg' || url.pathname === '/api/runtime.js'
              || url.pathname.startsWith(`/api/projects/${editId}/preview/assets/`)
            );
            const nonBlockingRead = ['GET', 'HEAD'].includes(req.method) && (
              immutableRead || url.pathname === '/api/projects' || url.pathname.startsWith('/api/environment/')
              || url.pathname.startsWith(`/api/projects/${editId}/waveform/`)
              || url.pathname.startsWith(`/api/projects/${editId}/peaks/`)
              || url.pathname.startsWith(`/api/projects/${editId}/renders`)
            );
            const sourceRead = url.pathname.startsWith(`/api/projects/${editId}/files/`) || url.pathname === `/api/projects/${editId}/preview`;
            if (url.pathname === '/api/events' || nonBlockingRead || readOnlyPost) response = await studio.app.fetch(request);
            else if (sourceRead) response = await store.locked(editId, () => studio.app.fetch(request));
            else { await store.locked(editId, () => undefined); response = await studio.app.fetch(request); }
          }
          const cacheableAsset = ['GET', 'HEAD'].includes(req.method) && response.status < 400 && (
            url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')
            || url.pathname === '/favicon.svg' || url.pathname === '/api/runtime.js'
            || url.pathname.startsWith(`/api/projects/${editId}/preview/assets/`)
          );
          const headers = Object.fromEntries(response.headers);
          if (!cacheableAsset) {
            headers['X-Beeftv-Edit-Revision'] = String((await store.state(editId)).revision);
            headers['Cache-Control'] = 'no-store';
          } else {
            headers['Cache-Control'] = 'private, max-age=3600';
          }
          if (native && headers['content-type']?.includes('text/css')) {
            const css = nativeCSSResources(await response.text(), native.prefix);
            delete headers['content-length']; delete headers.etag;
            res.writeHead(response.status, headers); res.end(css); return;
          }
          if (req.method === 'GET' && url.pathname === '/api/runtime.js' && response.ok
            && headers['content-type']?.includes('javascript')) {
            const runtime = warmStudioPreviewRuntime(await response.text());
            delete headers['content-length']; delete headers.etag;
            // This URL keeps its path when upgrading the workbench.
            headers['Cache-Control'] = 'no-cache';
            res.writeHead(response.status, headers); res.end(runtime); return;
          }
          if (/^\/assets\/index-[\w-]+\.js$/.test(url.pathname) && headers['content-type']?.includes('javascript')) {
            let script = transformedBundleCache.get(url.pathname);
            if (script === undefined) {
              const rawScript = await response.text();
              script = rawScript.includes('onAddAssetToTimeline') ? productStudioBundle(localizeStudioBundle(rawScript)) : rawScript;
              transformedBundleCache.set(url.pathname, script);
            }
            delete headers['content-length']; delete headers.etag;
            res.writeHead(response.status, headers); res.end(script); return;
          }
          if (url.pathname === '/' && headers['content-type']?.includes('text/html')) {
            const config = { editId, projectId: state.projectId, revision: (await store.state(editId)).revision, parentOrigin: session.parentOrigin, theme: session.theme };
            const bootstrap = native ? nativeSessionBootstrap(native.prefix, origin) : '';
            const rawHtml = (await response.text()).replace('<head>', `<head><script>${bootstrap}window.__BEEFTV_EDIT__=${scriptLiteral(config)};window.__BEEFTV_EDIT_ICONS__=${scriptLiteral(productIcons)};${clientScript}\n${productScript}</script>`)
              .replace('</head>', `<style>${productStyle}</style></head>`);
            const html = native ? nativeHTMLResources(rawHtml, native.prefix) : rawHtml;
            delete headers['content-length']; delete headers.etag;
            res.writeHead(response.status, headers); res.end(html); return;
          }
          const isInteractivePreviewHtml = url.pathname === `/api/projects/${editId}/preview`
            && !url.searchParams.has('capture')
            && headers['content-type']?.includes('text/html');
          if ((native && headers['content-type']?.includes('text/html')) || isInteractivePreviewHtml) {
            let html = await response.text();
            if (isInteractivePreviewHtml) html = deferPreviewMediaTags(html);
            if (native) {
              const bootstrapTag = `<script>${nativeSessionBootstrap(native.prefix, origin)}</script>`;
              html = nativeHTMLResources(html, native.prefix);
              if (/<base\b[^>]*>/i.test(html)) {
                html = html.replace(/(<base\b[^>]*>)/i, `$1${bootstrapTag}`);
              } else if (/<head\b[^>]*>/i.test(html)) {
                html = html.replace(/(<head\b[^>]*>)/i, `$1${bootstrapTag}`);
              } else {
                html = bootstrapTag + html;
              }
            }
            delete headers['content-length']; delete headers.etag;
            res.writeHead(response.status, headers); res.end(html); return;
          }
          res.writeHead(response.status, headers);
          if (!response.body || req.method === 'HEAD') { res.end(); return; }
          const stream = Readable.fromWeb(response.body);
          res.once('close', () => stream.destroy());
          stream.on('error', () => res.destroy());
          stream.pipe(res);
        } catch (error) {
          if (!res.headersSent) sendError(res, error); else res.destroy();
        }
      });
      await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
      origin = `http://127.0.0.1:${server.address().port}`;
      const owned = { studio, history, origin, server, renderWorkers,
        async render(input) {
          const options = { format: 'mp4', fps: input.fps ?? 30, quality: input.quality ?? 'standard' };
          if (!Number.isSafeInteger(options.fps) || options.fps < 1 || options.fps > 120
            || !['draft', 'standard', 'high'].includes(options.quality)) throw failure('invalid_export_options', 'Invalid export fps or quality');
          if (input.aspectRatio !== undefined) {
            if (!['9:16', '16:9'].includes(input.aspectRatio)) throw failure('invalid_export_options', '导出比例须为 9:16 或 16:9');
            options.aspectRatio = input.aspectRatio;
          }
          return store.transaction(editId, { operationId: input.operationId, expectedRevision: input.expectedRevision,
            requestKey: crypto.createHash('sha256').update(JSON.stringify({ action: 'hyperframes/export', options })).digest('hex') }, async (_dir, checkpoint) => {
            const frozen = await prepareRenderSnapshot(store, editId, checkpoint, options);
            activeExport = frozen;
            let result;
            try {
              const response = await studio.app.request(`/api/projects/${editId}/render`, { method: 'POST',
                headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ format: options.format, fps: options.fps, quality: options.quality }) });
              result = await response.json();
              if (!response.ok) throw failure('export_rejected', result.error || 'Native render rejected', response.status);
            } finally { activeExport = null; }
            await atomicJson(path.join(frozen.directory, 'job.json'), { jobId: result.jobId, fileName: frozen.nativeFileName,
              exportId: frozen.manifest.exportId, inputRevision: frozen.manifest.revision, inputHash: frozen.manifest.inputHash });
            return { ...result, exportId: frozen.manifest.exportId, inputRevision: frozen.manifest.revision,
              ...(options.aspectRatio ? { aspectRatio: options.aspectRatio } : {}) };
          });
        },
        ticket(parentOrigin, theme = 'dark') {
          const validParentOrigin = studioParentOrigin(parentOrigin);
          const ticket = crypto.randomBytes(32).toString('hex');
          tickets.set(ticket, { parentOrigin: validParentOrigin, theme: theme === 'light' ? 'light' : 'dark', expires: Date.now() + 60_000 });
          return { studioUrl: origin, ticket, editId, projectId: state.projectId, revision: state.revision };
        },
      };
      studios.set(editId, owned);
      return owned;
    })();
    opening.set(editId, promise);
    try { return await promise; } finally { opening.delete(editId); }
  }

  async function close() {
    await music.close();
    await Promise.allSettled([...opening.values()]);
    for (const owned of studios.values()) {
      await owned.renderWorkers.close();
      owned.server.closeAllConnections();
      await new Promise(resolve => owned.server.close(resolve));
      owned.studio.watcher.close();
      await owned.studio.shutdown();
    }
    studios.clear();
  }
  return { open, close, music, busy: () => music.busy() + opening.size + [...studios.values()].reduce((count, owned) => count + owned.renderWorkers.busy(), 0) };
}
