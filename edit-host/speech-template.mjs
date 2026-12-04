import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { parseHTML } from 'linkedom';
import { atomicProjectSource, failure, sourcePath } from './project-store.mjs';
import { ensureHfIds } from './hyperframes.mjs';
import { addTalkingHeadPackaging } from './playable-templates.mjs';
import { talkingHeadStyles } from './talking-head-styles.mjs';

const time = value => Math.round(value * 1000) / 1000;
const overlap = (a, b) => Math.min(a.end, b.end) - Math.max(a.start, b.start);
const tokens = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

async function sourceClip(store, editId, clipId) {
  if (typeof clipId !== 'string' || clipId.length > 256) throw failure('speech_source_required', '请拖入或在时间线上选中一段口播视频');
  const dir = store.workDir(editId);
  const { document } = parseHTML(await fs.readFile(sourcePath(dir, 'index.html'), 'utf8'));
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  const clips = [...(root?.children || [])].filter(node => node.classList.contains('clip') || node.hasAttribute('data-start'));
  const clip = clips.find(node => node.id === clipId || node.getAttribute('data-hf-id') === clipId);
  if (clip?.tagName !== 'VIDEO') throw failure('speech_source_required', '请选中一个实际视频片段');
  const file = clip.getAttribute('src')?.replace(/^\.\//, '');
  if (!file || !/\.(mp4|m4v|mov|webm|mkv)$/i.test(file)) throw failure('speech_source_invalid', '请选择工程内已经导入的视频');
  sourcePath(dir, file);
  if (clip.hasAttribute('data-automation')) throw failure('speech_source_speed', '这段视频包含时间自动化，请选一段固定速度的视频');
  const start = Number(clip.getAttribute('data-start') ?? 0);
  const duration = Number(clip.getAttribute('data-duration') ?? Number(clip.getAttribute('data-end')) - start);
  const inPoint = Number(clip.getAttribute('data-playback-start') ?? clip.getAttribute('data-media-start') ?? 0);
  const rate = Number(clip.getAttribute('data-playback-rate') ?? 1);
  if (![start, duration, inPoint, rate].every(Number.isFinite) || start < 0 || inPoint < 0 || duration <= 0 || rate <= 0) {
    throw failure('speech_timing_invalid', '找不到视频的有效时间范围');
  }
  return { dir, document, root, clips, clip, file, start, duration, inPoint, rate };
}

export async function readSpeechTemplateSource(store, editId, input) {
  return store.locked(editId, async () => {
    const source = await sourceClip(store, editId, input.clipId);
    return { clipId: source.clip.id, file: source.file, revision: (await store.state(editId)).revision,
      silent: source.clip.getAttribute('data-has-audio') === 'false' || source.clip.hasAttribute('muted') || source.clip.getAttribute('data-volume') === '0' };
  });
}

function readTokenCues(segment) {
  return (Array.isArray(segment.tokens) ? segment.tokens : []).flatMap(word => {
    if (typeof word?.text !== 'string' || !word.text.trim() || !Number.isFinite(word.startMs) || !Number.isFinite(word.endMs)
      || word.endMs <= word.startMs || word.startMs < segment.startMs || word.endMs > segment.endMs) return [];
    return [{ start: word.startMs / 1000, end: word.endMs / 1000, text: word.text }];
  });
}

function speechCues(segments, range) {
  if (!Array.isArray(segments) || segments.length > 5000) throw failure('speech_cues_invalid', '口播转写分段无效或数量过多');
  return segments.flatMap(segment => {
    if (!Number.isFinite(segment?.startMs) || !Number.isFinite(segment.endMs) || typeof segment.text !== 'string') return [];
    const start = Math.max(range.start, segment.startMs / 1000);
    const end = Math.min(range.end, segment.endMs / 1000);
    const text = segment.text.replace(/\s+/g, ' ').trim().slice(0, 220);
    return end - start > .09 && tokens(text) ? [{ start, end, text, words: readTokenCues(segment) }] : [];
  }).sort((a, b) => a.start - b.start || a.end - b.end);
}

function chooseShort(cues, range) {
  if (range.end - range.start <= 45) return range;
  let best;
  for (let i = 0; i < cues.length; i++) {
    const startCue = cues[i];
    if (/^(然后|所以|而且|但是|这个|就是|and\b|but\b)/i.test(startCue.text)) continue;
    for (let j = i; j < cues.length && cues[j].end - startCue.start <= 45; j++) {
      const last = cues[j], duration = last.end - startCue.start;
      if (duration < 10) continue;
      const hook = /[？?]|为什么|怎么|如何|首先|\bhow\b|\bwhy\b/i.test(startCue.text) ? 5 : 0;
      const payoff = /[。！.!]$|总结|结论|所以|因此|\btherefore\b/i.test(last.text) ? 4 : 0;
      const stop = j + 1 < cues.length && cues[j + 1].start - last.end > .37 ? 2 : 0;
      const score = hook + payoff + stop - Math.abs(duration - 29) / 9;
      if (!best || score > best.score) best = { start: Math.max(range.start, startCue.start - .12), end: Math.min(range.end, last.end + .16), score };
    }
  }
  if (!best && cues[0] && cues[0].end - cues[0].start <= 45) {
    return { start: Math.max(range.start, cues[0].start - .12), end: Math.min(range.end, cues[0].end + .16) };
  }
  if (!best) throw failure('speech_short_unavailable', '识别结果里没有可单独剪成短片的完整口播段，请选一段较短的视频');
  return best;
}

export function planSpeechTemplate({ templateId, inPoint, duration, rate, segments, silences }) {
  const range = { start: inPoint, end: inPoint + duration * rate };
  const cues = speechCues(segments, range);
  if (!cues.length) throw failure('speech_missing', '选中片段内没有识别到口播，已保留原视频');
  const keep = templateId === 'talk-long-video-to-shorts' ? chooseShort(cues, range) : range;
  const clean = templateId !== 'talk-add-captions';
  const removals = [];
  if (clean) {
    const spoken = cues.flatMap(cue => cue.words.length ? cue.words.filter(word => tokens(word.text)) : [cue]);
    for (const silence of silences || []) {
      // Keep two short breaths. Only use measured low-level intervals, never
      // gaps inferred from the transcript alone.
      const atStart = silence.start <= keep.start + .025;
      const atEnd = silence.end >= keep.end - .025;
      const cut = {
        start: Math.max(keep.start, silence.start + (atStart ? 0 : .11 * rate)),
        end: Math.min(keep.end, silence.end - (atEnd ? 0 : .13 * rate)),
      };
      if (cut.end - cut.start < .25 * rate) continue;
      if (spoken.some(word => overlap(word, cut) > .065 * rate)) continue;
      removals.push({ ...cut, reason: 'pause' });
    }
    if (templateId === 'talk-speech-cleanup') {
      let last;
      for (const cue of cues.filter(cue => overlap(cue, keep) > 0)) {
        const phrase = tokens(cue.text);
        // Only complete, non-overlapping adjacent duplicates; shorter partial
        // takes and semantic corrections are kept for a manual review.
        if (last && phrase.length >= 8 && phrase === tokens(last.text) && cue.start >= last.end
          && cue.start - last.end < 2.2 && !cues.some(other => other !== last && overlap(other, last) > .05)) {
          removals.push({ start: last.start, end: last.end, reason: 'repeat' });
        }
        last = cue;
      }
    }
  }
  const shots = [];
  let cursor = keep.start;
  for (const cut of removals.sort((a, b) => a.start - b.start)) {
    const end = Math.min(keep.end, cut.end);
    if (end <= cursor) continue;
    if (cut.start > cursor) shots.push({ start: cursor, end: cut.start });
    cursor = end;
  }
  if (cursor < keep.end) shots.push({ start: cursor, end: keep.end });
  if (!shots.length || shots.length > 2000) throw failure('speech_cut_invalid', '无法生成可靠的口播剪切范围，已保留原视频');
  return { shots, cues, pauses: removals.filter(cut => cut.reason === 'pause').length, repeats: removals.filter(cut => cut.reason === 'repeat').length };
}

function remapCaptions(cues, shots, rate) {
  const script = [];
  const add = (shot, from, to, text) => {
    const start = time(shot.timeline + (Math.max(from, shot.start) - shot.start) / rate);
    const end = time(shot.timeline + (Math.min(to, shot.end) - shot.start) / rate);
    if (end - start >= .12 && tokens(text)) script.push({ start, end, text });
  };
  for (const cue of cues) {
    const covered = shots.filter(shot => overlap(cue, shot) >= .12);
    if (!covered.length) continue;
    const wordCoverage = cue.words.length && tokens(cue.words.map(word => word.text).join('')).length / tokens(cue.text).length >= .75;
    if (!wordCoverage) {
      const largest = covered.reduce((a, b) => overlap(cue, a) >= overlap(cue, b) ? a : b);
      add(largest, cue.start, cue.end, cue.text);
      continue;
    }
    for (const shot of covered) {
      const words = cue.words.filter(word => (word.start + word.end) / 2 >= shot.start && (word.start + word.end) / 2 < shot.end);
      let group = [];
      for (const word of words) {
        group.push(word);
        const elapsed = word.end - group[0].start;
        if (word === words.at(-1) || elapsed >= 4 || (elapsed >= 1.35 && /[。！？.!?，,；;]$/.test(word.text))) {
          add(shot, group[0].start, word.end, group.map(item => item.text).join('').trim());
          group = [];
        }
      }
    }
  }
  return script;
}

export async function applySpeechTemplate(store, owned, editId, input, silences) {
  if (!talkingHeadStyles.has(input.templateId) && !['talk-speech-cleanup','talk-add-captions','talk-long-video-to-shorts'].includes(input.templateId)) {
    throw failure('speech_template_not_found', '没有找到可自动执行的口播模板', 404);
  }
  const { dir, document, root, clips, clip, start: clipStart, duration, inPoint, rate } = await sourceClip(store, editId, input.clipId);
  const others = clips.filter(node => node !== clip).map(node => {
    const from = Number(node.getAttribute('data-start') ?? 0);
    const to = node.hasAttribute('data-duration') ? from + Number(node.getAttribute('data-duration')) : Number(node.getAttribute('data-end'));
    return { start: from, end: to };
  }).filter(range => Number.isFinite(range.start) && Number.isFinite(range.end));
  const plan = planSpeechTemplate({ templateId: input.templateId, inPoint, duration, rate, segments: input.segments, silences });
  const output = [];
  const laidOut = [];
  const cutPoints = [];
  const captionOnly = input.templateId === 'talk-add-captions';
  const preserveOriginal = !captionOnly && others.some(other => overlap(other, {start: clipStart, end: clipStart + duration}) > .003);
  const start = preserveOriginal ? time(Math.max(clipStart + duration, ...others.map(range => range.end))) : clipStart;
  const editedTiming = plan.shots.length !== 1 || Math.abs(plan.shots[0].start - inPoint) >= .001
    || Math.abs(plan.shots[0].end - inPoint - duration * rate) >= .001;
  const keepOriginalTiming = captionOnly || (!preserveOriginal && !editedTiming);
  let end = start;
  const history = await owned.history.beginWindow({ kind: 'person', name: 'You' }, '套用口播模板');
  try {
    for (const shot of plan.shots) {
      const shotStart = time(end);
      end += (shot.end - shot.start) / rate;
      const length = time(end) - shotStart;
      if (length <= 0) continue;
      if (output.length) cutPoints.push(shotStart);
      const node = keepOriginalTiming ? clip : clip.cloneNode(true);
      if (!keepOriginalTiming) {
        const id = `speech_${crypto.randomUUID().replaceAll('-', '').slice(0, 20)}`;
        node.removeAttribute('data-hf-id');
        node.removeAttribute('data-playback-start');
        node.removeAttribute('data-end');
        node.setAttribute('id', id);
        node.setAttribute('data-start', String(shotStart));
        node.setAttribute('data-duration', String(time(length)));
        node.setAttribute('data-media-start', String(time(shot.start)));
        node.setAttribute('data-label', `${clip.getAttribute('data-label') || '口播'} · ${output.length + 1}`);
        root.insertBefore(node, clip);
      }
      output.push(node.id);
      laidOut.push({ ...shot, timeline: shotStart });
    }
    if (!output.length) throw failure('speech_cut_invalid', '分析没有产出可保存的镜头');
    if (!keepOriginalTiming && !preserveOriginal) clip.remove();
    const othersEnd = Math.max(0, ...others.map(range => range.end));
    root.setAttribute('data-duration', String(time(Math.max(end, othersEnd))));
    const script = remapCaptions(plan.cues, laidOut, rate);
    const pack = await addTalkingHeadPackaging({ document, root, dir, templateId: input.templateId, script, start, end: time(end), cutPoints });
    if (!keepOriginalTiming || pack.clipIds.length) {
      await atomicProjectSource(store, editId, 'index.html', ensureHfIds(document.toString()));
    }
    return { clipIds: [...output, ...pack.clipIds], start, duration: time(end - start), originalDuration: duration, preservedOriginal: preserveOriginal, pauses: plan.pauses, repeats: plan.repeats,
      captionCount: pack.captionCount, emphasisCount: pack.emphasisCount, transitionCount: pack.transitionCount, soundCount: pack.soundCount };
  } finally { await history.close(); }
}
