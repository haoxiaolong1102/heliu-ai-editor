// Source coverage is the invariant: timeline positions move after ripple edits,
// while a kept constant-speed source interval remains identifiable. This module
// never opens media or decides that a pause/repetition is narratively useless.
import { inheritedTranscriptionMatches } from './editorial-asr-evidence.mjs';

const EPSILON = 0.003;
const near = (a, b) => Math.abs(a - b) <= EPSILON;
const finite = value => typeof value === 'number' && Number.isFinite(value);
const fileName = value => typeof value === 'string' ? value.replace(/^(\.\/)+/, '') : '';
const reject = message => { throw new Error(message); };
const contains = (outer, inner) => inner.start >= outer.start - EPSILON && inner.end <= outer.end + EPSILON;

function range(start, end, label) {
  if (!finite(start) || !finite(end) || start < 0 || end - start <= EPSILON) reject(`${label}区间无效或精度不足`);
  return { start, end };
}

function clipsOf(snapshot) {
  if (!Number.isSafeInteger(snapshot?.revision) || !Array.isArray(snapshot.clips)) reject('缺少当前版本与真实片段清单');
  const ids = new Set();
  return snapshot.clips.filter(clip => ['video', 'audio'].includes(clip.tag)).map(clip => {
    const file = fileName(clip.source);
    if (!clip.id || ids.has(clip.id) || !file) reject('音视频片段缺少唯一 ID 或源文件');
    ids.add(clip.id);
    if (clip.automation) reject('片段带自动化/变速曲线，无法确定源区间映射，未验收剪切');
    if (clip.playbackStart != null && (!finite(clip.playbackStart) || clip.playbackStart !== 0)) {
      reject('片段含非零播放偏移 playbackStart，当前源区间映射未覆盖此语义，不能猜测剪切点');
    }
    if (!finite(clip.start) || clip.start < 0 || !finite(clip.duration) || clip.duration <= EPSILON
      || !finite(clip.sourceStart) || clip.sourceStart < 0 || !finite(clip.playbackRate) || clip.playbackRate <= 0) {
      reject('片段入点、时长或恒定速度无效，不能猜测时间映射');
    }
    return { ...clip, file, key: `${clip.tag}\0${file}`,
      interval: range(clip.sourceStart, clip.sourceStart + clip.duration * clip.playbackRate, '源媒体') };
  });
}

function groupsOf(clips) {
  const groups = new Map();
  for (const clip of clips) {
    if (!groups.has(clip.key)) groups.set(clip.key, []);
    groups.get(clip.key).push(clip);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => a.interval.start - b.interval.start);
    for (let i = 1; i < group.length; i++) {
      if (group[i].interval.start < group[i - 1].interval.end - EPSILON) reject('同源同类型片段重复使用且源区间重叠，无法唯一追踪被删实例');
    }
  }
  return groups;
}

function merged(intervals) {
  const out = [];
  for (const interval of intervals.map(item => ({ ...item })).sort((a, b) => a.start - b.start)) {
    const previous = out.at(-1);
    if (previous && interval.start <= previous.end + EPSILON) previous.end = Math.max(previous.end, interval.end);
    else out.push(interval);
  }
  return out;
}

function subtract(original, kept) {
  const out = [];
  for (const interval of merged(original)) {
    let cursor = interval.start;
    for (const other of merged(kept)) {
      if (other.end <= cursor + EPSILON) continue;
      if (other.start >= interval.end - EPSILON) break;
      if (other.start > cursor + EPSILON) out.push({ start: cursor, end: Math.min(other.start, interval.end) });
      cursor = Math.max(cursor, other.end);
      if (cursor >= interval.end - EPSILON) break;
    }
    if (cursor < interval.end - EPSILON) out.push({ start: cursor, end: interval.end });
  }
  return out;
}

function sameCoverage(left, right) {
  const a = merged(left), b = merged(right);
  return a.length === b.length && a.every((item, i) => near(item.start, b[i].start) && near(item.end, b[i].end));
}

function receiptFor(cut, receipts) {
  const candidates = receipts.filter(item => item.toolCallId === cut.evidenceToolCallId);
  if (candidates.length !== 1 || candidates[0].ok !== true) reject('切点引用的证据不存在、重复或调用失败');
  return candidates[0];
}

