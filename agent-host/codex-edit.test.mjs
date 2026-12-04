import assert from 'node:assert/strict';
import test from 'node:test';
import { codexAnalysisOnly, codexEditPrompt, codexEditTools, codexEditUsage, codexEvidenceOperation, findCodexApprovedPlan, yue2GenerationRequested } from './codex-edit.mjs';
import { projectTurnHistory } from './canvas-turn.mjs';
import { editAttachmentGuidance, formatReferenceAnalysis, localReferenceAttachment } from './native-editor-agents.mjs';

test('Codex edit sends only recent conversation from the same project and edit', () => {
  const context = { projectId: 'project-a', editId: 'edit-a', revision: 7 };
  const prompt = codexEditPrompt({ context, userText: '把最后一个切口留长一点', history: [
    { workspaceContext: { ...context, editId: 'old-edit' }, userText: '上一条素材' },
    { workspaceContext: { ...context, projectId: 'other-project' }, userText: '其他工程' },
    { workspaceContext: context, userText: '先去长停顿', reply: '只删三处', change: { revisionAfter: 6 } },
  ] });
  assert.match(prompt, /"revision":7/);
  assert.match(prompt, /"savedRevision":6/);
  assert.match(prompt, /先去长停顿.*只删三处/);
  assert.doesNotMatch(prompt, /上一条素材|其他工程/);
  assert.ok(prompt.endsWith('把最后一个切口留长一点'));
});

test('Codex edit neither exposes generic host tools nor fabricates token counts', () => {
  const tools = ['hyperframes_context', 'edit_assemble_timeline', 'provider_channel_save', 'workspace_run', 'read'].map(name => ({ name }));
  assert.deepEqual(codexEditTools(tools, null).map(tool => tool.name), ['hyperframes_context', 'edit_assemble_timeline']);
  assert.deepEqual(codexEditTools(tools, { name: 'custom-skill' }).map(tool => tool.name), ['hyperframes_context', 'edit_assemble_timeline', 'read']);
  assert.deepEqual(codexEditUsage({ input_tokens: 150, cached_input_tokens: 100, output_tokens: 23 }), {
    model: 'gpt-6-sol', reasoningEffort: 'ultra', inputTokens: 150, cachedInputTokens: 100, outputTokens: 23,
  });
  assert.deepEqual(codexEditUsage(undefined), { model: 'gpt-6-sol', reasoningEffort: 'ultra' });
});

test('Codex edit can propose generation through approval but analysis-only mode cannot invoke it', () => {
  const tool = { name: 'media_generation_propose' };
  assert.deepEqual(codexEditTools([tool, { name: 'media_generation_accept' }], null), [tool]);
  assert.equal(codexEvidenceOperation(tool.name), false);
});

test('Codex receives the exact admitted video path for a reference attachment even with an empty link', () => {
  const file = `assets/library/${'d'.repeat(64)}.mp4`;
  const attachments = editAttachmentGuidance([
    { name: '录屏参考.mov', kind: 'video', assetId: 'asset-current', editFile: file },
    { name: '未导入的视频', kind: 'video', assetId: 'asset-older' },
  ]);
  const prompt = codexEditPrompt({ context: { projectId: 'project-a', editId: 'edit-a', revision: 3 },
    history: [], userText: '按附件来拆解参考视频。参考链接：', attachments });
  assert.match(prompt, /录屏参考\.mov/);
  assert.ok(prompt.includes(JSON.stringify({ name: '录屏参考.mov', kind: 'video', file })));
  assert.match(prompt, /用附件的 file 调用 edit_analyze_reference/);
  assert.match(prompt, /不要把空的链接栏当作缺少素材/);
  assert.doesNotMatch(prompt, /未导入的视频|asset-older/);
});

