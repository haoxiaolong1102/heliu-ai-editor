import { execFile, spawn } from 'node:child_process';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { visualInput } from './visual-input.mjs';

const execFileAsync = promisify(execFile);
const googleSignature = 'anchor apple generic and certificate leaf[subject.OU] = "EQHXZ8M8AV"';
const cliCandidates = [join(homedir(), '.local', 'bin', 'agy'), '/Applications/Gemini.app/Contents/Helpers/agy'];
const maxImageBytes = 4 << 20;
const maxReplyBytes = 512 << 10;
const hydrogenLow = Object.freeze({ model: 'gemini-4-hydrogen', effort: 'low' });
const instructions = 'You are the Mengyang editor’s model provider. Respond directly in the format requested by the user. The host executes its own validated editor operations. Never execute any command, browse, inspect files, use tools, or alter the workspace yourself.';

function failure(reason, message) {
  return Object.assign(new Error(message), { reason });
}

async function trustedCLI(signal) {
  if (process.platform !== 'darwin') throw failure('gemini_cli_unavailable', '此设备还没有受支持的 Google Antigravity CLI');
  for (const candidate of cliCandidates) {
    signal.throwIfAborted();
    try {
      const executable = await realpath(candidate);
      await execFileAsync('/usr/bin/codesign', ['--verify', '--strict', '-R', `=${googleSignature}`, executable], {
        signal, timeout: 5_000, maxBuffer: 8192,
      });
      return executable;
    } catch {
      signal.throwIfAborted();
    }
  }
  throw failure('gemini_cli_unavailable', '未找到通过 Google 签名验证的 Antigravity CLI');
}

