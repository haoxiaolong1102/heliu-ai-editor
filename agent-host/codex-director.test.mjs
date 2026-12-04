import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { codexEditCLIArguments, createCodexEditToolRelay, createCodexEditWatchdog, createDirectorToolRelay, directorCLIArguments, requestCodexDirector, requestCodexEdit, retryCodexEditStartup } from './codex-director.mjs';
import { validateDirectorArguments } from './codex-director-mcp.mjs';

const names = ['vlog_context', 'vlog_frames', 'vlog_media_info', 'vlog_knowledge', 'vlog_music', 'vlog_propose'];
const scope = { projectId: 'fixture-project', editId: 'fixture-edit', turnId: 'fixture-turn', revision: 3 };
const tools = names.map(name => ({ name, description: 'Synthetic scope test', parameters: { type: 'object', additionalProperties: false, properties: {} } }));

test('director relay denies other scopes, undeclared tools, early proposals and excess calls', async t => {
  const executed = [];
  const relay = await createDirectorToolRelay({ tools, scope, maxToolCalls: 5,
    runTool: async (name, args, signal, context) => { executed.push({ name, context }); return name === 'vlog_propose' ? { saved: true, id: 'fixture' } : { revision: 3 }; } });
  t.after(() => relay.close());
  const call = async (method, params, patch = {}) => {
    const response = await fetch(relay.endpoint, { method: 'POST', headers: { Authorization: `Bearer ${relay.token}`, 'Content-Type': 'application/json', ...patch.headers },
      body: JSON.stringify({ scopeId: relay.scopeId, method, params, ...patch.body }) });
    return { status: response.status, result: await response.json() };
  };
  assert.equal((await call('tools/list', {}, { headers: { Authorization: 'wrong' } })).status, 403);
  assert.equal((await call('tools/list', {}, { body: { scopeId: 'other' } })).status, 403);
  assert.equal((await call('tools/list', {}, { headers: { Origin: 'https://example.test' } })).status, 403);
  assert.equal((await call('tools/call', { name: 'edit_mutate', arguments: {} })).status, 400);
  assert.equal((await call('tools/call', { name: 'vlog_propose', arguments: {} })).result.isError, true);
  for (const name of ['vlog_context', 'vlog_media_info', 'vlog_frames', 'vlog_propose']) {
    assert.notEqual((await call('tools/call', { name, arguments: {} })).result.isError, true);
  }
  assert.equal(relay.proposal.id, 'fixture');
  assert.deepEqual(executed.map(({ name }) => name), ['vlog_context', 'vlog_media_info', 'vlog_frames', 'vlog_propose']);
  assert.deepEqual(executed[0].context.scope, scope);
  assert.equal((await call('tools/call', { name: 'vlog_context', arguments: {} })).result.isError, true);
});

