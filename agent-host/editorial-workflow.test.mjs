import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SessionManager } from '@earendil-works/pi-coding-agent';
import { workflowJournal } from './workflow-journal.mjs';
import { createTurnBudget } from './request-budget.mjs';
import { applyEditorialProposal, validateEditorialRequest, routeEditorialContinuation, wrapEditorialTools, verifyEditorialStage, runEditorialWorkflow } from './editorial-workflow.mjs';
import { prepareVlogFollowup } from './vlog-continuation.mjs';

test('editorial wrapper admits only the native EVA receipt identity for a cut outside a team stage', async () => {
  const turn = { evaVerifiedCut: 'eva_123_cut' };
  const tool = wrapEditorialTools([{ name: 'edit_apply_fine_cut', execute: async () => 'native-cut' }], turn, {}, [])
    .find(tool => tool.name === 'edit_apply_fine_cut');
  await assert.rejects(tool.execute('other_cut', {}), { reason: 'editorial_tool_not_allowed' });
  assert.equal(await tool.execute(turn.evaVerifiedCut, {}), 'native-cut');
  delete turn.evaVerifiedCut;
  await assert.rejects(tool.execute('eva_123_cut', {}), { reason: 'editorial_tool_not_allowed' });
});

test('bare continuation resumes a unique unfinished current edit after a failed continuation', () => {
  const context = { mode: 'edit', projectId: 'project', editId: 'edit' };
  const workflow = (id, turnId, goal) => ({ id, turnId, goal, editorialRequest: { role: 'auto', exportRequested: true },
    steps: [{ id: 'analyze', state: 'done' }, { id: 'rough_cut', state: 'waiting' }, { id: 'direct', state: 'pending' }] });
  const intended = workflow('cut', 'cut-turn', '剪掉停顿，保留自然的呼吸感');
  const entries = ['cut-turn', 'health', 'failed', 'unrelated'].map(turnId =>
    ({ customType: 'beeftv.canvas.turn.started', data: { turnId, workspaceContext: context } }));
  entries.push({ customType: 'beeftv.canvas.turn.started', data: { turnId: 'other-turn', workspaceContext: { ...context, editId: 'other' } } });
  const journal = { read: () => [intended, workflow('check', 'health', '萌样在线'), workflow('other', 'other-turn', '另一个工程')] };
  const turns = [{ turnId: 'cut-turn', userText: intended.goal, editorialStages: [{ workflowId: 'cut', state: 'blocked' }] },
    { turnId: 'health', userText: '继续完成剪辑流程：萌样在线', editorialStages: [{ workflowId: 'check', state: 'blocked' }] },
    { turnId: 'failed', userText: '继续', errorReason: 'gemini_timeout' }];
  const routed = routeEditorialContinuation(journal, null, '继续', context, { entries, turns });
  assert.deepEqual(routed.request, { role: 'auto', exportRequested: false, resumeWorkflowId: 'cut' });
  assert.deepEqual(routeEditorialContinuation(journal, null, 'ji继续', context, { entries, turns }).request, routed.request);
  assert.ok(routed.message.includes(intended.goal));
  assert.equal(routeEditorialContinuation(journal, null, '继续', context, { entries, turns: turns.slice(0, -1) }).request.resumeWorkflowId, 'cut');
  assert.equal(routeEditorialContinuation(journal, null, '继续', context, { entries, turns: [...turns, { turnId: 'unrelated', userText: '请问怎么导入' }] }).request, null);
  const role = { role: 'analyze', exportRequested: false };
  assert.equal(routeEditorialContinuation(journal, role, '继续', context, { entries, turns }).request, role);
});

test('an applied Vlog continues on the mounted current scene even after a failed attempt or a manual edit', () => {
  const context = { mode: 'edit', projectId: 'project', editId: 'edit', revision: 14 };
  const candidateId = `candidate_${'a'.repeat(32)}`;
  const sceneId = `scene_${'a'.repeat(24)}`;
  const source = `scenes/${sceneId}/scene.html`;
  const goal = '用路上和店内的素材剪咖啡 Vlog';
  const workflow = { id: 'vlog', turnId: 'previous-failure', goal, editorialRequest: { role: 'direct', mode: 'vlog', review: true },
    steps: [{ id: 'direct', state: 'waiting' }] };
  const journal = { read: () => [workflow] };
  const entries = ['approval', 'previous-failure'].map(turnId =>
    ({ customType: 'beeftv.canvas.turn.started', data: { turnId, workspaceContext: context } }));
  const approval = { customType: 'mengyang.editorial-stage', data: { turnId: 'approval', workflowId: workflow.id,
    role: 'direct', state: 'verified', after: { revision: 9 }, handoff: { outcome: 'edited' },
    plan: { replaceTimeline: true, scenePreviews: [{ key: 'vlog', candidateId }] },
    receipts: [{ tool: 'hyperframes_add_scene', ok: true }] } };
  const request = { role: 'direct', mode: 'vlog', action: 'revise', expectedRole: 'direct', resumeWorkflowId: workflow.id };
  assert.equal(routeEditorialContinuation(journal, request, '继续剪', context, { entries }).request, request);
  const routing = routeEditorialContinuation(journal, request, '继续剪', context, { entries: [...entries, approval] });
  assert.deepEqual(routing, { request: null, vlogFollowup: { readOnly: false, sceneId, goal } });
  const snapshot = { revision: 15, duration: 26.97, width: 1080, height: 1920, fps: 30,
    clips: [{ tag: 'div', source }, { tag: 'video', source: 'assets/manual-broll.mp4' }] };
  const followup = prepareVlogFollowup(routing.vlogFollowup, snapshot);
  assert.equal(followup.scope.sceneFile, source);
  assert.match(followup.message, /v15.*26\.97 秒/);
  assert.throws(() => prepareVlogFollowup(routing.vlogFollowup, { ...snapshot, clips: [] }), { reason: 'vlog_scene_not_current' });
  const status = routeEditorialContinuation(journal, request, '请读取当前正式时间线，告诉我多长。只回答现状，不要修改。', context, { entries: [...entries, approval] });
  assert.equal(status.vlogFollowup.readOnly, true);
  assert.equal(routeEditorialContinuation(journal, request, '当前时间线多长？', context, { entries }).vlogFollowup.readOnly, true);
  const confirm = { ...request, action: 'approve' };
  assert.equal(routeEditorialContinuation(journal, confirm, '确认', context, { entries: [...entries, approval] }).request, confirm);
  assert.equal(routeEditorialContinuation(journal, request, '继续剪', { ...context, editId: 'other' }, { entries: [...entries, approval] }).request, request);
});

