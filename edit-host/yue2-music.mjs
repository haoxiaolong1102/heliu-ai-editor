import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { parseHTML } from 'linkedom';
import { atomicJson, atomicProjectSource, failure, hashFileStream } from './project-store.mjs';

const model = 'm-a-p/YuE2-3B';
const idPattern = /^ym_[a-f0-9]{32}$/;
const runFile = promisify(execFile);
const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const maxBytes = 48 * 1024 * 1024;

function inputForJob(input) {
  const style = typeof input?.style === 'string' ? input.style.trim() : '';
  const lyrics = typeof input?.lyrics === 'string' ? input.lyrics.trim() : '';
  const seconds = input?.seconds ?? 15;
  if (!style || style.length > 600 || (input.lyrics !== undefined && typeof input.lyrics !== 'string') || lyrics.length > 2400
    || !Number.isInteger(seconds) || seconds < 5 || seconds > 45 || /\x00/u.test(style + lyrics)) {
    throw failure('yue2_input_invalid', '请填写音乐风格（最多 600 字）、选填歌词（最多 2400 字），时长设为 5–45 秒。');
  }
  return { style, lyrics, seconds };
}

async function readRuntime(config) {
  try {
    const owned = async (file, maxSize = Infinity) => {
      const stat = await fs.lstat(file);
      return stat.isFile() && stat.size <= maxSize && !(stat.mode & 0o022)
        && (!process.getuid || stat.uid === process.getuid());
    };
    if (!await owned(config, 4096)) return { reason: 'runtime_untrusted' };
    const { runner, model: selected } = await readJson(config);
    if (selected !== model || typeof runner !== 'string' || !path.isAbsolute(runner) || !await owned(runner)) return { reason: 'runtime_untrusted' };
    await fs.access(runner, constants.X_OK);
    return { runner };
  } catch (error) { return { reason: error.code === 'ENOENT' ? 'runtime_missing' : 'runtime_untrusted' }; }
}

function runWorker(runner, request, output, signal, onPhase) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const env = Object.fromEntries(['HOME', 'USER', 'LOGNAME', 'LANG', 'TMPDIR'].flatMap(key => process.env[key] ? [[key, process.env[key]]] : []));
    const group = process.platform !== 'win32';
    const child = spawn(runner, ['--request', request, '--output', output], {
      cwd: path.dirname(request), detached: group, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
      env: { ...env, PATH: '/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin', HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', MLX_ENABLE_TF32: '0' },
    });
    let line = '';
    let taskError;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (signal.aborted) return;
      const parts = (line + chunk).split('\n');
      line = parts.pop().slice(-80);
      for (const part of parts) {
        const phase = /^yue2:(loading_model|composing|rendering_music)\r?$/u.exec(part)?.[1];
        if (phase) onPhase(phase);
        const fault = /^yue2-error:(memory|weights|score)\r?$/u.exec(part)?.[1];
        if (fault) taskError = fault;
      }
    });
    const terminate = name => {
      if (!child.pid) return;
      try { if (group) process.kill(-child.pid, name); else child.kill(name); } catch { /* The runner already stopped. */ }
    };
    let escalation;
    const stop = () => {
      terminate('SIGTERM');
      escalation = setTimeout(() => terminate('SIGKILL'), 2500);
      escalation.unref();
    };
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) stop();
    child.once('error', () => reject(failure('yue2_runner_start_failed', '无法启动本机 YuE2 运行端。')));
    child.once('close', code => {
      signal.removeEventListener('abort', stop);
      if (signal.aborted && group) terminate('SIGKILL');
      clearTimeout(escalation);
      if (code === 0 && !signal.aborted) resolve();
      else if (taskError === 'memory') reject(failure('yue2_memory', '本机可用内存不足，YuE2 已停止生成。'));
      else if (taskError === 'weights') reject(failure('yue2_weights', '找不到 YuE2 模型文件，请确认本地模型盘已经挂载。'));
      else if (taskError === 'score') reject(failure('yue2_score', 'YuE2 未生成可用的器乐谱。可把音乐要求写得简短些再试。'));
      else reject(failure('yue2_runner_failed', `本机 YuE2 生成失败${Number.isInteger(code) ? `（退出码 ${code}）` : ''}。请检查本地模型和可用内存。`));
    });
  });
}

async function inspectAudio(file, maxSeconds, signal) {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size < 44 || stat.size > maxBytes) throw new Error();
    const ffprobe = process.env.PRODUCER_FFPROBE_PATH || 'ffprobe';
    const { stdout } = await runFile(ffprobe, ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'wav', '-i', file,
      '-show_entries', 'stream=codec_name,codec_type,channels,sample_rate:format=duration', '-of', 'json'],
    { timeout: 12_000, maxBuffer: 64 * 1024, signal, windowsHide: true });
    const { streams, format } = JSON.parse(stdout);
    const track = streams?.[0];
    const duration = Number(format?.duration);
    const sampleRate = Number(track?.sample_rate);
    if (streams?.length !== 1 || track.codec_type !== 'audio' || !track.codec_name?.startsWith('pcm_') || ![1, 2].includes(track.channels)
      || !Number.isInteger(sampleRate) || sampleRate < 22050 || sampleRate > 96000
      || !Number.isFinite(duration) || duration < .5 || duration > maxSeconds + 1) throw new Error();
    return { duration, sha256: await hashFileStream(file) };
  } catch { throw failure('yue2_output_invalid', 'YuE2 没有返回可播放的 WAV，或音频超出了本次要求的时长。'); }
}