function verifySilence(cut, evidence, revision) {
  const data = evidence.data;
  if (evidence.tool !== 'edit_silences' || fileName(evidence.args?.file) !== cut.file
    || evidence.revision !== revision || data?.revision !== revision) reject('静音切点必须引用剪切前当前版本、同文件的真实静音检测');
  if (!Array.isArray(data.mappingWarnings) || data.mappingWarnings.length) reject('静音映射缺失或带警告，不能猜测切点');
  const matched = (data.timelineIntervals || []).some(interval => interval.clipId === cut.clipId
    && finite(interval.start) && finite(interval.end) && finite(interval.sourceStart) && finite(interval.sourceEnd)
    && contains({ start: interval.start, end: interval.end }, cut.timeline)
    && contains({ start: interval.sourceStart, end: interval.sourceEnd }, cut.source));
  const measured = (data.sourceIntervals || []).some(interval => finite(interval.start) && finite(interval.end) && contains(interval, cut.source));
  if (!matched || !measured) reject('声明切点不在当前镜头的静音映射区间内，不能使用原片时间直接剪时间线');
}

function verifyTranscription(cut, evidence, receipts, revision, asrBindings, workspaceContext) {
  if (evidence.tool !== 'media_transcription' || evidence.data?.status !== 'succeeded') return false;
  const taskId = evidence.args?.taskId;
  const submittedHere = taskId && receipts.some(item => item.ok === true && item.tool === 'edit_transcribe'
    && item.revision === revision && fileName(item.args?.file) === cut.file && item.data?.taskId === taskId);
  // Inherited bindings are supplied only by the runtime's verified same-session
  // journal. They never come from a model tool argument or handoff assertion.
  const scoped = typeof workspaceContext?.projectId === 'string' && workspaceContext.projectId.length > 0
    && typeof workspaceContext?.editId === 'string' && workspaceContext.editId.length > 0;
  const inherited = !submittedHere && scoped && evidence.revision === revision && inheritedTranscriptionMatches({
    receipts: receipts.filter(item => item.revision === revision),
    inheritedASR: asrBindings,
    workspaceContext,
  }, cut.file, evidence);
  if (!submittedHere && !inherited) {
    reject('转写证据未与本轮当前文件的 edit_transcribe 任务配对，也没有同工程、同源哈希及相同结果的已验证交接');
  }
  let result = evidence.data.resultJson;
  if (typeof result === 'string') {
    try { result = JSON.parse(result); } catch { reject('转写结果不是有效 JSON'); }
  }
  const segments = (result?.segments || []).filter(item => finite(item.startMs) && finite(item.endMs)
    && item.endMs > item.startMs && typeof item.text === 'string' && item.text.trim())
    .map(item => ({ start: item.startMs / 1000, end: item.endMs / 1000 }));
  if (!segments.length || !contains({ start: Math.min(...segments.map(item => item.start)), end: Math.max(...segments.map(item => item.end)) }, cut.source)
    || !segments.some(item => Math.min(item.end, cut.source.end) - Math.max(item.start, cut.source.start) > EPSILON)) {
    reject('转写中没有覆盖声明源区间的实际语句，不能把其它区间的文字当切点证据');
  }
  return true;
}

function verifyVisual(cut, evidence, revision) {
  if (evidence.tool !== 'edit_view' || evidence.revision !== revision || evidence.data?.revision !== revision) return false;
  const sourceView = Boolean(evidence.args?.file);
  if (sourceView && fileName(evidence.args.file) !== cut.file) return false;
  const target = sourceView ? cut.source : cut.timeline;
  return (evidence.data?.frames || []).some(frame => finite(frame.time) && frame.time >= target.start - EPSILON && frame.time <= target.end + EPSILON);
}

/** Verify declared removals against current evidence, and optionally actual source coverage.
 * planOnly is a preflight check before writes; the default requires before→after deletion proof.
 * Repeated use of overlapping source ranges and any automation fail closed. ASR/frames
 * validate evidence linkage, not the semantic judgement that content is redundant.
 */
