import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { SessionManager } from '@earendil-works/pi-coding-agent';
import { canvasKey, createSessionStore, TURN_ENTRY_TYPE } from './session-owner.mjs';

const buildTools = () => [];
function makeStore(root, getModel = () => undefined) {
  return createSessionStore({
    sessionRoot: join(root, 'sessions'), workspaceRoot: join(root, 'workspace'),
    agentDir: join(root, 'agent'), runId: 'synthetic-session-recovery',
    getModelRuntime: () => undefined, getModel,
  });
}
async function withStores(run) {
  const root = mkdtempSync(join(tmpdir(), 'seal-session-recovery-'));
  const stores = [];
  const open = getModel => { const store = makeStore(root, getModel); stores.push(store); return store; };
  try { await run({ root, open }); }
  finally { for (const store of stores) await store.disposeAll(); rmSync(root, { recursive: true, force: true }); }
}
function appendCompletedTurn(entry) {
  entry.manager.appendMessage({ role: 'user', content: [{ type: 'text', text: 'Keep my current edit' }] });
  entry.manager.appendMessage({ role: 'assistant', content: [{ type: 'text', text: 'Current edit retained' }] });
  entry.manager.appendCustomEntry(TURN_ENTRY_TYPE, {
    turnId: 'completed-1', userText: 'Keep my current edit', reply: 'Current edit retained',
    toolCalls: [], change: null, proposals: [], error: null, cancelled: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  });
}

test('owned session exposes editorial plan and handoff only in their active stages', async () => {
  await withStores(async ({ open }) => {
    const store = open();
    const managed = ['editorial_plan', 'editorial_handoff', 'edit_assemble_timeline'];
    const session = await store.ensureSession('tool-scope', () => managed.map(name => ({ name, label: name,
      description: name, parameters: { type: 'object' }, execute: async () => assert.fail('No model call needed to test tool exposure') })));
    const visible = () => session.session.getActiveToolNames().filter(name => managed.includes(name));
    assert.deepEqual(visible(), managed);
    for (const [role, expected] of [[null, ['edit_assemble_timeline']],
      ['direct', ['editorial_handoff', 'edit_assemble_timeline']], ['fine_cut', managed]]) {
      session.turn.editorialStage = role ? { role } : null;
      let seen;
      await store.runOwnedPrompt(session, 'tools', { onEvent() {}, runWithBudget() { seen = visible(); } });
      assert.deepEqual(seen, expected);
      assert.deepEqual(visible(), managed);
    }
  });
});

test('short local Ollama edits retain native production tools without unrelated schemas', async () => {
  await withStores(async ({ open }) => {
    let model;
    const store = open(() => model);
    const ordinary = ['edit_transcribe', 'edit_silences', 'media_transcription', 'edit_assemble_timeline',
      'edit_patch_element', 'hyperframes_preview', 'hyperframes_export', 'read'];
    const specialized = ['canvas_node_create', 'provider_channel_save', 'hypit_run'];
    const managed = [...ordinary, ...specialized];
    const entry = await store.ensureSession('local-edit-tool-scope', () => managed.map(name => ({ name, label: name,
      description: name, parameters: { type: 'object' }, execute: async () => assert.fail('Tool exposure test') })));
    const visible = () => entry.session.getActiveToolNames().filter(name => managed.includes(name));
    const observeTools = async expected => {
      let seen;
      await store.runOwnedPrompt(entry, '清理口播、加字幕，再导出', { onEvent() {}, runWithBudget() { seen = visible(); } });
      assert.deepEqual(seen, expected);
      assert.deepEqual(visible(), managed);
    };
    model = { api: 'openai-completions', baseUrl: 'http://127.0.0.1:11434/v1', contextWindow: 12_288 };
    entry.turn.workspaceContext = { mode: 'edit' };
    await observeTools(ordinary);
    entry.turn.requestedSkill = { name: 'hypit' };
    await observeTools(managed);
    entry.turn.requestedSkill = undefined;
    model = { ...model, contextWindow: 64_000 };
    await observeTools(managed);
    model = { ...model, contextWindow: 12_288, baseUrl: 'https://example.invalid/v1' };
    await observeTools(managed);
  });
});

