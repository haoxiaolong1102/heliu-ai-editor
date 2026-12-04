import assert from 'node:assert/strict';
import test from 'node:test';
import { localFineCutCandidates, prepareFineCut, chooseFineCuts } from './fine-cut-fast.mjs';
import { transcriptionHash } from './editorial-asr-evidence.mjs';

const file = 'assets/voice.mp4';
const before = { revision: 3, duration: 15, clips: [{ id: 'p1', tag: 'video', track: 0, start: 0, duration: 10, source: file, sourceStart: 5, playbackRate: 1 },
  { id: 'p2', tag: 'video', track: 0, start: 10, duration: 5, source: file, sourceStart: 20, playbackRate: 1 }] };
const silence = { toolCallId: 'silence', tool: 'edit_silences', revision: 3, ok: true, args: { file }, data: {
  revision: 3, mappingWarnings: [], sourceIntervals: [{ start: 10, end: 12 }, { start: 15, end: 19 }],
  timelineIntervals: [{ clipId: 'p1', start: 5, end: 7, sourceStart: 10, sourceEnd: 12 }],
} };
const transcript = { toolCallId: 'asr', tool: 'media_transcription', revision: 3, ok: true, args: { taskId: 't1' }, data: {
  taskId: 't1', status: 'succeeded', resultJson: { segments: [
    { startMs: 5000, endMs: 5400, text: '早期句子' },
    { startMs: 9000, endMs: 12050, text: '第一句，保留有用话。', tokens: [
      { startMs: 9000, endMs: 9800, text: '第一句' }, { startMs: 11000, endMs: 11300, text: '保留' },
      { startMs: 11400, endMs: 12050, text: '有用话' },
    ] },
    { startMs: 12500, endMs: 13000, text: '后面接着说。' },
    { startMs: 24000, endMs: 25000, text: '遥远的句子不发送' },
  ] },
} };

test('bound candidates to kept clips and approved silence without touching lexical tokens', () => {
  const stage = { before, receipts: [silence, transcript] };
  const prepared = localFineCutCandidates({ before, silence, transcript });
  assert.equal(prepared.candidates.length, 1);
  const candidate = prepared.candidates[0];
  assert.deepEqual([candidate.sourceStart, candidate.sourceEnd], [10.2, 10.88]);
  assert.deepEqual([candidate.timelineStart, candidate.timelineEnd], [5.2, 5.88]);
  assert.equal(prepared.brief[0].lines.length, 3);
  assert.equal(prepared.brief[0].measuredPauseSeconds, 2);
  assert.equal(prepared.brief[0].retainedQuietSeconds, 1.32);
  assert.ok(!Object.hasOwn(candidate, 'quietSeconds'));
  assert.ok(!JSON.stringify(prepared.brief).includes('遥远的句子'));
  assert.ok(!JSON.stringify(prepared.brief).includes(file));
  assert.equal(chooseFineCuts({ stage, prepared, decision: { remove: ['cut_1'] } }).length, 1);
  assert.deepEqual(chooseFineCuts({ stage, prepared, decision: { remove: [] } }), []);
  assert.throws(() => chooseFineCuts({ stage, prepared, decision: { remove: ['unknown'] } }), { reason: 'fine_cut_model_reply_invalid' });
  assert.throws(() => chooseFineCuts({ stage, prepared, decision: { remove: ['cut_1', 'cut_1'] } }), { reason: 'fine_cut_model_reply_invalid' });
  assert.throws(() => chooseFineCuts({ stage, prepared, decision: { remove: ['cut_1'], timelineStart: 1 } }), { reason: 'fine_cut_model_reply_invalid' });
});

test('approved keep ranges and other tracks protect candidate timing', () => {
  const approvedDecisions = [{ kind: 'keep', timelineStart: 4, timelineEnd: 6 }];
  assert.equal(localFineCutCandidates({ before, silence, transcript, approvedDecisions }).candidates.length, 0);
  const overlay = { id: 'cc', tag: 'div', trackKind: 'captions', track: 1, start: 5, duration: 2 };
  assert.equal(localFineCutCandidates({ before: { ...before, clips: [...before.clips, overlay] }, silence, transcript }).candidates.length, 1);
  assert.equal(localFineCutCandidates({ before: { ...before, clips: [...before.clips, { ...overlay, trackKind: 'graphics' }] }, silence, transcript }).candidates.length, 0);
});

test('repeat openings are candidates only when requested or covered by a current director trim window', () => {
  const twice = { ...transcript, data: { ...transcript.data, resultJson: { segments: [
    { startMs: 6000, endMs: 7000, text: '重复一模一样的一句话。' }, { startMs: 7500, endMs: 8500, text: '重复一模一样的一句话。' },
  ] } } };
  const noSilence = { ...silence, data: { ...silence.data, timelineIntervals: [] } };
  const options = { before, silence: noSilence, transcript: twice };
  assert.equal(localFineCutCandidates(options).candidates.length, 0);
  assert.equal(localFineCutCandidates({ ...options, allowRepeats: true }).candidates[0].reason, 'repeat');
  const trim = { kind: 'trim', action: '删重复', timelineStart: 0.9, timelineEnd: 2.1 };
  assert.equal(localFineCutCandidates({ ...options, approvedDecisions: [trim] }).candidates[0].reason, 'repeat');
  assert.equal(localFineCutCandidates({ ...options, approvedDecisions: [{ ...trim, timelineStart: 2, timelineEnd: 3 }] }).candidates.length, 0);
});

test('restored transfer is used only when revision, source ID and actual ASR digest match', async () => {
  const source = { sha256: 'a'.repeat(64), assetId: 'asset', resourceId: 'resource' };
  const workspaceContext = { editId: 'demo', projectId: 'fixture' };
  const inheritedASR = [{ ...workspaceContext, file, taskId: 't1', sourceHash: source.sha256,
    assetId: source.assetId, resourceId: source.resourceId, resultHash: transcriptionHash(transcript.data) }];
  const stage = { before, workspaceContext, inheritedASR, receipts: [] };
  const tools = [];
  const runTool = async (tool, args) => {
    tools.push(tool);
    if (tool === 'edit_media_info') stage.receipts.push({ tool, args, ok: true, revision: 3, data: { source, revision: 3, hasAudio: true } });
    else stage.receipts.push(tool === 'edit_silences' ? silence : transcript);
  };
  assert.equal((await prepareFineCut({ stage, runTool })).candidates.length, 1);
  assert.deepEqual(tools, ['edit_media_info', 'media_transcription', 'edit_silences']);
  stage.inheritedASR[0].resultHash = 'different';
  await assert.rejects(prepareFineCut({ stage, runTool }), { reason: 'fine_cut_transcript_not_ready' });
});
