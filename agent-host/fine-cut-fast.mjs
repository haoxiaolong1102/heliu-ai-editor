import { validateCutEvidence } from './cut-evidence-validation.mjs';
import { collectVerifiedASRBindings, inheritedTranscriptionMatches, transcriptionHash } from './editorial-asr-evidence.mjs';

const fail = (reason, message) => Object.assign(new Error(message), { reason });
const finite = n => typeof n === 'number' && Number.isFinite(n);
const normalizedFile = file => String(file || '').replace(/^(\.\/)+/, '');
const round = n => Math.round(n * 1_000_000) / 1_000_000;
const speechPadding = 0.12;
const edgePadding = 0.20;
const minimumCut = 0.22;
const minimumKept = 0.20;
const maxCandidates = 30;

function fastCutTrack(before) {
  const clips = [...(before?.clips || [])].filter(clip => clip.tag === 'video' && clip.track === 0).sort((a, b) => a.start - b.start);
  const sources = new Set(clips.map(clip => normalizedFile(clip.source)));
  if (!clips.length || sources.size !== 1 || ![...sources][0] || before.clips.some(clip => clip.tag === 'img' && clip.track === 0)) {
    throw fail('fine_cut_unsupported', '快速口播精剪需要一条同源视频主轨');
  }
  let cursor = 0;
  for (const clip of clips) {
    if (!clip.id || clip.automation || clip.playbackStart || ![clip.start,clip.duration,clip.sourceStart,clip.playbackRate].every(finite)
      || Math.abs(clip.start - cursor) > .002 || clip.duration < minimumKept || clip.sourceStart < 0 || clip.playbackRate !== 1) {
      throw fail('fine_cut_unsupported', '主轨有空隙、重叠或变速，需要按常规流程审核');
    }
    cursor = clip.start + clip.duration;
  }
  if (Math.abs(before.duration - cursor) > .002) throw fail('fine_cut_unsupported', '当前工程有超出主轨的内容，需要逐段审核');
  const sourceOrdered = [...clips].sort((a, b) => a.sourceStart - b.sourceStart);
  if (sourceOrdered.some((clip, index) => index && clip.sourceStart < sourceOrdered[index - 1].sourceStart + sourceOrdered[index - 1].duration - .002)) {
    throw fail('fine_cut_unsupported', '主轨重复引用了同一个源区间，需要按常规流程审核');
  }
  return clips;
}

function transcriptSegments(resultJson) {
  let raw = resultJson;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); }
    catch { throw fail('fine_cut_transcript_missing', '本机口播转写格式无法读取'); }
  }
  if (!Array.isArray(raw?.segments)) throw fail('fine_cut_transcript_missing', '缺少本机带时间点的口播转写');
  return raw.segments.filter(segment => finite(segment.startMs) && finite(segment.endMs) && segment.endMs > segment.startMs && typeof segment.text === 'string' && segment.text.trim())
    .map(segment => ({ start: segment.startMs / 1000, end: segment.endMs / 1000, text: segment.text.trim(), tokens: segment.tokens }))
    .sort((a, b) => a.start - b.start);
}

function speechSpans(segments) {
  return segments.flatMap(segment => {
    const tokens = (Array.isArray(segment.tokens) ? segment.tokens : []).filter(token => typeof token.text === 'string'
      && /[\p{L}\p{N}�]/u.test(token.text) && !/^\[[_\p{L}\p{N}]+\]$/u.test(token.text));
    const timed = tokens.filter(token => finite(token.startMs) && finite(token.endMs) && token.startMs >= 0 && token.endMs > token.startMs
      && token.startMs / 1000 >= segment.start - .1 && token.endMs / 1000 <= segment.end + .1);
    // Use the whole segment when any lexical token has an unknown time.
    const ranges = timed.length && timed.length === tokens.length
      ? timed.map(token => ({ start: token.startMs / 1000, end: token.endMs / 1000 })) : [segment];
    return ranges.map(range => ({ start: Math.max(0, range.start - speechPadding), end: range.end + speechPadding }));
  }).sort((a, b) => a.start - b.start);
}