test('Vlog follow-up requires re-reading the current scene for each write and never rewrites the master', async () => {
  const file = `scenes/scene_${'a'.repeat(24)}/scene.html`;
  const turn = { editRevision: 14, vlogFollowup: { sceneFile: file, readOnly: false, readRevision: null } };
  const records = [];
  const wrapped = wrapEditorialTools([
    { name: 'edit_read', execute: async () => records.push('read') },
    { name: 'edit_split_element', execute: async () => { records.push('split'); turn.editRevision += 1; } },
    { name: 'edit_assemble_timeline', execute: async () => records.push('rewrite') },
  ], turn, {}, []);
  const call = (name, args) => wrapped.find(tool => tool.name === name).execute('tool', args);
  const denied = { reason: 'vlog_followup_scope' };
  await assert.rejects(call('edit_split_element', { file }), denied);
  await call('edit_read', { file });
  turn.editRevision += 1;
  await assert.rejects(call('edit_split_element', { file }), denied);
  await call('edit_read', { file });
  await assert.rejects(call('edit_split_element', { file: 'index.html' }), denied);
  await assert.rejects(call('edit_assemble_timeline', {}), denied);
  await call('edit_split_element', { file });
  await assert.rejects(call('edit_split_element', { file }), denied);
  turn.vlogFollowup.readOnly = true;
  await call('edit_read', { file });
  await assert.rejects(call('edit_split_element', { file }), denied);
  assert.deepEqual(records, ['read', 'read', 'split', 'read']);
});

test('a single stage deadline preserves prior completed stages and the current revision', async t => {
  const f = fixture(t);
  await f.run({ role: 'auto', exportRequested: false }, async () => { await f.analyze(); await f.handoff('analyzed'); });
  f.turn.turnId = 'timed-out-rough';
  const result = await runEditorialWorkflow({
    entry: f.entry, request: { role: 'auto', exportRequested: false, action: 'advance', expectedRole: 'rough_cut', resumeWorkflowId: f.turn.workflowJournal.read()[0].id },
    message: f.turn.userText, timeoutMs: 900_000, onEvent: () => {},
    readSnapshot: async () => structuredClone(f.state),
    runPrompt: async () => {
      const { role } = f.turn.editorialStage;
      assert.equal(role, 'rough_cut');
      f.entry.generation.aborted = true;
      return { timedOut: true, observer: { toolActivity: [], execution: [] } };
    },
  });
  assert.equal(result.phaseTimeout, true);
  assert.deepEqual(result.editorialStages.map(stage => [stage.role, stage.state]), [['rough_cut', 'blocked']]);
  assert.match(result.editorialStages[0].note, /初剪阶段达到时限/);
  assert.equal(f.turn.workflowJournal.read()[0].steps[0].state, 'done');
  assert.equal(f.state.revision, 1);
});

test('a stopped native fine cut rereads the timeline when the write response was interrupted', async t => {
  const f = fixture(t);
  let reads = 0;
  const result = await runEditorialWorkflow({
    entry: f.entry, request: { role: 'fine_cut', exportRequested: false }, message: f.turn.userText,
    timeoutMs: 30_000, readSnapshot: async () => { reads++; return structuredClone(f.state); }, onEvent: () => {},
    runPrompt: () => assert.fail('fast cut should not run the tool-chat loop'),
    runFastCut: async (_stage, report) => {
      report('applying_cuts', '写入时间线');
      f.state.revision = 2;
      f.entry.generation.aborted = true;
      throw new DOMException('Stopped after edit dispatch', 'AbortError');
    },
  });
  assert.equal(reads, 2);
  assert.equal(result.editorialStages[0].revisionAfter, 2);
  assert.notEqual(result.editorialStages[0].state, 'verified');
});

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mengyang-editorial-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const manager = SessionManager.create(directory, path.join(directory, 'sessions'));
  manager.appendMessage({ role: 'assistant', content: [{ type: 'text', text: 'fixture' }], timestamp: Date.now(), stopReason: 'stop' });
  const turn = { turnId: 'first', userText: '剪掉停顿，保留原字幕', editRevision: 1, workspaceContext: { mode: 'edit', projectId: 'p', editId: 'e', revision: 1 }, workflowJournal: workflowJournal(manager, 'test-session') };
  const entry = { turn, manager, generation: { aborted: false } };
  const state = { revision: 1, duration: 60, fileHash: 'initial', clips: [{ tag: 'video', id: 'v', source: 'voice.mp4', start: 0, duration: 60, sourceStart: 0, playbackRate: 1 }] };
  const source = { resourceId: 'voice-resource', assetId: 'voice-asset', sha256: 'a'.repeat(64) };
  const output = data => ({ content: [{ type: 'text', text: JSON.stringify(data) }] });
  const named = (name, execute) => ({ name, execute });
  const tools = wrapEditorialTools([
    named('edit_media_info', async () => output({ revision: state.revision, hasAudio: true, file: 'voice.mp4', source })),
    named('edit_transcribe', async () => output({ taskId: 'asr1', status: 'succeeded', media: { file: 'voice.mp4', source } })),
    named('media_transcription', async () => output({ taskId: 'asr1', status: 'succeeded', resultJson: JSON.stringify({ segments: [{ startMs: 0, endMs: 1000, text: '一句口播' }] }) })),
    named('edit_silences', async () => output({ revision: state.revision, file: 'voice.mp4', sourceIntervals: [{ start: state.duration - 12, end: state.duration }], timelineIntervals: [{ clipId: 'v', start: state.duration - 12, end: state.duration, sourceStart: state.duration - 12, sourceEnd: state.duration }], mappingWarnings: [] })),
    named('edit_patch_element', async (_id, args) => { state.revision++; state.duration = args.duration; state.clips[0].duration = args.duration; state.fileHash = String(state.revision); turn.editRevision = state.revision; return output({ revision: state.revision }); }),
    named('edit_assemble_timeline', async (_id, { videoClips, audioClips = [] }) => {
      state.revision++;
      state.duration = videoClips.reduce((sum, clip) => sum + clip.duration, 0);
      state.clips = videoClips.map((clip, index) => ({ ...clip, id: `retained-${index}`, source: clip.file, tag: 'video' }));
      state.clips.push(...audioClips.map((clip, index) => ({ ...clip, id: `sound-${index}`, source: clip.file, tag: 'audio' })));
      state.fileHash = String(state.revision);
      turn.editRevision = state.revision;
      return output({ revision: state.revision, clipIds: state.clips.map(clip => clip.id), result: { duration: state.duration, clipIds: state.clips.map(clip => clip.id) } });
    }),
    named('edit_view', async (_id, args) => output({ editId: 'e', revision: state.revision, renderMode: args.file ? 'source' : 'composite',
      ...(args.file ? { file: args.file, duration: 60, coverage: '仅查看这些原素材时间点' } : { clipIds: [] }),
      frames: [{ time: args.time ?? 1, mimeType: 'image/jpeg', file: args.file || 'index.html' }] })),
    named('edit_delivery_check', async (_id, args) => output({ revision: state.revision, issues: [], ...(args.exportId ? { export: { exportId: args.exportId, inputRevision: state.revision, status: 'checked' } } : {}) })),
    named('hyperframes_export', async () => output({ exportId: 'export1', status: 'preparing' })),
    named('hyperframes_exports', async () => output([{ exportId: 'export1', inputRevision: state.revision, status: 'complete' }])),
    named('workspace_run', async () => { throw new Error('must never execute'); }),
  ], turn, entry.generation, []);
  let sequence = 0;
  const call = async (name, args = {}, id = `${name}-${++sequence}`) => {
    const toolResult = await tools.find(tool => tool.name === name).execute(id, args);
    manager.appendMessage({ role: 'assistant', content: [{ type: 'toolCall', id, name, arguments: args }], timestamp: Date.now(), stopReason: 'toolUse' });
    manager.appendMessage({ role: 'toolResult', toolCallId: id, toolName: name, content: toolResult.content, isError: Boolean(toolResult.isError), timestamp: Date.now() });
    return toolResult;
  };
  const analyze = async () => { await call('edit_media_info', { file: 'voice.mp4' }); await call('edit_transcribe', { file: 'voice.mp4' }); await call('media_transcription', { taskId: 'asr1' }); await call('edit_silences', { file: 'voice.mp4' }); await call('edit_view', { file: 'voice.mp4' }); };
  const plan = async duration => {
    await analyze();
    const evidence = turn.editorialStage.receipts.filter(receipt => receipt.tool === 'edit_silences').at(-1);
    return call('editorial_plan', { basisRevision: turn.editRevision, operations: ['cut'], preserveSubtitles: true, reason: turn.userText,
      cuts: [{ clipId: 'v', file: 'voice.mp4', timelineStart: duration, timelineEnd: state.duration, sourceStart: duration, sourceEnd: state.duration, reason: 'silence', evidenceToolCallId: evidence.toolCallId }] });
  };
  const handoff = async (outcome, extra = {}) => call('editorial_handoff', { basisRevision: turn.editRevision, outcome, summary: '已按实际证据检查当前版本', evidenceToolCallIds: turn.editorialStage.receipts.filter(r => r.ok).map(r => r.toolCallId), decisions: [{ action: '保留原字幕，只剪静音', reason: '按最新保留镜头决定', tool: 'edit_patch_element', clipId: 'v' }], speechFiles: ['voice.mp4'], limitations: ['咳嗽与实际听音未验证'], ...extra });
  const observer = () => ({ lastAssistantMessage: { role: 'assistant', content: [{ type: 'text', text: '阶段回复' }] }, toolActivity: [], execution: [], finalMessageId: 'message-1' });
  const run = async (request, handler) => {
    manager.appendCustomEntry('beeftv.canvas.turn.started', { turnId: turn.turnId, workspaceContext: turn.workspaceContext });
    return runEditorialWorkflow({ entry, request, message: turn.userText, timeoutMs: 900000, readSnapshot: async () => structuredClone(state), onEvent: () => {}, runPrompt: async prompt => { assert.ok(prompt.includes('当前时间线')); await handler(turn.editorialStage.role, prompt); return { observer: observer(), error: null }; } });
  };
  const advance = async (expectedRole, handler, exportRequested = false) => {
    turn.turnId = `advance-${expectedRole}-${++sequence}`;
    return run({ role: 'auto', exportRequested, action: 'advance', expectedRole, resumeWorkflowId: turn.workflowJournal.read()[0].id }, handler);
  };
  return { manager, directory, turn, entry, state, tools, call, analyze, plan, handoff, run, advance };
}