async function registerAudio(store, editId, id, source, { duration, sha256 }) {
  const file = `assets/library/${sha256}.wav`;
  const label = `YuE2 配乐 · ${id.slice(-6)}.wav`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const { revision: expectedRevision } = await store.state(editId);
    try {
      return await store.transaction(editId, { operationId: id, expectedRevision, requestKey: sha256 }, async dir => {
        const { document } = parseHTML(await fs.readFile(path.join(dir, 'index.html'), 'utf8'));
        const destination = path.join(dir, file);
        await fs.mkdir(path.dirname(destination), { recursive: true });
        try { await fs.link(source, destination); }
        catch (error) {
          if (error.code !== 'EEXIST' || (await hashFileStream(destination)) !== sha256) throw error;
        }
        if (![...document.querySelectorAll('meta[name="beeftv-asset-name"]')].some(meta => meta.getAttribute('content') === file)) {
          const meta = document.createElement('meta');
          meta.setAttribute('name', 'beeftv-asset-name');
          meta.setAttribute('content', file);
          meta.setAttribute('data-label', label);
          document.head.appendChild(meta);
          await atomicProjectSource(store, editId, 'index.html', document.toString());
        }
        return { file, duration, label };
      });
    } catch (error) { if (error.reason !== 'revision_conflict' || attempt === 3) throw error; }
  }
}

export function createYue2Music(store) {
  const config = path.join(path.dirname(store.root), 'yue2-runtime.json');
  const root = editId => path.join(store.editDir(editId), 'yue2');
  const recordFile = (editId, id) => path.join(root(editId), `${id}.json`);
  const latestFile = editId => path.join(root(editId), 'latest.json');
  let active;
  let closing = false;

  async function update(editId, job, patch) {
    Object.assign(job, patch, { updatedAt: new Date().toISOString() });
    await atomicJson(recordFile(editId, job.id), job);
  }

  async function find(editId, id) {
    if (typeof id !== 'string' || !idPattern.test(id)) throw failure('yue2_job_not_found', '当前工程没有这个配乐任务。', 404);
    if (active?.editId === editId && active.job.id === id) return { ...active.job };
    const saved = await readJson(recordFile(editId, id)).catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (!saved) throw failure('yue2_job_not_found', '当前工程没有这个配乐任务。', 404);
    if (saved.status !== 'running') return saved;
    const receipt = (await store.state(editId)).receipts[id];
    await update(editId, saved, receipt?.result?.file
      ? { status: 'complete', phase: 'complete', ...receipt.result }
      : { status: 'failed', phase: 'interrupted', reason: 'yue2_interrupted', message: '上次配乐生成在应用退出时中断，可以重新生成。' });
    return saved;
  }

  async function start(editId, input) {
    const request = inputForJob(input);
    const runtime = await readRuntime(config);
    if (!runtime.runner) throw failure(runtime.reason, '当前设备尚未配置可用的本机 YuE2 运行端。', 503);
    if (active || closing) throw failure('yue2_busy', '本机正在处理另一项配乐任务。', 409);
    const id = `ym_${crypto.randomUUID().replaceAll('-', '')}`;
    const job = { id, status: 'running', phase: 'starting', seconds: request.seconds, startedAt: new Date().toISOString() };
    const controller = new AbortController();
    const handle = { editId, job, controller };
    active = handle;
    const work = path.join(root(editId), 'work', id);
    const output = path.join(work, 'output');
    const requestFile = path.join(work, 'request.json');
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20 * 60_000)]);
    const prepared = (async () => {
      await fs.mkdir(output, { recursive: true, mode: 0o700 });
      await atomicJson(requestFile, request);
      await update(editId, job, {});
      await atomicJson(latestFile(editId), { id });
    })();
    handle.done = prepared.then(async () => {
      try {
        signal.throwIfAborted();
        await update(editId, job, { phase: 'generating' });
        await runWorker(runtime.runner, requestFile, output, signal, phase => { job.phase = phase; });
        await update(editId, job, { phase: 'validating' });
        const source = path.join(output, 'audio.wav');
        const info = await inspectAudio(source, request.seconds, signal);
        signal.throwIfAborted();
        await update(editId, job, { phase: 'saving' });
        const saved = await registerAudio(store, editId, id, source, info);
        await update(editId, job, { status: 'complete', phase: 'complete', ...saved.result, revision: saved.revision });
      } catch (error) {
        if (controller.signal.aborted) await update(editId, job, { status: 'cancelled', phase: 'cancelled' });
        else if (signal.aborted) await update(editId, job, { status: 'failed', phase: 'failed', reason: 'yue2_timeout', message: '本次本机生成时间过长，请用较短时长重试。' });
        else await update(editId, job, { status: 'failed', phase: 'failed', reason: error.reason || 'yue2_failed',
          message: error.reason ? error.message : '本机配乐生成或保存失败。' });
      }
    }).finally(async () => {
      try { await fs.rm(work, { recursive: true, force: true }); }
      finally { if (active === handle) active = undefined; }
    }).catch(() => {});
    await prepared;
    return { job: { ...job } };
  }

  async function status(editId) {
    const runtime = await readRuntime(config);
    const latest = await readJson(latestFile(editId)).catch(error => { if (error.code !== 'ENOENT') throw error; });
    return { ready: !!runtime.runner, model, ...(runtime.reason && { reason: runtime.reason }), busy: !!active,
      ...(latest && { job: await find(editId, latest.id) }) };
  }

  async function cancel(editId, id) {
    const job = await find(editId, id);
    if (active?.editId !== editId || active.job.id !== id || job.status !== 'running' || active.job.phase === 'saving') return { job };
    active.job.phase = 'cancelling';
    active.controller.abort();
    return { job: { ...active.job } };
  }

  async function close() {
    closing = true;
    if (active?.job.phase !== 'saving') active?.controller.abort();
    await active?.done;
  }

  return { start, status, cancel, close, find, busy: () => active ? 1 : 0 };
}
