import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCutEvidence, validatePackagingCoverage } from './cut-evidence-validation.mjs';
import { transcriptionHash } from './editorial-asr-evidence.mjs';

const video = (id, sourceStart, duration, start = 0, rate = 1, extra = {}) => ({ tag: 'video', id, source: 'voice.mp4', start, duration, sourceStart, playbackStart: 0, playbackRate: rate, automation: null, ...extra });
function fixture() {
  return {
    before: { revision: 8, clips: [video('v', 10, 48)], duration: 48 },
    after: { revision: 11, clips: [video('v', 10, 10), video('v2', 22, 36, 10)], duration: 46 },
    cuts: [{ clipId: 'v', file: 'voice.mp4', timelineStart: 10, timelineEnd: 12, sourceStart: 20, sourceEnd: 22, reason: 'silence', evidenceToolCallId: 'silence-8' }],
    receipts: [{ toolCallId: 'silence-8', tool: 'edit_silences', args: { file: 'voice.mp4' }, revision: 8, ok: true,
      data: { revision: 8, sourceIntervals: [{ start: 20, end: 22 }], timelineIntervals: [{ clipId: 'v', start: 10, end: 12, sourceStart: 20, sourceEnd: 22 }], mappingWarnings: [] } }],
  };
}

test('valid 48-second current edit removes mapped source interval, not playbackStart', () => {
  assert.equal(validateCutEvidence(fixture()).passed, true);
});

test('preflight validates evidence without an after snapshot and blocks wrong original time before writing', () => {
  const f = fixture(); delete f.after;
  assert.equal(validateCutEvidence({ ...f, planOnly: true }).passed, true);
  f.cuts[0].timelineStart = 20; f.cuts[0].timelineEnd = 22;
  assert.equal(validateCutEvidence({ ...f, planOnly: true }).passed, false);
});

test('actual cut at source 30..32 instead of declared 20..22 is rejected despite new revision', () => {
  const f = fixture();
  f.after.clips = [video('v', 10, 20), video('v2', 32, 26, 20)];
  assert.match(validateCutEvidence(f).note, /实际删除.*不一致/);
});

test('self-consistent but wrong 20..22 timeline declaration cannot borrow 10..12 mapped silence', () => {
  const f = fixture(); Object.assign(f.cuts[0], { timelineStart: 20, timelineEnd: 22, sourceStart: 30, sourceEnd: 32 });
  f.after.clips = [video('v', 10, 20), video('v2', 32, 26, 20)];
  assert.match(validateCutEvidence(f).note, /静音映射区间/);
});

test('already deleted source gaps and obsolete clip IDs cannot be cut again', () => {
  const f = fixture(); f.before = { ...f.after, revision: 11 }; f.after.revision = 12;
  assert.equal(validateCutEvidence(f).passed, false);
  f.cuts[0].clipId = 'deleted';
  assert.match(validateCutEvidence(f).note, /不属于当前保留/);
});

test('fresh post-write silence cannot replace evidence of the pre-write current timeline', () => {
  const f = fixture(); f.receipts[0].revision = 11; f.receipts[0].data.revision = 11;
  assert.match(validateCutEvidence(f).note, /剪切前当前版本/);
});

test('non-overlapping source fragments remain valid on a later refinement', () => {
  const f = fixture(); f.before = { revision: 11, clips: [video('v', 10, 10), video('v2', 22, 36, 10)] };
  f.after = { revision: 14, clips: [video('v', 10, 10), video('v2', 22, 2, 10), video('v3', 26, 32, 12)] };
  f.cuts = [{ clipId: 'v2', file: 'voice.mp4', timelineStart: 12, timelineEnd: 14, sourceStart: 24, sourceEnd: 26, reason: 'silence', evidenceToolCallId: 'silence-8' }];
  Object.assign(f.receipts[0], { revision: 11, data: { revision: 11, mappingWarnings: [], sourceIntervals: [{ start: 24, end: 26 }], timelineIntervals: [{ clipId: 'v2', start: 12, end: 14, sourceStart: 24, sourceEnd: 26 }] } });
  assert.equal(validateCutEvidence(f).passed, true);
});

test('constant 2x playback maps seconds correctly; variable automation fails closed', () => {
  const f = fixture(); f.before.clips = [video('v', 10, 24, 0, 2)];
  f.after.clips = [video('v', 10, 5, 0, 2), video('v2', 24, 17, 5, 2)];
  Object.assign(f.cuts[0], { timelineStart: 5, timelineEnd: 7, sourceStart: 20, sourceEnd: 24 });
  f.receipts[0].data.sourceIntervals = [{ start: 20, end: 24 }];
  f.receipts[0].data.timelineIntervals = [{ clipId: 'v', start: 5, end: 7, sourceStart: 20, sourceEnd: 24 }];
  assert.equal(validateCutEvidence(f).passed, true);
  f.before.clips[0].automation = '{"speed":[]}';
  assert.match(validateCutEvidence(f).note, /自动化/);
});