test('five phases use one real journal/session and latest 60→48→45 timeline, with checked export', async t => {
  const f = fixture(t), revisions = [];
  const execute = async role => {
    revisions.push(f.turn.editRevision);
    if (role === 'analyze') { await f.analyze(); await f.handoff('analyzed'); }
    if (role === 'rough_cut' || role === 'fine_cut') { await f.plan(role === 'rough_cut' ? 48 : 45); await f.call('edit_patch_element', { duration: role === 'rough_cut' ? 48 : 45 }); await f.analyze(); await f.handoff('edited', { operationKind: 'cut' }); }
    if (role === 'direct') { await f.call('edit_view', { time: 1 }); await f.handoff('planned'); }
    if (role === 'deliver') { await f.call('edit_view', { time: 1 }); await f.call('edit_delivery_check'); await f.call('hyperframes_export'); await f.call('hyperframes_exports'); await f.call('edit_delivery_check', { exportId: 'export1' }); await f.handoff('delivered'); }
  };
  const first = await f.run({ role: 'auto', exportRequested: false }, execute);
  assert.deepEqual(revisions, [1]);
  assert.equal(f.state.duration, 60);
  assert.deepEqual(f.turn.workflowJournal.read()[0].steps.map(step => step.state), ['done', 'pending', 'pending', 'pending', 'pending']);
  const stages = [...first.editorialStages];
  for (const role of ['rough_cut', 'direct', 'fine_cut', 'deliver']) {
    const result = await f.advance(role, execute, role === 'deliver');
    assert.deepEqual(result.editorialStages.map(stage => stage.role), [role]);
    stages.push(...result.editorialStages);
  }
  assert.deepEqual(revisions, [1, 1, 2, 2, 3]);
  assert.equal(f.state.duration, 45);
  assert.ok(stages.every(stage => stage.state === 'verified'));
  const restored = SessionManager.open(f.manager.getSessionFile(), path.join(f.directory, 'sessions'), f.directory);
  const workflow = workflowJournal(restored, 'test-session').read()[0];
  assert.deepEqual(workflow.editorialRequest, { role: 'auto', exportRequested: false });
  assert.ok(workflow.steps.every(step => step.state === 'done'));
  assert.equal(restored.getEntries().filter(e => e.customType === 'mengyang.editorial-stage').length, 5);
});

test('reviewed rough cut persists a read-only draft and applies only the latest approved plan', async t => {
  const f = fixture(t);
  const base = { role: 'rough_cut', exportRequested: false, review: true };
  const assembly = duration => ({ videoClips: [{ file: 'voice.mp4', start: 0, sourceStart: 0, duration }] });
  async function draft(duration, request) {
    return (await f.run(request, async (_role, prompt) => {
      assert.match(prompt, /提案讨论/);
      await f.call('edit_media_info', { file: 'voice.mp4' });
      await f.call('editorial_plan', { basisRevision: 1, operations: ['cut'], assembleTimeline: true, preserveSubtitles: true,
        assembly: assembly(duration), reason: '保留开头信息，缩短收尾' });
      await assert.rejects(f.call('edit_assemble_timeline', assembly(duration)), { reason: 'editorial_approval_required' });
      await f.handoff('proposed');
    })).editorialStages[0];
  }
  const first = await draft(48, base);
  assert.equal(first.state, 'proposed');
  assert.equal(f.state.revision, 1);
  assert.equal(f.turn.workflowJournal.read()[0].steps[0].proposal.id, first.proposal.id);
  const resume = { ...base, expectedRole: 'rough_cut', resumeWorkflowId: first.workflowId };
  f.turn.turnId = 'revise';
  const second = await draft(51, { ...resume, action: 'revise' });
  assert.notEqual(first.proposal.id, second.proposal.id);
  assert.ok(second.proposal.decisions.some(row => row.timelineEnd === 51));
  f.turn.turnId = 'stale';
  await assert.rejects(f.run({ ...resume, action: 'approve', proposalId: first.proposal.id }, () => assert.fail('old draft')), { reason: 'editorial_proposal_outdated' });
  f.turn.turnId = 'approve';
  const approve = { ...resume, action: 'approve', proposalId: second.proposal.id };
  const { editorialStages: [finished] } = await runEditorialWorkflow({ entry: f.entry, request: approve, message: '按此方案初剪',
    readSnapshot: async () => structuredClone(f.state), runPrompt: () => assert.fail('approval must use the exact plan, not the model'), timeoutMs: 1000, onEvent() {},
    runApprovedPlan: (stage, reportProgress) => applyEditorialProposal({ stage, reportProgress, runTool: async (name, args, opts) =>
      JSON.parse((await f.call(name, args, opts.id)).content[0].text) }) });
  assert.equal(finished.state, 'verified');
  assert.equal(f.state.revision, 2);
  assert.equal(f.state.duration, 51);
  assert.equal(f.turn.workflowJournal.read()[0].steps[0].proposal, undefined);
  await assert.rejects(f.run(approve, () => assert.fail('duplicate approval')), { reason: 'editorial_proposal_outdated' });
});

