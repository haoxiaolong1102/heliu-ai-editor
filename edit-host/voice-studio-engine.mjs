import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { parseHTML } from 'linkedom';
import { atomicProjectSource, failure, hashFileStream, safeId, sourcePath } from './project-store.mjs';
import { listLocalNarrationVoices, synthesizeLocalNarration } from './local-narration.mjs';

// Official debpalash/VoiceStudio compatibility API. Project/turn state never
// gets to choose a network destination or an output filename.
const voiceStudioURL = 'http://127.0.0.1:3900';
const maxVoiceStudioWav = 32 * 1024 * 1024;
const broadcastModel = 'mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit';
const broadcastVoice = { id: 'Uncle_Fu', name: '普通话广播男声 · Uncle_Fu' };
const englishVoice = { id: 'Ryan', name: '英语男声 · Ryan' };
const broadcastInstructions = '标准普通话广播男声，声音沉稳清晰，咬字准确，语速适中，停顿自然。';
const invalidVoiceStudioAudio = () => failure('narration_wav_invalid', '配音引擎没有返回完整、可用的 WAV 音频。', 502);
const localVoices = [{ id: 'Tingting', name: 'Tingting · 普通话' }, { id: 'Samantha', name: 'Samantha · 英语' }];
const systemVoiceEngine = 'macOS 系统语音';
const runFile = promisify(execFile);
const narrationEngines = ['auto', 'local', 'voicestudio', 'macos'];

async function readVoiceStudioWav(filename) {
  const file = await open(filename, 'r');
  try {
    const { size } = await file.stat();
    const header = Buffer.alloc(12);
    const preamble = await file.read(header, 0, header.length, 0);
    if (preamble.bytesRead !== 12 || header.toString('ascii', 0, 4) !== 'RIFF'
      || header.toString('ascii', 8, 12) !== 'WAVE' || header.readUInt32LE(4) + 8 !== size) throw invalidVoiceStudioAudio();
    let format = null;
    let dataSize = 0;
    const chunk = Buffer.alloc(8);
    for (let offset = 12, index = 0; offset + 8 <= size && index < 128; index++) {
      const read = await file.read(chunk, 0, chunk.length, offset);
      if (read.bytesRead !== 8) throw invalidVoiceStudioAudio();
      const type = chunk.toString('ascii', 0, 4);
      const length = chunk.readUInt32LE(4);
      offset += 8;
      if (offset + length > size) throw invalidVoiceStudioAudio();
      if (type === 'fmt ' && length >= 16 && length <= 64) {
        const payload = Buffer.alloc(length);
        if ((await file.read(payload, 0, length, offset)).bytesRead !== length) throw invalidVoiceStudioAudio();
        const encoding = payload.readUInt16LE(0);
        const channels = payload.readUInt16LE(2);
        const sampleRate = payload.readUInt32LE(4);
        const stride = payload.readUInt16LE(12);
        const bits = payload.readUInt16LE(14);
        if (!((encoding === 1 && [8, 16, 24, 32].includes(bits)) || (encoding === 3 && [32, 64].includes(bits)))
          || channels < 1 || channels > 8 || sampleRate < 8000 || sampleRate > 192000
          || stride !== channels * bits / 8 || payload.readUInt32LE(8) !== sampleRate * stride) throw invalidVoiceStudioAudio();
        format = { sampleRate, stride };
      } else if (type === 'data') {
        dataSize = length;
      }
      if (format && dataSize > 0) break;
      offset += length + (length % 2);
    }
    const seconds = format && dataSize / (format.sampleRate * format.stride);
    if (!Number.isFinite(seconds) || seconds < .1 || seconds > 150 || dataSize % format.stride !== 0) throw invalidVoiceStudioAudio();
    return seconds;
  } finally {
    await file.close();
  }
}