test('native stdio MCP exposes scoped schemas and preserves inline frame content', async t => {
  const frame = { type: 'image', mimeType: 'image/png', data: 'aGVsbG8=' };
  const startup = [];
  let noteInitialized;
  const initialized = new Promise(resolve => { noteInitialized = resolve; });
  const relay = await createDirectorToolRelay({ tools, scope, onMcpStartup: stage => {
    startup.push(stage);
    if (stage === 'initialize') noteInitialized();
  }, runTool: async () => ({ content: [{ type: 'text', text: 'fixture frame' }, frame], structuredContent: { revision: 3 } }) });
  t.after(() => relay.close());
  const child = spawn(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'codex-director-mcp.mjs')], {
    env: { MENGYANG_DIRECTOR_MCP_ENDPOINT: relay.endpoint, MENGYANG_DIRECTOR_MCP_TOKEN: relay.token, MENGYANG_DIRECTOR_MCP_SCOPE: relay.scopeId,
      MENGYANG_DIRECTOR_MCP_STARTUP_REPORT: '1' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(() => child.kill());
  const reader = createInterface({ input: child.stdout, crlfDelay: Infinity });
  t.after(() => reader.close());
  let id = 0;
  const request = async (method, params) => {
    const response = once(reader, 'line');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n');
    return JSON.parse((await response)[0]);
  };
  const init = await request('initialize', { protocolVersion: '2024-11-05' });
  assert.equal(init.result.serverInfo.name, 'mengyang-director');
  await initialized;
  const listed = await request('tools/list', {});
  assert.deepEqual(startup, ['initialize', 'tools/list']);
  assert.deepEqual(listed.result.tools.map(({ name }) => name), names);
  assert.equal(listed.result.tools[0].inputSchema.additionalProperties, false);
  const read = await request('tools/call', { name: 'vlog_frames', arguments: {} });
  assert.deepEqual(read.result.content[1], frame);
  assert.equal(read.result.structuredContent.revision, 3);
  assert.equal((await request('resources/read', {})).error.code, -32601);
  const exited = once(child, 'exit');
  child.stdin.end();
  await exited;
});

test('a claimed proposal without a saved host receipt remains unsuccessful', async t => {
  const relay = await createDirectorToolRelay({ tools, scope, runTool: async () => ({ summary: 'claimed complete' }) });
  t.after(() => relay.close());
  for (const name of ['vlog_context', 'vlog_media_info', 'vlog_frames', 'vlog_propose']) {
    const response = await fetch(relay.endpoint, { method: 'POST', headers: { Authorization: `Bearer ${relay.token}` },
      body: JSON.stringify({ scopeId: relay.scopeId, method: 'tools/call', params: { name, arguments: {} } }) });
    const result = await response.json();
    if (name === 'vlog_propose') assert.equal(result.isError, true);
  }
  assert.equal(relay.proposal, undefined);
});

test('director configuration isolates user tools and rejects unsupported argument types', () => {
  const args = directorCLIArguments({ directory: '/tmp/fixture', relay: { endpoint: 'http://127.0.0.1:1/mcp', token: 'ephemeral', scopeId: 'fixture' } });
  assert.ok(args.includes('--ignore-user-config'));
  assert.ok(args.includes('--ignore-rules'));
  assert.ok(args.includes('--ephemeral'));
  assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
  assert.ok(args.includes('shell_tool'));
  assert.ok(args.includes('plugins'));
  assert.ok(args.includes('web_search="disabled"'));
  const schema = { type: 'object', properties: { time: { type: 'number', minimum: 0 }, labels: { type: 'array', maxItems: 2, items: { type: 'string' } } }, required: ['time'], additionalProperties: false };
  assert.equal(validateDirectorArguments({ time: 2, labels: ['x'] }, schema), true);
  assert.equal(validateDirectorArguments({ time: -1 }, schema), false);
  assert.equal(validateDirectorArguments({ time: '2' }, schema), false);
  assert.equal(validateDirectorArguments({ time: 2, extra: true }, schema), false);
});

test('ordinary Codex permits scoped timeline writes after inspecting the latest edit', async t => {
  const allowed = ['hyperframes_context', 'edit_media_info', 'edit_silences', 'edit_assemble_timeline'];
  const executed = [];
  const relay = await createCodexEditToolRelay({
    tools: allowed.map(name => ({ name, parameters: { type: 'object', properties: {}, additionalProperties: false } })),
    scope,
    runTool: async (name, _, __, context) => {
      assert.deepEqual(context.scope, scope);
      executed.push(name);
      return { revision: executed.length === 1 ? 3 : 4 };
    },
  });
  t.after(() => relay.close());
  const invoke = async name => {
    const response = await fetch(relay.endpoint, { method: 'POST', headers: { Authorization: `Bearer ${relay.token}` },
      body: JSON.stringify({ scopeId: relay.scopeId, method: 'tools/call', params: { name, arguments: {} } }) });
    return { status: response.status, ...(await response.json()) };
  };
  assert.equal((await invoke('edit_assemble_timeline')).isError, true);
  assert.equal((await invoke('vlog_propose')).status, 400);
  assert.equal((await invoke('shell')).status, 400);
  await invoke('hyperframes_context');
  const edited = await invoke('edit_assemble_timeline');
  assert.equal(edited.content[0].text, '{"revision":4}');
  assert.equal(edited.structuredContent, undefined);
  assert.deepEqual(executed, ['hyperframes_context', 'edit_assemble_timeline']);

  const args = codexEditCLIArguments({ directory: '/tmp/fixture', relay, imagePaths: ['/tmp/fixture/reference-0.jpg'] });
  assert.equal(args[args.indexOf('--model') + 1], 'gpt-6-sol');
  assert.ok(args.includes('model_reasoning_effort="ultra"'));
  assert.ok(args.includes(`mcp_servers.mengyang_edit.enabled_tools=${JSON.stringify(allowed)}`));
  assert.ok(args.includes('shell_tool'));
  assert.equal(args[args.indexOf('--image') + 1], '/tmp/fixture/reference-0.jpg');
  await assert.rejects(requestCodexEdit({ prompt: 'request', images: Array(5) }), { reason: 'codex_edit_input_invalid' });
});

test('ordinary production retains write capacity after 24 reads and the Vlog director cap stays at 24', async t => {
  const editTools = ['hyperframes_context', 'edit_media_info', 'edit_silences', 'edit_assemble_timeline']
    .map(name => ({ name, parameters: { type: 'object', additionalProperties: false, properties: {} } }));
  const invoke = async (relay, name) => {
    const response = await fetch(relay.endpoint, { method: 'POST', headers: { Authorization: `Bearer ${relay.token}` },
      body: JSON.stringify({ scopeId: relay.scopeId, method: 'tools/call', params: { name, arguments: {} } }) });
    assert.equal(response.status, 200);
    return response.json();
  };
  const writes = [];
  const edit = await createCodexEditToolRelay({ tools: editTools, scope, runTool: async name => {
    if (name === 'edit_assemble_timeline') writes.push(name);
    return { revision: scope.revision + writes.length };
  } });
  t.after(() => edit.close());
  const vlog = await createDirectorToolRelay({ tools, scope, runTool: async () => ({ revision: scope.revision }) });
  t.after(() => vlog.close());
  for (let i = 0; i < 24; i++) {
    assert.notEqual((await invoke(edit, 'hyperframes_context')).isError, true);
    assert.notEqual((await invoke(vlog, 'vlog_context')).isError, true);
  }
  assert.equal(edit.toolBudgetExhausted, false);
  assert.equal(vlog.toolBudgetExhausted, false);
  assert.equal((await invoke(vlog, 'vlog_context')).isError, true);
  assert.equal(vlog.toolBudgetExhausted, true);
  assert.equal(vlog.toolCalls.at(-1).reason, 'director_tools_exhausted');
  assert.equal((await invoke(edit, 'edit_assemble_timeline')).content[0].text, '{"revision":4}');
  for (let i = 25; i < 64; i++) assert.notEqual((await invoke(edit, 'hyperframes_context')).isError, true);
  assert.equal(edit.toolBudgetExhausted, false);
  assert.equal((await invoke(edit, 'edit_assemble_timeline')).isError, true);
  assert.equal(edit.toolBudgetExhausted, true);
  assert.deepEqual(writes, ['edit_assemble_timeline']);
});

test('a verified compound context opens the scoped gate for production writes', async t => {
  const editTools = ['hyperframes_context', 'edit_media_info', 'edit_silences', 'edit_assemble_timeline', 'edit_production_context', 'edit_production_delivery']
    .map(name => ({ name, parameters: { type: 'object', additionalProperties: false, properties: {} } }));
  const ran = [];
  const relay = await createCodexEditToolRelay({ tools: editTools, scope, runTool: async name => {
    ran.push(name);
    return { revision: scope.revision + (name === 'edit_assemble_timeline' ? 1 : 0) };
  } });
  t.after(() => relay.close());
  const invoke = async name => {
    const response = await fetch(relay.endpoint, { method: 'POST', headers: { Authorization: `Bearer ${relay.token}` },
      body: JSON.stringify({ scopeId: relay.scopeId, method: 'tools/call', params: { name, arguments: {} } }) });
    return response.json();
  };
  assert.equal((await invoke('edit_production_delivery')).isError, true);
  assert.equal((await invoke('edit_production_context')).isError, undefined);
  assert.equal((await invoke('edit_assemble_timeline')).isError, undefined);
  assert.equal((await invoke('edit_production_delivery')).isError, undefined);
  assert.deepEqual(ran, ['edit_production_context', 'edit_assemble_timeline', 'edit_production_delivery']);
});

function startupFailure(reason, startup = {}, toolCalls = []) {
  return Object.assign(new Error('startup fixture'), { reason, diagnostics: { startup, elapsedMs: 300 }, toolCalls });
}

test('a pre-response Codex timeout retries only once and preserves sanitized attempt timings', async () => {
  const events = [];
  let runs = 0;
  const result = await retryCodexEditStartup(async remaining => {
    assert.ok(remaining <= 60_000 && remaining > 10_000);
    if (++runs === 1) throw startupFailure('codex_edit_startup_timeout', { launchedMs: 10, turnStartedMs: 25 });
    return { usage: { input_tokens: 111 }, diagnostics: { startup: { launchedMs: 12, firstActivityMs: 70 }, elapsedMs: 120 } };
  }, { timeoutMs: 60_000, onProgress: event => events.push(event) });
  assert.equal(runs, 2);
  assert.deepEqual(result.usage, { input_tokens: 111 });
  assert.deepEqual(result.diagnostics.startupAttempts, [
    { attempt: 1, launchedMs: 10, turnStartedMs: 25, elapsedMs: 300, result: 'codex_edit_startup_timeout' },
    { attempt: 2, launchedMs: 12, firstActivityMs: 70, elapsedMs: 120, result: 'completed' },
  ]);
  assert.deepEqual(events, [{ phase: 'startup_retry', nextAttempt: 2, elapsedMs: 300, reason: 'codex_edit_startup_timeout' }]);
});

test('Codex startup never replays after a response, a scoped tool, auth or quota errors, or user cancellation', async () => {
  const errors = [
    startupFailure('codex_edit_startup_timeout', { firstActivityMs: 0 }),
    startupFailure('codex_edit_startup_transport', {}, [{ name: 'edit_assemble_timeline' }]),
    startupFailure('codex_edit_sign_in'),
    startupFailure('codex_edit_rate_limit'),
    startupFailure('codex_edit_idle_timeout', { firstActivityMs: 80_000, timeoutStage: 'idle' }),
  ];
  for (const error of errors) {
    let runs = 0;
    await assert.rejects(retryCodexEditStartup(async () => { runs++; throw error; }, { timeoutMs: 60_000 }), error);
    assert.equal(runs, 1);
  }
  const controller = new AbortController();
  await assert.rejects(retryCodexEditStartup(async () => {
    controller.abort();
    throw startupFailure('codex_edit_startup_timeout');
  }, { signal: controller.signal, timeoutMs: 60_000 }), { name: 'AbortError' });
});

test('two nonresponsive connections report startup failure without starting a third request', async () => {
  const events = [];
  let runs = 0;
  await assert.rejects(retryCodexEditStartup(async () => {
    runs++;
    throw startupFailure('codex_edit_startup_transport');
  }, { timeoutMs: 60_000, onProgress: event => events.push(event.phase) }), error => {
    assert.equal(error.reason, 'codex_edit_startup_transport');
    assert.match(error.message, /两次连接/);
    assert.equal(error.diagnostics.startupAttempts.length, 2);
    return true;
  });
  assert.equal(runs, 2);
  assert.deepEqual(events, ['startup_retry', 'startup_timeout']);
});

test('only a clean pre-handshake bootstrap timeout excludes the original trusted executable', async () => {
  for (const [startup, expected] of [
    [{ timeoutStage: 'bootstrap' }, '/trusted/original-codex'],
    [{ timeoutStage: 'first_response', threadStartedMs: 55_000, turnStartedMs: 59_000 }, undefined],
    [{ timeoutStage: 'bootstrap', turnStartedMs: 1 }, undefined],
  ]) {
    const calls = [];
    const failure = startupFailure('codex_edit_startup_timeout', startup);
    Object.defineProperty(failure, 'bootstrapExecutable', { value: '/trusted/original-codex' });
    await retryCodexEditStartup(async (_remaining, exclude) => {
      calls.push(exclude);
      if (calls.length === 1) throw failure;
      return { diagnostics: { startup: { firstActivityMs: 20_000 } } };
    }, { timeoutMs: 90_000 });
    assert.deepEqual(calls, [undefined, expected]);
  }
});

test('a delayed Codex thread retains a first-response window after bootstrap', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const expired = [];
  const watchdog = createCodexEditWatchdog(phase => expired.push(phase));
  watchdog.launched();
  t.mock.timers.tick(56_182);
  watchdog.handshake(); // Recorded thread.started on the previously interrupted run.
  t.mock.timers.tick(3_627);
  watchdog.handshake(); // turn.started confirms the same phase without extending it again.
  t.mock.timers.tick(20_000);
  assert.deepEqual(expired, [], 'the previous launch-based watchdog would have aborted this response');
  watchdog.activity();
  t.mock.timers.tick(60_000);
  assert.deepEqual(expired, []);
  watchdog.close();
  t.mock.timers.tick(300_000);
  assert.deepEqual(expired, []);
});

