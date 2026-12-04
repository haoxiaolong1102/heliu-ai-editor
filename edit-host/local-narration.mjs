import { execFile, spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, lstat, readFile, realpath, rename, rm, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { failure } from './project-store.mjs';

const engine = '萌样本机语音';
const voices = [
  { id: 'Uncle_Fu', name: '普通话广播男声 · Uncle_Fu' },
  { id: 'Ryan', name: '英语男声 · Ryan' },
];
const modelDirectory = 'models--mlx-community--Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit';
const workerScript = fileURLToPath(new URL('./local-narration-worker.py', import.meta.url));
const idleMs = 60_000;
const runFile = promisify(execFile);
let running;
let invokeTail = Promise.resolve();
let queued = 0;

const unavailable = () => failure('local_narration_unavailable', '本机普通话男声尚未安装。', 503);
const synthesisFailed = () => failure('local_narration_failed', '本机普通话男声未能生成有效音频。可将文案分短一些再试。', 502);

async function runtimePaths() {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw unavailable();
  const home = homedir();
  try {
    const configPath = join(home, '.config/mengyang/local-narration.json');
    const machineConfig = await lstat(configPath).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    let settings = {};
    if (machineConfig) {
      if (!machineConfig.isFile() || machineConfig.uid !== process.getuid() || (machineConfig.mode & 0o022)) throw unavailable();
      settings = JSON.parse(await readFile(configPath, 'utf8'));
    }
    const python = process.env.BEEFTV_LOCAL_NARRATION_PYTHON
      || settings.python || join(home, '.local/share/mengyang-voice/bin/python');
    let model = process.env.BEEFTV_LOCAL_NARRATION_MODEL || settings.model;
    if (!model) {
      const cache = process.env.HF_HUB_CACHE || join(home, '.cache/huggingface/hub');
      const root = join(cache, modelDirectory);
      const revision = (await readFile(join(root, 'refs/main'), 'utf8')).trim();
      if (!/^[a-f0-9]{40}$/.test(revision)) throw unavailable();
      model = join(root, 'snapshots', revision);
    }
    if (!isAbsolute(python) || !isAbsolute(model)) throw unavailable();
    await access(python, constants.X_OK);
    await access(workerScript, constants.R_OK);
    const config = JSON.parse(await readFile(join(model, 'config.json'), 'utf8'));
    if (config.tts_model_type !== 'custom_voice'
      || !voices.every(voice => Number.isInteger(config.talker_config?.spk_id?.[voice.id.toLowerCase()]))) throw unavailable();
    return { python, model, home };
  } catch {
    throw unavailable();
  }
}

function retireWorker(worker) {
  clearTimeout(worker.idleTimer);
  if (running === worker) running = undefined;
  worker.child.stdin.destroy();
  if (worker.child.exitCode === null && worker.child.signalCode === null) worker.child.kill('SIGKILL');
}

function narrationWorker({ python, model, home }) {
  if (running) return running;
  const child = spawn(python, ['-u', workerScript, model], {
    env: {
      HOME: home, PATH: '/usr/bin:/bin', HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1',
      HF_HUB_DISABLE_TELEMETRY: '1', PYTHONNOUSERSITE: '1', PYTHONDONTWRITEBYTECODE: '1',
    },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const worker = { child, reply: undefined, idleTimer: undefined };
  const reader = createInterface({ input: child.stdout });
  reader.on('line', line => {
    let reply;
    try { reply = JSON.parse(line); }
    catch { return; }
    if (reply?.id) worker.reply?.(reply);
  });
  function disconnect() {
    worker.reply?.(null);
    retireWorker(worker);
  }
  child.once('error', disconnect);
  child.once('exit', disconnect);
  child.stdin.on('error', disconnect);
  child.unref();
  child.stdin.unref?.();
  child.stdout.unref?.();
  running = worker;
  return worker;
}

function synthesize(paths, request, signal) {
  const worker = narrationWorker(paths);
  clearTimeout(worker.idleTimer);
  worker.child.stdout.ref?.();
  return new Promise((resolve, reject) => {
    function finish(reply) {
      worker.reply = undefined;
      signal.removeEventListener('abort', abort);
      if (signal.aborted) return reject(signal.reason);
      if (reply?.id !== request.id || reply.ok !== true) return reject(synthesisFailed());
      resolve(reply);
    }
    function abort() {
      finish(null);
      retireWorker(worker);
    }
    worker.reply = finish;
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    else worker.child.stdin.write(JSON.stringify(request) + '\n');
  }).finally(() => {
    worker.child.stdout.unref?.();
    if (running === worker) {
      worker.idleTimer = setTimeout(() => retireWorker(worker), idleMs);
      worker.idleTimer.unref();
    }
  });
}

function queueVoice(paths, request, signal) {
  if (queued >= 8) throw failure('local_narration_busy', '本机配音正在处理其他任务。', 429);
  queued++;
  const current = invokeTail.then(() => {
    signal.throwIfAborted();
    return synthesize(paths, request, signal);
  });
  invokeTail = current.catch(() => {}).finally(() => { queued--; });
  return current;
}

export async function listLocalNarrationVoices({ signal } = {}) {
  signal?.throwIfAborted();
  await runtimePaths();
  signal?.throwIfAborted();
  return { engine, voices: voices.map(voice => ({ ...voice })) };
}

export async function synthesizeLocalNarration({ directory, text, voice, speed = 1, signal } = {}) {
  const line = typeof text === 'string' ? text.trim() : '';
  if (!line || line.length > 650 || !Number.isFinite(speed) || speed < .75 || speed > 1.3) {
    throw failure('invalid_narration', '每段配音需要 1–650 字，语速应介于 0.75 和 1.30 倍。', 400);
  }
  const requested = voice ?? (/\p{Script=Han}/u.test(line) ? 'Uncle_Fu' : 'Ryan');
  const choice = typeof requested === 'string' && voices.find(item => item.id.toLowerCase() === requested.toLowerCase());
  if (!choice) {
    throw failure('local_narration_voice_missing', '请选择已安装的本机音色。', 400);
  }
  if (typeof directory !== 'string' || !isAbsolute(directory) || !(await lstat(directory)).isDirectory()) {
    throw failure('invalid_narration_directory', '找不到可写入的萌样配音暂存目录。', 500);
  }
  const timeout = AbortSignal.timeout(145_000);
  const stop = signal ? AbortSignal.any([timeout, signal]) : timeout;
  stop.throwIfAborted();
  const paths = await runtimePaths();
  const root = await realpath(directory);
  const id = randomUUID();
  const filename = `local-narration-${id}.wav`;
  const path = join(root, filename);
  const temporary = path + '.part';
  const adjusted = path + '.tempo';
  try {
    let { seconds } = await queueVoice(paths, { id, text: line, voice: choice.id, output: temporary }, stop);
    let ready = temporary;
    if (speed !== 1) {
      await runFile(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', [
        '-v', 'error', '-nostdin', '-n', '-i', temporary, '-af', `atempo=${speed}`, '-c:a', 'pcm_s16le', '-f', 'wav', adjusted,
      ], { signal: stop, timeout: 15_000, maxBuffer: 16_384 });
      const { stdout } = await runFile(process.env.PRODUCER_FFPROBE_PATH || 'ffprobe', [
        '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', adjusted,
      ], { signal: stop, timeout: 10_000, maxBuffer: 16_384 });
      seconds = Number(stdout.trim());
      ready = adjusted;
    }
    if (!Number.isFinite(seconds) || seconds < .1 || seconds > 150 || (await stat(ready)).size <= 44) throw synthesisFailed();
    stop.throwIfAborted();
    await rename(ready, path);
    return { engine, path, filename, seconds, voice: choice.id };
  } catch (error) {
    signal?.throwIfAborted();
    if (timeout.aborted) throw failure('local_narration_timeout', '本机配音超时。可将文案分短一些再试。', 504);
    if (error.reason) throw error;
    throw synthesisFailed();
  } finally {
    await Promise.all([rm(temporary, { force: true }), rm(adjusted, { force: true })]);
  }
}