function safeEnvironment() {
  const env = { HOME: homedir(), PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8' };
  // The official CLI keeps its Google sign-in. Application secrets and model API keys are not inherited.
  for (const key of ['USER', 'LOGNAME', 'TMPDIR', 'HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'all_proxy', 'no_proxy']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return env;
}

function scopedVersion(info) {
  const version = /^1\.(\d+)\.(\d+)$/.exec(info?.version ?? '');
  return info?.name === 'Antigravity ACP Server' && version && (Number(version[1]) > 2 || Number(version[1]) === 2 && Number(version[2]) >= 1);
}

function sessionConfig(options, category) {
  return (Array.isArray(options) ? options : []).find(option => option.category === category || option.id === category);
}

function selectOptions(config) {
  return (config?.options ?? []).flatMap(option => Array.isArray(option.options) ? option.options : [option]);
}

export function editorialGeminiModel(role) {
  if (role === 'fine_cut') return hydrogenLow;
  if (role === 'direct') return { model: 'gemini-4-carbon' };
  return null;
}

function isGemini(model) {
  return typeof model === 'string' && /^gemini(?:[\s_-]|$)/i.test(model);
}

function textAndImages(prompt, images) {
  if (typeof prompt !== 'string' || !prompt.trim() || Buffer.byteLength(prompt) > (2 << 20)) {
    throw failure('gemini_prompt_invalid', 'Gemini 请求内容为空或太长');
  }
  try {
    const approved = visualInput(images, { maxImages: 8, maxImageBytes }).images;
    return [{ type: 'text', text: prompt }, ...approved];
  } catch {
    throw failure('image_input_invalid', 'Gemini 参考图类型或大小不受支持');
  }
}

function rpcError(error) {
  if (error?.code === -32000) return failure('gemini_auth_required', '请先在 Antigravity CLI 完成 Google 登录');
  const message = typeof error?.message === 'string' ? error.message : '';
  if (/quota|resource.exhausted|rate.limit/i.test(message)) return failure('gemini_quota_exceeded', 'Gemini 账户的可用额度已用完');
  return failure('gemini_upstream_failed', 'Gemini 请求未完成，请检查网络或 Antigravity 登录状态后重试');
}

/** An ACP connection on an isolated subprocess. Only text updates from this exact session are accepted. */
async function useSession({ executable, prompt, images = [], signal, onProgress, onModelSelected, editorialRole, interactiveEdit = false, shotcraftFast = false,
  timeoutMs = interactiveEdit && !editorialRole ? 55_000 : 120_000 }) {
  const content = prompt === undefined ? null : textAndImages(prompt, images);
  const cwd = await mkdtemp(join(await realpath(tmpdir()), 'mengyang-gemini-acp-'));
  let child;
  let reader;
  let childClosed;
  let cancelled;
  let idleTimer;
  let sessionId;
  let pending;
  try {
    signal?.throwIfAborted();
    child = spawn(executable, ['acp', '--sandbox', '--disable-telemetry', '--include-default-customizations=false', '--log-file', join(cwd, 'agy.log')], {
      cwd, env: safeEnvironment(), shell: false, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
    });
    childClosed = new Promise(resolve => child.once('close', resolve));
    let unusable;
    let lastID = 0;
    let replyBytes = 0;
    const chunks = [];
    const rejectConnection = error => {
      unusable ??= error;
      pending?.reject(unusable);
    };
    const send = body => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...body }) + '\n');
    const blockTool = () => rejectConnection(failure('gemini_tool_blocked', 'Gemini 尝试在剪辑工具之外执行操作，这轮已停止'));
    cancelled = () => rejectConnection(signal?.aborted
      ? new DOMException('Gemini 请求已取消', 'AbortError')
      : Object.assign(failure('gemini_timeout', 'Gemini 回复超时，请稍后重试'), { timeoutPhase: pending?.method }));
    const noteProgress = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(cancelled, timeoutMs);
    };
    child.once('error', () => rejectConnection(failure('gemini_cli_unavailable', '无法启动 Google Antigravity CLI')));
    child.stdin.on('error', () => rejectConnection(failure('gemini_upstream_failed', 'Gemini 连接已关闭')));
    child.once('close', () => rejectConnection(failure('gemini_upstream_failed', 'Gemini 连接已关闭')));
    signal?.addEventListener('abort', cancelled, { once: true });
    noteProgress();

    reader = createInterface({ input: child.stdout, crlfDelay: Infinity });
    reader.on('line', line => {
      if (Buffer.byteLength(line) > maxReplyBytes) {
        rejectConnection(failure('gemini_upstream_failed', 'Gemini 返回结果太长'));
        return;
      }
      let message;
      try { message = JSON.parse(line); } catch { return; }
      if (message?.jsonrpc !== '2.0' || unusable) return;
      if (typeof message.method === 'string') {
        if (Object.hasOwn(message, 'id')) {
          if (message.method === 'session/request_permission') send({ id: message.id, result: { outcome: { outcome: 'cancelled' } } });
          else send({ id: message.id, error: { code: -32601, message: 'Client operation unavailable' } });
          blockTool();
          return;
        }
        if (message.method !== 'session/update' || !sessionId || message.params?.sessionId !== sessionId) return;
        const update = message.params.update;
        if (['tool_call', 'tool_call_update'].includes(update?.sessionUpdate)) {
          blockTool();
          return;
        }
        if (pending?.method !== 'session/prompt' || !['agent_message_chunk', 'agent_thought_chunk'].includes(update?.sessionUpdate)
          || update.content?.type !== 'text' || typeof update.content.text !== 'string' || !update.content.text.length) return;
        noteProgress();
        onProgress?.();
        if (update.sessionUpdate === 'agent_thought_chunk') return;
        replyBytes += Buffer.byteLength(update.content.text);
        if (replyBytes > maxReplyBytes) rejectConnection(failure('gemini_upstream_failed', 'Gemini 返回结果太长'));
        else chunks.push(update.content.text);
        return;
      }
      if (message.id !== pending?.id) return;
      noteProgress();
      if (message.error) pending.reject(rpcError(message.error));
      else pending.resolve(message.result);
    });

    async function request(method, params) {
      if (unusable) throw unusable;
      if (signal?.aborted) {
        cancelled();
        throw unusable;
      }
      try {
        return await new Promise((resolve, reject) => {
          pending = { id: ++lastID, method, resolve, reject };
          send({ id: lastID, method, params });
        });
      } finally {
        pending = null;
      }
    }

    const initialization = await request('initialize', {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: 'mengyang-studio', title: 'Mengyang Studio', version: '1.0.0' },
    });
    if (initialization?.protocolVersion !== 1 || !scopedVersion(initialization?.agentInfo)) {
      throw failure('gemini_protocol_unsupported', '当前 Antigravity CLI 版本不支持萌样限制工具访问，请更新 CLI 后重试');
    }
    if (images.length && initialization.agentCapabilities?.promptCapabilities?.image !== true) {
      throw failure('image_input_invalid', '当前 Antigravity CLI 不能接收参考图');
    }

    // Antigravity v1.2.1+ supports a nonempty built-in allowlist via _meta.agy.
    // https://antigravity.google/docs/changelog
    const session = await request('session/new', {
      cwd, mcpServers: [],
      _meta: { agy: { enabledTools: ['finish'] }, antigravity: { systemPrompt: { append: instructions } } },
    });
    if (typeof session?.sessionId !== 'string' || !session.sessionId) {
      throw failure('gemini_upstream_failed', '无法打开 Gemini 会话');
    }
    sessionId = session.sessionId;

    const shotcraftStage = shotcraftFast && ['analyze', 'direct', 'rough_cut'].includes(editorialRole);
    const desired = shotcraftStage || (interactiveEdit && !editorialRole) ? hydrogenLow : editorialGeminiModel(editorialRole);
    let options = session.configOptions;
    const config = sessionConfig(options, 'model');
    let model = config?.currentValue ?? session.models?.currentModelId;
    const unavailable = () => failure(editorialRole ? 'gemini_editorial_model_unavailable' : 'gemini_interactive_model_unavailable',
      `当前 Google 连接无法选中 ${desired.model}${desired.effort ? `（${desired.effort}）` : ''}。`);
    if (desired) {
      if (model !== desired.model) {
        if (!config?.id || !selectOptions(config).some(option => option.value === desired.model)) throw unavailable();
        const updated = await request('session/set_config_option', { sessionId, configId: config.id, value: desired.model });
        options = updated?.configOptions;
        model = sessionConfig(options, 'model')?.currentValue;
        if (model !== desired.model) throw unavailable();
      }
      const thinking = sessionConfig(options, 'thought_level');
      if (desired.effort && thinking?.currentValue !== desired.effort) {
        if (!thinking?.id || !selectOptions(thinking).some(option => option.value === desired.effort)) throw unavailable();
        const updated = await request('session/set_config_option', { sessionId, configId: thinking.id, value: desired.effort });
        options = updated?.configOptions;
        if (sessionConfig(options, 'model')?.currentValue !== desired.model
          || sessionConfig(options, 'thought_level')?.currentValue !== desired.effort) throw unavailable();
      }
    } else if (!isGemini(model)) {
      const candidate = selectOptions(config).find(option => isGemini(option.value))?.value;
      if (!candidate || !config?.id) throw failure('gemini_upstream_failed', '此 Google 账户暂未提供可用的 Gemini 模型');
      const updated = await request('session/set_config_option', { sessionId, configId: config.id, value: candidate });
      options = updated?.configOptions;
      model = sessionConfig(options, 'model')?.currentValue;
      if (!isGemini(model)) throw failure('gemini_upstream_failed', '无法选中 Gemini 模型');
    }

    const effort = sessionConfig(options, 'thought_level')?.currentValue;
    const selection = { model, ...(typeof effort === 'string' ? { effort } : {}) };
    if (!content) return selection;
    onModelSelected?.(selection);
    const result = await request('session/prompt', { sessionId, prompt: content });
    const text = chunks.join('').trim();
    if (!text || result?.stopReason !== 'end_turn') throw failure('gemini_upstream_failed', 'Gemini 没有给出完整回复，请重试');
    return { ...selection, text };
  } finally {
    clearTimeout(idleTimer);
    if (cancelled) signal?.removeEventListener('abort', cancelled);
    reader?.close();
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await Promise.race([childClosed, delay(750, undefined, { ref: false })]);
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }
    await childClosed;
    await rm(cwd, { recursive: true, force: true });
  }
}

/** Ask the verified local Gemini model. Images must come from the editor's admitted inputs. */
export async function requestGeminiACP({ prompt, images = [], signal, onProgress, onModelSelected, editorialRole, interactiveEdit, shotcraftFast } = {}) {
  if (typeof prompt !== 'string') throw failure('gemini_prompt_invalid', 'Gemini 请求内容为空');
  const executable = await trustedCLI(signal ?? new AbortController().signal);
  return (await useSession({ executable, prompt, images, signal, onProgress, onModelSelected, editorialRole, interactiveEdit, shotcraftFast })).text;
}

/** Validate sign-in and model selection without sending workspace content or consuming a model turn. */
export async function probeGeminiACP({ signal, editorialRole } = {}) {
  const executable = await trustedCLI(signal ?? new AbortController().signal);
  return useSession({ executable, signal, editorialRole, timeoutMs: 20_000 });
}

export const geminiACPTest = Object.freeze({ useSession });
