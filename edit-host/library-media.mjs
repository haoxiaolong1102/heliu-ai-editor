import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { execFile } from 'node:child_process';
import path from 'node:path';
import crypto from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { parseHTML } from 'linkedom';
import { failure, safeId, sourcePath, atomicProjectSource, hashFileStream, rememberCopiedFileHash, copyIsolatedFile } from './project-store.mjs';
import { ensureHfIds } from './hyperframes.mjs';

const formats = new Map([
  ['image/png', ['image', '.png']], ['image/jpeg', ['image', '.jpg']],
  ['image/webp', ['image', '.webp']], ['image/gif', ['image', '.gif']],
  ['video/mp4', ['video', '.mp4']], ['video/quicktime', ['video', '.mp4']], ['video/webm', ['video', '.webm']],
  ['audio/wav', ['audio', '.wav']], ['audio/wave', ['audio', '.wav']], ['audio/x-wav', ['audio', '.wav']],
  ['audio/mpeg', ['audio', '.mp3']], ['audio/ogg', ['audio', '.ogg']],
  ['audio/mp4', ['audio', '.m4a']],
]);

const execFileAsync = promisify(execFile);

function ffprobePath() {
  const ffmpeg = process.env.PRODUCER_FFMPEG_PATH;
  return process.env.PRODUCER_FFPROBE_PATH || (ffmpeg && path.isAbsolute(ffmpeg)
    ? path.join(path.dirname(ffmpeg), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe') : 'ffprobe');
}

export async function readVideoAudioPresence(file) {
  try {
    const { stdout } = await execFileAsync(ffprobePath(), [
      '-v', 'error', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm',
      '-show_entries', 'stream=codec_type', '-of', 'json', file,
    ], { timeout: 12_000, maxBuffer: 64 * 1024, windowsHide: true });
    const { streams } = JSON.parse(stdout);
    if (Array.isArray(streams) && streams.some(stream => stream.codec_type === 'video')) {
      return streams.some(stream => stream.codec_type === 'audio');
    }
  } catch { /* Preserve previous import behavior if the media probe is unavailable. */ }
  return undefined;
}

export function createLibraryMedia(store, gateway) {
  const metadataCache = new Map();
  const resourceHashCache = new Map();

  async function ownedResourceFile(key, size) {
    if (!Number.isSafeInteger(size) || size <= 0 || size > 16 * 1024 ** 3) {
      throw failure('media_size_invalid', '素材大小须在 1 字节至 16 GiB 之间', 413);
    }
    const root = await fs.realpath(path.join(path.dirname(store.root), 'resources'));
    const file = sourcePath(root, key);
    const stat = await fs.lstat(file);
    const real = await fs.realpath(file);
    if (real !== file || !stat.isFile() || stat.size !== size) {
      throw failure('media_copy_changed', '原素材已移动或发生变化，请重新选择文件', 409);
    }
    return { file, identity: `${file}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}` };
  }

  async function inspectImport({ resourceKey, kind, size }) {
    const { file, identity } = await ownedResourceFile(resourceKey, size);
    const key = `${kind}:${identity}`;
    if (metadataCache.has(key)) return metadataCache.get(key);
    let response;
    try {
      const { stdout } = await execFileAsync(ffprobePath(), ['-v', 'error', '-protocol_whitelist', 'file,pipe',
        '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,mp3,wav,ogg',
        '-show_format', '-show_streams',
        '-of', 'json', file], { timeout: 20_000, maxBuffer: 2 * 1024 * 1024, windowsHide: true });
      response = JSON.parse(stdout);
    } catch (error) {
      if (error.code === 'ENOENT') throw failure('media_probe_unavailable', '本机媒体识别组件无法启动', 503);
      if (error.killed) throw failure('media_probe_timeout', '读取视频信息超时。请确认文件已完整下载到本机，再重试', 504);
      throw failure('media_probe_failed', '读不到文件的音视频信息。请检查原文件是否完整、能否正常播放', 422);
    }
    const streams = Array.isArray(response.streams) ? response.streams : [];
    const video = streams.find(stream => stream.codec_type === 'video');
    const audio = streams.find(stream => stream.codec_type === 'audio');
    const stream = kind === 'video' ? video : audio;
    const duration = [response.format?.duration, stream?.duration].map(Number).find(value => Number.isFinite(value) && value > 0);
    if (!stream || !duration || (kind === 'video' && (!video.width || !video.height))) {
      throw failure('media_probe_failed', '该文件缺少可读取的画面、声音或时长信息，请检查原文件', 422);
    }
    const rotation = Number(video?.side_data_list?.find(item => item.rotation !== undefined)?.rotation ?? video?.tags?.rotate ?? 0);
    const sideways = Math.abs(rotation) % 180 === 90;
    const result = { width: kind === 'video' ? video[sideways ? 'height' : 'width'] : 0,
      height: kind === 'video' ? video[sideways ? 'width' : 'height'] : 0, durationMs: Math.round(duration * 1000), hasAudio: Boolean(audio) };
    if (metadataCache.size >= 128) metadataCache.clear();
    metadataCache.set(key, result);
    return result;
  }

  async function importMedia(editId, input, stream, localKey) {
    safeId(input.operationId);
    if (input.addToTimeline !== undefined && typeof input.addToTimeline !== 'boolean') {
      throw failure('invalid_asset_placement', '请选择将素材加入媒体池或时间线');
    }
    // IDs are provenance, never paths. Only MIME-selected extensions enter paths.
    if (typeof input.assetId !== 'string' || !input.assetId || input.assetId.length > 80
      || typeof input.resourceId !== 'string' || !input.resourceId || input.resourceId.length > 80) {
      throw failure('invalid_asset', 'A saved asset and resource are required');
    }
    const format = formats.get(input.mimeType);
    if (!format || format[0] !== input.kind) throw failure('unsupported_media', 'This saved media format is not supported');
    if (!Number.isSafeInteger(input.size) || input.size <= 0 || input.size > 16 * 1024 * 1024 * 1024) {
      throw failure('media_size_invalid', 'Saved media must be between 1 byte and 16 GB', 413);
    }
    const duration = input.kind === 'image' ? 5 : input.durationMs / 1000;
    if (!Number.isFinite(duration) || duration <= 0) throw failure('duration_missing', 'Video and audio require a saved duration');
    if (input.kind !== 'audio' && (!Number.isSafeInteger(input.width) || input.width <= 0
      || !Number.isSafeInteger(input.height) || input.height <= 0)) throw failure('dimensions_missing', 'Visual media requires saved dimensions');
    const staging = path.join(store.editDir(editId), 'incoming');
    await fs.mkdir(staging, { recursive: true });
    const temporary = path.join(staging, crypto.randomUUID());
    const digest = crypto.createHash('sha256');
    let size = 0;
    try {
      let sha256, knownAudio;
      if (localKey) {
        const resource = await ownedResourceFile(localKey, input.size);
        await copyIsolatedFile(resource.file, temporary, { exclusive: true });
        const { size: copied } = await fs.stat(temporary);
        if (copied !== input.size) throw failure('media_size_mismatch', '工程素材大小和资源库不一致', 409);
        const cachedHash = resourceHashCache.get(resource.identity);
        if (cachedHash) {
          sha256 = cachedHash;
        } else {
          sha256 = await hashFileStream(temporary);
          if (resourceHashCache.size >= 256) resourceHashCache.clear();
          resourceHashCache.set(resource.identity, sha256);
        }
        knownAudio = metadataCache.get(`${input.kind}:${resource.identity}`)?.hasAudio;
      } else {
        await pipeline(stream, new Transform({ transform(bytes, _encoding, done) {
          size += bytes.length;
          if (size > input.size) return done(failure('media_size_mismatch', 'Media exceeds saved size'));
          digest.update(bytes); done(null, bytes);
        } }), createWriteStream(temporary, { flags: 'wx' }));
        if (size !== input.size) throw failure('media_size_mismatch', 'Media does not match saved size');
        sha256 = digest.digest('hex');
      }
      // HyperFrames treats an unmarked video as audio-bearing. Record actual
      // stream presence so a silent source never becomes a phantom audio clip.
      const hasAudio = input.kind === 'video' ? (knownAudio ?? await readVideoAudioPresence(temporary)) : undefined;
      const owned = await gateway.open(editId);
      const request = /^genpool_[a-f0-9]{64}$/.test(input.operationId) && input.addToTimeline === false
        ? { assetId: input.assetId, resourceId: input.resourceId, kind: input.kind, addToTimeline: false }
        : input;
      return await store.transaction(editId, { operationId: input.operationId, expectedRevision: input.expectedRevision,
        requestKey: crypto.createHash('sha256').update(JSON.stringify(request)).update(sha256).digest('hex') }, async dir => {
        const entry = path.join(dir, 'index.html');
        const { document } = parseHTML(await fs.readFile(entry, 'utf8'));
        const root = document.querySelector('[data-composition-id]');
        if (!root) throw failure('master_missing', 'Project has no master composition');
        const relative = `assets/library/${sha256}${format[1]}`;
        const target = path.join(dir, relative);
        const addToTimeline = input.addToTimeline !== false;
        const origin = { 'data-beeftv-asset-id': input.assetId, 'data-beeftv-resource-id': input.resourceId, 'data-beeftv-resource-sha256': sha256 };
        const window = await owned.history.beginWindow({ kind: 'person', name: 'You' }, addToTimeline ? '从资产库加入时间线' : '导入工程媒体池');
        try {
          await fs.mkdir(path.dirname(target), { recursive: true });
          try {
            if ((await hashFileStream(target)) !== sha256) throw failure('asset_copy_changed', 'Saved project media was modified', 409);
          } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            await fs.rename(temporary, target);
            await rememberCopiedFileHash(target, sha256, input.size);
          }
          // Asset identity outlives any one timeline clip. Keep display metadata
          // in project source while content-addressed media paths stay unchanged.
          let name = [...document.querySelectorAll('meta[name="beeftv-asset-name"]')]
            .find(item => item.getAttribute('content') === relative);
          if (!name) {
            name = document.createElement('meta');
            name.setAttribute('name', 'beeftv-asset-name');
            name.setAttribute('content', relative);
            name.setAttribute('data-label', (typeof input.sourceFileName === 'string' && input.sourceFileName.trim()
              ? input.sourceFileName.trim() : String(input.title || '素材')).slice(0, 512));
            document.head.appendChild(name);
          }
          if (!name.hasAttribute('data-beeftv-resource-id')) {
            for (const [key, value] of Object.entries(origin)) name.setAttribute(key, value);
          }
          let clipId = null, start = null;
          if (addToTimeline) {
            const clips = [...root.children].filter(node => node.classList.contains('clip'));
            start = Math.max(0, ...clips.map(node => Number(node.getAttribute('data-start') || 0) + Number(node.getAttribute('data-duration') || 0)));
            if (!Number.isFinite(start)) throw failure('invalid_timeline', 'Existing clips have invalid timing');
            clipId = `asset_${crypto.createHash('sha256').update(input.operationId).digest('hex').slice(0, 24)}`;
            const node = document.createElement(input.kind === 'image' ? 'img' : input.kind);
            for (const [key, value] of Object.entries({ id: clipId, class: 'clip', src: relative,
              'data-start': start, 'data-duration': duration, 'data-track-index': input.kind === 'audio' ? 20 : 0,
              ...origin, 'data-label': String(input.title || '素材').slice(0, 240),
              ...(hasAudio === undefined ? {} : { 'data-has-audio': hasAudio }),
              ...(input.kind === 'image' ? { alt: String(input.title || '') } : { 'data-media-start': 0 }) })) node.setAttribute(key, String(value));
            if (input.kind !== 'audio') node.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain');
            if (clips.length === 0 && input.kind !== 'audio') {
              root.setAttribute('data-width', String(input.width)); root.setAttribute('data-height', String(input.height));
            }
            root.appendChild(node);
            root.setAttribute('data-duration', String(Math.max(Number(root.getAttribute('data-duration') || 0), start + duration)));
          }
          await atomicProjectSource(store, editId, 'index.html', ensureHfIds(document.toString()));
          return { clipId, assetId: input.assetId, resourceId: input.resourceId, file: relative, sha256, start, duration };
        } finally { await window.close(); }
      });
    } finally { await fs.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  }
  return { importMedia, inspectImport };
}