export function createVoiceStudioClient(request = fetch) {
  async function endpoint(path, { signal, payload } = {}) {
    const timeout = AbortSignal.timeout(payload ? 150_000 : 4_000);
    const stop = signal ? AbortSignal.any([timeout, signal]) : timeout;
    let response;
    try {
      response = await request(voiceStudioURL + path, {
        redirect: 'error',
        signal: stop,
        ...(payload && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }),
      });
    } catch {
      signal?.throwIfAborted();
      if (timeout.aborted) throw failure('voicestudio_timeout', 'VoiceStudio 本机请求超时。', 504);
      throw failure('voicestudio_unavailable', '未连接到本机 VoiceStudio（端口 3900）。请启动 VoiceStudio 本机服务并检查语音模型。', 503);
    }
    if (!response.ok) {
      if (response.status === 403) {
        const problem = await response.json().catch(() => null);
        if (problem?.error?.code === 'model_licence_required' || problem?.detail?.code === 'model_licence_required') {
          throw failure('voicestudio_model_license_required', 'VoiceStudio 已连接。当前语音模型需要在 VoiceStudio 中确认使用许可。', 403);
        }
      } else {
        await response.body?.cancel().catch(() => {});
      }
      if ([401, 403].includes(response.status)) throw failure('voicestudio_auth_required', '本机 VoiceStudio 要求身份验证，请检查本机服务的连接设置。', 503);
      const reason = [503, 424].includes(response.status) ? 'voicestudio_unavailable' : 'voicestudio_failed';
      throw failure(reason, `VoiceStudio 请求失败（HTTP ${response.status}）。请检查本机语音模型是否已安装并可用。`, 502);
    }
    return response;
  }

  async function readHealth(signal) {
    const response = await endpoint('/health', { signal });
    return response.json().catch(() => null);
  }

  async function readCatalog(health, signal) {
    const response = await endpoint('/v1/audio/voices', { signal });
    const catalog = await response.json().catch(() => null);
    signal?.throwIfAborted();
    const list = Array.isArray(catalog) ? catalog : catalog?.voices ?? catalog?.data;
    if (!Array.isArray(list)) throw new Error('无法读取本机 VoiceStudio 的音色列表。');
    // The official compatibility catalog only lists profile IDs and OpenAI
    // aliases. Qwen CustomVoice needs a preset ID, and aliases drop that ID.
    const usesBroadcastModel = health?.status === 'ok' && health.engine === 'mlx-audio' && Array.isArray(catalog?.engines)
      && catalog.engines.some(engine => engine?.id === 'mlx-audio' && engine.available === true && engine.active_model_id === broadcastModel);
    if (usesBroadcastModel) return { usesBroadcastModel, voices: [broadcastVoice, englishVoice] };

    const voices = list.flatMap(item => {
      const voiceId = typeof item === 'string' ? item : item?.voice_id ?? item?.id;
      const id = typeof voiceId === 'string' ? voiceId.trim() : '';
      if (!id || id.length > 128 || /[\u0000-\u001f\u007f]/u.test(id)) return [];
      const name = typeof item?.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 128) : id;
      return [{ id, name }];
    });
    return { usesBroadcastModel, voices };
  }

  async function listVoiceStudioVoices({ signal } = {}) {
    const { voices } = await readCatalog(await readHealth(signal), signal);
    return { engine: 'VoiceStudio', voices };
  }

  async function synthesizeVoiceStudio({ directory, text, voice, speed = 1, signal } = {}) {
    const line = typeof text === 'string' ? text.trim() : '';
    if (!line || line.length > 650) throw new Error('一段旁白需要 1–650 字。');
    if (voice !== undefined && (typeof voice !== 'string' || !voice.trim() || voice.length > 128 || /[\u0000-\u001f\u007f]/u.test(voice))) {
      throw new Error('请先查询 VoiceStudio 音色，再选择有效音色。');
    }
    if (!Number.isFinite(speed) || speed < .75 || speed > 1.3) throw new Error('旁白速度应介于 0.75 和 1.30 倍。');
    if (typeof directory !== 'string' || !isAbsolute(directory) || !(await lstat(directory)).isDirectory()) {
      throw new Error('找不到可写入的萌样配音暂存目录。');
    }
    const root = await realpath(directory);
    const health = await readHealth(signal);
    const defaultRequested = !voice || voice.trim() === 'alloy';
    const catalog = !defaultRequested || health?.engine === 'mlx-audio' ? await readCatalog(health, signal) : null;
    const usesBroadcastModel = catalog?.usesBroadcastModel;
    const requestedVoice = defaultRequested
      ? (usesBroadcastModel ? (/\p{Script=Han}/u.test(line) ? broadcastVoice.id : englishVoice.id) : 'alloy')
      : voice.trim();
    if ((!defaultRequested || usesBroadcastModel) && !catalog.voices.some(item => item.id === requestedVoice)) {
      throw new Error('本机 VoiceStudio 未找到指定音色。');
    }
    const response = await endpoint('/v1/audio/speech', { signal, payload: {
      model: usesBroadcastModel ? 'mlx-audio' : 'tts-1', voice: requestedVoice, input: line, response_format: 'wav', speed,
      ...(usesBroadcastModel && requestedVoice === broadcastVoice.id && { instructions: broadcastInstructions }),
    } });
    if (!response.body || Number(response.headers.get('content-length')) > maxVoiceStudioWav) {
      await response.body?.cancel().catch(() => {});
      throw invalidVoiceStudioAudio();
    }
    const filename = `voicestudio-${randomUUID()}.wav`;
    const path = join(root, filename);
    const temporary = `${path}.part`;
    let bytes = 0;
    const limit = new Transform({ transform(chunk, _, done) {
      bytes += chunk.length;
      done(bytes > maxVoiceStudioWav ? invalidVoiceStudioAudio() : null, chunk);
    } });
    try {
      await pipeline(Readable.fromWeb(response.body), limit, createWriteStream(temporary, { flags: 'wx', mode: 0o600 }), { signal });
      const seconds = await readVoiceStudioWav(temporary);
      signal?.throwIfAborted();
      await rename(temporary, path);
      return { engine: 'VoiceStudio', path, filename, seconds, voice: requestedVoice };
    } finally {
      await rm(temporary, { force: true });
    }
  }

  return { listVoiceStudioVoices, synthesizeVoiceStudio };
}

