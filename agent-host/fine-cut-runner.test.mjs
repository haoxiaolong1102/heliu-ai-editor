import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SessionManager } from '@earendil-works/pi-coding-agent';
import { workflowJournal } from './workflow-journal.mjs';
import { applyEditorialProposal, runEditorialWorkflow, wrapEditorialTools } from './editorial-workflow.mjs';
import { fastFineCutRequested, runFastFineCut } from './fine-cut-runner.mjs';
import { fineCutNoSpeechEvidence } from './fine-cut-fast.mjs';

const text = data => ({ content: [{ type: 'text', text: JSON.stringify(data) }] });

function fixture(t, { mode = 'speech', missingBinding = false, transcriptionStatus = 'succeeded' } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mengyang-fine-review-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const manager = SessionManager.create(directory, path.join(directory, 'sessions'));
  const turn = { turnId: 'draft', userText: '剪掉停顿和重复，保留原字幕', editRevision: 3,
    workspaceContext: { mode: 'edit', projectId: 'p', editId: 'e', revision: 3 },
    workflowJournal: workflowJournal(manager, 'fine-review') };
  const entry = { manager, turn, generation: { aborted: false } };
  const state = { revision: 3, fileHash: 'current-v3', duration: 15, subtitleFingerprint: 'unchanged', clips: [
    { id: 'p1', tag: 'video', track: 0, source: 'assets/voice.mp4', start: 0, sourceStart: 5, duration: 10, playbackRate: 1 },
    { id: 'p2', tag: 'video', track: 0, source: 'assets/voice.mp4', start: 10, sourceStart: 20, duration: 5, playbackRate: 1 },
  ] };
  if (mode !== 'speech') state.clips = ['no-audio', 'quiet', 'ambience'].map((name, index) => ({
    id: name, tag: 'video', track: 0, source: `assets/${name}.mp4`, start: index * 5, sourceStart: 2, duration: 5, playbackRate: 1,
  }));
  if (mode === 'no-audio') state.clips = state.clips.slice(0, 1).map(clip => ({ ...clip, duration: 15 }));
  const calls = [];
  let writes = 0, serial = 0, lastStage;
  const source = file => ({ resourceId: `resource-${file}`, assetId: `asset-${file}`, sha256: 'a'.repeat(64) });
  const tools = wrapEditorialTools([
    { name: 'edit_media_info', execute: async (_id, { file }) => text({ revision: state.revision, duration: 30,
      hasAudio: !file.includes('no-audio'), source: source(file), file }) },
    { name: 'edit_silences', execute: async (_id, { file }) => text({ revision: state.revision, file,
      mappingWarnings: [], sourceIntervals: file.includes('quiet') ? [{ start: 0, end: 30 }] : [{ start: 10, end: 12 }],
      timelineIntervals: mode === 'speech' ? [{ clipId: 'p1', start: 5, end: 7, sourceStart: 10, sourceEnd: 12 }] : [],
    }) },
    { name: 'edit_transcribe', execute: async (_id, { file }) => text({ taskId: `task-${file}`, status: 'succeeded',
      media: { file, source: missingBinding ? { ...source(file), sha256: 'b'.repeat(64) } : source(file) } }) },
    { name: 'media_transcription', execute: async (_id, { taskId }) => text({ taskId, status: transcriptionStatus,
      resultJson: { segments: mode === 'speech' ? [
        { startMs: 9000, endMs: 9800, text: '保留有用的一句话。' },
        { startMs: 12300, endMs: 13000, text: '然后继续说明下一步。' },
      ] : [] },
    }) },
    { name: 'edit_apply_fine_cut', execute: async (_id, { cuts }) => {
      writes++;
      const removed = cuts.reduce((sum, cut) => sum + cut.timelineEnd - cut.timelineStart, 0);
      state.revision++; state.duration -= removed; state.fileHash = `current-v${state.revision}`;
      turn.editRevision = state.revision;
      return text({ revision: state.revision, result: { duration: state.duration, removedSeconds: removed } });
    } },
  ], turn, entry.generation, []);
  const runTool = async (name, args, { id } = {}) => {
    calls.push(name);
    const toolCallId = id || `native_${++serial}`;
    const result = await tools.find(tool => tool.name === name).execute(toolCallId, args);
    manager.appendMessage({ role: 'assistant', content: [{ type: 'toolCall', id: toolCallId, name, arguments: args }], timestamp: Date.now(), stopReason: 'toolUse' });
    manager.appendMessage({ role: 'toolResult', toolCallId, toolName: name, content: result.content, isError: Boolean(result.isError), timestamp: Date.now() });
    const data = JSON.parse(result.content[0].text);
    if (result.isError) throw new Error(JSON.stringify(data));
    return data;
  };
  const run = (request, decide, onEvent = () => {}) => runEditorialWorkflow({ entry, request, message: turn.userText,
    timeoutMs: 10_000, readSnapshot: async () => structuredClone(state), onEvent,
    runPrompt: () => assert.fail('native pause review must finish without the general tool chat loop'),
    runFastCut: (stage, reportProgress) => {
      lastStage = stage;
      return runFastFineCut({ stage, reportProgress, runTool, decide, signal: new AbortController().signal });
    },
    runApprovedPlan: (stage, reportProgress) => applyEditorialProposal({ stage, reportProgress, runTool }),
  });
  return { entry, turn, state, calls, runTool, run, writes: () => writes, lastStage: () => lastStage };
}

