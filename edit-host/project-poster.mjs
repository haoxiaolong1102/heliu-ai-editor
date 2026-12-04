import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { failure, sourcePath } from './project-store.mjs';

const run = promisify(execFile);
const supported = /\.(?:mp4|mov|webm|m4v|mkv|avi)$/iu;

export function createProjectPosters(store, { capture = captureJpeg } = {}) {
  const cache = new Map();
  const pending = new Map();
  const queue = [];
  let active = 0;
  let bytes = 0;

  function drain() {
    while (active < 2 && queue.length) {
      const job = queue.shift();
      active++;
      void job().finally(() => { active--; drain(); });
    }
  }

  return async (editId, relative, previous) => {
    if (typeof relative !== 'string' || relative.length > 1024 || !supported.test(relative)) {
      throw failure('unsupported_project_poster', '请选择工程内的视频文件。');
    }
    const root = await fs.realpath(store.workDir(editId));
    const file = sourcePath(root, relative);
    const resolved = await fs.realpath(file).catch(() => null);
    if (resolved !== file) throw failure('poster_source_missing', '无法读取工程视频。', 404);
    const stat = await fs.stat(file);
    if (!stat.isFile()) throw failure('poster_source_missing', '无法读取工程视频。', 404);
    const key = createHash('sha256').update(`${editId}\0${relative}\0${stat.ino}\0${stat.size}\0${stat.mtimeMs}\0${stat.ctimeMs}`).digest('hex');
    const etag = `"${key}"`;
    if (previous === etag) return { etag, unchanged: true };
    if (cache.has(key)) {
      const image = cache.get(key);
      cache.delete(key);
      cache.set(key, image);
      return { etag, image };
    }
    if (!pending.has(key)) {
      if (queue.length >= 40) throw failure('poster_queue_busy', '视频预览图正在加载。', 503);
      const next = new Promise((resolve, reject) => queue.push(async () => {
        try {
          const image = await capture(file);
          if (!Buffer.isBuffer(image) || image.length < 4 || image.length > 384 * 1024) {
            throw failure('poster_unavailable', '无法生成视频预览图。', 422);
          }
          cache.set(key, image);
          bytes += image.length;
          while (cache.size > 120 || bytes > 10 * 1024 * 1024) {
            const oldest = cache.keys().next().value;
            bytes -= cache.get(oldest).length;
            cache.delete(oldest);
          }
          resolve(image);
        } catch (error) { reject(error); }
        finally { pending.delete(key); }
      }));
      pending.set(key, next);
      drain();
    }
    return { etag, image: await pending.get(key) };
  };
}

async function captureJpeg(file) {
  const frame = async (seek = []) => {
    const ffBin = process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
    const args = [
      '-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe', '-threads', '1', ...seek, '-i', file,
      '-map', '0:v:0', '-an', '-sn', '-dn', '-filter_threads', '1', '-vf', 'scale=360:240:force_original_aspect_ratio=decrease',
      '-frames:v', '1', '-threads', '1', '-c:v', 'mjpeg', '-q:v', '5', '-f', 'image2pipe', 'pipe:1',
    ];
    const { stdout } = process.platform === 'darwin'
      ? await run('/usr/bin/nice', ['-n', '15', ffBin, ...args], { encoding: 'buffer', maxBuffer: 512 * 1024, timeout: 5000, windowsHide: true })
      : await run(ffBin, args, { encoding: 'buffer', maxBuffer: 512 * 1024, timeout: 5000, windowsHide: true });
    return stdout;
  };
  try {
    const poster = await frame(['-ss', '0.8']);
    return poster.length ? poster : await frame();
  } catch { throw failure('poster_unavailable', '此视频暂无预览图。', 422); }
}

function parseJpegSize(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    while (i < buf.length && buf[i] === 0xff) i++;
    const marker = buf[i++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (i + 2 > buf.length) break;
    const len = buf.readUInt16BE(i);
    if (len < 2 || i + len > buf.length) break;
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7)
      || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
      if (i + 7 <= buf.length) {
        return { height: buf.readUInt16BE(i + 3), width: buf.readUInt16BE(i + 5) };
      }
      break;
    }
    i += len;
  }
  return null;
}

