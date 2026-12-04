import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseHTML } from 'linkedom';
import { assertPlainTree, failure, sourcePath } from './project-store.mjs';

const decode = promisify(execFile);
const sampleRate = 8000;
const step = 0.01;
const stepSamples = sampleRate * step;
const timestamp = seconds => Math.round(seconds * 1000) / 1000;

export function detectMusicOnsets(pcm) {
  const envelope = [];
  let low = 0, smooth = 0;
  for (let offset = 0; offset + stepSamples * 2 <= pcm.length; offset += stepSamples * 2) {
    let bass = 0, broad = 0;
    for (let sample = offset; sample < offset + stepSamples * 2; sample += 2) {
      const x = pcm.readInt16LE(sample) / 32768;
      low += (x - low) * .105;
      bass += low * low;
      broad += x * x;
    }
    const power = Math.log1p(bass * 55) * .74 + Math.log1p(broad * 16) * .26;
    envelope.push(Math.max(0, power - smooth));
    smooth += (power - smooth) * .32;
  }
  const sorted = envelope.slice().sort((a, b) => a - b);
  const threshold = Math.max(.07, sorted[Math.floor(sorted.length * .87)] || 0);
  const peaks = [];
  for (let i = 2; i < envelope.length - 2; i++) {
    const strength = envelope[i];
    if (strength < threshold || strength < Math.max(envelope[i - 2], envelope[i - 1], envelope[i + 1], envelope[i + 2])) continue;
    const last = peaks.at(-1);
    if (last && i - last.bin < 12) {
      if (strength > last.strength) peaks[peaks.length - 1] = { bin: i, strength };
    } else peaks.push({ bin: i, strength });
  }
  const pulses = new Float32Array(envelope.length);
  for (const { bin, strength } of peaks) pulses[bin] = strength;
  const power = peaks.reduce((sum, peak) => sum + peak.strength ** 2, 0);
  let fit = null;
  for (let lag = 33; lag <= 93 && peaks.length >= 6; lag++) {
    let matches = 0, score = 0, period = 0;
    for (const { bin, strength } of peaks) {
      let best = 0, delta = 0;
      for (let i = -3; i <= 3; i++) {
        const weight = (pulses[bin + lag + i] || 0) * (1 - .09 * Math.abs(i));
        if (weight > best) { best = weight; delta = i; }
      }
      if (!best) continue;
      matches++;
      const match = strength * best;
      score += match;
      period += match * (lag + delta);
    }
    const confidence = score / power;
    const weighted = confidence * (lag < 43 || lag > 82 ? .91 : 1);
    if (matches >= 4 && (!fit || weighted > fit.weighted)) fit = { lag: period / score, confidence, weighted };
  }
  const pulseBpm = fit?.confidence >= .2 ? 60 / (fit.lag * step) : null;
  const metricalBpm = pulseBpm > 145 ? pulseBpm / 2 : pulseBpm;
  return {
    estimatedBpm: metricalBpm === null ? null : Math.round(metricalBpm * 10) / 10,
    ...(pulseBpm !== null && pulseBpm !== metricalBpm ? { alternateBpm: Math.round(pulseBpm * 10) / 10 } : {}),
    pulseConfidence: fit ? Math.round(fit.confidence * 100) / 100 : 0,
    onsets: peaks.map(({ bin, strength }) => ({ offset: timestamp(bin * step), strength: Math.round(strength * 100) / 100 })),
  };
}

export async function readMusicBeats(store, editId, input, owned) {
  return store.locked(editId, async () => {
    await owned.history.flush();
    const work = store.workDir(editId);
    await assertPlainTree(work);
    const { revision } = await store.state(editId);
    if (input.expectedRevision !== undefined && input.expectedRevision !== revision) {
      throw failure('revision_conflict', '工程已变化，请重新读取配乐', 409);
    }
    const { document } = parseHTML(await fs.readFile(path.join(work, 'index.html'), 'utf8'));
    const audio = document.getElementById(input.clipId);
    if (audio?.tagName !== 'AUDIO' || !audio.classList.contains('clip')) throw failure('music_clip_required', '请选择时间线的配乐片段', 400);
    const file = audio.getAttribute('src');
    const sourceStart = Number(audio.getAttribute('data-media-start') || 0);
    const timelineStart = Number(audio.getAttribute('data-start') || 0);
    const placedDuration = Number(audio.getAttribute('data-duration'));
    const playbackRate = Number(audio.getAttribute('data-playback-rate') || 1);
    if (playbackRate !== 1) throw failure('music_speed_unsupported', '变速配乐无法直接按原速推算切点', 400);
    if (!file || !Number.isFinite(placedDuration) || placedDuration <= 0 || !Number.isFinite(sourceStart) || sourceStart < 0
      || !Number.isFinite(timelineStart) || timelineStart < 0) throw failure('invalid_clip_time', '配乐区间无效', 400);
    const duration = Math.min(placedDuration, 75);
    const { stdout } = await decode(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', [
      '-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe',
      '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,mp3,wav,ogg,aac,flac',
      '-ss', String(sourceStart), '-i', sourcePath(work, file), '-t', String(duration),
      '-map', '0:a:0', '-vn', '-ac', '1', '-ar', String(sampleRate), '-f', 's16le', 'pipe:1',
    ], { encoding: 'buffer', timeout: 25_000, maxBuffer: 2 * 1024 * 1024, windowsHide: true });
    if (stdout.length < sampleRate * 4) throw failure('music_too_short', '可分析的配乐不足两秒', 400);
    const result = detectMusicOnsets(stdout);
    const onsets = result.onsets.slice().sort((a, b) => b.strength - a.strength).slice(0, 64).sort((a, b) => a.offset - b.offset);
    return {
      editId, revision, clipId: audio.id, file, label: audio.getAttribute('data-label'),
      sourceStart, timelineStart, analyzedDuration: timestamp(stdout.length / (sampleRate * 2)),
      estimatedBpm: result.estimatedBpm, ...(result.alternateBpm ? { alternateBpm: result.alternateBpm } : {}), pulseConfidence: result.pulseConfidence,
      strongHits: onsets.map(hit => ({ sourceTime: timestamp(sourceStart + hit.offset), timelineTime: timestamp(timelineStart + hit.offset), strength: hit.strength })),
      note: '瞬态来自本机对当前配乐实际波形的测量。BPM 为估计，可能呈半速或倍速。瞬态用于寻找候选切点，小节位置需结合音乐判断。',
    };
  });
}