test('owned session exposes only scoped tools for the current Vlog follow-up, then restores ordinary tools', async () => {
  await withStores(async ({ open }) => {
    const store = open();
    const managed = ['edit_read', 'edit_split_element', 'edit_assemble_timeline', 'hyperframes_add_scene'];
    const entry = await store.ensureSession('vlog-tool-scope', () => managed.map(name => ({ name, label: name,
      description: name, parameters: { type: 'object' }, execute: async () => assert.fail('Tool exposure test') })));
    const visible = () => entry.session.getActiveToolNames().filter(name => managed.includes(name));
    for (const [readOnly, expected] of [[true, ['edit_read']], [false, ['edit_read', 'edit_split_element']]]) {
      entry.turn.vlogFollowup = { readOnly, sceneFile: 'scenes/vlog/scene.html' };
      let seen;
      await store.runOwnedPrompt(entry, 'tools', { onEvent() {}, runWithBudget() { seen = visible(); } });
      assert.deepEqual(seen, expected);
      assert.deepEqual(visible(), managed);
    }
  });
});

test('an empty SDK session is recoverable before its first assistant and keeps its ID after restart', async () => {
  await withStores(async ({ open }) => {
    const first = open();
    const empty = await first.ensureSession('empty', buildTools);
    const file = empty.manager.getSessionFile();
    assert.ok(existsSync(file), 'current.json must never point to an unflushed new session');
    assert.equal(JSON.parse(readFileSync(file, 'utf8').split('\n')[0]).id, empty.sessionId);
    assert.equal(empty.manager.buildSessionContext().messages.length, 0, 'do not invent an assistant message');
    await first.disposeAll();
    const restarted = open();
    const restored = await restarted.acquireChatSession('empty', buildTools, empty.sessionId);
    assert.equal(restored.sessionId, empty.sessionId);
    assert.equal(restored.manager.buildSessionContext().messages.length, 0);
    restarted.releaseChatSession(restored);
    await assert.rejects(restarted.acquireChatSession('empty', buildTools, 'wrong-id'), { reason: 'session_not_current' });
    assert.equal(restored.busy, false);
  });
});

test('a pre-assistant interrupted turn remains in the SDK transcript after restart without being replayed', async () => {
  await withStores(async ({ open }) => {
    const first = open();
    const active = await first.ensureSession('interrupted', buildTools);
    active.manager.appendCustomEntry(`${TURN_ENTRY_TYPE}.started`, { turnId: 'pending-1', userText: 'Pending edit' });
    active.manager.appendMessage({ role: 'user', content: [{ type: 'text', text: 'Pending edit' }] });
    await first.disposeAll();
    const restarted = open();
    const restored = await restarted.ensureSession('interrupted', buildTools);
    assert.equal(restored.sessionId, active.sessionId);
    const messages = restored.manager.buildSessionContext().messages;
    assert.deepEqual(messages.map(message => message.role), ['user']);
    assert.equal(messages[0].content[0].text, 'Pending edit');
    assert.ok(restored.manager.getEntries().some(entry => entry.customType === `${TURN_ENTRY_TYPE}.started`));
    assert.equal(restored.busy, false, 'restoration must not start the pending prompt');
  });
});

test('persisted history survives restart and an incorrect requested ID is still rejected', async () => {
  await withStores(async ({ open }) => {
    const first = open();
    const active = await first.ensureSession('history', buildTools);
    appendCompletedTurn(active);
    const before = active.manager.buildSessionContext().messages;
    await first.disposeAll();
    const restarted = open();
    const restored = await restarted.ensureSession('history', buildTools);
    assert.equal(restored.sessionId, active.sessionId);
    assert.deepEqual(restored.manager.buildSessionContext().messages, before);
    assert.equal(restarted.turnEntries(restored.manager)[0].reply, 'Current edit retained');
    await assert.rejects(restarted.acquireChatSession('history', buildTools, 'another-session'), { reason: 'session_not_current' });
    assert.equal(restored.busy, false);
  });
});