export function createVideoThumbnails(store, { resolveProxy } = {}) {
  const cache = new Map();
  const pending = new Map();
  const queue = [];
  let active = 0;
  let bytes = 0;

  function drain() {
    while (active < 2 && queue.length) {
      const job = queue.shift();
      active++;
      void job().finally(() => { active--; drain(); });
    }
  }

  function remember(key, entry) {
    if (cache.has(key)) {
      bytes -= cache.get(key).image.length;
      cache.delete(key);
    }
    cache.set(key, entry);
    bytes += entry.image.length;
    while (cache.size > 320 || bytes > 12 * 1024 * 1024) {
      const oldest = cache.keys().next().value;
      bytes -= cache.get(oldest).image.length;
      cache.delete(oldest);
    }
  }

  return async (editId, relative, rawTime, previous) => {
    if (typeof relative !== 'string' || relative.length > 1024 || !supported.test(relative)) {
      throw failure('unsupported_project_poster', '请选择工程内的视频文件。');
    }
    const root = await fs.realpath(store.workDir(editId));
    const file = sourcePath(root, relative);
    const resolved = await fs.realpath(file).catch(() => null);
    if (resolved !== file) throw failure('poster_source_missing', '无法读取工程视频。', 404);
    const stat = await fs.stat(file);
    if (!stat.isFile()) throw failure('poster_source_missing', '无法读取工程视频。', 404);
    const tNum = Number(rawTime);
    const bucket = Number.isFinite(tNum) && tNum > 0 ? Math.round(tNum / 2) * 2 : 0;
    const key = createHash('sha256')
      .update(`${editId}\0${relative}\0${stat.size}\0${Math.trunc(stat.mtimeMs)}\0t=${bucket}`)
      .digest('hex');
    const etag = `"${key}"`;
    if (previous === etag) return { etag, unchanged: true };
    if (cache.has(key)) {
      const entry = cache.get(key);
      remember(key, entry);
      return { etag, ...entry };
    }
    const diskDir = path.join(root, '.thumbnails', 'heliu-thumbs');
    const diskFile = path.join(diskDir, `${key.slice(0, 32)}.jpg`);
    const onDisk = await fs.readFile(diskFile).catch(() => null);
    if (onDisk && onDisk.length > 64) {
      const dims = parseJpegSize(onDisk) || { width: 240, height: 136 };
      const entry = { image: onDisk, width: dims.width, height: dims.height };
      remember(key, entry);
      return { etag, ...entry };
    }
    if (!pending.has(key)) {
      if (queue.length >= 160) throw failure('poster_queue_busy', '缩略图正在加载。', 503);
      const next = new Promise((resolve, reject) => queue.push(async () => {
        try {
          const proxyFile = resolveProxy ? await resolveProxy(editId, relative, file, stat).catch(() => null) : null;
          const targetFile = proxyFile || file;
          const grab = async seekSec => {
            const ffBin = process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
            const seekArgs = seekSec > 0 ? ['-ss', seekSec.toFixed(2)] : [];
            const args = [
              '-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe',
              '-threads', '1', ...seekArgs, '-i', targetFile,
              '-map', '0:v:0', '-an', '-sn', '-dn', '-filter_threads', '1',
              '-vf', 'scale=240:136:force_original_aspect_ratio=decrease',
              '-frames:v', '1', '-threads', '1', '-c:v', 'mjpeg', '-q:v', '6',
              '-f', 'image2pipe', 'pipe:1',
            ];
            const { stdout } = process.platform === 'darwin'
              ? await run('/usr/bin/nice', ['-n', '15', ffBin, ...args], { encoding: 'buffer', maxBuffer: 512 * 1024, timeout: 6000, windowsHide: true })
              : await run(ffBin, args, { encoding: 'buffer', maxBuffer: 512 * 1024, timeout: 6000, windowsHide: true });
            return stdout;
          };
          let image = await grab(bucket);
          if (!image.length && bucket > 0) image = await grab(0);
          if (!Buffer.isBuffer(image) || image.length < 64) {
            throw failure('poster_unavailable', '此视频暂无缩略图。', 422);
          }
          const dims = parseJpegSize(image) || { width: 240, height: 136 };
          const entry = { image, width: dims.width, height: dims.height };
          remember(key, entry);
          await fs.mkdir(diskDir, { recursive: true }).catch(() => {});
          await fs.writeFile(diskFile, image).catch(() => {});
          resolve(entry);
        } catch (error) { reject(error); }
        finally { pending.delete(key); }
      }));
      pending.set(key, next);
      drain();
    }
    const entry = await pending.get(key);
    return { etag, ...entry };
  };
}
