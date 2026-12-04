import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseHTML } from 'linkedom';
import { assertPlainTree, failure, safeId, sourcePath } from './project-store.mjs';
import { listSavedExports, savedExport } from './saved-exports.mjs';

const run = promisify(execFile);
const deliveryLayouts = { '9:16': { width: 1080, height: 1920 }, '16:9': { width: 1920, height: 1080 } };
const fittedLayout = ({ width, height }) => ({
  width, height, fit: 'contain',
});

export async function applyDeliveryLayout(file, aspectRatio, signal) {
  const layout = Object.hasOwn(deliveryLayouts, aspectRatio) ? deliveryLayouts[aspectRatio] : null;
  if (!layout) throw failure('invalid_export_options', '导出比例须为 9:16 或 16:9');
  const { width, height } = layout;
  const staged = path.join(path.dirname(file), 'output.layout.mp4');
  try {
    await run(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe',
      '-i', file, '-map', '0:v:0', '-map', '0:a:0?',
      '-vf', `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=0x10141C,setsar=1`,
      '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'copy',
      '-movflags', '+faststart', staged], { signal, maxBuffer: 128 * 1024, windowsHide: true });
    signal?.throwIfAborted();
    await fs.rename(staged, file);
  } finally {
    await fs.rm(staged, { force: true });
  }
}

const captionSelector = '[data-timeline-role="subtitle"],[data-timeline-role="caption"],.subtitle,.caption';
const number = (node, name, fallback = NaN) => {
  const value = node.getAttribute(name);
  return value?.trim() ? Number(value) : fallback;
};
const timing = node => {
  const start = number(node, 'data-start');
  const duration = number(node, 'data-duration');
  return { start, duration, end: start + duration };
};
const valid = ({ start, duration }) => Number.isFinite(start) && start >= 0
  && Number.isFinite(duration) && duration > 0;
