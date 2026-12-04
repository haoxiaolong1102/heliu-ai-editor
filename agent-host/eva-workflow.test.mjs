import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaSpeechCandidates, evaTurnProgress, findEvaRun, parseEvaPlan, runEvaWorkflow } from './eva-workflow.mjs';
import { transcriptionHash } from './editorial-asr-evidence.mjs';

const context = { mode: 'edit', projectId: 'project', editId: 'edit', revision: 4 };
const skill = { name: 'eva-video-style' };
const goal = '用这个技能给当前视频做口播包装';
const before = { revision: 4, width: 1920, height: 1080, duration: 12, fileHash: 'before', clips: [
  { id: 'clip', tag: 'video', track: 0, source: 'assets/clip.mp4', sourceStart: 3, start: 0, duration: 12, playbackRate: 1 },
] };
const segments = [
  { startMs: 0, endMs: 990, text: '原工程已删除的语句' },
  { startMs: 3700, endMs: 4700, text: '上一段讲输入准备' },
  { startMs: 8400, endMs: 9600, text: '用两步验证输出' },
];
const decision = JSON.stringify({ beats: [{ id: 'cue_1', style: 'lime', text: '输入准备' }, { id: 'cue_2', style: 'quote', text: '验证输出' }] });
const source = { sha256: 'a'.repeat(64), resourceId: 'source-resource', assetId: 'source-asset' };
const transcription = { taskId: 'asr-task', status: 'succeeded', resultJson: JSON.stringify({ segments }) };
const binding = { ...context, file: before.clips[0].source, sourceHash: source.sha256, resourceId: source.resourceId,
  assetId: source.assetId, taskId: transcription.taskId, resultHash: transcriptionHash(transcription) };

function fixture({ delayOnce = false, loseWrite = false, failPreview = false, previewBusy = false, result = transcription } = {}) {
  const entries = [];
  const calls = [];
  const events = [];
  let snapshot = structuredClone(before);
  let receipt;
  const manager = { appendCustomEntry: (customType, data) => entries.push({ type: 'custom', customType, data }) };
  const find = (userText, options) => findEvaRun({ entries, workspaceContext: { ...context, revision: snapshot.revision }, userText, ...options });
  const run = (route, turnId, asrBindings) => runEvaWorkflow({ route, manager, turnId, workspaceContext: context, asrBindings, readSnapshot: async () => structuredClone(snapshot),
    emitProgress: event => events.push(event), requestPlan: async prompt => { calls.push('model'); assert.match(prompt, /输入准备/u); assert.doesNotMatch(prompt, /原工程已删除/u); return decision; },
    runTool: async (name, args, operation) => {
      calls.push(name);
      switch (name) {
        case 'edit_media_info': return { revision: snapshot.revision, hasAudio: true, source };
        case 'edit_transcribe': return { taskId: 'asr-task' };
        case 'media_transcription':
          if (delayOnce) return { taskId: 'asr-task', status: 'running' };
          return result;
        case 'edit_assemble_timeline': {
          assert.equal(operation.expectedRevision, 4);
          assert.match(operation.id, /^eva_[0-9a-f]{32}_apply$/u);
          if (receipt?.id === operation.id) return receipt;
          assert.equal(snapshot.revision, operation.expectedRevision);
          assert.equal(args.videoClips, undefined);
          const additions = args.presets.map((item, index) => ({ id: `placed_${index}`, start: item.start, duration: item.duration,
            tag: item.preset.startsWith('eva-sfx-') ? 'audio' : 'div' }));
          snapshot.revision++;
          snapshot.clips.push(...additions);
          receipt = { id: operation.id, revision: snapshot.revision, result: { clipIds: additions.map(item => item.id) } };
          if (loseWrite) throw new Error('Lost local response');
          return receipt;
        }
        case 'edit_view':
          if (previewBusy) { previewBusy = false; throw Object.assign(new Error('Renderer finishing previous check'), { reason: 'visual_busy' }); }
          if (failPreview) { failPreview = false; return { renderMode: 'source', frames: [] }; }
          return { revision: snapshot.revision, renderMode: 'composite', frames: args.times.map(time => ({ time, file: 'index.html' })) };
        default: throw new Error(`Unexpected ${name}`);
      }
    },
  });
  return { entries, calls, events, find, run, finishAsr: () => { delayOnce = false; } };
}