test('second fine cut receives current 48-second revision, never the original 60-second source', async t => {
  const f = fixture(t);
  await f.run({ role: 'fine_cut', exportRequested: false }, async () => { await f.plan(48); await f.call('edit_patch_element', { duration: 48 }); await f.analyze(); await f.handoff('edited', { operationKind: 'cut' }); });
  f.turn.turnId = 'second';
  const result = await f.run({ role: 'fine_cut', exportRequested: false }, async (_role, prompt) => {
    assert.ok(prompt.includes('"duration":48'));
    assert.equal(f.turn.editRevision, 2);
    await f.plan(44); await f.call('edit_patch_element', { duration: 44 }); await f.analyze(); await f.handoff('edited', { operationKind: 'cut' });
  });
  assert.equal(result.editorialStages[0].revisionBefore, 2);
  assert.equal(result.editorialStages[0].revisionAfter, 3);
});

test('Vlog preview revision preserves the edit and only the latest confirmed candidate replaces its timeline', async t => {
  const f = fixture(t);
  const base = { role: 'direct', mode: 'vlog', review: true, exportRequested: false };
  const options = { entry: f.entry, message: '当前项目的 Vlog', timeoutMs: 1000, onEvent() {},
    readSnapshot: async () => structuredClone(f.state), runPrompt: () => assert.fail('Vlog calls its scoped native tools') };
  const draft = (request, letter, previous) => runEditorialWorkflow({ ...options, request, runVlog: async stage => {
    assert.equal(stage.priorProposal?.plan.vlogSpec.title, previous);
    stage.plan = { basisRevision: 1, vlogSpec: { title: letter }, scenePreviews: [{ candidateId: 'candidate_' + letter.repeat(32),
      label: letter, baseRevision: 1, start: 0, duration: 26, sourceHash: letter.repeat(64) }] };
    stage.handoff = { basisRevision: 1, outcome: 'proposed', summary: '已渲染小样', decisions: [{ timelineStart: 0, action: '标题', reason: '开场' }], limitations: [] };
  } });
  const { editorialStages: [first] } = await draft(base, 'a');
  assert.equal(first.proposal.previewKind, 'vlog');
  assert.equal(f.state.revision, 1);
  assert.equal(f.turn.workflowJournal.read()[0].editorialRequest.mode, 'vlog');
  const resume = { ...base, resumeWorkflowId: first.workflowId, expectedRole: 'direct' };
  f.turn.turnId = 'vlog-revise';
  const { editorialStages: [second] } = await draft({ ...resume, action: 'revise' }, 'b', 'a');
  assert.equal(f.state.duration, 60);
  const approved = { ...resume, action: 'approve', proposalId: second.proposal.id, candidateId: second.proposal.previews[0].candidateId };
  await assert.rejects(runEditorialWorkflow({ ...options, request: { ...approved, proposalId: first.proposal.id } }), { reason: 'editorial_proposal_outdated' });
  f.turn.turnId = 'vlog-approve';
  const { editorialStages: [finished] } = await runEditorialWorkflow({ ...options, request: approved,
    runApprovedPlan: (stage, reportProgress) => applyEditorialProposal({ stage, reportProgress, runTool: async (tool, args) => {
      assert.equal(tool, 'hyperframes_add_scene');
      assert.deepEqual(args, { candidateId: approved.candidateId, sourceHash: 'b'.repeat(64), start: 0, append: false, track: 0, replaceTimeline: true });
      const result = { candidateId: args.candidateId, sceneId: 'new-vlog', sourceFile: 'scenes/new-vlog/scene.html', replacedClipIds: ['v'] };
      Object.assign(f.state, { revision: 2, fileHash: 'vlog', duration: 26, clips: [{ id: 'new-vlog', source: result.sourceFile, start: 0, duration: 26 }] });
      f.turn.editRevision = 2;
      const receipt = { revision: 2, result };
      stage.receipts.push({ ok: true, tool, toolCallId: 'approved-vlog', revision: 1, revisionAfter: 2, data: receipt });
      return receipt;
    } }) });
  assert.equal(finished.state, 'verified');
  await assert.rejects(runEditorialWorkflow({ ...options, request: approved }), { reason: 'editorial_proposal_outdated' });
});

test('Shotcraft goes from verified picture coverage to director and bounded native fine cut in the same workflow', async t => {
  const f = fixture(t);
  f.turn.userText = '无口播，按画面与音乐做转场精剪';
  f.state.clips.push({ tag: 'video', id: 'v2', source: 'second.mp4', start: 30, duration: 30, sourceStart: 0, playbackRate: 1 });
  f.state.clips.push({ tag: 'audio', id: 'music', source: 'music.mp3', start: 0, duration: 60, sourceStart: 0, playbackRate: 1 });
  f.state.clips[0].duration = 30;
  const request = { role: 'shotcraft', exportRequested: false };
  const analyzed = await f.run(request, async () => {
    await f.call('edit_view', { time: 5 });
    const partial = await f.handoff('analyzed', { speechFiles: [] });
    assert.equal(partial.isError, true);
    await f.call('edit_view', { time: 35 });
    await f.handoff('analyzed', { speechFiles: [] });
  });
  assert.equal(analyzed.editorialStages[0].state, 'verified');
  assert.equal(f.state.revision, 1);
  const workflowId = f.turn.workflowJournal.read()[0].id;
  const next = expectedRole => ({ ...request, action:'advance', expectedRole, resumeWorkflowId: workflowId });
  f.turn.turnId = 'shotcraft-direct';
  const directed = await f.run(next('direct'), async () => {
    await f.call('edit_view', { time: 29 });
    const decisions = [{ clipId:'v2', targetTime:30, kind:'keep', action:'保留硬切', reason:'延续动作' }];
    const shots = [{ clipId:'v2', sourceStart:2, duration:12 }, { clipId:'v', sourceStart:3, duration:12, volume:0 }];
    assert.equal((await f.handoff('planned', { speechFiles: [], decisions })).isError, true);
    const joins = [{ incomingIndex:2, preset:'cut', reason:'延续动作' }];
    const cues = [
      { clipId:'music', kind:'music', sourceStart:1, start:3, duration:8, volume:.4, reason:'动作后入音乐' },
      { clipId:'v', kind:'ambience', sourceStart:2, start:10, duration:4, volume:.8, reason:'现场声先于画面进入' },
    ];
    const invalidAudio = { replaceClipIds:['music'], cues: [{ ...cues[0], start:23 }] };
    assert.equal((await f.handoff('planned', { speechFiles: [], decisions, shotcraftPlan: { shots, joins, audio:invalidAudio } })).isError, true);
    await f.handoff('planned', { speechFiles: [], decisions, shotcraftPlan: { shots, joins, audio:{ replaceClipIds:['music'], cues } } });
  });
  assert.equal(directed.editorialStages[0].state, 'verified');
  assert.equal(f.state.revision, 1);
  f.turn.turnId = 'shotcraft-fine';
  const fine = await f.run(next('fine_cut'), async (_role,prompt) => {
    assert.match(prompt, /延续动作/);
    await f.call('editorial_plan',{ basisRevision:1, operations:['cut'], assembleTimeline:true, preserveSubtitles:true,reason:'遵循导演交接' });
    await assert.rejects(f.call('edit_assemble_timeline',{ videoClips:[{ file:'second.mp4', sourceStart:29, duration:2, start:0 }] }), { reason:'editorial_plan_frozen' });
    await f.call('edit_assemble_timeline',{ applyApprovedShotcraft: true });
    await assert.rejects(f.call('edit_assemble_timeline',{ applyApprovedShotcraft: true }), { reason:'editorial_plan_frozen' });
    assert.equal((await f.handoff('edited',{ operationKind:'cut', speechFiles:[] })).isError, true);
    await f.call('edit_view', { time: 11 });
    await f.handoff('edited',{ operationKind:'cut', speechFiles:[] });
  });
  assert.equal(fine.editorialStages[0].state, 'verified');
  assert.equal(f.state.duration, 24);
  assert.equal(f.state.revision, 2);
  assert.equal(f.state.clips[0].source, 'second.mp4');
  assert.equal(f.state.clips[1].volume, 0);
  assert.deepEqual(f.state.clips.slice(2).map(({ source, start, duration, trackIndex }) => [source, start, duration, trackIndex]), [
    ['music.mp3', 3, 8, 51], ['voice.mp4', 10, 4, 52],
  ]);
  assert.deepEqual(f.turn.workflowJournal.read()[0].steps.map(step => [step.id, step.state]), [
    ['analyze', 'done'], ['direct', 'done'], ['fine_cut', 'done'],
  ]);
});

