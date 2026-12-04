import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const VIDEO_EXT = /\.(?:mp4|mov|m4v|mkv|webm)$/iu;
const PROXY_MIN_BYTES = 40 * 1024 * 1024; // Auto-proxy videos >= 40 MB (e.g. 4K60 phone recordings)
const PROXY_VERSION = 3;

function ffmpegBin() {
  return process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
}

function runLowPriority(bin, args, opts) {
  if (process.platform === 'darwin') {
    return run('/usr/bin/nice', ['-n', '15', bin, ...args], opts);
  }
  return run(bin, args, opts);
}

export function createMediaProxy(store) {
  const ready = new Map();     // key -> { proxyPath, size, mtimeMs }
  const inFlight = new Map();  // key -> Promise<string | null>
  const failed = new Map();    // key -> retryAfterMs
  const queue = [];
  let active = 0;

  function drain() {
    while (active < 1 && queue.length) {
      const job = queue.shift();
      active++;
      void job().finally(() => { active--; drain(); });
    }
  }

  function pathsFor(workDir, relPath) {
    const safeName = path.basename(relPath).replace(/[^a-zA-Z0-9._-]/g, '_');
    const dir = path.join(workDir, '.transcode-cache', 'heliu-proxy');
    return {
      dir,
      proxyPath: path.join(dir, `${safeName}.proxy.mp4`),
      tmpPath: path.join(dir, `${safeName}.proxy.tmp.${process.pid}.mp4`),
      metaPath: path.join(dir, `${safeName}.proxy.meta.json`),
    };
  }

  async function transcodeToProxy(sourceFile, tmpPath, proxyPath, metaPath, stat) {
    await fs.mkdir(path.dirname(proxyPath), { recursive: true });
    // Lightweight 720p short-GOP proxy (1500k, keyframe every 0.2s) so seeking & playback across 100+ cuts is effortless
    const vf = "scale='if(gt(iw,ih),min(720,iw),-2)':'if(gt(iw,ih),-2,min(720,ih))',fps=30,format=yuv420p";
    const hwArgs = [
      '-y', '-v', 'error', '-nostdin',
      '-threads', '2',
      '-hwaccel', 'videotoolbox',
      '-i', sourceFile,
      '-map', '0:v:0', '-map', '0:a:0?',
      '-sn', '-dn',
      '-vf', vf,
      '-c:v', 'h264_videotoolbox', '-b:v', '1500k', '-g', '6', '-bf', '0', '-allow_sw', '1',
      '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000',
      '-movflags', '+faststart',
      tmpPath,
    ];
    const swArgs = [
      '-y', '-v', 'error', '-nostdin',
      '-i', sourceFile,
      '-map', '0:v:0', '-map', '0:a:0?',
      '-sn', '-dn',
      '-vf', vf,
      '-threads', '2',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '26', '-g', '6', '-bf', '0',
      '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000',
      '-movflags', '+faststart',
      tmpPath,
    ];
    try {
      await runLowPriority(ffmpegBin(), process.platform === 'darwin' ? hwArgs : swArgs, {
        timeout: 300_000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      });
    } catch {
      await fs.rm(tmpPath, { force: true }).catch(() => {});
      if (process.platform !== 'darwin') throw new Error('proxy_transcode_failed');
      await runLowPriority(ffmpegBin(), swArgs, {
        timeout: 300_000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      });
    }
    const outStat = await fs.stat(tmpPath);
    if (!outStat.isFile() || outStat.size < 1024) {
      await fs.rm(tmpPath, { force: true }).catch(() => {});
      throw new Error('proxy_empty');
    }
    await fs.rename(tmpPath, proxyPath);
    await fs.writeFile(metaPath, JSON.stringify({
      version: PROXY_VERSION,
      size: stat.size,
      mtimeMs: Math.trunc(stat.mtimeMs),
      proxySize: outStat.size,
    }));
    return proxyPath;
  }

  async function resolveOrQueue(editId, relPath, sourceFile, stat) {
    if (!VIDEO_EXT.test(relPath) || !relPath.startsWith('assets/library/')) return null;
    if (!stat || stat.size < PROXY_MIN_BYTES) return null;
    const workDir = store.workDir(editId);
    const sig = `${editId}\0${relPath}\0${stat.size}\0${Math.trunc(stat.mtimeMs)}`;
    const cached = ready.get(sig);
    if (cached) {
      const ok = await fs.stat(cached.proxyPath).then(s => s.isFile() && s.size > 1024).catch(() => false);
      if (ok) return cached.proxyPath;
      ready.delete(sig);
    }
    const { proxyPath, tmpPath, metaPath } = pathsFor(workDir, relPath);
    // Check persisted proxy on disk
    try {
      const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
      if (meta?.version === PROXY_VERSION && meta.size === stat.size && meta.mtimeMs === Math.trunc(stat.mtimeMs)) {
        const pStat = await fs.stat(proxyPath);
        if (pStat.isFile() && pStat.size > 1024) {
          ready.set(sig, { proxyPath, size: stat.size, mtimeMs: Math.trunc(stat.mtimeMs) });
          return proxyPath;
        }
      }
    } catch { /* Not built yet */ }

    // Trigger non-blocking background proxy generation once per asset
    const retryAfter = failed.get(sig) || 0;
    if (!inFlight.has(sig) && Date.now() >= retryAfter) {
      const promise = new Promise(resolve => {
        queue.push(async () => {
          try {
            const built = await transcodeToProxy(sourceFile, tmpPath, proxyPath, metaPath, stat);
            ready.set(sig, { proxyPath: built, size: stat.size, mtimeMs: Math.trunc(stat.mtimeMs) });
            failed.delete(sig);
            resolve(built);
          } catch {
            failed.set(sig, Date.now() + 120_000);
            resolve(null);
          } finally {
            inFlight.delete(sig);
          }
        });
      });
      inFlight.set(sig, promise);
      drain();
    }
    return null;
  }

  function getReadyPathSync(editId, relPath, stat) {
    if (!stat) return null;
    const sig = `${editId}\0${relPath}\0${stat.size}\0${Math.trunc(stat.mtimeMs)}`;
    return ready.get(sig)?.proxyPath || null;
  }

  return { resolveOrQueue, getReadyPathSync, busy: () => active + queue.length };
}
