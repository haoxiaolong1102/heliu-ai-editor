import { expect, test } from 'bun:test';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { geminiACPTest } from './gemini-acp.mjs';

async function fakeSession(mode, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'mengyang-gemini-fixture-'));
  const executable = join(directory, 'agent.mjs');
  const runtime = join(directory, 'runtime');
  const source = `#!${runtime}
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
const mode = ${JSON.stringify(mode)};
assert.deepEqual(process.argv.slice(2, 6), ['acp', '--sandbox', '--disable-telemetry', '--include-default-customizations=false']);
assert.equal(process.env.BEEFTV_AGENT_API_KEY, undefined);
const fine = mode.startsWith('fine-');
const editorial = fine || mode === 'director';
let currentModel = editorial ? (fine ? 'gemini-4-carbon' : 'gemini-4-hydrogen') : 'claude';
let thoughtLevel = 'medium';
const configOptions = () => [
  { id: 'model', category: 'model', currentValue: currentModel,
    options: [{ value: 'claude' }, { value: 'gemini-3.8-flash' }, ...(editorial ? [{ group: 'Gemini 4', options: [
      { value: 'gemini-4-carbon' }, ...(mode === 'fine-unavailable' ? [] : [{ value: 'gemini-4-hydrogen' }]),
    ] }] : [])] },
  ...(editorial ? [{ id: 'thought_level', category: 'thought_level', currentValue: thoughtLevel,
    options: (mode === 'fine-no-low' ? ['medium','high'] : ['low','medium','high']).map(value => ({ value })) }] : []),
];
const send = fields => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...fields }) + '\\n');
const update = (sessionId, kind, text) => send({ method: 'session/update', params: { sessionId, update: {
  sessionUpdate: kind, content: { type: 'text', text },
} } });
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params, result } = JSON.parse(line);
  if (method === 'initialize') {
    assert.deepEqual(params.clientCapabilities, {});
    send({ id, result: { protocolVersion: 1, agentInfo: { name: 'Antigravity ACP Server', version: mode === 'old' ? '1.2.0' : '1.5.9' },
      agentCapabilities: { promptCapabilities: { image: true } } } });
  } else if (method === 'session/new') {
    assert.deepEqual(params.mcpServers, []);
    assert.deepEqual(params._meta.agy.enabledTools, ['finish']);
    assert.equal(params.cwd, process.cwd());
    if (mode === 'auth') send({ id, error: { code: -32000, message: 'A private detail that should not be forwarded' } });
    else send({ id, result: { sessionId: 'test-only', configOptions: configOptions() } });
  } else if (method === 'session/set_config_option') {
    if (params.configId === 'model') {
      assert.equal(params.value, fine ? 'gemini-4-hydrogen' : mode === 'director' ? 'gemini-4-carbon' : 'gemini-3.8-flash');
      currentModel = params.value;
    } else {
      assert.equal(params.configId, 'thought_level');
      assert.equal(currentModel, 'gemini-4-hydrogen');
      assert.equal(params.value, 'low');
      if (mode !== 'fine-wrong-echo') thoughtLevel = params.value;
    }
    send({ id, result: { configOptions: configOptions() } });
  } else if (method === 'session/prompt') {
    assert.equal(currentModel, fine ? 'gemini-4-hydrogen' : mode === 'director' ? 'gemini-4-carbon' : 'gemini-3.8-flash');
    if (fine) assert.equal(thoughtLevel, 'low');
    if (mode === 'stall') continue;
    if (mode === 'permission') {
      send({ id: 'permission', method: 'session/request_permission', params: { sessionId: 'test-only' } });
      continue;
    }
    if (mode === 'tool') {
      update('test-only', 'tool_call', 'Read file');
      continue;
    }
    assert.equal(params.prompt[0].text, 'Reply OK');
    if (mode === 'image') {
      assert.deepEqual(params.prompt[1], { type: 'image', data: 'AA==', mimeType: 'image/png' });
    }
    if (mode === 'slow-active') {
      for (let i = 0; i < 5; ++i) {
        await new Promise(resolve => setTimeout(resolve, 250));
        update('test-only', 'agent_thought_chunk', 'Progress');
      }
    }
    update('other', 'agent_message_chunk', 'Unrelated reply');
    update('test-only', 'agent_thought_chunk', 'Unrelated private thought');
    update('test-only', 'agent_message_chunk', 'O');
    update('test-only', 'agent_message_chunk', 'K');
    send({ id, result: { stopReason: 'end_turn' } });
  } else if (id === 'permission') {
    assert.deepEqual(result, { outcome: { outcome: 'cancelled' } });
  }
}
`;
  try {
    await symlink(process.execPath, runtime);
    await writeFile(executable, source, { mode: 0o700 });
    return await geminiACPTest.useSession({ executable, timeoutMs: 2000, ...options });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('selects Gemini explicitly, forwards admitted images, and pairs only this session text', async () => {
  expect(await fakeSession('image', { prompt: 'Reply OK', images: [{ mimeType: 'image/png', data: 'AA==' }] }))
    .toEqual({ model: 'gemini-3.8-flash', text: 'OK' });
  expect(await fakeSession('probe')).toEqual({ model: 'gemini-3.8-flash' });
});

test('reports official authentication challenge without forwarding its detail', async () => {
  await expect(fakeSession('auth')).rejects.toMatchObject({ reason: 'gemini_auth_required', message: '请先在 Antigravity CLI 完成 Google 登录' });
});

test('ends before prompting old ACP releases or on any external tool request', async () => {
  await expect(fakeSession('old', { prompt: 'Reply OK' })).rejects.toMatchObject({ reason: 'gemini_protocol_unsupported' });
  await expect(fakeSession('permission', { prompt: 'Reply OK' })).rejects.toMatchObject({ reason: 'gemini_tool_blocked' });
  await expect(fakeSession('tool', { prompt: 'Reply OK' })).rejects.toMatchObject({ reason: 'gemini_tool_blocked' });
});

test('bounds abandoned connections and rejects unsupported images', async () => {
  // Allow the child Bun startup to settle before exercising the prompt idle timeout.
  await expect(fakeSession('stall', { prompt: 'Reply OK', timeoutMs: 1500 }))
    .rejects.toMatchObject({ reason: 'gemini_timeout', timeoutPhase: 'session/prompt' });
  const controller = new AbortController();
  controller.abort();
  await expect(fakeSession('stall', { prompt: 'Reply OK', signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  await expect(fakeSession('image', { prompt: 'Reply OK', images: [{ mimeType: 'image/svg+xml', data: 'AA==' }] }))
    .rejects.toMatchObject({ reason: 'image_input_invalid' });
});

test('does not time out an active Gemini turn that exceeds the idle window', async () => {
  let progress = 0;
  expect(await fakeSession('slow-active', { prompt: 'Reply OK', timeoutMs: 1000, onProgress: () => { progress += 1; } }))
    .toEqual({ model: 'gemini-3.8-flash', text: 'OK' });
  expect(progress).toBe(8);
});

test('pins fine cutting to Hydrogen Low and directing to Carbon independently of the default', async () => {
  const seen = [];
  const onModelSelected = value => seen.push(value);
  const prompt = 'Reply OK';
  expect(await fakeSession('fine-available', { prompt, editorialRole: 'fine_cut', onModelSelected }))
    .toEqual({ model: 'gemini-4-hydrogen', effort: 'low', text: 'OK' });
  expect(await fakeSession('director', { prompt, editorialRole: 'direct', onModelSelected }))
    .toEqual({ model: 'gemini-4-carbon', effort: 'medium', text: 'OK' });
  expect(seen).toEqual([{ model: 'gemini-4-hydrogen', effort: 'low' }, { model: 'gemini-4-carbon', effort: 'medium' }]);
});

test('does not prompt on an unsupported or unconfirmed precise model setting', async () => {
  const onModelSelected = () => { throw new Error('Unexpected condition: prompting'); };
  const options = { prompt: 'Reply OK', editorialRole: 'fine_cut', onModelSelected };
  for (const mode of ['fine-unavailable', 'fine-no-low', 'fine-wrong-echo']) {
    await expect(fakeSession(mode, options)).rejects.toMatchObject({ reason: 'gemini_editorial_model_unavailable' });
  }
});

test('ordinary editing selects Hydrogen Low in its current session without overriding the director profile', async () => {
  const prompt = 'Reply OK';
  expect(await fakeSession('fine-available', { prompt, interactiveEdit: true }))
    .toEqual({ model: 'gemini-4-hydrogen', effort: 'low', text: 'OK' });
  expect(await fakeSession('director', { prompt, interactiveEdit: true, editorialRole: 'direct' }))
    .toEqual({ model: 'gemini-4-carbon', effort: 'medium', text: 'OK' });
  await expect(fakeSession('fine-unavailable', { prompt, interactiveEdit: true }))
    .rejects.toMatchObject({ reason: 'gemini_interactive_model_unavailable' });
});

test('Shotcraft analyzer and opted-in director fallback negotiate Hydrogen Low locally', async () => {
  const prompt = 'Reply OK';
  for (const editorialRole of ['analyze', 'direct']) {
    expect(await fakeSession('fine-available', { prompt, editorialRole, shotcraftFast: true }))
      .toEqual({ model: 'gemini-4-hydrogen', effort: 'low', text: 'OK' });
  }
});