test('scoped explicit EVA creation and legacy Continue route without replacing analysis or another skill', () => {
  const f = fixture();
  const opts = { requestedSkill: skill, editorialRequest: { role: 'analyze' } };
  assert.deepEqual(f.find(goal, opts), { goal });
  assert.deepEqual(f.find('按 EVA 原版流程从头剪辑当前视频', opts), { goal: '按 EVA 原版流程从头剪辑当前视频', mode: 'full' });
  assert.equal(f.find('先分析这个技能', opts), null);
  assert.equal(f.find('只核对已经生成的 EVA 字卡', { requestedSkill: skill }), null);
  assert.equal(f.find('选择 T24 剪一版', { requestedSkill: skill }), null);
  assert.equal(f.find('继续'), null);
  f.entries.push({ type: 'custom', customType: 'beeftv.canvas.turn.started', data: { requestedSkill: skill, workspaceContext: context, userText: goal } });
  assert.deepEqual(f.find('继续'), { goal });
  assert.equal(f.find('继续', { editorialRequest: { role: 'deliver' } }), null);
  assert.equal(f.find('继续', { editorialRequest: { role: 'auto', action: 'advance' } }), null);
  f.entries.push({ type: 'custom', customType: 'beeftv.canvas.turn.started', data: { requestedSkill: { name: 'different-skill' }, workspaceContext: context, userText: '剪一版' } });
  assert.equal(f.find('继续'), null);
  assert.throws(() => f.find('继续', { resumeSkillRunId: 'foreign' }), { reason: 'invalid_eva_run' });
});

test('EVA candidates use only current retained source and plan rejects fabricated or boundless data', () => {
  const lines = evaSpeechCandidates(before, segments);
  assert.deepEqual(lines.map(item => item.at), [.7, 5.4]);
  const plan = parseEvaPlan(decision, lines, goal);
  assert.deepEqual(plan.presets.map(item => item.preset), ['eva-t01-keyword', 'eva-sfx-pop', 'eva-t21-quote', 'eva-sfx-whoosh']);
  assert.equal(parseEvaPlan(decision, lines, '不要音效').presets.length, 2);
  assert.throws(() => parseEvaPlan(decision.replace('验证输出', '编造结论'), lines, goal), { reason: 'eva_invalid_plan' });
  assert.throws(() => parseEvaPlan(decision.replace('cue_2', 'cue_99'), lines, goal), { reason: 'eva_invalid_plan' });
});

test('continued local recognition uses one saved task then writes one packaging revision', async () => {
  const f = fixture({ delayOnce: true });
  const part = await f.run(f.find(goal, { requestedSkill: skill }), 'turn_one');
  assert.equal(part.progress.status, 'waiting');
  assert.equal(part.progress.step, 'analyzing');
  assert.equal(part.progress.resumable, true);
  f.finishAsr();
  const out = await f.run(f.find('继续', { resumeSkillRunId: part.progress.workflowId }), 'turn_two');
  assert.equal(out.progress.status, 'completed');
  assert.equal(out.progress.committedRevision, 5);
  assert.equal(f.calls.filter(item => item === 'edit_transcribe').length, 1);
  assert.equal(f.calls.filter(item => item === 'model').length, 1);
  assert.equal(f.calls.filter(item => item === 'edit_assemble_timeline').length, 1);
  assert.ok(f.events.some(item => item.step === 'verifying' && item.status === 'running' && item.committedRevision === 5));
});

test('an inherited ASR identity survives continuation and its result must match the saved digest', async () => {
  const f = fixture({ delayOnce: true });
  const part = await f.run(f.find(goal, { requestedSkill: skill }), 'turn_one', [binding]);
  assert.equal(part.progress.status, 'waiting');
  f.finishAsr();
  const continued = await f.run(f.find('继续'), 'turn_two');
  assert.equal(continued.progress.status, 'completed');
  assert.equal(f.calls.filter(item => item === 'edit_transcribe').length, 0);
  const mismatched = fixture({ result: { ...transcription, resultJson: JSON.stringify({ segments: segments.slice(1) }) } });
  const failed = await mismatched.run(mismatched.find(goal, { requestedSkill: skill }), 'turn_one', [binding]);
  assert.equal(failed.progress.status, 'failed');
  assert.equal(failed.progress.resumable, false);
  assert.match(failed.reply, /转写内容与保存的同源记录不一致/u);
  assert.ok(!mismatched.calls.includes('model'));
  const foreign = fixture();
  await foreign.run(foreign.find(goal, { requestedSkill: skill }), 'turn_one', [{ ...binding, editId: 'other' }]);
  assert.ok(foreign.calls.includes('edit_transcribe'));
});