test('bootstrap, first response, and true edit inactivity have separate bounded deadlines', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const expired = [];
  const waiting = [];
  const watchdog = createCodexEditWatchdog(phase => expired.push(phase), () => waiting.push('bootstrap'));
  watchdog.launched();
  t.mock.timers.tick(60_000);
  assert.deepEqual(waiting, ['bootstrap']);
  assert.deepEqual(expired, []);
  t.mock.timers.tick(60_000);
  assert.deepEqual(expired, ['bootstrap']);
  assert.deepEqual(waiting, ['bootstrap']);
  watchdog.launched();
  t.mock.timers.tick(100_000);
  watchdog.handshake();
  t.mock.timers.tick(50_000);
  watchdog.handshake();
  t.mock.timers.tick(10_000);
  assert.deepEqual(expired, ['bootstrap', 'first_response']);
  assert.deepEqual(waiting, ['bootstrap', 'bootstrap']);
  watchdog.launched();
  watchdog.handshake();
  watchdog.activity();
  for (let i = 0; i < 6; i++) {
    t.mock.timers.tick(3 * 60_000);
    watchdog.activity();
  }
  assert.deepEqual(expired, ['bootstrap', 'first_response'], '18 minutes of real editing activity does not look idle');
  t.mock.timers.tick(4 * 60_000);
  assert.deepEqual(expired, ['bootstrap', 'first_response', 'idle']);
});

test('wall limits stay bounded and the Vlog director ceiling does not expand', async () => {
  await assert.rejects(requestCodexDirector({ prompt: 'test', timeoutMs: 600_001 }), { reason: 'codex_director_input_invalid' });
  await assert.rejects(requestCodexEdit({ prompt: 'test', timeoutMs: 1_800_001 }), { reason: 'codex_edit_input_invalid' });
});