test('stage consultation is read-only advice and does not require a fake cut', async t => {
  const f = fixture(t);
  f.turn.userText = '什么是粗剪？';
  const result = await f.run({ role: 'rough_cut', exportRequested: false }, async () => f.handoff('advice', { speechFiles: [] }));
  assert.equal(result.editorialStages[0].state, 'verified');
  assert.equal(f.state.duration, 60);
});

test('empty speechFiles cannot bypass actual audio and subtitle-only edits cannot pass rough cutting', async t => {
  const f = fixture(t);
  let independentChecks;
  const result = await f.run({ role: 'rough_cut', exportRequested: false }, async () => {
    await f.call('edit_media_info', { file: 'voice.mp4' });
    await f.plan(59);
    f.turn.editorialStage.receipts = f.turn.editorialStage.receipts.filter(receipt => !['media_transcription', 'edit_transcribe'].includes(receipt.tool));
    await f.call('edit_patch_element', { duration: 60 });
    const rejected = await f.handoff('edited', { operationKind: 'cut', speechFiles: [] });
    assert.equal(rejected.isError, true);
    assert.equal(f.turn.editorialStage.handoff, null);
    independentChecks = verifyEditorialStage({ ...f.turn.editorialStage, expectedRevision: f.state.revision,
      handoff: { basisRevision: f.state.revision, outcome: 'edited', operationKind: 'cut', speechFiles: [], decisions: [] } },
    f.turn.editorialStage.before, structuredClone(f.state), { role: 'rough_cut', exportRequested: false });
  });
  const failed = result.editorialStages[0].checks.filter(c => !c.passed).map(c => c.id);
  assert.ok(failed.includes('timestamped_speech'));
  assert.equal(independentChecks.find(c => c.id === 'media_timing_changed').passed, false);
  assert.equal(result.editorialStages[0].state, 'blocked');
});

test('failed or claimed work stops auto before later phases and saves waiting checkpoint', async t => {
  const f = fixture(t);
  const seen = [];
  const result = await f.run({ role: 'auto', exportRequested: false }, async role => { seen.push(role); await f.handoff('analyzed', { speechFiles: [] }); });
  assert.deepEqual(seen, ['analyze']);
  assert.equal(result.editorialStages[0].state, 'blocked');
  assert.equal(f.turn.workflowJournal.read()[0].steps[0].state, 'waiting');
});

test('resume retries the same started stage but does not approve the next stage', async t => {
  const f = fixture(t);
  await f.run({ role: 'auto', exportRequested: false }, async () => { await f.analyze(); await f.handoff('analyzed'); });
  const workflow = f.turn.workflowJournal.read()[0];
  const request = { role: 'auto', exportRequested: false, resumeWorkflowId: workflow.id };
  const awaitingUser = await f.run(request, async () => assert.fail('Resuming an analyzed project must wait for approval'));
  assert.match(awaitingUser.observer.lastAssistantMessage.content[0].text, /交给初剪师/);
  await f.advance('rough_cut', () => f.handoff('blocked'));
  f.turn.turnId = 'resume';
  const seen = [];
  await f.run(request, async role => {
    seen.push(role);
    await f.analyze(); await f.handoff('no_change');
  });
  assert.deepEqual(seen, ['rough_cut']);
  assert.deepEqual(f.turn.workflowJournal.read()[0].steps.map(step => step.state), ['done', 'done', 'pending', 'pending', 'pending']);
  assert.equal(f.turn.workflowJournal.read().length, 1);
  await assert.rejects(f.run({ ...request, resumeWorkflowId: 'foreign' }, async () => {}), /当前会话/);
});

test('handoff rejects a stale button or edited timeline and discussion preserves the verified role', async t => {
  const f = fixture(t);
  const done = async () => { await f.analyze(); await f.handoff('analyzed'); };
  await f.run({ role: 'auto', exportRequested: false }, done);
  const request = { role: 'auto', exportRequested: false, resumeWorkflowId: f.turn.workflowJournal.read()[0].id };
  await assert.rejects(f.advance('fine_cut', async () => assert.fail('Stage was skipped')), /当前交接状态/);
  f.turn.turnId = 'analyst-discussion';
  const reply = await f.run({ ...request, action: 'revise', expectedRole: 'analyze' }, async () => f.handoff('advice', { speechFiles: [] }));
  assert.equal(reply.editorialStages[0].state, 'verified');
  assert.equal(f.state.revision, 1);
  f.state.revision = 2;
  f.state.fileHash = 'manual-edit';
  const stale = await f.advance('rough_cut', async () => assert.fail('Stage started on a stale review'));
  assert.equal(stale.error.reason, 'editorial_review_outdated');
  assert.deepEqual(f.turn.workflowJournal.read()[0].steps.map(step => step.state), ['done', 'pending', 'pending', 'pending', 'pending']);
  f.turn.turnId = 'analyst-recheck';
  assert.equal((await f.run({ ...request, action: 'revise', expectedRole: 'analyze' }, done)).editorialStages[0].revisionAfter, 2);
  const rough = await f.advance('rough_cut', async () => { await f.analyze(); await f.handoff('no_change'); });
  assert.equal(rough.editorialStages[0].revisionBefore, 2);
  assert.equal(rough.editorialStages[0].state, 'verified');
});

test('exports and unrestricted scripts are denied outside explicit delivery; receipt IDs are returned', async t => {
  const f = fixture(t);
  await f.run({ role: 'analyze', exportRequested: false }, async () => {
    await assert.rejects(f.call('hyperframes_export'), /当前素材分析阶段/);
    await assert.rejects(f.call('workspace_run'), /当前素材分析阶段/);
    const result = await f.call('edit_media_info', { file: 'voice.mp4' });
    assert.ok(JSON.parse(result.content.at(-1).text).editorialReceipt.toolCallId);
    await f.handoff('advice');
  });
});

