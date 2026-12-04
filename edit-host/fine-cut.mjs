import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { parseHTML } from 'linkedom';
import { atomicProjectSource, failure, sourcePath } from './project-store.mjs';
import { ensureHfIds } from './hyperframes.mjs';
import { readTranscriptCutWords } from './source-transcripts.mjs';

const epsilon = .002;
const minimumSlice = .198;
const round = n => Math.round(n * 1_000_000) / 1_000_000;
const overlaps = (a, b, c, d) => Math.min(b, d) - Math.max(a, c) > epsilon;
const normalizedFile = file => String(file || '').replace(/^(\.\/)+/, '');
const invalid = message => failure('invalid_fine_cut', message, 409);

function time(node, key, fallback) {
  const value = node.getAttribute(key);
  const parsed = value == null ? fallback : value.trim() ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < 0) throw invalid('时间线片段含无效时间参数');
  return parsed;
}

function setTiming(node, start, duration) {
  node.setAttribute('data-start', String(round(start)));
  node.setAttribute('data-duration', String(round(duration)));
  if (node.hasAttribute('data-end')) node.setAttribute('data-end', String(round(start + duration)));
}

function isCaption(node) {
  return node.tagName === 'DIV' && (node.getAttribute('data-track-kind') === 'captions'
    || ['subtitle','caption'].includes(node.getAttribute('data-timeline-role')) || node.matches('.subtitle,.caption'));
}

/** Compute the complete program before publishing one atomic native mutation. */
export function compileFineCut(html, input) {
  if (!Array.isArray(input?.cuts) || !input.cuts.length || input.cuts.length > 30) throw invalid('请提供已验证的切点列表');
  const { document } = parseHTML(html);
  const root = document.querySelector('[data-composition-id="main"]');
  if (!root) throw invalid('未找到主画面');
  const nodes = [...root.querySelectorAll('.clip')];
  const byId = new Map();
  for (const node of nodes) {
    if (!node.id || byId.has(node.id) || node.parentElement !== root) throw invalid('片段缺少唯一标识或位于嵌套合成中');
    const start = time(node, 'data-start'), duration = time(node, 'data-duration');
    if (duration <= epsilon || node.hasAttribute('data-end') && Math.abs(start + duration - time(node,'data-end')) > epsilon) {
      throw invalid('时间线片段长度无法验证');
    }
    byId.set(node.id, { node, start, duration, end: start + duration });
  }
  const movie = [...byId.values()].filter(({ node }) => node.tagName === 'VIDEO' && time(node, 'data-track-index', 0) === 0).sort((a, b) => a.start - b.start);
  let end = 0;
  for (const original of movie) {
    const { node } = original;
    if (Math.abs(original.start - end) > epsilon || time(node, 'data-playback-rate', 1) !== 1 || time(node, 'data-playback-start', 0) !== 0
      || ['data-automation','data-keyframes','data-trim-in','data-trim-out'].some(name => node.hasAttribute(name)) || node.querySelector('[id]')) {
      throw invalid('视频主轨含重叠、空隙或复杂变速，不能自动批量精剪');
    }
    end = original.end;
  }
  if (!movie.length || Math.abs(time(root, 'data-duration') - end) > epsilon) throw invalid('主轨与成片时长不一致');
  const primary = new Set(movie.map(clip => clip.node.id));
  const sorted = input.cuts.map(cut => {
    const clip = byId.get(cut?.clipId);
    if (!clip || !primary.has(cut.clipId) || normalizedFile(cut.file) !== normalizedFile(clip.node.getAttribute('src'))
      || ![cut.timelineStart,cut.timelineEnd,cut.sourceStart,cut.sourceEnd].every(Number.isFinite)
      || cut.timelineEnd - cut.timelineStart < .218 || cut.timelineStart - clip.start < minimumSlice || clip.end - cut.timelineEnd < minimumSlice) {
      throw invalid('切点越过当前镜头保留区间');
    }
    const sourceStart = time(clip.node, 'data-media-start', 0);
    if (Math.abs(cut.sourceStart - sourceStart - (cut.timelineStart - clip.start)) > epsilon
      || Math.abs(cut.sourceEnd - sourceStart - (cut.timelineEnd - clip.start)) > epsilon) {
      throw invalid('时间线与原素材切点不匹配');
    }
    return { clipId: cut.clipId, start: cut.timelineStart, end: cut.timelineEnd };
  }).sort((a, b) => a.start - b.start);
  if (sorted.some((cut, index) => index && cut.start < sorted[index - 1].end + minimumSlice)) throw invalid('切点之间剩余长度不足');
  const retime = clock => clock - sorted.reduce((offset, cut) => offset + Math.min(cut.end - cut.start, Math.max(0, clock - cut.start)), 0);

  for (const { node, start, end } of byId.values()) {
    if (primary.has(node.id)) continue;
    const startAfter = retime(start), endAfter = retime(end);
    const touches = sorted.some(cut => overlaps(start, end, cut.start, cut.end));
    if (touches && (!isCaption(node) || endAfter - startAfter <= epsilon)) throw invalid('切点会覆盖字幕、音轨或特效，请保留该区间或单独审片');
    if (Math.abs(startAfter - start) > 1e-6 || Math.abs(endAfter - end) > 1e-6) setTiming(node, startAfter, endAfter - startAfter);
  }

  const joins = [];
  for (const { node, start, end } of movie) {
    const cuts = sorted.filter(cut => cut.clipId === node.id);
    if (!cuts.length) {
      if (Math.abs(retime(start) - start) > 1e-6) setTiming(node, retime(start), end - start);
      continue;
    }
    const originalSourceStart = time(node, 'data-media-start', 0);
    const keep = [{ start, end: cuts[0].start }, ...cuts.map((cut, index) => ({ start: cut.end, end: cuts[index + 1]?.start ?? end }))];
    let previous = node;
    keep.forEach((part, index) => {
      const kept = index ? node.cloneNode(true) : node;
      if (index) {
        kept.id = `fine_${crypto.randomUUID().replaceAll('-', '')}`;
        kept.removeAttribute('data-hf-id');
        previous.after(kept);
      }
      setTiming(kept, retime(part.start), part.end - part.start);
      kept.setAttribute('data-media-start', String(round(originalSourceStart + part.start - start)));
      previous = kept;
    });
    for (const cut of cuts) joins.push(round(retime(cut.start)));
  }
  const duration = round(retime(end));
  if (duration <= 0) throw invalid('精剪后没有可播放的内容');
  root.setAttribute('data-duration', String(duration));
  return { html: ensureHfIds(document.toString()), duration, cuts: sorted.length, removedSeconds: round(end - duration), joins };
}