export const { listVoiceStudioVoices, synthesizeVoiceStudio } = createVoiceStudioClient();

async function availableSystemVoices(signal) {
  if (process.platform !== 'darwin') return [];
  try {
    const { stdout } = await runFile('/usr/bin/say', ['-v', '?'], { signal, timeout: 4000, maxBuffer: 256 * 1024 });
    return localVoices.filter(voice => new RegExp(`^${voice.id}\\s`, 'mu').test(stdout));
  } catch {
    signal?.throwIfAborted();
    return [];
  }
}

async function synthesizeSystemVoice({ directory, text, voice, speed, signal }) {
  const voices = await availableSystemVoices(signal);
  const preferred = voice || (/\p{Script=Han}/u.test(text) ? 'Tingting' : 'Samantha');
  const chosen = voices.find(item => item.id.toLowerCase() === preferred.toLowerCase());
  if (!chosen) throw failure('system_voice_missing', '当前系统没有可用的对应本机音色。', 503);
  const filename = 'system-voice.wav';
  const path = join(directory, filename);
  const script = join(directory, 'narration.txt');
  // say accepts its own inline control language. Treat narration as literal text.
  await writeFile(script, text.replaceAll('[[', '［［').replaceAll(']]', '］］'), { flag: 'wx', mode: 0o600 });
  try {
    await runFile('/usr/bin/say', ['-v', chosen.id, '-r', String(Math.round(175 * speed)), '--file-format=WAVE',
      '--data-format=LEI16@24000', '-o', path, '-f', script], { signal, timeout: 40_000, maxBuffer: 64 * 1024 });
  } catch {
    signal?.throwIfAborted();
    throw failure('system_voice_failed', '本机系统语音生成失败。可以缩短文案再试。', 502);
  }
  return { engine: systemVoiceEngine, path, filename, seconds: await readVoiceStudioWav(path), voice: chosen.id };
}

function narrationInput(input) {
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  const engine = input.engine ?? 'auto';
  const voice = typeof input.voice === 'string' ? input.voice.trim() : undefined;
  const speed = input.speed ?? 1;
  if (!text || text.length > 650 || !narrationEngines.includes(engine)
    || (input.voice !== undefined && (!voice || voice.length > 128 || /[\u0000-\u001f\u007f]/u.test(voice)))
    || !Number.isFinite(speed) || speed < .75 || speed > 1.3) {
    throw failure('invalid_narration', '请提供 1–650 字的旁白，选择可用的音色，并将语速设为 0.75–1.30 倍。');
  }
  return { text, engine, voice, speed };
}