test('one attached reference can be analyzed locally without routing editing or visual requests away from the model', () => {
  const video = { kind: 'video', editFile: `assets/library/${'a'.repeat(64)}.mp4` };
  assert.equal(localReferenceAttachment('拆解这条参考视频，标出主要镜头、转场和声音配合的时间点。', [video]), video);
  assert.equal(localReferenceAttachment('拆解刚附上的录屏，只分析附件，不改时间线。', [video]), video);
  assert.equal(localReferenceAttachment('拆解这条参考视频，然后复刻到我的片子里', [video]), null);
  assert.equal(localReferenceAttachment('拆解这条参考视频，找出字体', [video]), null);
  assert.equal(localReferenceAttachment('拆解参考视频 https://example.org/test', [video]), null);
  assert.equal(localReferenceAttachment('拆解参考视频', [video, video]), null);
  assert.equal(localReferenceAttachment('拆解参考视频', [{ kind: 'video', assetId: 'id-only' }]), null);
  const report = formatReferenceAnalysis({
    source: { duration: 357.647, hasAudio: true }, coverage: { analyzedSeconds: 357.647, complete: true, shotCandidates: 3 },
    styleProfile: { openingShotSeconds: 15, typicalShotSeconds: 5, cutsNearAudioOnsets: 1, audio: { onsetCount: 11 } },
    evidence: { transitionCandidates: [{ time: 62.002, score: 20 }], soundAlignment: [{ cut: 62.002, audioOnset: 62.011 }] },
  });
  assert.match(report, /05:57\.647.*全片/);
  assert.match(report, /01:02\.002（声音 01:02\.011）/);
  assert.match(report, /本轮时间线没有改动/);
});

test('a completed Codex turn recovers its persisted project scope for the next turn', () => {
  const type = 'beeftv.canvas.turn';
  const workspaceContext = { projectId: 'project-a', editId: 'edit-a', revision: 2 };
  const [completed] = projectTurnHistory([
    { type: 'custom', customType: `${type}.started`, data: { turnId: 'prior', workspaceContext } },
    { type: 'custom', customType: type, data: { turnId: 'prior', userText: '先剪明显停顿', reply: '只删三处', change: { revisionAfter: 3 } } },
  ], type);
  assert.deepEqual(completed.workspaceContext, workspaceContext);
  assert.equal(completed.errorReason, undefined);
  assert.match(codexEditPrompt({ context: { ...workspaceContext, revision: 3 }, history: [completed], userText: '继续' }), /先剪明显停顿/);
});

test('a resumed production prompt grounds tool use in the latest edit and original brief', () => {
  const prompt = codexEditPrompt({ context: { projectId: 'project-a', editId: 'edit-a', revision: 9 }, history: [],
    userText: '继续，结尾别改', continuation: { lastSavedRevision: 8, originalGoal: '做完整口播多轨包装' }, production: true });
  assert.match(prompt, /edit_production_context/);
  assert.match(prompt, /replaceAudioClipIds/);
  assert.match(prompt, /documentary-caption/);
  assert.match(prompt, /edit_production_delivery/);
  assert.match(prompt, /重新读取当前时间线/);
  assert.match(prompt, /做完整口播多轨包装/);
  assert.ok(prompt.endsWith('继续，结尾别改'));
});

const analysisRequest = '这是一次真实日常 Vlog 的对照剪辑。只用当前工程的素材。现在先分析，保留现有工程，等我说「开始执行」再落轨。';
test('YuE2 is available for inspection on analysis-only turns, with explicit generation required independently of the skill', () => {
  const skill = { name: 'yue2-music' };
  assert.equal(codexEvidenceOperation('edit_yue2_status'), true);
  assert.equal(codexEvidenceOperation('edit_yue2_generate'), false);
  for (const text of ['看一下 YuE2 是否已就绪', '讲讲怎样生成配乐', '分析后请告诉我思路', '用 YuE2 生成音乐？',
    '请用 YuE2 生成配乐，先别执行', '只分析，不落轨。用 YuE2 生成配乐']) {
    assert.equal(yue2GenerationRequested(text, skill), false, text);
  }
  assert.equal(yue2GenerationRequested('生成配乐，轻爵士'), false);
  assert.equal(yue2GenerationRequested('生成配乐，轻爵士', skill), true);
  assert.equal(yue2GenerationRequested('请用本机 YuE2 生成一段配乐，轻爵士'), true);
  assert.equal(yue2GenerationRequested('/yue2-music 生成纯音乐，钢琴'), true);
});