function withoutSpeech(start, end, spans) {
  const gaps = [];
  let cursor = start;
  for (const span of spans) {
    if (span.end <= cursor) continue;
    if (span.start >= end) break;
    if (span.start > cursor) gaps.push({ start: cursor, end: span.start });
    cursor = Math.max(cursor, span.end);
    if (cursor >= end) break;
  }
  if (cursor < end) gaps.push({ start: cursor, end });
  return gaps;
}

function nearbyLines(segments, start, end) {
  const center = (start + end) / 2;
  return segments.filter(seg => seg.end >= start - 7 && seg.start <= end + 7)
    .map(seg => ({ seg, distance: Math.max(0, seg.start - center, center - seg.end) }))
    .sort((a, b) => a.distance - b.distance).slice(0, 3)
    .map(({ seg }) => seg).sort((a, b) => a.start - b.start)
    .map(seg => ({ position: seg.end <= start ? '前' : seg.start >= end ? '后' : '附近', text: seg.text.slice(0, 85) }));
}

const overlaps = (a, b, c, d) => Math.min(b, d) - Math.max(a, c) > .002;

export function localFineCutCandidates({ before, silence, transcript, approvedDecisions = [], allowRepeats = false }) {
  const track = fastCutTrack(before);
  const clips = new Map(track.map(clip => [clip.id, clip]));
  const file = normalizedFile(track[0].source);
  const segments = transcriptSegments(transcript.data.resultJson);
  if (!segments.length) throw fail('fine_cut_transcript_missing', '本机未取得可核对的口播文字');
  const speech = speechSpans(segments);
  const protectedRanges = approvedDecisions.filter(item => item?.kind === 'keep' && [item.timelineStart, item.timelineEnd].every(finite))
    .map(item => ({ start: item.timelineStart, duration: item.timelineEnd - item.timelineStart }));
  const repeatWindows = approvedDecisions.filter(item => item?.kind === 'trim' && /重复|口误|赘词/u.test(`${item.action} ${item.reason}`)
    && [item.timelineStart, item.timelineEnd].every(finite));
  const caption = clip => ['captions', 'subtitle', 'caption'].includes(clip.trackKind) || ['subtitle', 'caption'].includes(clip.timelineRole);
  const otherClips = before.clips.filter(clip => !clips.has(clip.id));
  const candidates = [];
  let protectedCount = 0;

  function consider(clip, start, end, reason, toolCallId, quietSeconds) {
    const timelineStart = round(clip.start + (start - clip.sourceStart));
    const timelineEnd = round(clip.start + (end - clip.sourceStart));
    if (timelineEnd - timelineStart < minimumCut || timelineStart - clip.start < minimumKept - .001
      || clip.start + clip.duration - timelineEnd < minimumKept - .001) return;
    const blocksCut = [...protectedRanges, ...otherClips].some(other => overlaps(other.start, other.start + other.duration, timelineStart, timelineEnd)
      && (!caption(other) || other.start >= timelineStart && other.start + other.duration <= timelineEnd));
    if (blocksCut) { protectedCount++; return; }
    candidates.push({ clipId: clip.id, file, timelineStart, timelineEnd, sourceStart: round(start), sourceEnd: round(end), reason, evidenceToolCallId: toolCallId, quietSeconds });
  }

  if (!Array.isArray(silence.data.timelineIntervals) || !Array.isArray(silence.data.mappingWarnings) || silence.data.mappingWarnings.length) {
    throw fail('fine_cut_unverified', '本机没能把静音区间映射到当前时间线');
  }
  for (const interval of silence.data.timelineIntervals) {
    const clip = clips.get(interval.clipId);
    if (!clip || ![interval.sourceStart, interval.sourceEnd].every(finite)) continue;
    const quietSeconds = Math.min(clip.sourceStart + clip.duration, interval.sourceEnd) - Math.max(clip.sourceStart, interval.sourceStart);
    const start = Math.max(clip.sourceStart + minimumKept, interval.sourceStart + edgePadding);
    const end = Math.min(clip.sourceStart + clip.duration - minimumKept, interval.sourceEnd - edgePadding);
    for (const gap of withoutSpeech(start, end, speech)) consider(clip, gap.start, gap.end, 'silence', silence.toolCallId, quietSeconds);
  }
  if (allowRepeats || repeatWindows.length) {
    for (let index = 1; index < segments.length; index++) {
      const previous = segments[index - 1], current = segments[index];
      const text = segment => segment.text.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '');
      const previousText = text(previous);
      if (previousText.length < 8 || previousText !== text(current) || current.start - previous.end > 3 || current.start - previous.end < .25) continue;
      const clip = track.find(item => previous.start > item.sourceStart + minimumKept && current.end < item.sourceStart + item.duration);
      if (!clip || index > 1 && previous.start - segments[index - 2].end < .25) continue;
      if (!allowRepeats && !repeatWindows.some(window => previous.start >= clip.sourceStart + window.timelineStart - clip.start
        && previous.end <= clip.sourceStart + window.timelineEnd - clip.start)) continue;
      consider(clip, previous.start, previous.end, 'repeat', transcript.toolCallId);
    }
  }
  const ranked = [...candidates].sort((a, b) => (b.timelineEnd - b.timelineStart) - (a.timelineEnd - a.timelineStart));
  const chosen = [];
  for (const item of ranked) {
    if (chosen.length >= maxCandidates) break;
    if (!chosen.some(other => overlaps(item.timelineStart - minimumKept, item.timelineEnd + minimumKept, other.timelineStart, other.timelineEnd))) chosen.push(item);
  }
  chosen.sort((a, b) => a.timelineStart - b.timelineStart);
  const scoped = chosen.map(({ quietSeconds, ...cut }, index) => ({ id: `cut_${index + 1}`, ...cut }));
  const roundSeconds = value => Math.round(value * 100) / 100;
  const brief = scoped.map((cut, index) => {
    const removeSeconds = cut.timelineEnd - cut.timelineStart;
    const quiet = chosen[index].quietSeconds;
    return { id: cut.id, kind: cut.reason, timeline: [cut.timelineStart, cut.timelineEnd], removeSeconds: roundSeconds(removeSeconds),
      ...(quiet === undefined ? {} : { measuredPauseSeconds: roundSeconds(quiet), retainedQuietSeconds: roundSeconds(Math.max(0, quiet - removeSeconds)) }),
      lines: nearbyLines(segments, cut.sourceStart, cut.sourceEnd) };
  });
  return { candidates: scoped, brief, protectedCount, speechFiles: [file] };
}