export function createNarrationTools(store, gateway, studio = { listVoiceStudioVoices, synthesizeVoiceStudio },
  local = { listLocalNarrationVoices, synthesizeLocalNarration }) {
  const active = new Set();

  async function voices({ engine = 'auto', signal } = {}) {
    if (!narrationEngines.includes(engine)) throw failure('invalid_narration_engine', '请选择可用的配音引擎。');
    if (engine === 'voicestudio') return studio.listVoiceStudioVoices({ signal });
    if (engine !== 'macos') {
      try { return await local.listLocalNarrationVoices({ signal }); }
      catch (error) {
        if (engine === 'local' || error.reason !== 'local_narration_unavailable') throw error;
      }
    }
    return { engine: systemVoiceEngine, voices: await availableSystemVoices(signal) };
  }

  async function generate(editId, input, { signal } = {}) {
    const operationId = safeId(input.operationId);
    const expectedRevision = input.expectedRevision;
    const normalized = narrationInput(input);
    const requestKey = createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
    const transaction = { operationId, expectedRevision, requestKey };
    const before = await store.state(editId);
    if (Object.hasOwn(before.receipts, operationId)) {
      return store.transaction(editId, transaction, () => { throw failure('narration_receipt_missing', '找不到此前生成的配音回执。', 409); });
    }
    if (!Number.isSafeInteger(expectedRevision) || before.revision !== expectedRevision) {
      throw failure('revision_conflict', '时间线已经更新。请刷新当前工程版本后再生成旁白。', 409);
    }
    const key = `${editId}:${operationId}`;
    if (active.has(key)) throw failure('narration_in_progress', '当前旁白正在生成。', 409);
    active.add(key);
    let directory;
    try {
      signal?.throwIfAborted();
      const staging = join(store.editDir(editId), 'incoming');
      await mkdir(staging, { recursive: true });
      directory = await mkdtemp(join(staging, 'narration-'));
      const args = { directory, ...normalized, signal };
      const systemVoice = localVoices.some(item => item.id.toLowerCase() === normalized.voice?.toLowerCase());
      let sample;
      if (normalized.engine === 'macos' || normalized.engine === 'auto' && systemVoice) sample = await synthesizeSystemVoice(args);
      else if (normalized.engine === 'voicestudio') sample = await studio.synthesizeVoiceStudio(args);
      else {
        try { sample = await local.synthesizeLocalNarration(args); }
        catch (error) {
          const canSwitch = normalized.engine === 'auto' && !normalized.voice && error.reason === 'local_narration_unavailable';
          if (!canSwitch) throw error;
          sample = await synthesizeSystemVoice(args);
        }
      }
      signal?.throwIfAborted();
      const sha256 = await hashFileStream(sample.path);
      const file = `assets/voice/${sha256}.wav`;
      const label = `旁白 · ${sample.voice} · ${sha256.slice(0, 6)}.wav`;
      const owned = await gateway.open(editId);
      return await store.transaction(editId, transaction, async dir => {
        signal?.throwIfAborted();
        const { document } = parseHTML(await readFile(join(dir, 'index.html'), 'utf8'));
        if (!document.querySelector('[data-composition-id]')) throw failure('master_missing', '找不到当前工程的主时间线。', 409);
        const destination = sourcePath(dir, file);
        const window = await owned.history.beginWindow({ kind: 'agent', name: '萌样助手' }, '生成旁白到媒体池');
        try {
          await mkdir(dirname(destination), { recursive: true });
          try {
            if (await hashFileStream(destination) !== sha256) throw failure('narration_asset_changed', '工程里已有的旁白文件校验失败。', 409);
          } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            await rename(sample.path, destination);
          }
          if (![...document.querySelectorAll('meta[name="beeftv-asset-name"]')].some(item => item.getAttribute('content') === file)) {
            const meta = document.createElement('meta');
            meta.setAttribute('name', 'beeftv-asset-name');
            meta.setAttribute('content', file);
            meta.setAttribute('data-label', label);
            document.head.appendChild(meta);
            await atomicProjectSource(store, editId, 'index.html', document.toString());
          }
          return { file, label, duration: sample.seconds, engine: sample.engine, voice: sample.voice };
        } finally { await window.close(); }
      });
    } finally {
      active.delete(key);
      if (directory) await rm(directory, { recursive: true, force: true });
    }
  }

  return { voices, generate, busy: () => active.size };
}

