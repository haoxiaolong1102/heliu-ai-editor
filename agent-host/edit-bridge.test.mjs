import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createServer } from 'node:http';
import { createEditBridge } from './edit-bridge.mjs';

const parameters = { opsUrl: 'http://127.0.0.1:1/api', hostToken: 'test-only', desktopToken: 'test-only', turnBudgetContext: new AsyncLocalStorage() };
test('read-only assistants receive no editing write tools', () => {
  const tools = createEditBridge({ ...parameters, readOnly: true }).buildTools('canvas_1', [], {}, {}, 'session_1');
  assert.deepEqual(tools.map(tool => tool.name), ['edit_analyze_reference', 'edit_narration_voices', 'edit_sensory_inspect', 'edit_find_matched_sfx', 'edit_aesthetic_audit', 'edit_detect_pro_tools', 'edit_wechat_channels_search', 'edit_batch_catalog_media', 'edit_read_bot_skill', 'edit_media_pool', 'edit_view', 'edit_media_info',
    'edit_music_beats', 'edit_yue2_status', 'edit_delivery_check', 'edit_silences', 'edit_read', 'edit_history']);
});

test('specialists receive the current revision, keep owned scope, and link import requires the user-provided URL', async t => {
  const calls = [];
  const host = createServer(async (req, res) => {
    const chunks = [];
    for await (const bytes of req) chunks.push(bytes);
    const body = JSON.parse(Buffer.concat(chunks));
    calls.push({ url: req.url, turn: req.headers['x-beeftv-agent-turn'], body });
    const revision = req.url.includes('reference-analysis') ? body.expectedRevision : body.expectedRevision + 1;
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ code: 0, data: { revision } }));
  });
  await new Promise(resolve => host.listen(0, '127.0.0.1', resolve));
  t.after(() => { host.closeAllConnections(); return new Promise(resolve => host.close(resolve)); });
  const bridge = createEditBridge({ ...parameters, opsUrl: `http://127.0.0.1:${host.address().port}/api` });
  const url = 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4';
  const turn = { workspaceContext: { mode: 'edit', projectId: 'cut_project', editId: 'edit_current' },
    turnId: 'turn_scope', editRevision: 11, userText: `导入公开参考 ${url}，拆解后给我加旁白。` };
  const log = [];
  const tools = bridge.buildTools('cut_project', log, {}, turn, 'session_1');
  const call = (tool, args) => tools.find(item => item.name === tool).execute(tool, args);
  await assert.rejects(call('edit_import_reference_link', { url: 'https://example.com/other.mp4' }), { reason: 'reference_link_not_provided' });
  assert.equal(calls.length, 0);
  await call('edit_import_reference_link', { url });
  await call('edit_analyze_reference', { file: 'assets/reference/flower.mp4' });
  await call('edit_generate_narration', { text: '花开了', engine: 'macos' });
  assert.deepEqual(calls.map(item => item.url), ['import-public-video', 'reference-analysis', 'narration/generate']
    .map(action => `/api/edit-projects/cut_project/edits/edit_current/${action}`));
  assert.deepEqual(calls.map(item => item.body.expectedRevision), [11, 12, 12]);
  assert.ok(calls.every(item => item.turn === 'turn_scope'));
  assert.match(calls[2].body.operationId, /^[a-f0-9]{64}$/);
  assert.equal(turn.editRevision, 13);
  assert.equal(log.at(-1).args.characters, 3);
  assert.equal(log.at(-1).args.text, undefined);
  await assert.rejects(call('edit_assemble_timeline', { applyApprovedShotcraft: true }), /approved_shotcraft_plan_required/);
  await call('edit_assemble_timeline', { audioClips: [{ file: 'assets/voice/voice.wav', start: 0 }],
    replaceVideoClipIds: [], replaceAudioClipIds: [], applyApprovedShotcraft: false });
  assert.equal(calls.at(-1).body.expectedRevision, 13);
  assert.deepEqual(calls.at(-1).body.payload, { audioClips: [{ file: 'assets/voice/voice.wav', start: 0 }] });
});