test('stage guards refuse stale handoff and forged receipt IDs', async t => {
  const f = fixture(t);
  await f.run({ role: 'analyze', exportRequested: false }, async () => {
    await assert.rejects(f.handoff('advice', { basisRevision: 0 }), /当前版本/);
    await assert.rejects(f.handoff('advice', { evidenceToolCallIds: ['fake'] }), /不存在或失败/);
    await f.handoff('advice');
  });
});

test('knowledge and handoff respect the existing tool-step budget', async () => {
  const context = new AsyncLocalStorage();
  const turn = { workspaceContext: { mode: 'edit' }, editorialStage: { role: 'analyze', receipts: [] }, editRevision: 1 };
  const tools = wrapEditorialTools([], turn, {}, [], context);
  const budget = createTurnBudget({ maxToolSteps: 1 });
  await context.run(budget, async () => {
    await tools.find(t => t.name === 'editorial_knowledge').execute('knowledge', { stage: 'analyze' });
    await assert.rejects(tools.find(t => t.name === 'editorial_handoff').execute('handoff', { basisRevision: 1 }), error => error.reason === 'turn_tool_step_budget_exhausted');
  });
});

test('request contract rejects unsupported roles and export scope', () => {
  assert.equal(validateEditorialRequest(undefined, false, null), null);
  assert.throws(() => validateEditorialRequest('unknown', false, { mode: 'edit' }));
  assert.throws(() => validateEditorialRequest('rough_cut', true, { mode: 'edit' }));
  assert.throws(() => validateEditorialRequest('analyze', false, { mode: 'canvas' }));
});

test('quality gate never accepts an old export or a concurrent timeline version', () => {
  const before = { revision: 2, duration: 40, fileHash: 'a', clips: [{}] };
  const stage = { role: 'deliver', expectedRevision: 2, handoff: { basisRevision: 3, outcome: 'delivered', decisions: [] }, receipts: [{ ok: true, tool: 'hyperframes_exports', data: [{ status: 'complete', inputRevision: 1 }] }] };
  const checks = verifyEditorialStage(stage, before, { ...before, revision: 3 }, { exportRequested: true });
  assert.equal(checks.find(c => c.id === 'latest_revision').passed, false);
  assert.equal(checks.find(c => c.id === 'export_complete').passed, false);
});

test('cancellation during the initial native read never launches a model stage', async t => {
  const f = fixture(t); let calls = 0;
  const result = await runEditorialWorkflow({ entry: f.entry, request: { role: 'analyze', exportRequested: false }, message: 'stop', timeoutMs: 1000,
    readSnapshot: async () => { f.entry.generation.aborted = true; return structuredClone(f.state); }, onEvent: () => {}, runPrompt: async () => { calls++; throw new Error('must not run'); } });
  assert.equal(calls, 0);
  assert.equal(result.editorialStages[0].state, 'failed');
});

test('a later external revision cannot silently rebase the frozen cut plan', async t => {
  const f = fixture(t);
  await f.run({ role: 'fine_cut', exportRequested: false }, async () => {
    await f.plan(48);
    f.turn.editRevision = 99;
    await assert.rejects(f.call('edit_patch_element', { duration: 48 }), /外部修改/);
    f.turn.editRevision = 1;
    await f.handoff('no_change');
  });
  assert.equal(f.state.duration, 60);
});

test('bad cut evidence is refused before any native timeline write', async t => {
  const f = fixture(t);
  await f.run({ role: 'fine_cut', exportRequested: false }, async () => {
    await f.analyze();
    await assert.rejects(f.call('editorial_plan', { basisRevision: 1, operations: ['cut'], preserveSubtitles: true, reason: 'remove pauses', cuts: [{ clipId: 'v', file: 'voice.mp4', timelineStart: 10, timelineEnd: 12, sourceStart: 10, sourceEnd: 12, reason: 'silence', evidenceToolCallId: f.turn.editorialStage.receipts.at(-1).toolCallId }] }), /静音映射/);
    await assert.rejects(f.call('edit_patch_element', { duration: 48 }), /editorial_plan/);
    await f.handoff('no_change');
  });
  assert.equal(f.state.duration, 60);
});

test('no_change cannot conceal edits, and a frozen cut target cannot be relabelled packaging', async t => {
  const f = fixture(t);
  const result = await f.run({ role: 'fine_cut', exportRequested: false }, async () => {
    await f.plan(48); await f.call('edit_patch_element', { duration: 48 }); await f.analyze(); await f.handoff('no_change');
  });
  assert.equal(result.editorialStages[0].checks.find(c => c.id === 'no_change_matches_timeline').passed, false);
  f.turn.turnId = 'next';
  const next = await f.run({ role: 'fine_cut', exportRequested: false }, async () => {
    await f.plan(45); await f.call('edit_patch_element', { duration: 45 }); await f.analyze(); await f.handoff('edited', { operationKind: 'packaging' });
  });
  assert.equal(next.editorialStages[0].checks.find(c => c.id === 'planned_operation').passed, false);
});

test('later roles reuse a verified source/ASR binding without starting transcription again', async t => {
  const f = fixture(t);
  const execute = async role => {
    if (role === 'analyze') { await f.analyze(); await f.handoff('analyzed'); return; }
    if (role === 'rough_cut' || role === 'fine_cut') {
      await f.call('edit_media_info', { file: 'voice.mp4' });
      await f.call('media_transcription', { taskId: 'asr1' });
      await f.call('edit_silences', { file: 'voice.mp4' });
      assert.equal(f.turn.editorialStage.receipts.filter(r => r.tool === 'edit_transcribe').length, 0);
      await f.handoff('no_change'); return;
    }
    await f.call('edit_view'); if (role === 'deliver') await f.call('edit_delivery_check'); await f.handoff(role === 'direct' ? 'planned' : 'delivered');
  };
  assert.equal((await f.run({ role: 'auto', exportRequested: false }, execute)).editorialStages[0].state, 'verified');
  for (const role of ['rough_cut', 'direct', 'fine_cut', 'deliver']) {
    assert.equal((await f.advance(role, execute)).editorialStages[0].state, 'verified');
  }
});

for (const role of ['direct', 'deliver']) test(`${role} handoff rejects real source-frame shape and accepts current composite after correction`, async t => {
  const f = fixture(t);
  const result = await f.run({ role, exportRequested: false }, async (_role, prompt) => {
    assert.ok(prompt.includes('不传 file'));
    const source = await f.call('edit_view', { file: 'voice.mp4', time: 1 });
    assert.equal(JSON.parse(source.content[0].text).frames[0].file, 'voice.mp4');
    const rejected = await f.handoff(role === 'direct' ? 'planned' : 'delivered');
    const data = JSON.parse(rejected.content[0].text);
    assert.equal(rejected.isError, true);
    assert.equal(data.saved, false);
    assert.equal(data.reason, 'editorial_handoff_incomplete');
    assert.equal(data.retryHandoff, true);
    assert.equal(f.turn.editorialStage.handoff, null);
    assert.deepEqual(data.nextActions[0].arguments, { time: 1 });
    const composite = await f.call('edit_view', data.nextActions[0].arguments);
    assert.equal(JSON.parse(composite.content[0].text).frames[0].file, 'index.html');
    if (role === 'deliver') await f.call('edit_delivery_check');
    const accepted = await f.handoff(role === 'direct' ? 'planned' : 'delivered');
    assert.equal(accepted.isError, undefined);
    assert.equal(JSON.parse(accepted.content[0].text).verificationPending, true);
  });
  assert.equal(result.editorialStages[0].state, 'verified');
});