test('a lost commit response reuses the exact native write receipt and id', async () => {
  const f = fixture({ loseWrite: true });
  const interrupted = await f.run(f.find(goal, { requestedSkill: skill }), 'turn_one');
  assert.equal(interrupted.progress.step, 'applying');
  assert.equal(interrupted.progress.resumable, true);
  const resumed = await f.run(f.find('继续'), 'turn_two');
  assert.equal(resumed.progress.committedRevision, 5);
  assert.equal(f.calls.filter(item => item === 'edit_assemble_timeline').length, 2);
  assert.equal(f.calls.filter(item => item === 'model').length, 1);
});

test('a preview interruption resumes at committed revision without regenerating or replacing timeline clips', async () => {
  const f = fixture({ failPreview: true });
  const interrupted = await f.run(f.find(goal, { requestedSkill: skill }), 'turn_one');
  assert.equal(interrupted.progress.step, 'verifying');
  assert.equal(interrupted.progress.committedRevision, 5);
  assert.equal(interrupted.progress.resumable, true);
  const resumed = await f.run(f.find('继续', { resumeSkillRunId: interrupted.progress.workflowId }), 'turn_two');
  assert.equal(resumed.progress.status, 'completed');
  assert.equal(f.calls.filter(item => item === 'edit_assemble_timeline').length, 1);
  assert.equal(f.calls.filter(item => item === 'model').length, 1);
});

test('an orphaned running checkpoint restores the saved stage and written revision after a restart', async () => {
  const f = fixture({ failPreview: true });
  await f.run(f.find(goal, { requestedSkill: skill }), 'turn_lost');
  const entries = f.entries.slice(0, -1);
  const resumed = evaTurnProgress(entries).get('turn_lost');
  assert.equal(resumed.status, 'waiting');
  assert.equal(resumed.step, 'verifying');
  assert.equal(resumed.resumable, true);
  assert.equal(resumed.committedRevision, 5);
  assert.match(resumed.note, /已写入时间线 v5.*合成复核/u);
  assert.equal(evaTurnProgress(entries, 'turn_lost').get('turn_lost').status, 'running');
});

test('preview contention waits locally without replanning or writing again', async () => {
  const f = fixture({ previewBusy: true });
  const result = await f.run(f.find(goal, { requestedSkill: skill }), 'turn_retry');
  assert.equal(result.progress.status, 'completed');
  assert.equal(result.progress.committedRevision, 5);
  assert.equal(f.calls.filter(item => item === 'edit_view').length, 2);
  assert.equal(f.calls.filter(item => item === 'model').length, 1);
  assert.equal(f.calls.filter(item => item === 'edit_assemble_timeline').length, 1);
  assert.ok(f.events.some(item => item.note.includes('正在等待上一次预览释放画面')));
});

