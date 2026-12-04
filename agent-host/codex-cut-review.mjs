import { execFile } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const unavailable = () => Object.assign(new Error('本机 Codex 未返回有效的精剪候选名单'), { reason: 'codex_cut_review_unavailable' });

// The CLI inherits its own existing ChatGPT login. Mengyang does not open or copy its credentials.
async function trustedCLI(signal) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw unavailable();
  const installed = join(homedir(), '.local/share/codex-official-cli/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex');
  const cli = await realpath(installed);
  await exec('/usr/bin/codesign', ['--verify', '--strict', '-R', '=anchor apple generic and identifier "codex" and certificate leaf[subject.OU] = "2DC432GLL2"', cli], { signal, timeout: 5000 });
  return cli;
}

const toolEventTypes = new Set(['command_execution', 'mcp_tool_call', 'dynamic_tool_call', 'web_search', 'file_change']);

export async function requestCodexCutReview({ prompt, candidateIds, signal, onDispatch }) {
  signal?.throwIfAborted();
  if (!Array.isArray(candidateIds) || !candidateIds.length || candidateIds.length > 30
    || candidateIds.some(id => !/^cut_[1-9]\d?$/u.test(id)) || typeof prompt !== 'string' || Buffer.byteLength(prompt) > 80_000) throw unavailable();
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'mengyang-codex-cut-'));
  try {
    const cli = await trustedCLI(signal);
    const schemaFile = join(directory, 'schema.json');
    const resultFile = join(directory, 'review.json');
    await writeFile(schemaFile, JSON.stringify({ type: 'object', additionalProperties: false, required: ['remove'], properties: {
      remove: { type: 'array', items: { type: 'string', enum: candidateIds } },
    } }), { mode: 0o600 });
    const env = { HOME: homedir(), PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8' };
    for (const key of ['HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'all_proxy', 'no_proxy']) {
      if (process.env[key]) env[key] = process.env[key];
    }
    signal?.throwIfAborted();
    onDispatch?.();
    const attempt = exec(cli, ['exec', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '--ephemeral',
      '--sandbox', 'read-only', '-c', 'features.shell_tool=false', '-c', 'web_search="disabled"', '-C', directory,
      '--color', 'never', '--json', '--output-schema', schemaFile, '-o', resultFile, '-'],
    { cwd: directory, env, signal, timeout: 55_000, maxBuffer: 256 * 1024 });
    attempt.child.stdin.on('error', () => {});
    attempt.child.stdin.end(prompt);
    const { stdout } = await attempt;
    const events = stdout.trim().split('\n').map(line => JSON.parse(line));
    if (!events.some(event => event.type === 'turn.completed') || events.some(event => toolEventTypes.has(event.item?.type))) throw unavailable();
    const value = JSON.parse(await readFile(resultFile, 'utf8'));
    if (!value || Object.keys(value).length !== 1 || !Array.isArray(value.remove)
      || new Set(value.remove).size !== value.remove.length || value.remove.some(id => !candidateIds.includes(id))) throw unavailable();
    return JSON.stringify(value);
  } catch (error) {
    signal?.throwIfAborted();
    if (error?.reason?.includes('budget')) throw error;
    throw unavailable();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
