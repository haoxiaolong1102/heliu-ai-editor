import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createProjectStore, failure } from '../project-store.mjs';
import { createNarrationTools, createVoiceStudioClient } from '../voice-studio-engine.mjs';

function wave() {
  const pcm = Buffer.alloc(48_000);
  for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(Math.round(1024 * Math.sin(i / 13)), i);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(pcm.length + 36, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(24_000, 24);
  header.writeUInt32LE(48_000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function scratch(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-narration-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}

test('VoiceStudio uses the documented loopback API and recognizes its voice IDs', async t => {
  const directory = await scratch(t);
  const requests = [];
  const wav = wave();
  const studio = createVoiceStudioClient(async (url, options) => {
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'http://127.0.0.1:3900');
    assert.equal(options.redirect, 'error');
    requests.push(parsed.pathname);
    if (parsed.pathname === '/health') return Response.json({ status: 'ok' });
    if (parsed.pathname === '/v1/audio/voices') return Response.json({ voices: [{ voice_id: 'saved_voice', name: 'Narrator' }] });
    assert.equal(parsed.pathname, '/v1/audio/speech');
    assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(options.body), { model: 'tts-1', voice: 'saved_voice', input: '一段旁白。', response_format: 'wav', speed: 1.15 });
    return new Response(wav, { headers: { 'content-type': 'audio/wav' } });
  });
  const receipt = await studio.synthesizeVoiceStudio({ directory, text: '一段旁白。', voice: 'saved_voice', speed: 1.15 });
  assert.deepEqual(requests, ['/health', '/v1/audio/voices', '/v1/audio/speech']);
  assert.equal(receipt.engine, 'VoiceStudio');
  assert.equal(receipt.seconds, 1);
  assert.equal(receipt.voice, 'saved_voice');
  assert.deepEqual(await fs.readFile(receipt.path), wav);
  assert.deepEqual(await fs.readdir(directory), [receipt.filename]);
  await assert.rejects(studio.synthesizeVoiceStudio({ directory, text: '一段旁白。', voice: 'missing' }), /未找到指定音色/u);
});

test('VoiceStudio Qwen CustomVoice exposes real presets and synthesizes the Mandarin announcer', async t => {
  const directory = await scratch(t);
  const requests = [];
  const qwen = 'mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit';
  const mlx = { id: 'mlx-audio', available: true, active_model_id: qwen };
  const studio = createVoiceStudioClient(async (url, options) => {
    if (url.endsWith('/health')) return Response.json({ status: 'ok', engine: 'mlx-audio' });
    if (url.endsWith('/v1/audio/voices')) {
      return Response.json({ voices: [{ id: 'alloy', type: 'openai_alias' }], engines: [mlx] });
    }
    assert.ok(url.endsWith('/v1/audio/speech'));
    requests.push(JSON.parse(options.body));
    return new Response(wave());
  });

  const { voices } = await studio.listVoiceStudioVoices();
  assert.ok(voices.some(voice => voice.id === 'Uncle_Fu' && voice.name.includes('普通话广播男声')));
  assert.ok(!voices.some(voice => voice.id === 'alloy'));
  const args = { directory, text: '一段旁白。' };
  const selected = await studio.synthesizeVoiceStudio({ ...args, voice: 'Uncle_Fu' });
  assert.equal(selected.voice, 'Uncle_Fu');
  assert.equal(selected.seconds, 1);
  assert.equal((await studio.synthesizeVoiceStudio(args)).voice, 'Uncle_Fu');
  assert.equal((await studio.synthesizeVoiceStudio({ ...args, text: 'Welcome.' })).voice, 'Ryan');
  assert.equal(requests.length, 3);
  assert.deepEqual(requests[0], {
    model: 'mlx-audio', voice: 'Uncle_Fu', input: args.text, response_format: 'wav', speed: 1,
    instructions: '标准普通话广播男声，声音沉稳清晰，咬字准确，语速适中，停顿自然。',
  });
  assert.deepEqual(requests[0], requests[1]);
  assert.equal(requests[2].instructions, undefined);

  mlx.active_model_id = 'kokoro';
  assert.ok(!(await studio.listVoiceStudioVoices()).voices.some(voice => voice.id === 'Uncle_Fu'));
  await assert.rejects(studio.synthesizeVoiceStudio({ ...args, voice: 'Uncle_Fu' }), /未找到指定音色/u);
  mlx.active_model_id = qwen;
  mlx.available = false;
  assert.ok(!(await studio.listVoiceStudioVoices()).voices.some(voice => voice.id === 'Uncle_Fu'));
});

test('bad VoiceStudio output never publishes an audio file', async t => {
  const directory = await scratch(t);
  const studio = createVoiceStudioClient(async (url) => url.endsWith('/health') ? Response.json({ status: 'ok' })
    : new Response(wave().subarray(0, 500), { headers: { 'content-type': 'audio/wav' } }));
  await assert.rejects(studio.synthesizeVoiceStudio({ directory, text: '预览' }), { reason: 'narration_wav_invalid' });
  assert.deepEqual(await fs.readdir(directory), []);
});

test('VoiceStudio distinguishes the upstream model licence gate from authentication', async t => {
  const directory = await scratch(t);
  const studio = createVoiceStudioClient(async (url) => url.endsWith('/health') ? Response.json({ status: 'ok' })
    : Response.json({ error: { code: 'model_licence_required' } }, { status: 403 }));
  await assert.rejects(studio.synthesizeVoiceStudio({ directory, text: '预览' }), { reason: 'voicestudio_model_license_required' });
  assert.deepEqual(await fs.readdir(directory), []);
});

test('native generation puts a verified WAV in the media pool, with revision replay and no clip insertion', async t => {
  const store = createProjectStore(await scratch(t));
  const { editId } = await store.ensure('project-narration');
  const entry = path.join(store.workDir(editId), 'index.html');
  await fs.writeFile(entry, '<!doctype html><html><head></head><body><main data-composition-id="main"><video class="clip" id="keep"></video></main></body></html>');
  const history = [];
  const gateway = { async open() {
    return { history: { async beginWindow(who, label) {
      history.push([who.kind, label]);
      return { async close() { history.push(['closed']); } };
    } } };
  } };
  let generated = 0;
  const studio = createVoiceStudioClient(async (url) => {
    if (url.endsWith('/health')) return Response.json({ status: 'ok' });
    generated++;
    return new Response(wave());
  });
  const tool = createNarrationTools(store, gateway, studio);
  const input = { text: '一段旁白。', operationId: 'gen123', expectedRevision: 0, engine: 'voicestudio' };
  const receipt = await tool.generate(editId, input);
  assert.equal(receipt.revision, 1);
  assert.match(receipt.result.file, /^assets\/voice\/[a-f0-9]{64}\.wav$/u);
  assert.equal(receipt.result.duration, 1);
  assert.equal(receipt.result.engine, 'VoiceStudio');
  assert.deepEqual(await fs.readFile(path.join(store.workDir(editId), receipt.result.file)), wave());
  const source = await fs.readFile(entry, 'utf8');
  assert.ok(source.includes(receipt.result.file));
  assert.equal(source.match(/class="clip"/gu).length, 1);
  assert.match(source, /id="keep"/u);
  assert.deepEqual(history, [['agent', '生成旁白到媒体池'], ['closed']]);
  assert.equal((await tool.generate(editId, input)).replayed, true);
  await assert.rejects(tool.generate(editId, { ...input, text: '换一句' }), { reason: 'operation_reused' });
  await assert.rejects(tool.generate(editId, { ...input, operationId: 'stale_revision' }), { reason: 'revision_conflict' });
  assert.equal(generated, 1);
});

test('macOS can generate real Chinese audio while explicitly requested VoiceStudio remains strict', { skip: process.platform !== 'darwin' }, async t => {
  const store = createProjectStore(await scratch(t));
  const { editId } = await store.ensure('project-system-voice');
  await fs.writeFile(path.join(store.workDir(editId), 'index.html'), '<html><head></head><body><main data-composition-id="main"></main></body></html>');
  const gateway = { async open() { return { history: { async beginWindow() { return { async close() {} }; } } }; } };
  const unavailable = async () => { throw failure('voicestudio_unavailable', 'test fixture offline'); };
  const nativeUnavailable = async () => { throw failure('local_narration_unavailable', 'test runtime not installed'); };
  const tool = createNarrationTools(store, gateway, { listVoiceStudioVoices: unavailable, synthesizeVoiceStudio: unavailable },
    { listLocalNarrationVoices: nativeUnavailable, synthesizeLocalNarration: nativeUnavailable });
  const listed = await tool.voices();
  if (!listed.voices.some(voice => voice.id === 'Tingting')) return t.skip('Tingting is not installed on the test Mac.');
  const input = { text: '欢迎来到萌样剪辑工作台。', operationId: 'auto_local', expectedRevision: 0 };
  await assert.rejects(tool.generate(editId, { ...input, engine: 'voicestudio' }), { reason: 'voicestudio_unavailable' });
  const receipt = await tool.generate(editId, input);
  assert.equal(receipt.result.engine, 'macOS 系统语音');
  assert.equal(receipt.result.voice, 'Tingting');
  assert.ok(receipt.result.duration > 1);
});

test('broadcast narration defaults to the bundled local engine independently of VoiceStudio', async t => {
  const store = createProjectStore(await scratch(t));
  const { editId } = await store.ensure('project-local-voice');
  await fs.writeFile(path.join(store.workDir(editId), 'index.html'), '<html><head></head><body><main data-composition-id="main"></main></body></html>');
  const gateway = { async open() { return { history: { async beginWindow() { return { async close() {} }; } } }; } };
  const studioCalled = async () => { throw new Error('auto narration must not contact VoiceStudio'); };
  const voice = { id: 'Uncle_Fu', name: '普通话广播男声' };
  const tool = createNarrationTools(store, gateway, { listVoiceStudioVoices: studioCalled, synthesizeVoiceStudio: studioCalled }, {
    listLocalNarrationVoices: async () => ({ engine: '萌样本机语音', voices: [voice] }),
    synthesizeLocalNarration: async ({ directory, voice: requested }) => {
      assert.equal(requested, voice.id);
      const output = path.join(directory, 'local.wav');
      await fs.writeFile(output, wave());
      return { engine: '萌样本机语音', path: output, seconds: 1, voice: voice.id };
    },
  });
  assert.deepEqual((await tool.voices()).voices, [voice]);
  const result = await tool.generate(editId, { text: '一段广播旁白。', voice: voice.id, operationId: 'native_broadcast', expectedRevision: 0 });
  assert.equal(result.result.engine, '萌样本机语音');
  assert.equal(result.result.voice, voice.id);
});
