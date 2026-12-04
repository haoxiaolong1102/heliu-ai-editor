import assert from 'node:assert/strict';
import { spawn, spawnSync, execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createProjectStore } from '../project-store.mjs';
import { parseReferenceSamples } from '../reference-analysis.mjs';
import { initializeProject } from '../starter.mjs';

const ffmpeg = process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
const ffmpegAvailable = spawnSync(ffmpeg, ['-version'], { stdio: 'ignore' }).status === 0;

test('scene statistics preserve actual timestamps and discard unmatched text and incomplete samples', () => {
  assert.deepEqual(parseReferenceSamples([
    'garbage', 'frame:0 pts:0 pts_time:0', 'lavfi.scd.score=0', 'lavfi.signalstats.YAVG=15.6',
    'lavfi.signalstats.SATAVG=12.1', 'lavfi.signalstats.OTH=4',
    'frame:1 pts:3 pts_time:0.25', 'lavfi.scd.score=74', 'lavfi.scd.mafd=61',
    'lavfi.signalstats.YAVG=190', 'frame:2 pts:6 pts_time:nan', 'lavfi.scd.score=2', 'lavfi.signalstats.YAVG=10',
    'frame:3 pts:9 pts_time:0.75', 'lavfi.scd.score=3',
  ].join('\n')), [
    { time: 0, score: 0, luma: 15.6, saturation: 12.1 },
    { time: .25, score: 74, difference: 61, luma: 190 },
  ]);
});

test('native owned reference route measures real shot edges and audio without changing the timeline', { skip: !ffmpegAvailable, timeout: 30_000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-reference-'));
  const store = createProjectStore(root);
  const projectId = 'owned_reference';
  const edit = await store.ensure(projectId);
  const project = store.workDir(edit.editId);
  await initializeProject(project);
  const reference = 'assets/reference.mp4';
  const target = path.join(project, reference);
  await promisify(execFile)(ffmpeg, ['-v', 'error',
    '-f', 'lavfi', '-i', 'color=black:s=96x64:r=24:d=1', '-f', 'lavfi', '-i', 'color=white:s=96x64:r=24:d=1',
    '-f', 'lavfi', '-i', 'color=blue:s=96x64:r=24:d=2', '-f', 'lavfi', '-i',
    "aevalsrc=exprs='if(lt(mod(t,0.5),0.035),0.72*sin(2*PI*109*t),0)':s=8000:d=4",
    '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[image]', '-map', '[image]', '-map', '3:a',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', target], { timeout: 10_000 });
  const original = await fs.readFile(path.join(project, 'index.html'), 'utf8');
  const digest = crypto.createHash('sha256').update(await fs.readFile(target)).digest('hex');
  const key = crypto.randomBytes(24).toString('hex');
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    env: { ...process.env, BEEFTV_EDIT_HOST_TOKEN: key, BEEFTV_EDIT_DATA_DIR: root }, stdio: ['ignore', 'pipe', 'ignore'],
  });
  const exited = new Promise(resolve => child.once('close', resolve));
  t.after(async () => {
    child.kill('SIGTERM');
    const force = setTimeout(() => child.kill('SIGKILL'), 2000);
    await exited;
    clearTimeout(force);
    await fs.rm(root, { recursive: true, force: true });
  });
  const endpoint = await new Promise((resolve, reject) => {
    createInterface({ input: child.stdout }).on('line', line => {
      try {
        const value = JSON.parse(line);
        if (/^http:\/\/127\.0\.0\.1:\d+$/.test(value.endpoint)) resolve(value.endpoint);
      } catch {}
    });
    child.once('error', reject);
    child.once('close', () => reject(new Error('Edit host exited')));
  });
  const request = (file, expectedRevision = 0, project = projectId, authorized = true) => fetch(
    endpoint + '/edits/' + edit.editId + '/reference-analysis?projectId=' + project, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(authorized ? { 'X-Beeftv-Edit-Host': key } : {}) },
      body: JSON.stringify({ file, expectedRevision, operationId: 'reference_test' }),
    });
  assert.equal((await request(reference, 0, projectId, false)).status, 403);
  assert.equal((await request(reference, 0, 'other_project')).status, 403);
  assert.equal((await request('https://example.invalid/a.mp4')).status, 400);
  assert.equal((await request('assets/../private.mp4')).status, 400);
  assert.equal((await request(reference, 4)).status, 409);
  const response = await request(reference);
  const envelope = await response.json();
  assert.equal(response.status, 200, JSON.stringify(envelope));
  const result = envelope.data;
  assert.equal(result.revision, 0);
  assert.equal(result.source.sha256, digest);
  assert.equal(result.source.hasAudio, true);
  assert.equal(result.coverage.complete, true);
  assert.equal(result.shots.length, 3);
  assert.deepEqual(result.shots.map(shot => shot.start), [0, 1, 2]);
  assert.ok(result.shots[1].measurements.luma > result.shots[0].measurements.luma + 100);
  assert.equal(result.styleProfile.audio.state, 'measured_mixed_track');
  assert.ok(result.styleProfile.audio.peakDbfs > -12);
  assert.ok(result.evidence.audioOnsets.length >= 5);
  assert.ok(result.evidence.soundAlignment.length >= 1);
  assert.match(result.limitations.join(' '), /未作分轨/);
  assert.equal((await store.state(edit.editId)).revision, 0);
  assert.equal(await fs.readFile(path.join(project, 'index.html'), 'utf8'), original);
});
