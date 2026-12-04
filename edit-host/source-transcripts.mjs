import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicJson, failure, hashFileStream, safeId, sourcePath } from './project-store.mjs';

const mediaExtensions = /\.(mp4|mov|m4v|webm|mkv|mp3|wav|m4a|ogg|aac|flac)$/i;
const digest = /^[a-f0-9]{64}$/;
const asrPhases = new Set(['queued', 'running', 'succeeded', 'failed', 'cancelled']);
const wordSegmenter = new Intl.Segmenter(undefined, { granularity: 'word' });
const lexical = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

async function sourceFingerprint(projectDir, file) {
  if (typeof file !== 'string' || file.length > 512 || !mediaExtensions.test(file)) {
    throw failure('transcript_invalid_source', '请选择当前工程里的音频或视频素材。');
  }
  const source = sourcePath(projectDir, file);
  const actual = await fs.realpath(source).catch(() => null);
  if (actual !== source && actual !== path.join(await fs.realpath(projectDir), file)) {
    throw failure('transcript_source_missing', '素材已被移动或删除。', 404);
  }
  const info = await fs.lstat(source).catch(() => null);
  if (!info?.isFile() || info.size <= 0) throw failure('transcript_source_missing', '素材已被移动或删除。', 404);
  return { source, stamp: [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':') };
}

function timedWords(text, tokens, startMs, endMs) {
  if (!Array.isArray(tokens) || tokens.length > 8000) return [];
  const usable = tokens.flatMap(token => {
    if (typeof token?.text !== 'string' || token.text.length > 300 || !Number.isSafeInteger(token.startMs)
      || !Number.isSafeInteger(token.endMs) || token.startMs < startMs || token.endMs > endMs || token.endMs <= token.startMs) return [];
    const value = lexical(token.text);
    return value ? [{ ...token, value }] : [];
  });
  const words = [...wordSegmenter.segment(text)].filter(unit => unit.isWordLike && lexical(unit.segment));
  if (!usable.length || words.map(unit => lexical(unit.segment)).join('') !== usable.map(token => token.value).join('')
    || usable.some((token, i) => i && token.startMs < usable[i - 1].endMs)) return [];
  // A recognizer token can straddle two dictionary words. Only offer boundaries
  // that actually exist in the recognizer's timing output.
  const tokensAtBoundary = new Map([[0, 0]]);
  let tokenOffset = 0;
  usable.forEach((token, i) => { tokenOffset += token.value.length; tokensAtBoundary.set(tokenOffset, i + 1); });
  const result = [];
  let first = 0, wordOffset = 0, firstToken = 0;
  for (const [index, word] of words.entries()) {
    wordOffset += lexical(word.segment).length;
    const nextToken = tokensAtBoundary.get(wordOffset);
    if (nextToken === undefined) continue;
    result.push({ text: text.slice(words[first].index, word.index + word.segment.length),
      startMs: usable[firstToken].startMs, endMs: usable[nextToken - 1].endMs });
    first = index + 1;
    firstToken = nextToken;
  }
  return result;
}

function validSegmentList(segments, duration, useTokens) {
  if (!Array.isArray(segments) || segments.length > 16000) throw failure('transcript_invalid_result', '转写结果的段落格式无效。');
  let previous = -1;
  return segments.map(segment => {
    const { startMs, endMs, text } = segment || {};
    if (!Number.isSafeInteger(startMs) || startMs < 0 || startMs < previous || !Number.isSafeInteger(endMs)
      || endMs <= startMs || endMs > Math.ceil(duration * 1000) + 2000 || typeof text !== 'string' || !text.trim() || text.length > 4000) {
      throw failure('transcript_invalid_result', '转写结果包含无效文字或时间。');
    }
    previous = startMs;
    const recognizedText = text.trim();
    const words = useTokens ? timedWords(recognizedText, segment.tokens, startMs, endMs) : [];
    return { startMs, endMs, text: recognizedText, ...(words.length ? { recognizedText, words } : {}) };
  });
}