test('ambiguous repeated instances, duplicated after coverage and mapping warnings fail closed', () => {
  let f = fixture(); f.before.clips.push(video('duplicate', 10, 48, 48));
  assert.match(validateCutEvidence(f).note, /重复使用/);
  f = fixture(); f.after.clips.push(video('duplicate', 10, 10, 46));
  assert.equal(validateCutEvidence(f).passed, false);
  f = fixture(); f.receipts[0].data.mappingWarnings = [{ clipId: 'v', reason: 'automation_requires_review' }];
  assert.match(validateCutEvidence(f).note, /警告/);
});

test('nonzero playbackStart fails closed until its separate timing semantics are supported', () => {
  const f = fixture(); f.before.clips[0].playbackStart = 1;
  assert.match(validateCutEvidence(f).note, /playbackStart/);
});

test('subtitle-only and empty splits cannot pass cut validation; undeclared extra deletions fail', () => {
  const f = fixture(); f.after.clips = [video('v', 10, 48), { tag: 'div', id: 'caption', text: '改字幕' }];
  assert.equal(validateCutEvidence(f).passed, false);
  f.after.clips = [video('v', 10, 10), video('v2', 23, 35, 10)];
  assert.equal(validateCutEvidence(f).passed, false);
  assert.equal(validateCutEvidence({ ...f, cuts: [] }).passed, false);
});

test('reinserted old source, changed retained speed and duplicate cuts are not validated as removal', () => {
  let f = fixture(); f.after.clips[0].sourceStart = 0;
  assert.match(validateCutEvidence(f).note, /重新出现/);
  f = fixture(); f.after.clips[0].duration = 5; f.after.clips[0].playbackRate = 2;
  assert.match(validateCutEvidence(f).note, /速度/);
  f = fixture(); f.cuts.push({ ...f.cuts[0] });
  assert.match(validateCutEvidence(f).note, /重叠/);
});

test('repeat/filler evidence requires successful ASR paired to the same current source', () => {
  const f = fixture(); f.cuts[0].reason = 'repeat'; f.cuts[0].evidenceToolCallId = 'asr-result';
  f.receipts = [
    { toolCallId: 'asr-start', tool: 'edit_transcribe', args: { file: 'voice.mp4' }, revision: 8, ok: true, data: { taskId: 'asr1' } },
    { toolCallId: 'asr-result', tool: 'media_transcription', args: { taskId: 'asr1' }, revision: 8, ok: true, data: { status: 'succeeded', resultJson: JSON.stringify({ segments: [{ startMs: 19000, endMs: 23000, text: '重说的句子' }] }) } },
  ];
  assert.equal(validateCutEvidence(f).passed, true);
  f.receipts[0].args.file = 'other.mp4';
  assert.match(validateCutEvidence(f).note, /未与本轮当前文件/);
  f.receipts[0].args.file = 'voice.mp4'; f.receipts[1].data.status = 'running';
  assert.equal(validateCutEvidence(f).passed, false);
});

test('visual other cut requires actual frame in the declared interval at the same revision', () => {
  const f = fixture(); f.cuts[0].reason = 'other'; f.cuts[0].evidenceToolCallId = 'view';
  f.receipts = [{ toolCallId: 'view', tool: 'edit_view', args: { time: 11 }, revision: 8, ok: true, data: { revision: 8, frames: [{ time: 11, file: 'index.html' }] } }];
  assert.equal(validateCutEvidence(f).passed, true);
  f.receipts[0].data.frames[0].time = 2;
  assert.equal(validateCutEvidence(f).passed, false);
});

function inheritedASRFixture() {
  const f = fixture();
  f.cuts[0].reason = 'repeat'; f.cuts[0].evidenceToolCallId = 'asr-result';
  const source = { resourceId: 'resource1', assetId: 'asset1', sha256: 'a'.repeat(64) };
  const data = { taskId: 'asr1', status: 'succeeded', resultJson: JSON.stringify({ segments: [{ startMs: 19000, endMs: 23000, text: '重说的句子' }] }) };
  f.workspaceContext = { projectId: 'p1', editId: 'e1' };
  f.asrBindings = [{ ...f.workspaceContext, file: './voice.mp4', taskId: 'asr1', resourceId: source.resourceId,
    assetId: source.assetId, sourceHash: source.sha256, resultHash: transcriptionHash(data) }];
  f.receipts = [
    { toolCallId: 'info', tool: 'edit_media_info', args: { file: 'voice.mp4' }, revision: 8, ok: true, data: { source } },
    { toolCallId: 'asr-result', tool: 'media_transcription', args: { taskId: 'asr1' }, revision: 8, ok: true, data },
  ];
  return f;
}

test('verified same-project ASR is reusable after fresh source and result checks without resubmitting', () => {
  const f = inheritedASRFixture(), original = structuredClone(f);
  assert.equal(validateCutEvidence({ ...f, planOnly: true }).passed, true);
  assert.equal(validateCutEvidence(f).passed, true);
  assert.deepEqual(f, original);
});