test('YuE2 requires current explicit user intent, forwards active edit identity, and starts once per turn', async t => {
  const calls = [];
  const jobId = 'ym_' + 'a'.repeat(32);
  const host = createServer(async (req, res) => {
    const pieces = [];
    for await (const piece of req) pieces.push(piece);
    calls.push({ url: req.url, headers: req.headers, body: JSON.parse(Buffer.concat(pieces)) });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ code: 0, data: { job: { id: jobId, status: 'running' } } }));
  });
  await new Promise(resolve => host.listen(0, '127.0.0.1', resolve));
  t.after(() => { host.closeAllConnections(); return new Promise(resolve => host.close(resolve)); });
  const bridge = createEditBridge({ ...parameters, opsUrl: `http://127.0.0.1:${host.address().port}/api` });
  const turn = { workspaceContext: { mode: 'edit', projectId: 'canvas_1', editId: 'edit_1' }, turnId: 'turn_1',
    userText: '用 YuE2 生成配乐。先分析，等我确认再开始。', requestedSkill: { name: 'yue2-music' } };
  const find = name => bridge.buildTools('canvas_1', [], {}, turn, 'session_1').find(tool => tool.name === name);
  const generate = find('edit_yue2_generate');
  const status = find('edit_yue2_status');
  await assert.rejects(generate.execute('not_authorized', { style: 'jazz' }), { reason: 'yue2_generation_not_requested' });
  assert.equal(calls.length, 0);
  await status.execute('read_job', { jobId });
  assert.equal(calls[0].url, '/api/edit-projects/canvas_1/edits/edit_1/yue2/status');
  assert.deepEqual(calls[0].body, { jobId });
  turn.userText = '请用本机 YuE2 生成一段配乐，轻爵士，15 秒。';
  const result = await generate.execute('allowed_local_task', { style: '轻爵士', seconds: 15 });
  assert.equal(JSON.parse(result.content[0].text).job.id, jobId);
  assert.equal(calls[1].url, '/api/edit-projects/canvas_1/edits/edit_1/yue2/start');
  assert.equal(calls[1].headers['x-beeftv-agent-turn'], 'turn_1');
  assert.equal(calls[1].headers['x-beeftv-agent-token'], 'test-only');
  assert.deepEqual(calls[1].body, { style: '轻爵士', seconds: 15 });
  await assert.rejects(generate.execute('second_request', { style: 'jazz' }), { reason: 'yue2_already_requested' });
  assert.equal(calls.length, 2);
});
test('timeline assembly advertises bounded per-shot reframe and grade controls', () => {
  const tools = createEditBridge(parameters).buildTools('canvas_1', [], {}, {}, 'session_1');
  const shot = tools.find(tool => tool.name === 'edit_assemble_timeline').parameters.properties.videoClips.items.properties;
  assert.deepEqual(shot.reframe.required, ['x', 'y']);
  assert.equal(shot.reframe.additionalProperties, false);
  assert.equal(shot.reframe.properties.x.minimum, 0);
  assert.equal(shot.reframe.properties.y.maximum, 100);
  assert.equal(shot.grade.additionalProperties, false);
  assert.equal(shot.grade.properties.saturation.maximum, 1.25);
});
test('edit commands cannot escape the frozen project or write without a tool-call identity', async () => {
  const bridge = createEditBridge(parameters);
  const tools = bridge.buildTools('canvas_1', [], {}, { workspaceContext: { mode: 'edit', projectId: 'canvas_2', editId: 'edit_2' } }, 'session_1');
  await assert.rejects(tools[0].execute('call_1', {}, undefined), /edit_scope_required/);
  const scoped = bridge.buildTools('canvas_1', [], {}, { workspaceContext: { mode: 'edit', projectId: 'canvas_1', editId: 'edit_1' }, editRevision: 0 }, 'session_1');
  await assert.rejects(scoped.find(tool => tool.name === 'edit_patch_element').execute('', {}, undefined), /missing_tool_call_id/);
});