async function loadSourceTranscript(store, editId, file) {
    const { stamp, source } = await sourceFingerprint(store.workDir(editId), file);
    const record = path.join(store.editDir(editId), 'source-transcripts', crypto.createHash('sha256').update(file).digest('hex') + '.json');
    let saved;
    try { saved = JSON.parse(await fs.readFile(record, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (saved && saved.stamp !== stamp) {
      if (await hashFileStream(source) !== saved.sha256) saved = undefined;
      else {
        saved.stamp = stamp;
        await atomicJson(record, saved);
      }
    }
    return { saved, stamp, source, record };
}

// Called within the Studio transaction lock so the ASR revision, bytes and
// editor source used for the cut are checked as one request.
export async function readTranscriptCutWords(store, editId, input) {
  const { saved } = await loadSourceTranscript(store, editId, input?.file);
  const { revision, index, first, last } = input;
  if (saved?.status !== 'succeeded' || saved.revision !== revision) {
    throw failure('transcript_version_conflict', '逐字稿已有新版，请重新读取后再剪。', 409);
  }
  const words = Number.isSafeInteger(index) && saved.segments[index]?.words;
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 0 || last < first || last - first > 99
    || !words?.[first] || !words?.[last]) {
    throw failure('transcript_word_timing_missing', '选中的文字没有可靠的词级时间戳。', 409);
  }
  const start = words[first].startMs / 1000;
  const end = words[last].endMs / 1000;
  if (end > saved.duration + .001) throw failure('transcript_word_timing_missing', '选中的文字超出了原素材的时长。', 409);
  return { start, end, count: last - first + 1 };
}

export function createSourceTranscripts(store) {
  return async (editId, action, input) => store.locked(editId, async () => {
    const file = input?.file;
    const { saved, stamp, source, record } = await loadSourceTranscript(store, editId, file);
    const result = (value = saved) => {
      if (!value) return { transcript: null };
      const { stamp: _fingerprint, ...transcript } = value;
      return { transcript };
    };
    if (action === 'read') return result();
    if (action === 'bind') {
      const { sha256, taskId, duration } = input;
      safeId(taskId);
      if (typeof sha256 !== 'string' || !digest.test(sha256) || !Number.isFinite(duration) || duration <= 0) {
        throw failure('transcript_invalid_binding', '转写任务缺少已校验的素材信息。');
      }
      if (saved?.status === 'succeeded' || (saved?.taskId === taskId && !['failed', 'cancelled'].includes(saved.status))) return result();
      // The native recognizer already read and hashed the source. When a source's
      // address carries a checksum, bind only a receipt for that same content.
      const address = /\/([a-f0-9]{64})\.[a-z0-9]+$/i.exec(file)?.[1]?.toLowerCase();
      if ((address || await hashFileStream(source)) !== sha256) throw failure('transcript_source_changed', '素材已变化，请重新转写。', 409);
      const next = { file, sha256, stamp, taskId, duration, revision: (saved?.revision || 0) + 1, status: 'queued' };
      await atomicJson(record, next);
      return result(next);
    }
    if (!saved) throw failure('transcript_not_found', '这个素材还没有逐字稿。', 404);
    if (action === 'settle') {
      const { taskId, status, error, segments, timingLevel } = input;
      if (taskId !== saved.taskId || !asrPhases.has(status)) throw failure('transcript_task_conflict', '转写任务已变化，请重新读取。', 409);
      if (saved.status === 'succeeded') {
        if (saved.timingLevel || status !== 'succeeded' || !timingLevel) return result();
        const recognized = validSegmentList(segments, saved.duration, timingLevel === 'token');
        if (recognized.length !== saved.segments.length || recognized.some(({ startMs, endMs }, index) =>
          startMs !== saved.segments[index].startMs || endMs !== saved.segments[index].endMs)) {
          throw failure('transcript_task_conflict', '已保存的文字与原识别段落不一致。', 409);
        }
        const wordSegments = saved.segments.map((segment, index) => {
          const { words, recognizedText } = recognized[index];
          return words ? { ...segment, words, recognizedText } : segment;
        });
        const next = { ...saved, segments: wordSegments, revision: saved.revision + 1,
          timingLevel: wordSegments.some(segment => segment.words) ? 'token' : 'segment' };
        await atomicJson(record, next);
        return result(next);
      }
      if (status === 'queued' || status === 'running') return result();
      const recognized = status === 'succeeded' ? validSegmentList(segments, saved.duration, timingLevel === 'token') : [];
      const next = { ...saved, status, revision: saved.revision + Number(saved.status !== status),
        ...(status === 'succeeded' ? { segments: recognized, error: undefined,
          ...(timingLevel ? { timingLevel: recognized.some(segment => segment.words) ? 'token' : 'segment' } : {}) }
          : { error: typeof error === 'string' ? error.slice(0, 300) : undefined }) };
      await atomicJson(record, next);
      return result(next);
    }
    if (action === 'correct') {
      const { revision, index, text } = input;
      if (revision !== saved.revision || saved.status !== 'succeeded') throw failure('transcript_version_conflict', '逐字稿已有新版，请重新读取后再保存。', 409);
      if (!Number.isSafeInteger(index) || !saved.segments[index] || typeof text !== 'string' || !text.trim() || text.length > 4000) {
        throw failure('transcript_invalid_edit', '请修改已识别的段落文字。');
      }
      const segments = [...saved.segments];
      segments[index] = { ...segments[index], text: text.trim() };
      const next = { ...saved, segments, revision: saved.revision + 1 };
      await atomicJson(record, next);
      return result(next);
    }
    throw failure('transcript_action_unknown', '逐字稿操作不存在。', 404);
  });
}
