import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import { createProjectStore } from '../project-store.mjs';
import { initializeProject } from '../starter.mjs';
import { createStudioGateway } from '../studio-gateway.mjs';

const hasProbe = spawnSync(process.env.PRODUCER_FFPROBE_PATH || 'ffprobe', ['-version']).status === 0;
const route = '/api/beeftv/yue2';
const options = { skip: !hasProbe || process.platform === 'win32', timeout: 20000 };

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang music '));
  const store = createProjectStore(path.join(dir, 'edits'));
  const gateway = createStudioGateway(store);
  t.after(async () => { await gateway.close(); await fs.rm(dir, { recursive: true, force: true }); });
  async function open(projectId) {
    const { editId } = await store.ensure(projectId);
    await initializeProject(store.workDir(editId));
    const owned = await gateway.open(editId);
    const origin = 'http://127.0.0.1:5173';
    const entry = await fetch(`${owned.origin}/__session`, { method: 'POST', headers: { Origin: origin }, redirect: 'manual',
      body: new URLSearchParams({ ticket: owned.ticket(origin).ticket }) });
    assert.equal(entry.status, 303);
    const cookie = entry.headers.get('set-cookie').split(';')[0];
    return { editId, origin: owned.origin, async request(url, { method = 'GET', payload, headers } = {}) {
      return fetch(`${owned.origin}${url}`, { method, headers: { Cookie: cookie, ...headers,
        ...(payload !== undefined && { 'Content-Type': 'application/json' }) },
        ...(payload !== undefined && { body: JSON.stringify(payload) }) });
    } };
  }
  async function configure() {
    const runner = path.join(dir, 'trusted-runner');
    await fs.writeFile(runner, `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const request = JSON.parse(fs.readFileSync(process.argv[3]));
if (request.style === 'cancel case') setTimeout(() => process.exit(0), 5000);
else if (request.style === 'invalid case') fs.writeFileSync(path.join(process.argv[5], 'audio.wav'), 'bad file');
else {
  const samples = 24000;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(3000 * Math.sin(i / 10)), 44 + i * 2);
  fs.writeFileSync(path.join(process.argv[5], 'audio.wav'), wav);
}
`, { mode: 0o700 });
    await fs.writeFile(path.join(dir, 'yue2-runtime.json'), JSON.stringify({ runner, model: 'm-a-p/YuE2-3B' }), { mode: 0o600 });
  }
  return { store, dir, open, configure };
}

async function settled(project) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await (await project.request(`${route}/status`)).json();
    if (!result.busy && result.job?.status !== 'running') return result.job;
    await delay(30);
  }
  assert.fail('Music job did not settle');
}

test('verified WAV becomes a playable project asset without modifying the timeline', options, async t => {
  const { open, store, configure } = await fixture(t);
  const project = await open('music_draft');
  assert.equal((await fetch(`${project.origin}${route}/status`)).status, 403);
  const notReady = await (await project.request(`${route}/status`)).json();
  assert.equal(notReady.ready, false);
  assert.equal(notReady.reason, 'runtime_missing');
  await configure();
  assert.equal((await project.request(`${route}/jobs`, { method: 'POST', payload: { style: 'test', seconds: 99 } })).status, 400);
  assert.equal((await project.request(`${route}/jobs`, { method: 'POST', payload: { style: 'test' }, headers: { Origin: 'https://example.test' } })).status, 403);
  const started = await project.request(`${route}/jobs`, { method: 'POST', payload: { style: '静谧钢琴', seconds: 15 } });
  assert.equal(started.status, 202);
  const { job } = await started.json();
  const completed = await settled(project);
  assert.equal(completed.id, job.id);
  assert.equal(completed.status, 'complete', JSON.stringify(completed));
  assert.equal(completed.duration, 1);
  assert.match(completed.file, /^assets\/library\/[a-f0-9]{64}\.wav$/);
  const { document } = parseHTML(await fs.readFile(path.join(store.workDir(project.editId), 'index.html'), 'utf8'));
  assert.equal(document.querySelector('[data-composition-id]').getAttribute('data-duration'), '1');
  assert.equal(document.querySelectorAll('.clip').length, 0);
  assert.equal(document.querySelector('meta[name="beeftv-asset-name"]').getAttribute('content'), completed.file);
  const audio = await project.request(`/api/projects/${project.editId}/preview/${completed.file}`);
  assert.equal(audio.status, 200);
  assert.equal(Buffer.from(await audio.arrayBuffer()).subarray(0, 4).toString(), 'RIFF');
  assert.equal((await store.state(project.editId)).revision, 1);
});