test('a legacy dangling current pointer is reconciled before its ID is exposed', async () => {
  await withStores(async ({ open }) => {
    const store = open();
    const cwd = store.canvasWorkspace('legacy-empty');
    const dir = store.canvasSessionDir('legacy-empty');
    const unflushed = SessionManager.create(cwd, dir);
    assert.equal(existsSync(unflushed.getSessionFile()), false, 'fixture must reproduce the upstream delayed write');
    store.writeCurrentSessionId('legacy-empty', unflushed.getSessionId());
    const resolvedId = await store.resolveCurrentSessionId('legacy-empty', buildTools);
    assert.notEqual(resolvedId, unflushed.getSessionId());
    assert.equal(store.readCurrentSessionId('legacy-empty'), resolvedId);
    assert.ok(SessionManager.findById(cwd, resolvedId, dir));
    await assert.rejects(store.acquireChatSession('legacy-empty', buildTools, unflushed.getSessionId()), { reason: 'session_not_current' });
    const current = await store.acquireChatSession('legacy-empty', buildTools, resolvedId);
    assert.equal(current.sessionId, resolvedId);
    store.releaseChatSession(current);
  });
});

test('dangling pointer recovery retains a real historical session instead of replacing its edits', async () => {
  await withStores(async ({ open }) => {
    const first = open();
    const active = await first.ensureSession('legacy-history', buildTools);
    appendCompletedTurn(active);
    await first.disposeAll();
    const restarted = open();
    restarted.writeCurrentSessionId('legacy-history', 'missing-session');
    const id = await restarted.resolveCurrentSessionId('legacy-history', buildTools);
    assert.equal(id, active.sessionId);
    assert.equal(restarted.turnEntries(restarted.sessions.get('legacy-history').manager)[0].reply, 'Current edit retained');
  });
});

test('a new canvas stays empty on read and a malformed pointer is not silently repaired', async () => {
  await withStores(async ({ open }) => {
    const store = open();
    assert.equal(await store.resolveCurrentSessionId('untouched', buildTools), '');
    assert.equal(store.sessions.size, 0);
    writeFileSync(store.currentSessionPointerPath('bad'), '{');
    await assert.rejects(store.resolveCurrentSessionId('bad', buildTools), { reason: 'session_pointer_failed' });
    assert.equal(readFileSync(store.currentSessionPointerPath('bad'), 'utf8'), '{');
  });
});