test('explicit analysis preserves the timeline while ordinary analysis requests remain actionable', () => {
  assert.equal(codexAnalysisOnly(analysisRequest), true);
  assert.equal(codexAnalysisOnly('请只分析一下这段素材，不要写入'), true);
  assert.equal(codexAnalysisOnly('先分析，再直接把口播剪好'), false);
  assert.equal(codexAnalysisOnly('分析视频，根据分析剪出一版'), false);
  assert.equal(codexAnalysisOnly('开始执行。按刚才只分析时核对的方案剪辑'), false);
  assert.equal(codexAnalysisOnly('开始执行。这轮只分析，不落轨'), true);
  for (const input of ['edit_production_context', 'edit_media_info', 'edit_transcribe', 'media_transcription', 'edit_delivery_check', 'edit_view']) {
    assert.equal(codexEvidenceOperation(input, {}), true, input);
  }
  for (const input of ['edit_assemble_timeline', 'edit_patch_element', 'edit_undo_entry', 'hyperframes_candidate', 'hyperframes_export']) {
    assert.equal(codexEvidenceOperation(input, {}), false, input);
  }
  assert.equal(codexEvidenceOperation('edit_production_delivery', { sampleTimes: [1] }), true);
  assert.equal(codexEvidenceOperation('edit_production_delivery', { exportMP4: true }), false);
});

test('execution receives the complete current-revision plan without a duplicate truncated reply', () => {
  const context = { projectId: 'project-a', editId: 'edit-a', revision: 7 };
  const sound = '结束前留半秒现场声，音乐淡出，最后检查峰值。';
  const reply = '具体方案首段。' + '镜头资料。'.repeat(700) + sound;
  const history = [{ turnId: 'analysis', workspaceContext: context, userText: analysisRequest, reply,
    codexCheckpoint: { stages: { context: true } } }];
  const userText = '开始执行。请在当前工程直接制作并导出 MP4。';
  const handoff = findCodexApprovedPlan({ context, history, userText });
  assert.deepEqual(handoff, { approvedPlan: { turnId: 'analysis', revision: 7, reply } });
  const prompt = codexEditPrompt({ context, history, userText, ...handoff, production: true,
    skill: '技'.repeat(39_000), attachments: '小附件数据' });
  assert.equal(prompt.match(/具体方案首段/g).length, 1);
  assert.match(prompt, new RegExp(sound));
  assert.match(prompt, /小附件数据/);
  assert.ok(Buffer.byteLength(prompt) < 100_000);
  assert.ok(prompt.endsWith(userText));
});

test('a failed or stale analysis never becomes approval to write, and execution wording is anchored', () => {
  const context = { projectId: 'project-a', editId: 'edit-a', revision: 7 };
  const userText = '按刚才的方案执行。';
  const plan = { turnId: 'a', workspaceContext: context, userText: analysisRequest, reply: '已查验的剪辑方案' };
  const run = (history, override = {}) => findCodexApprovedPlan({ context, history, userText, ...override });
  assert.equal(run([plan]).approvedPlan.turnId, 'a');
  assert.match(run([plan], { context: { ...context, revision: 8 } }).planBlock, /版本/);
  assert.match(run([plan, { ...plan, turnId: 'b', errorReason: 'codex_edit_startup_timeout' }]).planBlock, /没有完成/);
  assert.match(run([{ ...plan, workspaceContext: { ...context, editId: 'other' } }]).planBlock, /没有完成/);
  assert.match(run([{ ...plan, codexCheckpoint: { stages: {} } }]).planBlock, /没有完成/);
  assert.match(run([{ ...plan, reply: '镜头'.repeat(30_000) }]).planBlock, /完整读取/);
  assert.deepEqual(run([plan], { userText: '请说明「开始执行」后会发生什么' }), {});
  assert.deepEqual(run([plan], { userText: '开始执行。这轮只分析，不落轨' }), {});
  assert.deepEqual(run([], { userText: '开始执行。我要直接制作一条新的旅行视频。' }), {});
});