function receiptFor(stage, tool, predicate = () => true) {
  const receipt = stage.receipts.findLast(record => record.ok && record.tool === tool && predicate(record));
  if (!receipt) throw fail('fine_cut_unverified', '找不到本机分析工具的成功回执');
  return receipt;
}

function currentPlacements(stage, file) {
  return (stage.before?.clips || []).filter(clip => ['video', 'audio'].includes(clip.tag)
    && normalizedFile(clip.source) === normalizedFile(file));
}

/** Recompute an absence finding from actual current-source receipts, never the model's claim. */
export function fineCutNoSpeechEvidence(stage, file) {
  const placements = currentPlacements(stage, file);
  const media = stage.receipts.findLast(receipt => receipt.ok && receipt.tool === 'edit_media_info'
    && normalizedFile(receipt.args?.file) === normalizedFile(file) && receipt.data?.revision === stage.before.revision)?.data;
  if (!placements.length || typeof media?.hasAudio !== 'boolean') return null;
  if (!media.hasAudio) return { file, kind: 'no_audio', reason: '本机探测确认这份素材没有音轨' };
  if (placements.some(clip => clip.automation || clip.playbackStart || ![clip.sourceStart, clip.duration, clip.playbackRate].every(finite)
    || clip.sourceStart < 0 || clip.duration <= 0 || clip.playbackRate <= 0)) return null;
  const silence = stage.receipts.findLast(receipt => receipt.ok && receipt.tool === 'edit_silences'
    && normalizedFile(receipt.args?.file) === normalizedFile(file) && receipt.data?.revision === stage.before.revision
    && receipt.args.thresholdDb <= -55 && receipt.args.thresholdDb >= -70
    && Array.isArray(receipt.data.mappingWarnings) && !receipt.data.mappingWarnings.length
    && Array.isArray(receipt.data.sourceIntervals));
  const silentPlacements = silence && placements.every(clip => silence.data.sourceIntervals.some(interval =>
    finite(interval.start) && finite(interval.end) && interval.start <= clip.sourceStart + .003
    && interval.end >= clip.sourceStart + clip.duration * clip.playbackRate - .003));
  if (silentPlacements) return { file, kind: 'quiet', reason: '当前保留源区间全部低于本机检测的低音量阈值' };
  const bindings = collectVerifiedASRBindings(stage, stage.workspaceContext);
  const transcript = stage.receipts.findLast(receipt => receipt.ok && receipt.tool === 'media_transcription'
    && bindings.some(binding => normalizedFile(binding.file) === normalizedFile(file)
      && binding.taskId === receipt.data?.taskId && binding.taskId === receipt.args?.taskId && binding.resultHash === transcriptionHash(receipt.data)));
  if (!transcript) return null;
  let result = transcript.data.resultJson;
  if (transcript.data.status === 'failed' && /未发现语音|未识别出语音/u.test(String(transcript.data.errorMessage || transcript.data.error || ''))) result = { segments: [] };
  if (typeof result === 'string') { try { result = JSON.parse(result); } catch { return null; } }
  if (!Array.isArray(result?.segments)) return null;
  const detected = result.segments.filter(segment => typeof segment.text === 'string' && segment.text.trim());
  if (detected.some(segment => !finite(segment.startMs) || !finite(segment.endMs) || segment.startMs < 0 || segment.endMs <= segment.startMs)) return null;
  if (detected.some(segment => placements.some(clip => overlaps(clip.sourceStart, clip.sourceStart + clip.duration * clip.playbackRate,
    segment.startMs / 1000, segment.endMs / 1000)))) return null;
  return { file, kind: 'no_transcribed_speech', reason: '与当前源文件绑定的本机转写在保留区间内未识别出文字' };
}