const round = value => Math.round(value * 1000) / 1000;
const issue = (level, code, note) => ({ level, code, note });
const relativeSource = node => (node.getAttribute('src') || node.querySelector('source[src]')?.getAttribute('src') || '').replace(/^\.\//, '');

function largestCommonDivisor(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

function summarizeComposition(document) {
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  if (!root) throw failure('composition_missing', '当前工程没有主合成');
  const width = number(root, 'data-width');
  const height = number(root, 'data-height');
  const fps = number(root, 'data-fps', 30);
  const duration = number(root, 'data-duration');
  const validDimensions = [width, height].every(value => Number.isSafeInteger(value) && value > 0);
  const validClock = Number.isFinite(fps) && fps > 0 && Number.isFinite(duration) && duration > 0;
  const gcd = validDimensions ? largestCommonDivisor(width, height) : 0;
  const clips = [...root.querySelectorAll('.clip')];
  const cues = [...root.querySelectorAll(captionSelector)]
    .filter(node => !node.parentElement?.closest(captionSelector))
    .map(node => ({ ...timing(node), hasText: Boolean(node.textContent?.trim()) }));
  const tolerance = validClock ? Math.ceil(1000 / fps) / 1000 : 0.034;
  const outOfRangeCueCount = cues.filter(cue => !valid(cue) || cue.end > duration + tolerance).length;
  let simultaneousCueCount = 0;
  let previousEnd = 0;
  for (const cue of cues.filter(valid).sort((a, b) => a.start - b.start)) {
    if (cue.start + tolerance < previousEnd) simultaneousCueCount++;
    previousEnd = Math.max(previousEnd, cue.end);
  }
  const invalidTimingClipCount = clips.map(timing).filter(clip => !valid(clip) || clip.end > duration + tolerance).length;
  const sceneCount = clips.filter(node => node.hasAttribute('data-composition-src')).length;
  const media = clips.filter(node => ['AUDIO', 'VIDEO', 'IMG'].includes(node.tagName))
    .map(node => ({ file: relativeSource(node), tag: node.tagName, ...timing(node),
      sourceStart: number(node, 'data-media-start', 0), playbackRate: number(node, 'data-playback-rate', 1),
      muted: node.hasAttribute('muted') || number(node, 'data-volume', 1) === 0,
      automation: Boolean(node.getAttribute('data-automation')) }));
  const issues = [];
  if (!validDimensions || !validClock) issues.push(issue('error', 'composition_timing', '画布尺寸、帧率或时长无效。'));
  if (invalidTimingClipCount) issues.push(issue('error', 'timeline_bounds', `${invalidTimingClipCount} 个片段的时间无效或超出成片。`));
  if (outOfRangeCueCount) issues.push(issue('error', 'caption_bounds', `${outOfRangeCueCount} 条可编辑字幕的时间无效或超出成片。`));
  if (simultaneousCueCount) issues.push(issue('review', 'caption_overlap', `${simultaneousCueCount} 条可编辑字幕与前文同时显示，请检查是否叠在一起。`));
  if (cues.some(cue => !cue.hasText)) issues.push(issue('review', 'caption_empty', '存在空白的可编辑字幕。'));
  if (!cues.length) issues.push(issue('review', 'no_timeline_captions', '主时间线没有可编辑字幕。烧录字幕需查看合成画面。'));
  const previewTimes = validClock ? [...new Set([
    Math.min(0.5, duration / 8), duration / 2, duration - Math.min(0.5, duration / 8),
  ].map(round))] : [];
  return {
    composition: { width, height, fps, duration, aspectRatio: gcd ? `${width / gcd}:${height / gcd}` : null, clipCount: clips.length, sceneCount, invalidTimingClipCount },
    subtitles: { cueCount: cues.length, outOfRangeCueCount, simultaneousCueCount,
      coverage: '主时间线可编辑字幕的时间范围和同屏检查；逐字同步须对照画面与实际声音。' },
    media, issues, previewTimes,
  };
}

export function createEditorialDelivery(store, visuals) {
  async function check(editId, input, owned, { signal } = {}) {
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) {
      throw failure('revision_required', '请先读取当前工程版本再质检');
    }
    const assertRevision = async () => {
      if ((await store.state(editId)).revision !== input.expectedRevision) throw failure('revision_conflict', '质检期间剪辑版本已变更，请重新检查', 409);
    };
    const workDir = store.workDir(editId);
    const frozen = await store.locked(editId, async () => {
      await owned.history.flush();
      await assertRevision();
      await assertPlainTree(workDir);
      return summarizeComposition(parseHTML(await fs.readFile(path.join(workDir, 'index.html'), 'utf8')).document);
    });
    const { composition, subtitles, media, issues, previewTimes } = frozen;
    const files = [...new Set(media.map(item => item.file).filter(Boolean))];
    const probeFiles = new Set(media.filter(item => item.tag !== 'IMG').map(item => item.file));
    const inspected = new Map();
    for (let offset = 0; offset < files.length; offset += 4) {
      signal?.throwIfAborted();
      await Promise.all(files.slice(offset, offset + 4).map(async file => {
        let target;
        try {
          target = sourcePath(workDir, file);
          const info = await fs.lstat(target);
          if (!info.isFile() || info.isSymbolicLink() || info.size === 0) throw failure('media_unavailable', '素材不可用');
        } catch {
          inspected.set(file, { missing: true });
          return;
        }
        if (!probeFiles.has(file)) { inspected.set(file, {}); return; }
        try { inspected.set(file, await visuals.probe(target, { signal, timeout: 8_000 })); }
        catch { inspected.set(file, { unreadable: true }); }
      }));
    }
    signal?.throwIfAborted();
    const brokenCount = media.filter(item => !item.file || inspected.get(item.file)?.missing).length;
    if (brokenCount) issues.push(issue('error', 'missing_media', `${brokenCount} 个音视频或图片片段的素材不可用。`));
    const unverifiedSourceCount = [...inspected.values()].filter(item => item.unreadable).length;
    if (unverifiedSourceCount) issues.push(issue('error', 'media_unreadable', `${unverifiedSourceCount} 份音视频素材无法读取实际媒体信息。`));
    const audibleClipCount = media.filter(item => valid(item) && !item.muted && inspected.get(item.file)?.hasAudio === true).length;
    const mutedClipCount = media.filter(item => item.muted && inspected.get(item.file)?.hasAudio === true).length;
    const checkableSources = media.filter(item => !item.automation && valid(item) && inspected.get(item.file)?.duration > 0);
    const overrunCount = checkableSources.filter(item => item.sourceStart < 0 || !(item.playbackRate > 0)
      || item.sourceStart + item.duration * item.playbackRate > inspected.get(item.file).duration + 0.12).length;
    if (overrunCount) issues.push(issue('error', 'source_bounds', `${overrunCount} 个片段的入点或出点超出当前素材。`));
    if (!audibleClipCount) issues.push(issue('review', 'no_active_audio', '主时间线未发现可参与混音的音轨。请确认是否有意静音，或声音位于嵌套合成。'));
    if (composition.sceneCount) issues.push(issue('review', 'nested_scene', `有 ${composition.sceneCount} 个嵌套合成，需抽查合成帧和导出混音。`));
    const sources = [...inspected.values()].filter(item => item.width > 0 && item.height > 0);
    const lowResolutionSourceCount = sources.filter(item => Math.min(item.width, item.height) < Math.min(composition.width, composition.height)).length;
    if (lowResolutionSourceCount) issues.push(issue('review', 'source_resolution', `${lowResolutionSourceCount} 份视频素材的短边小于成片，画质需以实际画面为准。`));
    const exportId = input.exportId === undefined ? undefined : safeId(input.exportId);
    const exported = (await listSavedExports(store, editId)).find(item => item.inputRevision === input.expectedRevision
      && item.status === 'complete' && item.format === 'mp4' && (!exportId || item.exportId === exportId));
    let exportCheck = { status: 'not_checked' };
    if (exportId && !exported) issues.push(issue('error', 'export_not_ready', '指定导出尚未完成，或不属于当前剪辑版本。'));
    if (exported) {
      const { file } = await savedExport(store, editId, exported.exportId);
      let metadata;
      try {
        await assertPlainTree(path.dirname(file));
        const info = await fs.lstat(file);
        if (!info.isFile() || info.size === 0) throw failure('export_not_ready', '导出文件不可用');
        metadata = await visuals.probe(file, { signal, timeout: 8_000 });
      } catch {
        exportCheck = { status: 'unreadable', exportId: exported.exportId, inputRevision: exported.inputRevision };
        issues.push(issue('error', 'export_unreadable', '当前版本的导出记录已完成，但实际 MP4 无法读取。'));
      }
      if (metadata) {
        exportCheck = { status: 'checked', exportId: exported.exportId, inputRevision: exported.inputRevision,
          width: metadata.width, height: metadata.height, duration: metadata.duration, fps: metadata.fps, hasAudio: metadata.hasAudio };
        if (!metadata.width || !metadata.height || Math.abs(metadata.duration - composition.duration) > 0.2) {
          issues.push(issue('error', 'export_timing', '导出文件缺少有效画面，或实际时长与项目不一致。'));
        }
        const layout = exported.aspectRatio && deliveryLayouts[exported.aspectRatio];
        if (layout && (metadata.width !== layout.width || metadata.height !== layout.height)) {
          issues.push(issue('error', 'export_aspect', '实际导出尺寸与指定比例不一致。'));
        }
        if (audibleClipCount && !metadata.hasAudio) issues.push(issue('error', 'export_audio', '工程有启用的音轨，实际导出文件缺少音频流。'));
        if (metadata.hasAudio && metadata.duration > 0) {
          const sampleDuration = Math.min(3, metadata.duration / 3);
          const sampleTimes = [0, round((metadata.duration - sampleDuration) / 2), round(metadata.duration - sampleDuration)];
          const audioSamples = (await Promise.all(sampleTimes.map(time => visuals.audioSample(file, time, sampleDuration,
            { signal, timeout: 8_000 }).catch(() => null)))).filter(Boolean);
          exportCheck.audioSamples = audioSamples;
          if (audioSamples.length < sampleTimes.length) issues.push(issue('review', 'audio_sample_partial', '部分导出混音抽样无法解码。'));
          if (audioSamples.length && audioSamples.every(sample => sample.peakDb < -55)) {
            issues.push(issue('review', 'audio_samples_quiet', '导出文件开头、中段、结尾的成功抽样都接近静音，请核实是否符合预期。'));
          }
          if (audioSamples.some(sample => sample.peakDb >= -0.1)) issues.push(issue('review', 'audio_peak', '抽样峰值接近 0 dBFS，需要听检是否有失真。'));
        }
      }
    }
    signal?.throwIfAborted();
    await store.locked(editId, async () => { await owned.history.flush(); await assertRevision(); });
    return {
      editId, revision: input.expectedRevision, composition, subtitles, previewTimes, issues, export: exportCheck,
      video: { probedSourceCount: sources.length, lowResolutionSourceCount },
      audio: { sourceCount: probeFiles.size - Number(probeFiles.has('')), audibleClipCount, mutedClipCount, unverifiedSourceCount,
        coverage: '检查素材音频流和时间线静音/音量设置。有本版本 MP4 时另做短时混音峰值抽样，仍需听检口播与字幕、切点、音乐的配合。' },
      platformLayout: { portrait: fittedLayout(deliveryLayouts['9:16']), landscape: fittedLayout(deliveryLayouts['16:9']) },
    };
  }
  return { check };
}