export function validateCutEvidence({ before, after, receipts = [], cuts, planOnly = false, asrBindings = [], workspaceContext } = {}) {
  try {
    if (!Array.isArray(receipts) || !Array.isArray(cuts) || !cuts.length || !Array.isArray(asrBindings)) reject('剪切需要明确的区间计划和本阶段真实证据，包装变化不能替代剪切');
    const beforeClips = clipsOf(before), beforeGroups = groupsOf(beforeClips);
    const byId = new Map(beforeClips.map(clip => [clip.id, clip]));
    const declared = new Map();
    for (const input of cuts) {
      if (!input || !['silence', 'repeat', 'filler', 'other'].includes(input.reason)) reject('切点原因无效');
      const clip = byId.get(input.clipId);
      const file = fileName(input.file);
      if (!clip || !file || file !== clip.file) reject('切点不属于当前保留镜头，可能引用了原片或已删除片段');
      const timeline = range(input.timelineStart, input.timelineEnd, '时间线');
      const source = range(input.sourceStart, input.sourceEnd, '声明源');
      if (!contains({ start: clip.start, end: clip.start + clip.duration }, timeline) || !contains(clip.interval, source)) reject('切点越过当前保留区间，不能再次删除已删内容');
      if (!near(source.start, clip.sourceStart + (timeline.start - clip.start) * clip.playbackRate)
        || !near(source.end, clip.sourceStart + (timeline.end - clip.start) * clip.playbackRate)) reject('源时间与当前时间线映射不一致，不能把原片时间直接作为剪切点');
      const cut = { ...input, file, timeline, source };
      const evidence = receiptFor(cut, receipts);
      if (cut.reason === 'silence') verifySilence(cut, evidence, before.revision);
      else if (!verifyTranscription(cut, evidence, receipts, before.revision, asrBindings, workspaceContext)
        && !(cut.reason === 'other' && verifyVisual(cut, evidence, before.revision))) reject('切点缺少同文件已完成转写或对应区间的实际画面证据');
      if (!declared.has(clip.key)) declared.set(clip.key, []);
      const group = declared.get(clip.key);
      if (group.some(item => Math.min(item.end, source.end) - Math.max(item.start, source.start) > EPSILON)) reject('声明切点重叠，无法唯一计算删除范围');
      group.push(source);
    }
    if (planOnly) return { passed: true, note: `已核对 ${cuts.length} 处切点与剪切前版本、当前镜头及真实证据；尚未执行剪切。` };
    if (!Number.isSafeInteger(after?.revision) || after.revision <= before.revision) reject('剪切后工程版本没有前进');
    const afterGroups = groupsOf(clipsOf(after));
    let removedSeconds = 0;
    for (const [key, beforeGroup] of beforeGroups) {
      const afterGroup = afterGroups.get(key) || [];
      const original = beforeGroup.map(clip => clip.interval), kept = afterGroup.map(clip => clip.interval);
      if (subtract(kept, original).length) reject('剪切后重新出现原本未保留的源区间，不能当作本轮精剪');
      for (const clip of afterGroup) {
        if (beforeGroup.some(previous => Math.min(previous.interval.end, clip.interval.end) - Math.max(previous.interval.start, clip.interval.start) > EPSILON
          && Math.abs(previous.playbackRate - clip.playbackRate) > 1e-9)) reject('保留片段速度同时改变，不能仅按删除区间验收');
      }
      const removed = subtract(original, kept);
      if (!sameCoverage(removed, declared.get(key) || [])) reject('实际删除的源区间与切点计划不一致，可能错用原片时间、漏删或多删');
      removedSeconds += removed.reduce((sum, interval) => sum + interval.end - interval.start, 0);
    }
    if (removedSeconds <= EPSILON) reject('没有实际删除音视频源区间；文字、样式或空切分不算精剪');
    return { passed: true, note: `已核对 ${cuts.length} 处声明与真实源区间删除一致；语义取舍、接缝听感及全片质量仍按各自证据验收。` };
  } catch (error) {
    return { passed: false, note: error.message || '剪切证据无法验证' };
  }
}

/** Packaging may add or reposition media, but may not silently remove or retime
 * existing source content. This is coverage validation, not an AV quality check.
 */
export function validatePackagingCoverage({ before, after } = {}) {
  try {
    const beforeGroups = groupsOf(clipsOf(before));
    const afterClips = clipsOf(after);
    const afterGroups = groupsOf(afterClips);
    if (after.revision < before.revision) reject('包装后的工程版本比修改前更旧');
    if (finite(after.duration) && afterClips.some(clip => clip.start + clip.duration > after.duration + EPSILON)) {
      reject('音视频片段超出成片总时长；名义保留的源区间不会完整渲染，不能按仅包装验收');
    }
    for (const [key, beforeGroup] of beforeGroups) {
      const afterGroup = afterGroups.get(key) || [];
      const missing = subtract(beforeGroup.map(clip => clip.interval), afterGroup.map(clip => clip.interval));
      if (missing.length) reject('包装操作删除了原音视频源区间；不能把内容删减伪装成仅包装变化');
      for (const original of beforeGroup) {
        if (afterGroup.some(clip => Math.min(original.interval.end, clip.interval.end) - Math.max(original.interval.start, clip.interval.start) > EPSILON
          && Math.abs(original.playbackRate - clip.playbackRate) > 1e-9)) reject('包装操作改变了原音视频播放速度，不能按仅包装验收');
      }
    }
    return { passed: true, note: '已核对原音视频源区间覆盖和速度保留；仅支持包装变化验收，不代表完成精剪或全片质量检查。' };
  } catch (error) {
    return { passed: false, note: error.message || '包装后的原音视频覆盖无法验证' };
  }
}