function fullFixture({ loseCutReceipt = false, selectedCut = 'cut_1' } = {}) {
  const entries = [], calls = [], events = [], attempts = [];
  const original = { ...before, duration: 14, clips: [{ ...before.clips[0], duration: 14 }, {
    id: 'kept_caption', tag: 'div', track: 40, trackKind: 'captions', start: 7.3, duration: 1.2,
  }] };
  let snapshot = structuredClone(original);
  let cutReceipt;
  const spoken = { taskId: 'asr-task', status: 'succeeded', resultJson: JSON.stringify({ segments: [
    { startMs: 3400, endMs: 4700, text: '接下来做输入准备' },
    { startMs: 8900, endMs: 10900, text: '现在一起验证运行输出' },
    { startMs: 13300, endMs: 14200, text: '最后请核对导出的版本' },
  ] }) };
  const find = (userText, options) => findEvaRun({ entries, workspaceContext: { ...context, revision: snapshot.revision }, userText, ...options });
  const run = (route, turnId) => runEvaWorkflow({
    route, turnId, workspaceContext: { ...context, revision: snapshot.revision },
    manager: { appendCustomEntry: (customType, data) => entries.push({ type: 'custom', customType, data }) },
    readSnapshot: async () => structuredClone(snapshot),
    emitProgress: event => events.push(event),
    requestCut: async prompt => {
      calls.push('fine_model');
      assert.match(prompt, /"timeline":\[4,4\.9\]/u);
      assert.match(prompt, /输入准备/u);
      assert.doesNotMatch(prompt, /cut_2/u);
      return JSON.stringify({ remove: [selectedCut] });
    },
    requestPlan: async (prompt, frames) => {
      calls.push('director_model');
      assert.equal(frames.length, 2);
      const measured = JSON.parse(prompt.split('\n').at(-1));
      assert.equal(measured.duration, cutReceipt ? 13.1 : 14);
      assert.equal(measured.shotJoins.length, cutReceipt ? 1 : 0);
      return JSON.stringify({ summary: '输入准备、运行案例、最后核对', beats: [
        { id: 'cue_1', style: 'hud', text: '输入准备', window: 'card' },
        { id: 'cue_2', style: 'highlight', text: '验证运行输出', window: 'none' },
      ], transitions: measured.shotJoins.map(join => ({ id: join.id, kind: 'wipe' })) });
    },
    runTool: async (name, args, operation = {}) => {
      calls.push(name);
      switch (name) {
        case 'edit_media_info': return { revision: snapshot.revision, hasAudio: true, source };
        case 'edit_transcribe': assert.equal(args.route, 'local'); return { taskId: spoken.taskId };
        case 'media_transcription': assert.equal(args.taskId, spoken.taskId); return spoken;
        case 'edit_silences':
          return { revision: snapshot.revision, mappingWarnings: [], sourceIntervals: [{ start: 6.8, end: 8.1 }, { start: 9.6, end: 10.5 }],
            timelineIntervals: [{ clipId: 'clip', start: 3.8, end: 5.1, sourceStart: 6.8, sourceEnd: 8.1 },
              { clipId: 'clip', start: 6.6, end: 7.5, sourceStart: 9.6, sourceEnd: 10.5 }] };
        case 'edit_apply_fine_cut': {
          attempts.push(structuredClone({ args, operation }));
          assert.equal(operation.expectedRevision, original.revision);
          assert.match(operation.id, /^eva_[0-9a-f]{32}_cut$/u);
          assert.equal(args.cuts.length, 1);
          const cut = args.cuts[0];
          assert.deepEqual([cut.timelineStart, cut.timelineEnd, cut.sourceStart, cut.sourceEnd, cut.reason], [4, 4.9, 7, 7.9, 'silence']);
          if (cutReceipt) return cutReceipt;
          const [main, caption] = snapshot.clips;
          snapshot = { ...snapshot, fileHash: 'cut', revision: 5, duration: 13.1,
            clips: [{ ...main, duration: 4 }, { ...main, id: 'kept_second', start: 4, duration: 9.1, sourceStart: 7.9 }, { ...caption, start: 6.4 }] };
          cutReceipt = { revision: 5, result: { cuts: 1, removedSeconds: .9, duration: 13.1, joins: [4] } };
          if (loseCutReceipt) throw new Error('transport dropped after native cut commit');
          return cutReceipt;
        }
        case 'edit_view': {
          const frames = args.times.map(time => ({ time, file: 'index.html' }));
          return { revision: snapshot.revision, renderMode: 'composite', frames, ...(operation.includeImages ? { images: frames.map(() => ({ type: 'image' })) } : {}) };
        }
        case 'edit_assemble_timeline': {
          assert.match(operation.id, /^eva_[0-9a-f]{32}_apply$/u);
          assert.equal(operation.expectedRevision, snapshot.revision);
          assert.equal(args.videoClips, undefined);
          assert.ok(args.presets.some(item => item.preset === 'eva-window-card' && item.targetClipId === 'clip'));
          assert.equal(args.presets.some(item => item.preset === 'eva-transition-wipe' && item.targetClipId === 'kept_second' && item.start === 4), Boolean(cutReceipt));
          const added = args.presets.map(({ preset, targetClipId, start, duration }, i) => ({ preset, targetClipId, start, duration,
            id: `eva_entry_${i}`, tag: preset.startsWith('eva-sfx-') ? 'audio' : 'div' }));
          snapshot = { ...snapshot, fileHash: 'packaged', revision: snapshot.revision + 1, clips: [...snapshot.clips, ...added] };
          return { revision: snapshot.revision, result: { clipIds: added.map(clip => clip.id) } };
        }
        case 'edit_delivery_check': return { revision: snapshot.revision, composition: { duration: snapshot.duration },
          audio: { audibleClipCount: 1 }, subtitles: { cueCount: 1 }, issues: [] };
        default: throw new Error(`Unexpected ${name}`);
      }
    },
  });
  return { events, calls, attempts, find, run, snapshot: () => snapshot };
}

