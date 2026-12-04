import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { assertPlainTree, failure, safeId, sourcePath } from './project-store.mjs';
import { detectMusicOnsets } from './music-beats.mjs';

const execute = promisify(execFile);
const scanLimitSeconds = 900;
const sceneThreshold = 10;
const framesPattern = /^frame:\d+\s+pts:-?\d+\s+pts_time:(-?[\d.eE+-]+)$/;
const measuredFields = new Map([
  ['lavfi.scd.score', 'score'], ['lavfi.scd.mafd', 'difference'],
  ['lavfi.signalstats.YAVG', 'luma'], ['lavfi.signalstats.SATAVG', 'saturation'],
  ['lavfi.signalstats.UAVG', 'chromaBlue'], ['lavfi.signalstats.VAVG', 'chromaRed'],
]);
const round = value => Math.round(value * 1000) / 1000;
const average = values => values.length ? round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return round(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2);
}

export function parseReferenceSamples(text) {
  const samples = [];
  let sample;
  for (const row of text.split(/\r?\n/)) {
    const line = row.trim();
    if (line.startsWith('frame:')) {
      const time = Number(framesPattern.exec(line)?.[1]);
      sample = Number.isFinite(time) && time >= 0 ? { time } : undefined;
      if (sample) samples.push(sample);
      continue;
    }
    if (!sample) continue;
    const delimiter = line.indexOf('=');
    if (delimiter < 0) continue;
    const name = measuredFields.get(line.slice(0, delimiter));
    if (!name) continue;
    const value = Number(line.slice(delimiter + 1));
    if (Number.isFinite(value)) sample[name] = value;
  }
  return samples.filter(frame => Number.isFinite(frame.score) && Number.isFinite(frame.luma));
}

function transitionCandidates(samples, duration, sampleRate) {
  const candidates = [];
  for (const frame of samples) {
    if (frame.score < sceneThreshold || frame.time < 1 / sampleRate || frame.time >= duration - 1 / sampleRate) continue;
    const last = candidates.at(-1);
    const cue = { time: round(frame.time), score: round(frame.score),
      inspectionTimes: [round(Math.max(0, frame.time - 2 / sampleRate)), round(Math.min(duration - 1 / sampleRate, frame.time + 2 / sampleRate))] };
    if (last && frame.time - last.time <= .22) {
      if (cue.score > last.score) candidates[candidates.length - 1] = cue;
    } else {
      candidates.push(cue);
    }
  }
  return candidates;
}

function listShots(samples, cuts, duration) {
  let cursor = 0;
  const shots = [];
  const bounds = [0, ...cuts.map(entry => entry.time), duration];
  for (let index = 0; index < bounds.length - 1; index++) {
    const start = bounds[index], end = bounds[index + 1];
    const measured = [];
    while (cursor < samples.length && samples[cursor].time < end) measured.push(samples[cursor++]);
    const values = key => measured.map(frame => frame[key]).filter(Number.isFinite);
    shots.push({ number: index + 1, start: round(start), end: round(end), duration: round(end - start),
      reviewTime: round(start + (end - start) / 2), measurements: { sampleCount: measured.length,
        luma: average(values('luma')), saturation: average(values('saturation')),
        chromaBlue: average(values('chromaBlue')), chromaRed: average(values('chromaRed')),
        medianPixelChange: median(values('difference')) } });
  }
  return shots;
}

function audioEvidence(pcm) {
  let sum = 0;
  let peak = 0;
  for (let offset = 0; offset + 1 < pcm.length; offset += 2) {
    const sample = pcm.readInt16LE(offset) / 32768;
    sum += sample * sample;
    peak = Math.max(peak, Math.abs(sample));
  }
  const { estimatedBpm, pulseConfidence, onsets } = detectMusicOnsets(pcm);
  const db = value => value > 0 ? round(20 * Math.log10(value)) : null;
  return { state: 'measured_mixed_track', coveredSeconds: round(pcm.length / 16_000),
    rmsDbfs: pcm.length ? db(Math.sqrt(sum / (pcm.length / 2))) : null, peakDbfs: db(peak),
    estimatedPulseBpm: pulseConfidence >= .3 ? estimatedBpm : null, pulseConfidence, onsets };
}