export async function applyFineCut(store, owned, editId, input) {
  const entry = sourcePath(store.workDir(editId), 'index.html');
  const { html, ...result } = compileFineCut(await fs.readFile(entry, 'utf8'), input);
  const history = await owned.history.beginWindow({ kind: 'agent', name: 'Seal' }, `口播精剪 · ${result.cuts} 处`);
  try { await atomicProjectSource(store, editId, 'index.html', html); }
  finally { await history.close(); }
  return result;
}

const isMedia = node => ['VIDEO', 'AUDIO'].includes(node.tagName);
const protectedTiming = '[data-automation],[data-keyframes],[data-trim-in],[data-trim-out],'
  + '[data-link],[data-hf-audio-fx],[data-hf-audio-automation],[data-hf-audio-carve],'
  + '[data-fade-in],[data-fade-out],[data-transition-label],[data-composition-src]';

export function compileTranscriptCut(html, { file, clipId, words, lockedTracks }) {
  const { document } = parseHTML(html);
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  if (!root) throw invalid('没有找到当前时间线。');
  if (!Array.isArray(lockedTracks) || lockedTracks.length > 1000 || lockedTracks.some(track => !/^\d{1,6}$/.test(track))) {
    throw invalid('无法核对锁定的轨道，请重新打开时间线。');
  }
  const ids = new Set();
  const clips = [...root.querySelectorAll('.clip, [data-start]')].map(node => {
    if (!node.id || ids.has(node.id) || node.parentElement !== root) throw invalid('当前合成有无法安全改动的嵌套片段。');
    ids.add(node.id);
    const start = time(node, 'data-start', 0);
    const duration = time(node, 'data-duration', node.hasAttribute('data-end') ? time(node, 'data-end') - start : NaN);
    const end = start + duration;
    if (duration <= epsilon || node.hasAttribute('data-end') && Math.abs(end - time(node, 'data-end')) > epsilon) {
      throw invalid('当前时间线片段的时长无法核对。');
    }
    return { node, start, end, duration, track: String(time(node, 'data-track-index', 0)) };
  });
  const target = clips.find(({ node }) => node.id === clipId || node.getAttribute('data-hf-id') === clipId);
  if (!target || !isMedia(target.node) || normalizedFile(target.node.getAttribute('src')) !== file
    || target.node.matches('[hidden],[data-hf-hidden="true"]')) throw invalid('选中的词已经不在当前时间线，请重新选择。');
  function sourceTiming(node) {
    const rate = time(node, 'data-playback-rate', 1);
    const inPoint = time(node, 'data-playback-start', time(node, 'data-media-start', 0));
    if (rate <= 0 || node.hasAttribute('data-playback-start') && node.hasAttribute('data-media-start')
      && Math.abs(inPoint - time(node, 'data-media-start')) > epsilon) throw invalid('这段素材的变速或入点无法核对。');
    return { rate, inPoint };
  }
  const { rate, inPoint } = sourceTiming(target.node);
  if (words.start < inPoint - epsilon || words.end > inPoint + target.duration * rate + epsilon) {
    throw invalid('选中的词已经被裁掉一部分，请选择当前时间线上的完整词。');
  }
  const start = Math.max(target.start, target.start + (words.start - inPoint) / rate);
  const end = Math.min(target.end, target.start + (words.end - inPoint) / rate);
  const removed = end - start;
  if (removed < .025) throw invalid('选中的词太短，请连同相邻词一起选中。');
  const retime = value => value - Math.min(removed, Math.max(0, value - start));
  const duration = time(root, 'data-duration', Math.max(0, ...clips.map(clip => clip.end)));
  if (clips.some(clip => clip.end > duration + epsilon) || duration - removed <= epsilon) throw invalid('裁剪后的有效时间线时长无法确认。');
  const protectedIds = new Set(clips.flatMap(({ node }) => ['data-mengyang-eva-target', 'data-mengyang-eva-outgoing',
    'data-mengyang-shotcraft-incoming', 'data-mengyang-shotcraft-outgoing'].map(name => node.getAttribute(name)).filter(Boolean)));

  for (const { node, start: from, end: to, duration: length, track } of clips) {
    if (to <= start + 1e-6) continue;
    if (lockedTracks.includes(track)) throw invalid('这次剪词会移动锁定轨道，请先解锁。');
    if (from >= end - 1e-6) { setTiming(node, retime(from), length); continue; }
    if (protectedIds.has(node.id) || node.matches(protectedTiming) || node.querySelector('[id]')) {
      throw invalid('选词区间与绑定的转场、变速或关键帧重叠，无法安全剪切。');
    }
    if (node !== target.node && retime(to) - retime(from) <= epsilon) {
      throw invalid('剪掉这段话会同时移除其它轨道的内容，请先调整其位置。');
    }
    if (!isMedia(node)) {
      if (!isCaption(node) && node.tagName !== 'IMG') throw invalid('选词区间与动效重叠，请先调整动效位置。');
      setTiming(node, retime(from), retime(to) - retime(from));
      continue;
    }
    const media = sourceTiming(node);
    const keep = [{ from, to: Math.min(to, start) }, { from: Math.max(from, end), to }].filter(part => part.to - part.from > 1e-6);
    if (!keep.length) { node.remove(); continue; }
    if (keep.some(part => part.to - part.from < .025)) throw invalid('这次剪词会在接缝留下不到一帧的片段，请调整选词。');
    for (const [index, part] of keep.entries()) {
      const kept = index ? node.cloneNode(true) : node;
      if (index) {
        kept.id = `word_${crypto.randomUUID().replaceAll('-', '')}`;
        kept.removeAttribute('data-hf-id');
        node.after(kept);
      }
      setTiming(kept, retime(part.from), part.to - part.from);
      kept.removeAttribute('data-playback-start');
      kept.setAttribute('data-media-start', String(round(media.inPoint + (part.from - from) * media.rate)));
    }
  }
  if (!root.querySelector('.clip')) throw invalid('剪词后没有可播放的片段。');
  const nextDuration = round(duration - removed);
  root.setAttribute('data-duration', String(nextDuration));
  return { html: ensureHfIds(document.toString()), duration: nextDuration, removedSeconds: round(removed), join: round(start), count: words.count };
}

export async function applyTranscriptCut(store, owned, editId, input) {
  const words = await readTranscriptCutWords(store, editId, input);
  const source = await fs.readFile(sourcePath(store.workDir(editId), 'index.html'), 'utf8');
  const { html, ...result } = compileTranscriptCut(source, { file: input.file, clipId: input.clipId, words, lockedTracks: input.lockedTracks });
  const history = await owned.history.beginWindow({ kind: 'person', name: 'You' }, '逐字稿剪词');
  try { await atomicProjectSource(store, editId, 'index.html', html); }
  finally { await history.close(); }
  return result;
}