const fullGoal = '按 EVA 原版流程从头剪辑当前视频';

test('full EVA verifies a real approved cut and emits a later distinct finished packaging revision', async () => {
  const f = fullFixture();
  const result = await f.run(f.find(fullGoal, { requestedSkill: skill }), 'full_turn');
  assert.equal(result.progress.status, 'completed', result.reply);
  assert.deepEqual(result.progress.milestones.map(step => [step.step, step.status, step.revision]), [
    ['analyzing', 'completed', 4], ['rough_cut', 'completed', 5], ['planning', 'completed', 5], ['applying', 'completed', 6], ['verifying', 'completed', 6],
  ]);
  assert.deepEqual([...new Set(f.events.map(event => event.committedRevision))], [undefined, 5, 6]);
  assert.ok(f.events.some(event => event.step === 'planning' && event.committedRevision === 5 && event.status === 'running'));
  assert.ok(f.events.some(event => event.step === 'verifying' && event.committedRevision === 6 && event.status === 'running'));
  assert.deepEqual(f.calls, ['edit_media_info', 'edit_transcribe', 'edit_silences', 'media_transcription', 'fine_model', 'edit_apply_fine_cut',
    'edit_view', 'director_model', 'edit_assemble_timeline', 'edit_delivery_check', 'edit_view']);
  assert.equal(f.snapshot().clips.find(clip => clip.id === 'kept_caption').start, 6.4);
});

test('full EVA replays the exact prevalidated rough-cut receipt without another model decision', async () => {
  const f = fullFixture({ loseCutReceipt: true });
  const interrupted = await f.run(f.find(fullGoal, { requestedSkill: skill }), 'full_cut_write');
  assert.equal(f.snapshot().revision, 5);
  assert.equal(interrupted.progress.step, 'rough_cut');
  assert.equal(interrupted.progress.status, 'failed');
  assert.equal(interrupted.progress.committedRevision, undefined, 'A lost write is not confirmed in the UI before its receipt is recovered');
  assert.equal(interrupted.progress.resumable, true);
  const resumed = await f.run(f.find('继续', { resumeSkillRunId: interrupted.progress.workflowId }), 'full_cut_resume');
  assert.equal(resumed.progress.status, 'completed', resumed.reply);
  assert.equal(resumed.progress.committedRevision, 6);
  assert.equal(f.attempts.length, 2);
  assert.deepEqual(f.attempts[0], f.attempts[1]);
  assert.equal(f.calls.filter(name => name === 'fine_model').length, 1);
  assert.equal(f.calls.filter(name => name === 'director_model').length, 1);
  assert.equal(f.calls.filter(name => name === 'edit_transcribe').length, 1);
});

test('full EVA preserves the media on explicit keep and rejects invented cut IDs before writing', async () => {
  const keep = fullFixture();
  const done = await keep.run(keep.find(`${fullGoal}，保留所有内容`, { requestedSkill: skill }), 'full_preserve');
  assert.equal(done.progress.status, 'completed', done.reply);
  assert.equal(done.progress.milestones.find(step => step.step === 'rough_cut').status, 'skipped');
  assert.equal(keep.snapshot().duration, 14);
  assert.equal(keep.snapshot().clips.find(clip => clip.id === 'kept_caption').start, 7.3);
  assert.ok(!keep.calls.includes('fine_model') && !keep.calls.includes('edit_apply_fine_cut'));
  const unsafe = fullFixture({ selectedCut: 'cut_2' });
  const failed = await unsafe.run(unsafe.find(fullGoal, { requestedSkill: skill }), 'full_invalid_cut');
  assert.equal(failed.progress.status, 'failed');
  assert.match(failed.reply, /引用了未知候选/u);
  assert.equal(unsafe.snapshot().revision, 4);
  assert.ok(!unsafe.calls.includes('edit_apply_fine_cut') && !unsafe.calls.includes('edit_assemble_timeline'));
});