function soundAlignment(cuts, onsets) {
  let index = 0;
  return cuts.flatMap(cut => {
    while (index + 1 < onsets.length && onsets[index + 1].offset <= cut.time) index++;
    const nearby = [onsets[index], onsets[index + 1]].filter(Boolean)
      .sort((a, b) => Math.abs(a.offset - cut.time) - Math.abs(b.offset - cut.time))[0];
    if (!nearby || Math.abs(nearby.offset - cut.time) > .12) return [];
    return [{ cut: cut.time, audioOnset: nearby.offset, delta: round(nearby.offset - cut.time) }];
  });
}

function sameSource(a, b) {
  return b.isFile() && a.dev === b.dev && a.ino === b.ino && a.size === b.size
    && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
}

export function createReferenceAnalysis(store, visuals) {
  const active = new Set();
  const probe = async (file, seconds, extra, options) => {
    try {
      const { stdout } = await execute(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', [
        '-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe',
        '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm',
        '-threads', '2', '-i', file, '-t', String(seconds), ...extra,
      ], { maxBuffer: 20 * 1024 * 1024, timeout: 180_000, windowsHide: true, ...options });
      return stdout;
    } catch (error) {
      if (options.signal?.aborted) throw failure('reference_analysis_cancelled', '参考拆解已停止', 499);
      if (error.killed) throw failure('reference_analysis_timeout', '本机拆解超时。可先使用较短的参考片段。', 504);
      throw failure('reference_decode_failed', '本机无法读取参考视频的数据，请确认素材完整并可播放。', 422);
    }
  };
  async function analyze(editId, input, owned, options = {}) {
    if (typeof input?.file !== 'string' || !/^assets\/.+\.(mp4|mov|m4v|webm|mkv)$/i.test(input.file)) {
      throw failure('reference_video_required', '请从当前工程的媒体池中引用一条已经导入的参考视频');
    }
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) {
      throw failure('reference_revision_required', '请先读取当前时间线版本再拆解参考视频');
    }
    if (input.operationId !== undefined) safeId(input.operationId);
    if (active.size >= 2) throw failure('reference_analysis_busy', '参考分析正在运行，请等已有任务结束后重试', 409);
    const cancellation = new AbortController();
    const signal = options.signal ? AbortSignal.any([options.signal, cancellation.signal]) : cancellation.signal;
    active.add(cancellation);
    try {
      const workspace = store.workDir(editId);
      const file = sourcePath(workspace, input.file);
      const current = await store.state(editId);
      if (current.revision !== input.expectedRevision) throw failure('revision_conflict', '工程已变化，请重新读取时间线', 409);
      // visuals.info already validates the project tree, media kind, bound
      // resource hash and expected revision before its result can be reused.
      await assertPlainTree(workspace);
      const before = await fs.lstat(file).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        throw failure('reference_file_missing', '参考视频已不在当前工程中，请重新选择', 404);
      });
      if (!before.isFile()) throw failure('reference_video_missing', '参考素材不是工程内的视频文件', 422);
      const metadata = await visuals.info(editId, { file: input.file, expectedRevision: input.expectedRevision }, owned, { signal }).catch(error => {
        if (signal.aborted) throw failure('reference_analysis_cancelled', '参考拆解已停止', 499);
        if (error.reason) throw error;
        throw failure('reference_decode_failed', '本机无法读取参考视频的数据，请确认素材完整并可播放。', 422);
      });
      if (!metadata.width || !metadata.height || !metadata.duration) throw failure('reference_video_missing', '参考素材没有可读取的视频画面', 422);
      if (signal.aborted) throw failure('reference_analysis_cancelled', '参考拆解已停止', 499);
      const seconds = Math.min(metadata.duration, scanLimitSeconds);
      const sampleRate = Math.max(4, Math.min(12, Math.ceil(metadata.fps || 12)));
      const visualOutput = probe(file, seconds, ['-map', '0:v:0', '-an', '-sn', '-filter_threads', '2', '-vf',
        'fps=' + sampleRate + ':start_time=0,scale=320:320:force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p,scdet=t='
        + sceneThreshold + ",signalstats,metadata=mode=print:file='pipe\\:1'", '-f', 'null', '-'], { encoding: 'utf8', signal });
      const audioOutput = metadata.hasAudio
        ? probe(file, seconds, ['-map', '0:a:0', '-vn', '-sn', '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1'], { encoding: 'buffer', signal })
        : Promise.resolve(null);
      let frames, pcm;
      try { [frames, pcm] = await Promise.all([visualOutput, audioOutput]); }
      catch (error) {
        cancellation.abort();
        await Promise.allSettled([visualOutput, audioOutput]);
        throw error;
      }
      const samples = parseReferenceSamples(frames).filter(frame => frame.time < seconds);
      if (!samples.length) throw failure('reference_frames_missing', '参考视频没有可分析的画面', 422);
      const cuts = transitionCandidates(samples, seconds, sampleRate);
      const shots = listShots(samples, cuts, seconds);
      const { onsets = [], ...audio } = pcm ? audioEvidence(pcm) : { state: 'no_audio_track' };
      const alignment = soundAlignment(cuts, onsets);
      const { revision } = await store.locked(editId, async () => {
        await owned.history.flush();
        const state = await store.state(editId);
        if (state.revision !== input.expectedRevision) throw failure('revision_conflict', '分析期间时间线有改动，请读取新版本后重试', 409);
        const after = await fs.lstat(file);
        if (!sameSource(before, after)) throw failure('reference_source_changed', '参考文件在分析期间发生变化，请重新导入', 409);
        return state;
      });
      const digest = metadata.source?.sha256 ?? metadata.localFile?.sha256;
      const profileId = 'reference_' + crypto.createHash('sha256').update(JSON.stringify([digest, seconds, sampleRate])).digest('hex').slice(0, 24);
      return { profileId, revision, source: { file: input.file, sha256: digest, duration: metadata.duration,
        width: metadata.width, height: metadata.height, fps: metadata.fps, hasAudio: metadata.hasAudio },
      coverage: { analyzedSeconds: round(seconds), complete: metadata.duration <= scanLimitSeconds, frameSamples: samples.length,
        sampleRate, listedShots: Math.min(200, shots.length), shotCandidates: shots.length },
      shots: shots.slice(0, 200),
      styleProfile: { format: metadata.width === metadata.height ? 'square' : metadata.width > metadata.height ? 'landscape' : 'portrait',
        openingShotSeconds: shots[0].duration, typicalShotSeconds: median(shots.map(shot => shot.duration)),
        sceneChangeCandidatesPerMinute: round(cuts.length * 60 / seconds),
        appearance: { luma: average(samples.map(frame => frame.luma)), saturation: average(samples.map(frame => frame.saturation)) },
        audio: { ...audio, onsetCount: onsets.length }, cutsNearAudioOnsets: alignment.length },
      evidence: { sceneChangeThreshold: sceneThreshold, transitionCandidates: cuts.slice(0, 199),
        audioOnsets: onsets.slice(0, 240), soundAlignment: alignment.slice(0, 199),
        review: '使用 edit_view 按 shots.reviewTime 或切点前后的 inspectionTimes 核对构图、运镜、文字和转场，均为原素材时间。' },
      limitations: [
        '画面变化只标为切点或转场候选。闪白、快速运动和同景跳切需要看图复核。',
        '本机统计颜色和像素变化。实拍或生成来源、字体名称、花字动画、叠加层与运镜方向需逐镜目视判断。',
        '声音时点和节拍来自混合音轨，只是候选。对白、人声来源、配乐和音效未作分轨，不能据此认定。',
        ...(metadata.duration > scanLimitSeconds ? ['本次扫描覆盖前 15 分钟。'] : []),
        ...(shots.length > 200 || onsets.length > 240 ? ['明细为限量摘录，时长、统计和候选总数按已测范围计算。'] : []),
      ] };
    } finally {
      active.delete(cancellation);
    }
  }
  return { analyze, busy: () => active.size, close: () => { for (const controller of active) controller.abort(); } };
}