test('handoff refuses stale composite frames, then independently checks the latest native revision after a successful retry', async t => {
  const f = fixture(t);
  const result = await f.run({ role: 'direct', exportRequested: false }, async () => {
    await f.call('edit_view', { time: 1 });
    f.turn.editorialStage.receipts.at(-1).data.revision = 0;
    assert.equal((await f.handoff('planned')).isError, true);
    await f.call('edit_view', { time: 2 });
    assert.equal(JSON.parse((await f.handoff('planned')).content[0].text).saved, true);
    // Simulate an external edit after tool preflight but before final native read.
    f.state.revision = 2;
    f.state.fileHash = 'external';
  });
  assert.equal(result.editorialStages[0].state, 'blocked');
  assert.equal(result.editorialStages[0].checks.find(item => item.id === 'latest_revision').passed, false);
  assert.equal(result.editorialStages[0].checks.find(item => item.id === 'director_preview').passed, false);
});

test('a director staged plan needs current composite citation and located decisions', async t => {
  const f = fixture(t);
  const result = await f.run({ role: 'direct', exportRequested: false }, async (_role, prompt) => {
    assert.match(prompt, /contactSheet:true/);
    await f.call('edit_view', { contactSheet: true, times: [1, 3] });
    const noCitation = await f.handoff('planned', { evidenceToolCallIds: [] });
    assert.equal(noCitation.isError, true);
    assert.ok(JSON.parse(noCitation.content[0].text).missing.some(check => check.id === 'method_decisions'));
    const unplaced = await f.handoff('planned', { decisions: [{ action: '直接切', reason: '动作延续' }] });
    assert.equal(unplaced.isError, true);
    const anchored = await f.handoff('planned', { decisions: [{ action: '保持直接切', reason: '前后动作方向连续', kind: 'transition', targetTime: 3 }] });
    assert.equal(JSON.parse(anchored.content[0].text).saved, true);
  });
  assert.equal(result.editorialStages[0].state, 'verified');
});

test('handoff explains missing current-revision export and lets the same turn wait for completion', async t => {
  const f = fixture(t);
  const result = await f.run({ role: 'deliver', exportRequested: true }, async () => {
    await f.call('edit_view', { time: 1 });
    await f.call('edit_delivery_check');
    const rejected = await f.handoff('delivered');
    assert.equal(rejected.isError, true);
    const next = JSON.parse(rejected.content[0].text).nextActions.find(item => item.tool === 'hyperframes_exports');
    assert.deepEqual(next.arguments, { waitSeconds: 30 });
    await f.call('hyperframes_exports', next.arguments);
    await f.call('edit_delivery_check', { exportId: 'export1' });
    assert.equal(JSON.parse((await f.handoff('delivered')).content[0].text).saved, true);
  });
  assert.equal(result.editorialStages[0].state, 'verified');
});

test('a packaging-only plan cannot silently trim the underlying spoken video', async t => {
  const f = fixture(t);
  const result = await f.run({ role: 'fine_cut', exportRequested: false }, async () => {
    await f.analyze();
    await f.call('editorial_plan', { basisRevision: 1, operations: ['packaging'], preserveSubtitles: true, reason: '只加开头标题，保留口播' });
    await f.call('edit_patch_element', { duration: 48 });
    await f.analyze();
    await f.handoff('edited', { operationKind: 'packaging' });
  });
  assert.equal(result.editorialStages[0].state, 'blocked');
  const coverage = result.editorialStages[0].checks.find(item => item.id === 'packaging_preserves_media');
  assert.equal(coverage.passed, false);
  assert.match(coverage.note, /删除了原音视频源区间/);
});

test('packaging title additions preserve original media and cannot be relabelled as restoration', async t => {
  const f = fixture(t);
  const result = await f.run({ role: 'fine_cut', exportRequested: false }, async () => {
    await f.analyze();
    await f.call('editorial_plan', { basisRevision: 1, operations: ['packaging'], preserveSubtitles: true, reason: '添加可编辑标题' });
    await f.call('edit_patch_element', { duration: 60 });
    f.state.clips.push({ tag: 'div', id: 'title', start: 0, duration: 3 });
    await f.analyze();
    const relabelled = await f.handoff('edited', { operationKind: 'restore' });
    assert.equal(relabelled.isError, true);
    assert.equal(JSON.parse(relabelled.content[0].text).missing.some(item => item.id === 'planned_operation'), true);
    await f.handoff('edited', { operationKind: 'packaging' });
  });
  assert.equal(result.editorialStages[0].state, 'verified');
  assert.equal(result.editorialStages[0].checks.find(item => item.id === 'packaging_preserves_media').passed, true);
});

test('Doubao Volcengine Ark /api/v3 provider registration and eva-video-style skill injection', async () => {
  const { normalizeProviderBaseUrl, providerRegistration } = await import('./canvas-turn.mjs');
  const { withBundledEvaSkill } = await import('./skill-read-bridge.mjs');
  assert.equal(normalizeProviderBaseUrl('https://ark.cn-beijing.volces.com/api/v3/v1'), 'https://ark.cn-beijing.volces.com/api/v3');
  const reg = providerRegistration({
    api: 'openai-completions',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3/v1',
    modelId: 'doubao-seed-2-0-mini-260428',
    maxTokens: 16384,
    contextWindow: 128000,
    maxImages: 8,
    maxImageBytes: 4194304,
  });
  assert.equal(reg.baseUrl, 'https://ark.cn-beijing.volces.com/api/v3');
  assert.equal(reg.models[0].id, 'doubao-seed-2-0-mini-260428');
  assert.equal(reg.models[0].maxTokens, 16384);
  const snapshot = withBundledEvaSkill({ skills: [{ id: 'runtime_hyperframes', name: 'hyperframes' }] });
  assert.equal(snapshot.skills.some(s => s.name === 'eva-video-style'), true);
  assert.equal(snapshot.skills.some(s => s.name === 'mengyang-action' && s.displayName === '萌样 action'), true);
});

test('only the pinned loopback Ollama Chat Completions endpoint gets local compatibility', async () => {
  const { providerRegistration } = await import('./canvas-turn.mjs');
  const { modelReasoningPolicy } = await import('./output-policy.mjs');
  const api = 'openai-completions';
  const baseUrl = 'http://127.0.0.1:11434/v1';
  const modelId = 'qwen3.5:9b-q4_K_M';
  const reasoningPolicy = modelReasoningPolicy({ api, baseUrl, modelId, format: 'openai', effort: 'off', levels: ['off', 'low', 'high'] });
  const options = { api, baseUrl, modelId, maxTokens: 4096, contextWindow: 12288, maxImages: 4, maxImageBytes: 2 << 20, reasoningPolicy };
  const [local] = providerRegistration(options).models;
  assert.deepEqual(local.compat, { ...reasoningPolicy.model.compat, maxTokensField: 'max_tokens', supportsDeveloperRole: false, supportsStore: false });
  assert.equal(local.thinkingLevelMap.off, 'none');
  assert.equal(local.maxTokens, 4096);
  assert.deepEqual(local.input, ['text', 'image']);
  for (const override of [{ api: 'openai-responses' }, { baseUrl: 'http://127.0.0.1:11435/v1' }, { baseUrl: 'http://localhost:11434/v1' }, { baseUrl: 'https://external.example/v1' }]) {
    assert.deepEqual(providerRegistration({ ...options, ...override }).models[0].compat, reasoningPolicy.model.compat);
  }
});

