import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseHTML } from 'linkedom';
import { failure, sourcePath, assertPlainTree, hashFileStream } from './project-store.mjs';
import { hyperframesCLI } from './hyperframes.mjs';

const run = promisify(execFile);
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const maxContactSheetFrames = 12;

export function visualFrameTimes(document, input) {
  const duration = Number(document.querySelector('[data-composition-id]')?.getAttribute('data-duration'));
  if (!Number.isFinite(duration) || duration <= 0) throw failure('visual_empty_project', '工程尚未包含可预览画面');
  const limit = input.contactSheet === true ? maxContactSheetFrames : 4;
  const ids = input.clipIds || [];
  if (!Array.isArray(ids) || ids.length > limit || ids.some(id => typeof id !== 'string' || id.length > 256)) throw failure('invalid_selection', `一次最多检查 ${limit} 个片段`);
  if (ids.length) return [...new Set(ids.map(id => {
    const node = [...document.querySelectorAll('.clip')].find(node => node.id === id || node.getAttribute('data-hf-id') === id);
    if (!node) throw failure('clip_not_found', '选中片段已变化，请重新选择');
    if (node.tagName === 'AUDIO') throw failure('visual_input_required', '音频片段没有画面，请使用语音识别');
    const start = Number(node.getAttribute('data-start'));
    const length = Number(node.getAttribute('data-duration'));
    if (!Number.isFinite(start) || !Number.isFinite(length) || length <= 0) throw failure('invalid_clip_time', '片段时间无效');
    return Math.max(0, Math.min(duration - 1 / 120, start + length / 2));
  }))].sort((a, b) => a - b);
  const times = input.times ?? [input.time];
  if (!Array.isArray(times) || !times.length || times.length > limit
      || times.some(time => !Number.isFinite(time) || time < 0 || time > duration)) {
    throw failure('invalid_frame_time', `请指定 1 到 ${limit} 个工程范围内的画面时间`);
  }
  return [...new Set(times.map(time => Math.max(0, Math.min(duration - 1 / 120, time))))].sort((a, b) => a - b);
}