test('real HTTP host restart keeps the empty session usable and rejects stale IDs without model replay', { timeout: 30000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'seal-session-http-'));
  const hostToken = 'synthetic-session-test-only';
  const skillSnapshot = { revision: 'synthetic', userScope: '0'.repeat(64), skills: [] };
  let child;
  let hostLog = '';
  let modelCalls = 0;
  let operationWrites = 0;
  let base;
  const listen = server => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
  const model = createServer(async (req, res) => {
    for await (const _chunk of req) { /* Drain this synthetic request only. */ }
    modelCalls++;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: ' + JSON.stringify({ id: 'synthetic-reply', object: 'chat.completion.chunk',
      choices: [{ index: 0, delta: { role: 'assistant', content: 'Synthetic current session works.' }, finish_reason: null }] }) + '\n\n');
    res.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }) + '\n\n');
    res.end('data: [DONE]\n\n');
  });
  const ops = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.method === 'GET' && req.url === '/api/ops') res.end(JSON.stringify({ code: 0, data: { ops: [] } }));
    else { operationWrites++; res.writeHead(400).end(JSON.stringify({ code: 400, reason: 'unexpected_operation' })); }
  });
  const request = async (route, body) => {
    const response = await fetch(base + route, { method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', 'X-Beeftv-Agent-Token': hostToken },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    const text = await response.text();
    return { status: response.status, text, events: text.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) };
  };
  const stop = async () => {
    if (!child || child.exitCode !== null) return;
    const exited = new Promise(resolve => child.once('close', resolve));
    child.kill('SIGTERM');
    await Promise.race([exited, delay(2000)]);
    if (child.exitCode === null) { child.kill('SIGKILL'); await exited; }
  };
  try {
    const modelPort = await listen(model);
    const opsPort = await listen(ops);
    const reservation = createServer();
    const port = await listen(reservation);
    await new Promise(resolve => reservation.close(resolve));
    base = `http://127.0.0.1:${port}`;
    const start = async () => {
      child = spawn(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'server.mjs')], {
        cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env,
          BEEFTV_AGENT_DATA_DIR: root, BEEFTV_AGENT_HOST_TOKEN: hostToken, BEEFTV_AGENT_PORT: String(port),
          BEEFTV_AGENT_LISTEN_FD: '', BEEFTV_AGENT_LIFETIME_STDIN: '0',
          BEEFTV_AGENT_MODEL: 'synthetic', BEEFTV_AGENT_API: 'openai-completions',
          BEEFTV_AGENT_API_KEY: 'synthetic-key-only', BEEFTV_AGENT_BASE_URL: `http://127.0.0.1:${modelPort}/v1`,
          BEEFTV_OPS_URL: `http://127.0.0.1:${opsPort}/api`, BEEFTV_AGENT_TURN_TIMEOUT_MS: '7000',
        },
      });
      child.stdout.on('data', chunk => { hostLog += chunk; });
      child.stderr.on('data', chunk => { hostLog += chunk; });
      const deadline = Date.now() + 7000;
      while (Date.now() < deadline) {
        assert.equal(child.exitCode, null, hostLog);
        try { if ((await request('/health')).status === 200) return; } catch { /* Wait for this owned host only. */ }
        await delay(30);
      }
      assert.fail('host startup timed out: ' + hostLog);
    };
    await start();
    const created = await request('/sessions', { canvasId: 'http-empty' });
    assert.equal(created.status, 200, created.text);
    const id = created.events[0].sessionId;
    assert.equal(modelCalls, 0);
    await stop();
    await start();
    const emptyHistory = await request('/history?canvasId=http-empty');
    assert.equal(emptyHistory.events[0].sessionId, id);
    assert.deepEqual(emptyHistory.events[0].turns, []);
    const chat = await request('/chat', { canvasId: 'http-empty', sessionId: id, turnId: 'empty-first', message: 'Acknowledge current session.', skillSnapshot });
    assert.equal(chat.status, 200, chat.text);
    assert.equal(chat.events.at(-1).error, null, chat.text);
    assert.match(chat.events.at(-1).reply, /Synthetic current session works/);
    const wrong = await request('/chat', { canvasId: 'http-empty', sessionId: 'wrong-session', turnId: 'wrong-first', message: 'Do not run this.', skillSnapshot });
    assert.equal(wrong.status, 409);
    assert.equal(wrong.events[0].reason, 'session_not_current');
    assert.equal(modelCalls, 1, 'a rejected ID must not call the model');
    await stop();
    await start();
    const history = await request('/history?canvasId=http-empty');
    assert.equal(history.events[0].sessionId, id);
    assert.equal(history.events[0].turns.length, 1);
    assert.match(history.events[0].turns[0].reply, /Synthetic current session works/);
    const dir = join(root, 'sessions', canvasKey('http-legacy'));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'current.json'), JSON.stringify({ sessionId: 'legacy-unflushed-id' }));
    const listed = await request('/sessions?canvasId=http-legacy');
    const recoveredId = listed.events[0].currentSessionId;
    assert.ok(recoveredId);
    assert.notEqual(recoveredId, 'legacy-unflushed-id');
    assert.ok(listed.events[0].sessions.some(session => session.sessionId === recoveredId));
    assert.equal((await request('/history?canvasId=http-legacy')).events[0].sessionId, recoveredId);
    assert.equal((await request('/history?canvasId=http-legacy&sessionId=legacy-unflushed-id')).status, 404);
    assert.equal(modelCalls, 1, 'history recovery must not replay model work');
    const resumed = await request('/chat', { canvasId: 'http-legacy', sessionId: recoveredId, turnId: 'legacy-first', message: 'Acknowledge.', skillSnapshot });
    assert.equal(resumed.status, 200, resumed.text);
    assert.equal(resumed.events.at(-1).error, null, resumed.text);
    assert.equal(modelCalls, 2);
    assert.equal(operationWrites, 0, 'opening/recovering sessions must not execute editing operations');
  } finally {
    await stop();
    for (const server of [ops, model]) {
      server.closeAllConnections();
      if (server.listening) await new Promise(resolve => server.close(resolve));
    }
    rmSync(root, { recursive: true, force: true });
  }
});