test('inherited ASR rejects wrong workspace, stale media metadata, changed source, result or task', () => {
  const mutations = [
    f => { delete f.workspaceContext; },
    f => { f.workspaceContext.projectId = 'other'; },
    f => { f.workspaceContext.editId = 'other'; },
    f => { f.receipts[0].revision = 7; },
    f => { f.receipts[1].revision = 7; },
    f => { f.receipts[0].data.source.sha256 = 'b'.repeat(64); },
    f => { f.receipts[0].data.source.resourceId = 'other'; },
    f => { f.receipts[0].data.source.assetId = 'other'; },
    f => { f.receipts[0].args.file = 'other.mp4'; },
    f => { f.receipts[1].data.resultJson = JSON.stringify({ segments: [{ startMs: 19000, endMs: 23000, text: '不同结果' }] }); },
    f => { f.receipts[1].args.taskId = 'other'; },
    f => { f.receipts[1].data.taskId = 'other'; },
    f => { f.asrBindings = []; },
  ];
  for (const mutate of mutations) {
    const f = inheritedASRFixture(); mutate(f);
    assert.equal(validateCutEvidence({ ...f, planOnly: true }).passed, false);
    assert.equal(validateCutEvidence(f).passed, false);
  }
});

test('malformed numbers, missing sourceStart, failed/duplicate evidence fail without mutating inputs', () => {
  const original = fixture(); const copy = structuredClone(original);
  validateCutEvidence(original); assert.deepEqual(original, copy);
  const cases = [f => { f.cuts[0].sourceStart = NaN; }, f => { delete f.before.clips[0].sourceStart; }, f => { f.receipts[0].ok = false; }, f => { f.receipts.push({ ...f.receipts[0] }); }];
  for (const change of cases) { const f = fixture(); change(f); assert.equal(validateCutEvidence(f).passed, false); }
});

test('packaging preserves original coverage across splits and position changes while allowing new media', () => {
  const before = { revision: 8, clips: [video('v', 10, 48)] };
  const after = { revision: 9, clips: [video('left', 10, 18, 5), video('right', 28, 30, 23),
    video('broll', 0, 5, 0, 1, { source: 'broll.mp4' }), { tag: 'div', id: 'caption', text: '新增花字' }] };
  const original = structuredClone({ before, after });
  const result = validatePackagingCoverage({ before, after });
  expectPassed(result);
  assert.match(result.note, /包装变化/);
  assert.deepEqual({ before, after }, original);
});

function expectPassed(result) { assert.equal(result.passed, true, result.note); }

test('packaging rejects missing source, removed tail or same-name audio replacing a video', () => {
  const before = { revision: 8, clips: [video('v', 10, 48)] };
  for (const clips of [[], [video('v', 10, 47)], [video('v', 10, 48, 0, 1, { tag: 'audio' })]]) {
    assert.match(validatePackagingCoverage({ before, after: { revision: 9, clips } }).note, /删除了原音视频源区间/);
  }
});

test('packaging rejects unknown mappings, overlapping source instances and hidden speed changes', () => {
  const before = { revision: 8, clips: [video('v', 10, 48)] };
  const badClips = [
    [video('v', 10, 24, 0, 2)],
    [video('v', 10, 48, 0, 1, { automation: '{"speed":[]}' })],
    [video('v', 10, 48, 0, 1, { playbackStart: 2 })],
    [video('v', 10, 48), video('same-source', 10, 48, 48)],
  ];
  for (const clips of badClips) assert.equal(validatePackagingCoverage({ before, after: { revision: 9, clips } }).passed, false);
  assert.equal(validatePackagingCoverage({ before, after: { revision: 7, clips: before.clips } }).passed, false);
});

test('packaging handles existing constant-speed source and does not confuse captions with a cut', () => {
  const before = { revision: 8, clips: [video('v', 10, 24, 0, 2)] };
  const after = { revision: 9, clips: [video('v', 10, 24, 5, 2), { tag: 'div', id: 'caption', text: '包装' }] };
  expectPassed(validatePackagingCoverage({ before, after }));
  expectPassed(validatePackagingCoverage({ before: { revision: 1, clips: [] }, after: { revision: 2, clips: [video('new', 0, 5)] } }));
  assert.equal(validateCutEvidence({ before, after, receipts: [], cuts: [] }).passed, false);
});

test('packaging rejects shortened render duration even when clip source coverage appears unchanged', () => {
  const before = { revision: 8, duration: 48, clips: [video('v', 10, 48)] };
  const after = { revision: 9, duration: 30, clips: [video('v', 10, 48)] };
  assert.match(validatePackagingCoverage({ before, after }).note, /超出成片总时长/);
  after.duration = 48;
  expectPassed(validatePackagingCoverage({ before, after }));
  after.clips[0].start = 5;
  assert.equal(validatePackagingCoverage({ before, after }).passed, false);
  after.duration = 53;
  expectPassed(validatePackagingCoverage({ before, after }));
});