async function readFineCutTranscript({ stage, runTool, file, media }) {
  if (!media.source?.sha256) {
    throw fail('fine_cut_unverified', '当前保留镜头缺少可验证的口播来源');
  }
  const inherited = stage.inheritedASR?.findLast(binding => normalizedFile(binding.file) === file && binding.sourceHash === media.source.sha256
    && binding.resourceId === media.source.resourceId && binding.assetId === media.source.assetId
    && binding.editId === stage.workspaceContext.editId && binding.projectId === stage.workspaceContext.projectId);
  let taskId = inherited?.taskId;
  if (!taskId) {
    await runTool('edit_transcribe', { file, route: 'local' });
    taskId = receiptFor(stage, 'edit_transcribe', r => r.args.file === file).data.taskId;
  }
  if (!taskId) throw fail('fine_cut_transcript_missing', '未能获得本机口播转写任务');
  let transcript;
  for (let attempt = 0; attempt < 4; attempt++) {
    await runTool('media_transcription', { taskId, waitSeconds: 30 });
    transcript = receiptFor(stage, 'media_transcription', r => r.args.taskId === taskId);
    if (['succeeded','failed','cancelled'].includes(transcript.data.status)) break;
  }
  const bound = collectVerifiedASRBindings(stage, stage.workspaceContext).some(binding => normalizedFile(binding.file) === file
    && binding.taskId === taskId && binding.resultHash === transcriptionHash(transcript?.data));
  if (!bound || !transcriptionHash(transcript?.data) || transcript.data.taskId !== taskId || inherited && !inheritedTranscriptionMatches(stage, file, transcript)) {
    throw fail('fine_cut_transcript_not_ready', '本机转写尚未就绪或与源文件不匹配，请完成后重试精剪');
  }
  return transcript;
}

async function prepareSpeechCuts({ stage, runTool, file, transcript, approvedDecisions }) {
  await runTool('edit_silences', { file, thresholdDb: -35, minDuration: 0.66 });
  const silence = receiptFor(stage, 'edit_silences', r => r.args.file === file);
  if (silence.data.revision !== stage.before.revision) throw fail('revision_conflict', '静音分析结束时工程已变化');
  const constraints = `${stage.goal || ''} ${stage.userText || ''}`;
  const denyRepeats = /(?:别|不要|不|无需|禁止)(?:删|剪|动|移除|清理)(?:掉|除)?(?:重复|口误|赘词)/u.test(constraints);
  const allowRepeats = !denyRepeats && /(?:删|剪|清理|去掉|去除|处理|消除)(?:掉|除)?[^。！？；\n]{0,45}(?:重复|口误|赘词)/u.test(constraints);
  const decisions = denyRepeats ? approvedDecisions.filter(item => item.kind !== 'trim') : approvedDecisions;
  return localFineCutCandidates({ before: stage.before, silence, transcript, approvedDecisions: decisions, allowRepeats });
}