export function createVisualFrames(store) {
  let pending = 0;
  const tasks = new Set();
  function execute(command, args, options = {}) {
    const task = run(command, args, { timeout: 90_000, maxBuffer: 2 * 1024 * 1024, windowsHide: true, ...options });
    tasks.add(task.child);
    return task.finally(() => tasks.delete(task.child));
  }
  async function jpeg(file, time) {
    const { stdout } = await execute(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe',
      ...(time !== undefined ? ['-ss', String(time)] : []), '-i', file, '-frames:v', '1', '-vf', 'scale=2048:2048:force_original_aspect_ratio=decrease', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-q:v', '3', 'pipe:1'], { encoding: 'buffer' });
    if (!stdout.length || stdout.length > 2 * 1024 * 1024) throw failure('frame_unavailable', '无法读取画面或图片过大');
    return { mimeType: 'image/jpeg', data: stdout.toString('base64') };
  }
  async function contactSheet(files, { times, portrait }) {
    const columns = Math.ceil(Math.sqrt(files.length));
    const rows = Math.ceil(files.length / columns);
    const [width, height] = portrait ? [270, 480] : [480, 270];
    const color = '0x181b21';
    const tile = `scale=${width - 8}:${height - 8}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:${color},setsar=1,format=yuvj420p`;
    const layout = files.map((_, i) => `${i % columns * width}_${Math.floor(i / columns) * height}`).join('|');
    const layers = files.map((_, i) => `[${i}:v]${tile}[frame${i}]`);
    const stack = files.map((_, i) => `[frame${i}]`).join('') + `xstack=inputs=${files.length}:layout=${layout}:fill=${color}`;
    const { stdout } = await execute(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-nostdin', '-filter_complex_threads', '2',
      ...files.flatMap(file => ['-protocol_whitelist', 'file,pipe', '-threads', '1', '-i', file]),
      ...(files.length === 1 ? ['-vf', tile] : ['-filter_complex', [...layers, stack].join(';')]),
      '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-q:v', '4', 'pipe:1'], { encoding: 'buffer' });
    if (!stdout.length || stdout.length > 2 * 1024 * 1024) throw failure('frame_unavailable', '无法读取画面或图片过大');
    return {
      contactSheet: { columns, rows, times },
      images: [{ mimeType: 'image/jpeg', data: stdout.toString('base64'), time: times[0], file: 'index.html' }],
    };
  }
  async function probe(file, options = {}) {
    const ffmpeg = process.env.PRODUCER_FFMPEG_PATH;
    const executable = process.env.PRODUCER_FFPROBE_PATH || (ffmpeg && path.isAbsolute(ffmpeg) ? path.join(path.dirname(ffmpeg), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe') : 'ffprobe');
    const { stdout } = await execute(executable, ['-v', 'error', '-protocol_whitelist', 'file,pipe',
      '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,mp3,wav,ogg,aac,flac',
      '-show_entries', 'format=duration:stream=codec_type,width,height,duration,avg_frame_rate', '-of', 'json', file], { encoding: 'utf8', ...options });
    const metadata = JSON.parse(stdout);
    const streams = metadata.streams || [];
    const duration = Number(metadata.format?.duration || streams.find(stream => Number(stream.duration) > 0)?.duration || 0);
    const rate = streams.find(stream => stream.codec_type === 'video')?.avg_frame_rate?.split('/').map(Number) || [];
    const frameStep = rate[0] > 0 && rate[1] > 0 ? Math.max(0.05,rate[1]/rate[0]) : 0.05;
    return { duration, frameStep, fps: rate[0] > 0 && rate[1] > 0 ? rate[0] / rate[1] : null, width: streams.find(stream => stream.codec_type === 'video')?.width || 0,
      height: streams.find(stream => stream.codec_type === 'video')?.height || 0, hasAudio: streams.some(stream => stream.codec_type === 'audio') };
  }
  async function audioSample(file, time, duration, options = {}) {
    const { stderr } = await execute(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', ['-v', 'info', '-nostdin', '-protocol_whitelist', 'file,pipe',
      '-ss', String(time), '-i', file, '-map', '0:a:0', '-vn', '-t', String(duration), '-af', 'volumedetect', '-f', 'null', '-'],
    { encoding: 'utf8', ...options });
    const mean = /mean_volume: (-?[\d.]+) dB/.exec(stderr);
    const peak = /max_volume: (-?[\d.]+) dB/.exec(stderr);
    return mean && peak ? { time, duration, meanDb: Number(mean[1]), peakDb: Number(peak[1]) } : null;
  }
  async function info(editId, input, owned, options = {}) {
    return store.locked(editId, async () => {
      await owned.history.flush(); await assertPlainTree(store.workDir(editId));
      const isImage = typeof input.file === 'string' && /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(input.file);
      if (typeof input.file !== 'string' || (!isImage && !/\.(mp4|mov|m4v|webm|mkv|mp3|wav|m4a|ogg|aac|flac)$/i.test(input.file))) {
        throw failure('unsupported_media', '请选择工程内的视频、音频或图片');
      }
      const file = sourcePath(store.workDir(editId), input.file);
      let metadata;
      if (isImage) {
        const raw = await probe(file, options).catch(() => ({ width: 0, height: 0 }));
        metadata = { kind: 'image', duration: 0, frameStep: 0.033, fps: null, width: raw.width || 0, height: raw.height || 0, hasAudio: false };
      } else {
        metadata = await probe(file, options);
      }
      const { document } = parseHTML(await fs.readFile(path.join(store.workDir(editId), 'index.html'), 'utf8'));
      const clips = [...document.querySelectorAll('.clip[src]')].filter(node => node.getAttribute('src').replace(/^\.\//, '') === input.file);
      const hasOriginal = node => node.getAttribute('data-beeftv-resource-id') && node.getAttribute('data-beeftv-resource-sha256');
      const original = clips.find(hasOriginal) || [...document.querySelectorAll('meta[name="beeftv-asset-name"]')]
        .find(node => node.getAttribute('content') === input.file && hasOriginal(node));
      const fileSha256 = await hashFileStream(file);
      let source = null;
      if (original) {
        if (fileSha256 !== original.getAttribute('data-beeftv-resource-sha256')) throw failure('media_changed', '工程中的文件已变化，请先将当前版本保存到资产库再转写', 409);
        source = { resourceId: original.getAttribute('data-beeftv-resource-id'), assetId: original.getAttribute('data-beeftv-asset-id'), sha256: original.getAttribute('data-beeftv-resource-sha256') };
      }
      const state = await store.state(editId);
      if (input.expectedRevision !== undefined && input.expectedRevision !== state.revision) throw failure('revision_conflict', '工程已变化，请重新读取', 409);
      const audioDuration = Math.min(5, metadata.duration);
      const audioLevel = input.sampleAudio === true && metadata.hasAudio && audioDuration > 0
        ? await audioSample(file, Math.max(0, (metadata.duration - audioDuration) / 2), audioDuration, { ...options, timeout: 8_000 }).catch(() => null) : null;
      const audioLevels = [];
      if (input.audioSampleTimes !== undefined) {
        const times = input.audioSampleTimes;
        if (!Array.isArray(times) || times.length === 0 || times.length > 6
          || times.some(time => !Number.isFinite(time) || time < 0 || time > metadata.duration)) {
          throw failure('invalid_audio_sample_times', '请填写 1 到 6 个原素材时间，且不得超过原素材时长');
        }
        if (metadata.hasAudio && metadata.duration > 0) {
          for (const sourceTime of new Set(times)) {
            const start = Math.max(0, sourceTime - .16);
            const duration = Math.min(metadata.duration, sourceTime + .16) - start;
            const level = await audioSample(file, start, duration, { ...options, timeout: 8_000 }).catch(() => null);
            audioLevels.push({ sourceTime, level });
          }
        }
      }
      return { editId, revision: state.revision, file: input.file, ...metadata, source, ...(source ? {} : { localFile: { sha256: fileSha256 } }),
        ...(audioLevel ? { audioLevel } : {}),
        ...(input.audioSampleTimes !== undefined ? { audioLevels } : {}),
        placements: clips.map(node => ({ clipId: node.id, start: Number(node.getAttribute('data-start') || 0), duration: Number(node.getAttribute('data-duration') || 0),
          sourceStart: Number(node.getAttribute('data-media-start') || 0), playbackRate: Number(node.getAttribute('data-playback-rate') || 1), automation: node.getAttribute('data-automation') })),
        timing: '转写及素材抽帧的时间是原素材时间，不是时间线时间；按片段入点、速度和变速曲线映射，不能直接当字幕落点。' };
    });
  }
  async function read(editId, input, owned) {
    if (pending) throw failure('visual_busy', '正在读取画面，请稍候重试', 409);
    if (input.contactSheet === true && input.file !== undefined) throw failure('invalid_selection', '画面拼图仅支持当前工程时间线');
    pending++;
    let directory;
    try {
      const frozen = await store.locked(editId, async () => {
        await owned.history.flush();
        const state = await store.state(editId);
        if (input.expectedRevision !== undefined && input.expectedRevision !== state.revision) throw failure('revision_conflict', '工程发生变化，请重新读取画面', 409);
        await assertPlainTree(store.workDir(editId));
        const { document } = parseHTML(await fs.readFile(path.join(store.workDir(editId), 'index.html'), 'utf8'));
        const times = input.file ? [] : visualFrameTimes(document, input);
        const composition = document.querySelector('[data-composition-id]');
        const portrait = Number(composition?.getAttribute('data-height')) > Number(composition?.getAttribute('data-width'));
        if (input.file && (typeof input.file !== 'string' || !/\.(png|jpe?g|webp|gif|avif|mp4|mov|m4v|webm|mkv)$/i.test(input.file))) throw failure('visual_input_required', '请选择工程内的图片或视频');
        const files = await store.snapshot(editId);
        if (input.file && !files[input.file]) throw failure('media_not_found', '素材不属于当前工程', 404);
        const root = path.join(store.editDir(editId), 'visual');
        await fs.mkdir(root, { recursive: true });
        directory = await fs.mkdtemp(path.join(root, 'read-'));
        const project = path.join(directory, 'project');
        for (const [file, digest] of Object.entries(files)) {
          if (input.file && file !== input.file) continue;
          const blobPath = path.join(store.root, 'blobs', digest);
          if ((await hashFileStream(blobPath)) !== digest) throw failure('checkpoint_changed', '画面快照发生变化', 409);
          const target = sourcePath(project, file);
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.link(blobPath, target).catch(() => fs.copyFile(blobPath, target));
        }
        return { project, times, portrait, revision: state.revision };
      });
      if (input.file) {
        const file = sourcePath(frozen.project, input.file);
        const video = /\.(mp4|mov|m4v|webm|mkv)$/i.test(input.file);
        const metadata = video ? await probe(file) : {};
        const count = input.count ?? 3;
        if (!Number.isInteger(count) || count < 1 || count > 8) throw failure('invalid_frame_count', '一次读取 1 到 8 个时间点');
        const times = video ? input.times || (input.time !== undefined ? [input.time] : Array.from({ length: count }, (_, i) => count === 1 ? 0 : Math.max(0, metadata.duration - metadata.frameStep) * i / (count - 1))) : [0];
        if (!Array.isArray(times) || !times.length || times.length > 8 || times.some(time => !Number.isFinite(time) || time < 0 || video && time >= metadata.duration)) throw failure('invalid_frame_time', '素材时间点超出范围或数量过多');
        const images = [];
        for (const time of times) images.push({ ...await jpeg(file, video ? time : undefined), time, file: input.file });
        return { editId, revision: frozen.revision, file: input.file, ...metadata, images, renderMode: 'source',
          coverage: '仅查看这些原素材时间点，不能据此声称整段视频都已检查。声音需另用 edit_transcribe，ASR 不代表已理解音乐和音效。' };
      }
      const { document } = parseHTML(await fs.readFile(path.join(frozen.project, 'index.html'), 'utf8'));
      const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
      const compW = Math.max(320, Math.min(2048, Number(root?.getAttribute('data-width')) || 1920));
      const compH = Math.max(320, Math.min(2048, Number(root?.getAttribute('data-height')) || 1080));
      const outW = compW >= compH ? Math.min(1280, compW) : Math.min(720, compW);
      const outH = Math.max(16, Math.round((outW * compH / compW) / 2) * 2);
      const visualClips = [...document.querySelectorAll('.clip[src]')]
        .filter(node => ['VIDEO', 'IMG'].includes(node.tagName))
        .map(node => ({
          tag: node.tagName,
          src: node.getAttribute('src').replace(/^\.\//, ''),
          start: Number(node.getAttribute('data-start') || 0),
          duration: Number(node.getAttribute('data-duration') || 0),
          sourceStart: Number(node.getAttribute('data-media-start') || 0),
          playbackRate: Number(node.getAttribute('data-playback-rate') || 1),
          track: Number(node.getAttribute('data-track-index') || 0),
        }));

      // Fast true-alpha FFmpeg multi-track composite snapshot (video-main + video-pip VP9 alpha overlays)
      const compositeImages = [];
      let allComposited = visualClips.length > 0;
      const ffmpegPath = process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
      for (const t of frozen.times) {
        const activeLayers = visualClips
          .filter(clip => t >= clip.start - 0.001 && t <= clip.start + clip.duration + 0.001)
          .sort((a, b) => a.track - b.track);
        if (activeLayers.length === 0) {
          allComposited = false;
          const { stdout } = await execute(ffmpegPath, [
            '-v', 'error', '-nostdin', '-f', 'lavfi', '-i', `color=c=0x0b0b0d:s=${outW}x${outH}:d=0.1`,
            '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-q:v', '4', 'pipe:1',
          ], { encoding: 'buffer' });
          compositeImages.push({ mimeType: 'image/jpeg', data: stdout.toString('base64'), time: t, file: null });
          continue;
        }
        try {
          const ffArgs = ['-v', 'error', '-nostdin'];
          const filters = [];
          for (let i = 0; i < activeLayers.length; i++) {
            const layer = activeLayers[i];
            const mediaFile = sourcePath(frozen.project, layer.src);
            const mediaTime = Math.max(0, layer.sourceStart + Math.max(0, t - layer.start) * (layer.playbackRate || 1));
            const isWebm = /\.webm$/i.test(layer.src);
            if (layer.tag === 'VIDEO') {
              if (isWebm) ffArgs.push('-c:v', 'libvpx-vp9');
              ffArgs.push('-ss', mediaTime.toFixed(3), '-i', mediaFile);
            } else {
              ffArgs.push('-i', mediaFile);
            }
            const scaleExpr = i === 0
              ? `scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH},format=rgba`
              : (isWebm
                  ? `scale=${outW}:${outH}:force_original_aspect_ratio=decrease,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba`
                  : `scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH},format=rgba`);
            filters.push(`[${i}:v]${scaleExpr}[L${i}]`);
          }
          let cur = '[L0]';
          for (let i = 1; i < activeLayers.length; i++) {
            const next = `[C${i}]`;
            filters.push(`${cur}[L${i}]overlay=0:0:shortest=1${next}`);
            cur = next;
          }
          filters.push(`${cur}format=yuvj420p[out]`);
          ffArgs.push('-filter_complex', filters.join(';'), '-map', '[out]', '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-q:v', '3', 'pipe:1');
          const { stdout } = await execute(ffmpegPath, ffArgs, { encoding: 'buffer' });
          if (stdout.length > 512) {
            compositeImages.push({ mimeType: 'image/jpeg', data: stdout.toString('base64'), time: t, file: 'index.html' });
          } else {
            throw new Error('empty_composite_frame');
          }
        } catch {
          allComposited = false;
          const base = activeLayers[0];
          const mediaFile = sourcePath(frozen.project, base.src);
          const mediaTime = base.tag === 'VIDEO' ? Math.max(0, base.sourceStart + Math.max(0, t - base.start) * (base.playbackRate || 1)) : undefined;
          compositeImages.push({ ...await jpeg(mediaFile, mediaTime), time: t, file: base.src });
        }
      }

      if (allComposited && compositeImages.length === frozen.times.length) {
        if (input.contactSheet === true) {
          const files = [];
          for (const [i, image] of compositeImages.entries()) {
            const file = path.join(directory, `comp-${i}.jpg`);
            await fs.writeFile(file, Buffer.from(image.data, 'base64'));
            files.push(file);
          }
          return {
            editId, revision: frozen.revision, clipIds: input.clipIds || [], renderMode: 'composite',
            ...await contactSheet(files, frozen),
            coverage: '多轨合成抽帧（含主画面与透明叠画/卡片，按时间线从左到右、从上到下排列）。',
          };
        }
        return { editId, revision: frozen.revision, clipIds: input.clipIds || [], images: compositeImages, renderMode: 'composite' };
      }

      const fallback = { editId, revision: frozen.revision, clipIds: input.clipIds || [], renderMode: 'source-fallback',
        coverage: '部分时间点未能完成多轨合成抽帧，已回退到底层主画面。' };
      if (input.contactSheet === true) {
        const files = [];
        for (const [i, image] of compositeImages.entries()) {
          const file = path.join(directory, `source-${i}.jpg`);
          await fs.writeFile(file, Buffer.from(image.data, 'base64'));
          files.push(file);
        }
        return { ...fallback, ...await contactSheet(files, frozen),
          coverage: `${fallback.coverage} 从左到右、从上到下依次对应 contactSheet.times 中的时间线秒数。` };
      }
      return { ...fallback, images: compositeImages };
    } finally {
      if (directory) await fs.rm(directory, { recursive: true, force: true });
      pending--;
    }
  }
  return { read, info, probe, audioSample, busy: () => pending + tasks.size, close: () => { for (const child of tasks) child.kill(); } };
}