test('native reviewed fine cut saves exact v3 cut coordinates and applies only the current approved proposal', async t => {
  const f = fixture(t), progress = [];
  const request = { role: 'fine_cut', review: true, exportRequested: false };
  let decisions = 0;
  const result = await f.run(request, async (prompt, ids) => {
    decisions++;
    assert.deepEqual(ids, ['cut_1']);
    assert.match(prompt, /切点|候选/);
    return '{"remove":["cut_1"]}';
  }, event => { if (event.progress) progress.push(event.progress); });
  const proposed = result.editorialStages[0];
  assert.equal(proposed.state, 'proposed', proposed.note);
  assert.equal(decisions, 1);
  assert.equal(f.writes(), 0);
  assert.equal(f.state.revision, 3);
  assert.equal(f.state.duration, 15);
  assert.ok(progress.includes('model_review'));
  assert.ok(!progress.includes('applying_cuts'));
  assert.equal(proposed.proposal.decisions[0].clipId, 'p1');
  assert.equal(proposed.proposal.decisions[0].timelineStart, 5.2);
  assert.equal(proposed.proposal.decisions[0].timelineEnd, 6.8);
  assert.match(proposed.proposal.decisions[0].reason, /保留有用/);
  assert.equal(proposed.proposal.basisRevision, 3);
  await assert.rejects(f.runTool('edit_apply_fine_cut', { cuts: [] }), { reason: 'editorial_tool_not_allowed' });

  f.turn.turnId = 'approve';
  const approve = { ...request, action: 'approve', expectedRole: 'fine_cut', resumeWorkflowId: proposed.workflowId, proposalId: proposed.proposal.id };
  const applied = await f.run(approve, () => assert.fail('approval reuses the confirmed bounded plan'));
  assert.equal(applied.editorialStages[0].state, 'verified', applied.editorialStages[0].note);
  assert.equal(f.writes(), 1);
  assert.equal(f.state.revision, 4);
  assert.ok(Math.abs(f.state.duration - 13.4) < .001);
  assert.equal(f.state.subtitleFingerprint, 'unchanged');
  await assert.rejects(f.run(approve, () => assert.fail('old approval')), { reason: 'editorial_proposal_outdated' });
  assert.equal(f.writes(), 1);
});

test('multi-source nonspeech review reports separate measured reasons and never calls a cutting model', async t => {
  const f = fixture(t, { mode: 'nonspeech' });
  const result = await f.run({ role: 'fine_cut', review: true, exportRequested: false }, () => assert.fail('no candidate exists to classify'));
  const stage = result.editorialStages[0];
  assert.equal(stage.state, 'verified', stage.note);
  assert.equal(stage.proposal, undefined);
  assert.match(stage.note, /未发现可进行去停顿、去重复处理的口播/);
  assert.equal(stage.checks.find(check => check.id === 'no_speech_evidence').passed, true);
  assert.equal(f.writes(), 0);
  assert.equal(f.state.revision, 3);
  assert.equal(f.state.duration, 15);
  assert.deepEqual(stage.details.decisions.map(decision => decision.clipId), ['no-audio', 'quiet', 'ambience']);
  assert.match(stage.details.decisions[2].reason, /本机转写/);
  assert.equal(f.calls.filter(name => name === 'edit_transcribe').length, 1, 'only the audible source needs ASR');
});

test('all-no-audio review can finish with current metadata evidence alone', async t => {
  const f = fixture(t, { mode: 'no-audio' });
  const result = await f.run({ role: 'fine_cut', review: true, exportRequested: false }, () => assert.fail('no audio'));
  assert.equal(result.editorialStages[0].state, 'verified', result.editorialStages[0].note);
  assert.equal(f.writes(), 0);
  assert.ok(!f.calls.includes('edit_transcribe'));
  assert.ok(!f.calls.includes('edit_silences'));
});

test('an empty ASR result for another source cannot establish no speech in the current review', async t => {
  const f = fixture(t, { mode: 'nonspeech', missingBinding: true });
  const result = await f.run({ role: 'fine_cut', review: true, exportRequested: false }, () => assert.fail('unbound ASR'));
  assert.equal(result.editorialStages[0].state, 'failed');
  assert.equal(fineCutNoSpeechEvidence(f.lastStage(), 'assets/ambience.mp4'), null);
  assert.equal(f.writes(), 0);
});

test('unfinished local ASR preserves four bounded polls without a model fallback', async t => {
  const f = fixture(t, { transcriptionStatus: 'running' });
  const result = await f.run({ role: 'fine_cut', review: true, exportRequested: false }, () => assert.fail('unfinished ASR'));
  assert.equal(result.editorialStages[0].state, 'failed');
  assert.equal(result.error.reason, 'fine_cut_transcript_not_ready');
  assert.equal(f.calls.filter(name => name === 'media_transcription').length, 4);
  assert.equal(f.writes(), 0);
});

test('unsupported or unrelated fine-cut instructions keep their existing path', () => {
  const stage = { role: 'fine_cut', goal: '剪掉停顿和重复', userText: '剪掉停顿和重复' };
  assert.equal(fastFineCutRequested(stage), true);
  assert.equal(fastFineCutRequested({ ...stage, goal: '继续精剪，剪掉停顿，保留自然的呼吸感，不要改字幕',
    userText: '继续精剪，剪掉停顿，保留自然的呼吸感，不要改字幕' }), true);
  assert.equal(fastFineCutRequested({ ...stage, userText: '剪掉停顿，然后改字幕' }), false);
  assert.equal(fastFineCutRequested({ ...stage, userText: '为什么你剪掉了这里？' }), false);
  assert.equal(fastFineCutRequested({ ...stage, requestedSkill: { name: 'eva-video-style' } }), false);
  assert.equal(fastFineCutRequested(stage, { decisions: [{ kind: 'transition' }] }), false);
});