test('each editorial stage gets its own deadline across a five-stage phone video edit', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mengyang-phone-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const manager = SessionManager.create(directory, path.join(directory, 'sessions'));
  manager.appendMessage({ role: 'assistant', content: [{ type: 'text', text: 'fixture' }], timestamp: Date.now(), stopReason: 'stop' });
  const turn = { turnId: 'phone-turn', userText: '把我随便拍的视频剪成专业成片', editRevision: 1, workspaceContext: { mode: 'edit', projectId: 'p', editId: 'e', revision: 1 }, workflowJournal: workflowJournal(manager, 'phone-session') };
  const entry = { turn, manager, generation: { aborted: false } };
  const state = { revision: 1, duration: 12.48, fileHash: 'phone-1', clips: [{ tag: 'video', id: 'v1', source: 'IMG_2026.MOV', start: 0, duration: 12.48, sourceStart: 0, playbackRate: 1 }] };
  const source = { resourceId: 'phone-res', assetId: 'phone-asset', sha256: 'b'.repeat(64) };
  const output = data => ({ content: [{ type: 'text', text: JSON.stringify(data) }] });
  const named = (name, execute) => ({ name, execute });
  const tools = wrapEditorialTools([
    named('edit_media_info', async () => output({ revision: state.revision, hasAudio: true, file: 'IMG_2026.MOV', source })),
    named('edit_transcribe', async () => output({ taskId: 'asr-phone', status: 'failed', errorMessage: '本地识别未发现语音内容', media: { file: 'IMG_2026.MOV', source } })),
    named('media_transcription', async () => output({ taskId: 'asr-phone', status: 'failed', errorMessage: '本地识别未发现语音内容', resultJson: '' })),
    named('edit_silences', async () => output({ revision: state.revision, file: 'IMG_2026.MOV',
      sourceIntervals: state.revision === 1 ? [{ start: 10, end: 12.48 }] : [],
      timelineIntervals: state.revision === 1 ? [{ clipId: 'v1', start: 10, end: 12.48, sourceStart: 10, sourceEnd: 12.48 }] : [], mappingWarnings: [] })),
    named('edit_patch_element', async (_id, args) => { state.revision++; state.duration = args.duration; state.clips[0].duration = args.duration; state.fileHash = `phone-${state.revision}`; turn.editRevision = state.revision; return output({ revision: state.revision }); }),
    named('edit_view', async (_id, args) => output({ editId: 'e', revision: state.revision, renderMode: args.file ? 'source' : 'composite', ...(args.file ? { file: args.file, duration: 12.48, coverage: '原素材' } : { clipIds: [] }), frames: [{ time: args.time ?? 1, mimeType: 'image/jpeg', file: args.file || 'index.html' }] })),
    named('edit_delivery_check', async () => output({ revision: state.revision, issues: [] })),
  ], turn, entry.generation, []);
  let sequence = 0;
  const call = async (name, args = {}) => tools.find(tool => tool.name === name).execute(`${name}-${++sequence}`, args);
  const analyze = async () => { await call('edit_media_info', { file: 'IMG_2026.MOV' }); await call('edit_transcribe', { file: 'IMG_2026.MOV' }); await call('media_transcription', { taskId: 'asr-phone' }); await call('edit_silences', { file: 'IMG_2026.MOV' }); };
  const handoff = async (outcome, extra = {}) => call('editorial_handoff', {
    basisRevision: turn.editRevision,
    outcome,
    summary: '已完成手机实拍视频阶段处理',
    evidenceToolCallIds: turn.editorialStage.receipts.filter(r => r.ok).map(r => r.toolCallId),
    decisions: [{ action: '裁剪冗余尾段并添加包装', reason: '提升手机随手拍节奏感', tool: 'edit_patch_element', clipId: 'v1' }],
    speechFiles: ['IMG_2026.MOV'],
    limitations: ['环境音实拍无口播台词'],
    ...extra,
  });
  const observer = () => ({ lastAssistantMessage: { role: 'assistant', content: [{ type: 'text', text: '阶段完成' }] }, toolActivity: [], execution: [], finalMessageId: 'msg-phone' });
  let now = 0;
  const stageTimeout = 15 * 60_000;
  const run = request => runEditorialWorkflow({
    entry,
    request,
    message: turn.userText,
    timeoutMs: stageTimeout,
    now: () => now,
    readSnapshot: async () => structuredClone(state),
    onEvent: () => {},
    runPrompt: async (_prompt, remaining) => {
      assert.equal(remaining, stageTimeout);
      now += 8 * 60_000;
      const role = turn.editorialStage.role;
      if (role === 'analyze') {
        await analyze();
        await call('edit_view', { file: 'IMG_2026.MOV' });
        await handoff('analyzed');
      } else if (role === 'rough_cut') {
        await analyze();
        const silEvidence = turn.editorialStage.receipts.filter(r => r.tool === 'edit_silences').at(-1);
        await call('editorial_plan', {
          basisRevision: turn.editRevision,
          operations: ['cut'],
          preserveSubtitles: true,
          reason: '裁去结尾晃动冗余镜头',
          cuts: [{ clipId: 'v1', file: 'IMG_2026.MOV', timelineStart: 10, timelineEnd: 12.5, sourceStart: 10, sourceEnd: 12.5, reason: 'silence', evidenceToolCallId: silEvidence.toolCallId }],
        });
        await call('edit_patch_element', { duration: 10 });
        await analyze();
        await handoff('edited', { operationKind: 'cut' });
      } else if (role === 'direct') {
        await call('edit_view', { time: 1 });
        await handoff('planned');
      } else if (role === 'fine_cut') {
        await analyze();
        await call('editorial_plan', {
          basisRevision: turn.editRevision,
          operations: ['packaging'],
          preserveSubtitles: true,
          reason: '加入青橙电影感调色与综艺花字包装',
        });
        await call('edit_patch_element', { duration: 10 });
        state.clips.push({ tag: 'div', id: 'title-card', start: 0, duration: 3 });
        await analyze();
        await handoff('edited', { operationKind: 'packaging' });
      } else if (role === 'deliver') {
        await call('edit_view', { time: 1 });
        await call('edit_delivery_check');
        await handoff('delivered');
      }
      return { observer: observer(), error: null };
    },
  });
  const initial = { role: 'auto', exportRequested: false };
  assert.equal((await run(initial)).editorialStages[0].state, 'verified');
  const resumeWorkflowId = turn.workflowJournal.read()[0].id;
  for (const expectedRole of ['rough_cut', 'direct', 'fine_cut', 'deliver']) {
    turn.turnId = `phone-${expectedRole}`;
    const result = await run({ ...initial, resumeWorkflowId, action: 'advance', expectedRole });
    assert.equal(result.editorialStages[0].state, 'verified');
  }
  assert.equal(now, 40 * 60_000);
  assert.equal(state.duration, 10);
});
