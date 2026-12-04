import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

test('native Studio pre-marked cancellation reaches its isolated worker once', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-cancel-'));
  let workerPid;
  t.after(async () => {
    if (workerPid) { try { process.kill(workerPid, 'SIGTERM'); } catch {} }
    await fs.rm(directory, { recursive: true, force: true });
  });
  await fs.copyFile(new URL('../render-workers.mjs', import.meta.url), path.join(directory, 'render-workers.mjs'));
  await fs.writeFile(path.join(directory, 'project-store.mjs'), 'import fs from "node:fs/promises"; export const atomicJson=(p,v)=>fs.writeFile(p,JSON.stringify(v));');
  await fs.writeFile(path.join(directory, 'render-worker.mjs'), `
    import fs from 'node:fs';
    fs.writeFileSync('worker-pid', String(process.pid));
    process.on('message', message => {
      if (message.type === 'cancel') {
        fs.appendFileSync('cancel-received', 'cancel\\n');
        process.exit(0);
      }
    });
  `);
  const { createRenderWorkers } = await import(pathToFileURL(path.join(directory, 'render-workers.mjs')));
  const workers = createRenderWorkers();
  const state = workers.start({ directory, projectDir: directory, manifest: { exportId: 'test-export', revision: 1 } }, {
    jobId: 'test-job', outputPath: 'test.mp4', project: { id: 'test-project' },
  });
  for (let i = 0; i < 40; i++) {
    try { workerPid = Number(await fs.readFile(path.join(directory, 'worker-pid'), 'utf8')); break; } catch { await delay(25); }
  }
  assert.ok(workerPid, 'fixture worker started');
  state.status = 'cancelled'; // Native Studio does this before invoking cancel.
  state.cancel();
  state.cancel();
  for (let i = 0; i < 40 && workers.busy(); i++) await delay(25);
  assert.equal(workers.busy(), 0, 'worker exited after the cancelled state was set');
  workerPid = undefined;
  assert.equal(await fs.readFile(path.join(directory, 'cancel-received'), 'utf8'), 'cancel\n');
  assert.equal(JSON.parse(await fs.readFile(path.join(directory, 'status.json'), 'utf8')).status, 'cancelled');
});

test('close forcibly ends only its worker if IPC and SIGTERM cannot stop it', { timeout: 12_000 }, async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-stuck-cancel-'));
  let workerPid;
  t.after(async () => {
    if (workerPid) { try { process.kill(workerPid, 'SIGKILL'); } catch {} }
    await fs.rm(directory, { recursive: true, force: true });
  });
  await fs.copyFile(new URL('../render-workers.mjs', import.meta.url), path.join(directory, 'render-workers.mjs'));
  await fs.writeFile(path.join(directory, 'project-store.mjs'), 'import fs from "node:fs/promises"; export const atomicJson=(p,v)=>fs.writeFile(p,JSON.stringify(v));');
  await fs.writeFile(path.join(directory, 'render-worker.mjs'), `
    import fs from 'node:fs';
    fs.writeFileSync('worker-pid', String(process.pid));
    process.on('message', () => {});
    process.on('SIGTERM', () => {});
  `);
  const { createRenderWorkers } = await import(pathToFileURL(path.join(directory, 'render-workers.mjs')));
  const workers = createRenderWorkers();
  const state = workers.start({ directory, projectDir: directory, manifest: { exportId: 'test-stuck', revision: 1 } }, {
    jobId: 'test-stuck', outputPath: 'test.mp4', project: { id: 'test-project' },
  });
  for (let i = 0; i < 40; i++) {
    try { workerPid = Number(await fs.readFile(path.join(directory, 'worker-pid'), 'utf8')); break; } catch { await delay(25); }
  }
  assert.ok(workerPid, 'fixture worker started');
  const started = Date.now();
  await workers.close();
  assert.ok(Date.now() - started < 10_000);
  assert.equal(workers.busy(), 0);
  assert.equal(state.status, 'cancelled');
  assert.throws(() => process.kill(workerPid, 0), { code: 'ESRCH' });
  workerPid = undefined;
});