export async function prepareFineCut({ stage, runTool, approvedDecisions = [], signal }) {
  const clips = fastCutTrack(stage.before);
  const file = normalizedFile(clips[0].source);
  signal?.throwIfAborted();
  await runTool('edit_media_info', { file });
  const { data: media } = receiptFor(stage, 'edit_media_info', r => r.args.file === file);
  if (media?.revision !== stage.before.revision || !media.hasAudio || !media.source?.sha256) {
    throw fail('fine_cut_unverified', '当前保留镜头缺少可验证的口播音轨');
  }
  const transcript = await readFineCutTranscript({ stage, runTool, file, media });
  signal?.throwIfAborted();
  return prepareSpeechCuts({ stage, runTool, file, transcript, approvedDecisions });
}

export async function prepareFineCutReview({ stage, runTool, signal, approvedDecisions = [] }) {
  const files = [...new Set((stage.before.clips || []).filter(clip => ['audio', 'video'].includes(clip.tag))
    .map(clip => normalizedFile(clip.source)))];
  if (!files.length || files.length > 12 || files.some(file => !file)) {
    throw fail('fine_cut_unsupported', '当前素材需按常规精剪流程逐段核对');
  }
  const noSpeechEvidence = [];
  const speech = new Map();
  for (const file of files) {
    signal?.throwIfAborted();
    await runTool('edit_media_info', { file });
    const { data: media } = receiptFor(stage, 'edit_media_info', receipt => normalizedFile(receipt.args.file) === file);
    if (media?.revision !== stage.before.revision || typeof media.hasAudio !== 'boolean') {
      throw fail('fine_cut_unverified', '当前素材的音轨尚未核实');
    }
    if (media.hasAudio) {
      await runTool('edit_silences', { file, thresholdDb: -60, minDuration: .15 });
      if (!fineCutNoSpeechEvidence(stage, file)) {
        const transcript = await readFineCutTranscript({ stage, runTool, file, media });
        signal?.throwIfAborted();
        if (!fineCutNoSpeechEvidence(stage, file)) speech.set(file, transcript);
      }
    }
    const evidence = fineCutNoSpeechEvidence(stage, file);
    if (evidence) noSpeechEvidence.push(evidence);
  }
  if (noSpeechEvidence.length === files.length) return { candidates: [], brief: [], speechFiles: [], protectedCount: 0, noSpeechEvidence };
  const clips = fastCutTrack(stage.before);
  const file = normalizedFile(clips[0].source);
  if (files.length !== 1 || !speech.has(file)) throw fail('fine_cut_unsupported', '多源讲话或独立音轨需要按常规精剪流程核对');
  return prepareSpeechCuts({ stage, runTool, file, transcript: speech.get(file), approvedDecisions });
}

export function chooseFineCuts({ stage, prepared, decision }) {
  if (!decision || Array.isArray(decision) || Object.keys(decision).length !== 1 || !Array.isArray(decision.remove)
    || decision.remove.length > prepared.candidates.length || decision.remove.some(value => typeof value !== 'string')
    || new Set(decision.remove).size !== decision.remove.length) {
    throw fail('fine_cut_model_reply_invalid', '模型返回的候选选择无效，已保留当前工程');
  }
  const selected = new Set(decision.remove);
  const cuts = prepared.candidates.filter(candidate => selected.has(candidate.id)).map(({ id, ...cut }) => cut);
  if (cuts.length !== selected.size) throw fail('fine_cut_model_reply_invalid', '模型引用了未知候选，已保留当前工程');
  if (!cuts.length) return [];
  const proof = validateCutEvidence({ before: stage.before, receipts: stage.receipts, cuts, planOnly: true,
    asrBindings: stage.inheritedASR, workspaceContext: stage.workspaceContext });
  if (!proof.passed) throw fail('fine_cut_unverified', proof.note);
  return cuts;
}