test('only the owning project can cancel a task and invalid output never becomes media', options, async t => {
  const { open, store, configure } = await fixture(t);
  await configure();
  const [owner, other] = await Promise.all([open('music_owner'), open('music_other')]);
  const started = await owner.request(`${route}/jobs`, { method: 'POST', payload: { style: 'cancel case' } });
  assert.equal(started.status, 202);
  const { job } = await started.json();
  assert.equal((await other.request(`${route}/jobs/${job.id}`)).status, 404);
  assert.equal((await other.request(`${route}/jobs/${job.id}/cancel`, { method: 'POST' })).status, 404);
  assert.equal((await other.request(`${route}/jobs`, { method: 'POST', payload: { style: 'conflicting' } })).status, 409);
  const cancelled = await owner.request(`${route}/jobs/${job.id}/cancel`, { method: 'POST' });
  assert.equal(cancelled.status, 200);
  assert.equal((await settled(owner)).status, 'cancelled');
  assert.equal((await owner.request(`${route}/jobs`, { method: 'POST', payload: { style: 'invalid case' } })).status, 202);
  const failed = await settled(owner);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.reason, 'yue2_output_invalid');
  assert.equal(failed.file, undefined);
  assert.equal((await store.state(owner.editId)).revision, 0);
  assert.equal((await store.state(other.editId)).revision, 0);
});

test('private director start uses the same authenticated project job as the Studio panel', options, async t => {
  const { configure, dir } = await fixture(t);
  await configure();
  const token = 'synthetic-test-host-token';
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    env: { ...process.env, BEEFTV_EDIT_HOST_TOKEN: token, BEEFTV_EDIT_DATA_DIR: path.join(dir, 'edits'), BEEFTV_EDIT_LIFETIME_STDIN: '1' },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const exited = once(child, 'exit');
  t.after(async () => { child.stdin.end(); await exited; });
  const [event] = await once(createInterface({ input: child.stdout }), 'line', { signal: AbortSignal.timeout(10000) });
  const { endpoint } = JSON.parse(event);
  const origin = 'http://127.0.0.1:5173';
  const post = (url, input, authorized = true) => fetch(`${endpoint}${url}`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(authorized && { 'X-Beeftv-Edit-Host': token }) }, body: JSON.stringify(input) });
  const { data: opened } = await (await post('/open', { projectId: 'director_music', parentOrigin: origin })).json();
  const begin = `/edits/${opened.editId}/yue2/start?projectId=director_music`;
  assert.equal((await post(begin, { style: 'cancel case' }, false)).status, 403);
  assert.equal((await post(begin.replace('=director_music', '=other_project'), { style: 'cancel case' })).status, 403);
  const started = await post(begin, { style: 'cancel case' });
  assert.equal(started.status, 200);
  const { data: { job } } = await started.json();
  const statusURL = begin.replace('/start?', '/status?');
  const { data: directed } = await (await post(statusURL, { jobId: job.id })).json();
  assert.equal(directed.job.id, job.id);
  assert.equal(directed.job.status, 'running');
  const session = await fetch(`${opened.studioUrl}/__session`, { method: 'POST', headers: { Origin: origin }, redirect: 'manual',
    body: new URLSearchParams({ ticket: opened.ticket }) });
  const cookie = session.headers.get('set-cookie').split(';')[0];
  const studio = (action, method = 'GET') => fetch(`${opened.studioUrl}${route}${action}`, { method, headers: { Cookie: cookie } });
  const visible = await (await studio('/status')).json();
  assert.equal(visible.job.id, job.id);
  assert.equal((await studio(`/jobs/${job.id}/cancel`, 'POST')).status, 200);
  for (let attempt = 0; attempt < 60; attempt++) {
    const { data } = await (await post(statusURL, { jobId: job.id })).json();
    if (data.job.status !== 'running') return assert.equal(data.job.status, 'cancelled');
    await delay(25);
  }
  assert.fail('The director did not see the Studio cancellation outcome');
});
