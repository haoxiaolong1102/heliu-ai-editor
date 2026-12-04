import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createProjectStore } from '../project-store.mjs';
import { createVisualFrames } from '../visual-frames.mjs';
import { createSilenceAnalysis, silenceParameters, parseSilenceIntervals, mapSilenceIntervals, runSilenceProcess } from '../silence-analysis.mjs';

function audioFixture() {
  const rate = 16000, samples = rate * 3, bytes = Buffer.alloc(44 + samples * 2);
  bytes.write('RIFF', 0); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24); bytes.writeUInt32LE(rate * 2, 28); bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34); bytes.write('data', 36); bytes.writeUInt32LE(samples * 2, 40);
  for (let sample = 0; sample < samples; sample++) {
    const time = sample / rate;
    const sounding = time < 0.5 || time >= 1.2 && time < 1.7 || time >= 2.8;
    bytes.writeInt16LE(sounding ? Math.round(12000 * Math.sin(2 * Math.PI * 440 * time)) : 0, 44 + sample * 2);
  }
  return bytes;
}

test('real local FFmpeg finds source silences and maps only current trimmed/rate-adjusted clips', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-silences-'));
  const store = createProjectStore(root), edit = await store.ensure('silence-project');
  const visual = createVisualFrames(store), analyzer = createSilenceAnalysis(store, visual);
  const owned = { history: { flush: async () => {} } };
  t.after(async () => { await analyzer.close(); visual.close(); await fs.rm(root, { recursive: true, force: true }); });
  const dir = store.workDir(edit.editId); await fs.mkdir(path.join(dir, 'assets'));
  const bytes = audioFixture(), digest = crypto.createHash('sha256').update(bytes).digest('hex');
  await fs.writeFile(path.join(dir, 'assets/voice.wav'), bytes);
  const clip = (id, start, duration, sourceStart, rate) => `<audio class="clip" id="${id}" src="assets/voice.wav" data-start="${start}" data-duration="${duration}" data-media-start="${sourceStart}" data-playback-rate="${rate}" data-beeftv-resource-id="owned" data-beeftv-asset-id="asset" data-beeftv-resource-sha256="${digest}"></audio>`;
  await fs.writeFile(path.join(dir, 'index.html'), `<html><body><div data-composition-id="main" data-duration="6">${clip('a',2,1,.2,1)}${clip('b',5,.5,1.8,2)}</div></body></html>`);
  const result = await analyzer.analyze(edit.editId, { file: 'assets/voice.wav', expectedRevision: 0, minDuration: 0.3 }, owned);
  assert.equal(result.analysis.engine, 'ffmpeg.silencedetect');
  assert.equal(result.hasAudio, true); assert.equal(result.duration, 3);
  assert.equal(result.source.sha256, digest);
  assert.equal(result.sourceIntervals.length, 2);
  for (const [index, expected] of [[.5,1.2],[1.7,2.8]].entries()) {
    assert.ok(Math.abs(result.sourceIntervals[index].start - expected[0]) < .003);
    assert.ok(Math.abs(result.sourceIntervals[index].end - expected[1]) < .003);
  }
  assert.equal(result.timelineIntervals.length, 2);
  assert.equal(result.timelineIntervals[0].clipId, 'a');
  assert.ok(Math.abs(result.timelineIntervals[0].start - 2.3) < .003);
  assert.equal(result.timelineIntervals[0].end, 3);
  assert.equal(result.timelineIntervals[1].start, 5);
  assert.equal(result.timelineIntervals[1].end, 5.5);
  assert.deepEqual(await fs.readFile(path.join(dir, 'assets/voice.wav')), bytes);
  assert.equal((await store.state(edit.editId)).revision, 0, 'analysis never edits the timeline');
  const second = await store.transaction(edit.editId, { operationId: 'trim', expectedRevision: 0, requestKey: 'trim-current' }, async () => {
    await fs.writeFile(path.join(dir, 'index.html'), `<html><body><div data-composition-id="main" data-duration="0.2">${clip('retained',0,.2,2.8,1)}</div></body></html>`);
  });
  const again = await analyzer.analyze(edit.editId, { file: 'assets/voice.wav', expectedRevision: second.revision, minDuration: 0.3 }, owned);
  assert.equal(again.revision, 1);
  assert.deepEqual(again.timelineIntervals, [], 'deleted source gaps do not reappear in the current timeline');
  assert.equal(again.placements.length, 1); assert.equal(again.placements[0].clipId, 'retained');
  await assert.rejects(analyzer.analyze(edit.editId, { file: 'assets/voice.wav', expectedRevision: 0 }, owned), { reason: 'revision_conflict' });
  for (const file of ['../outside.wav', '/tmp/outside.wav', 'https://example.com/a.wav', 'assets\\voice.wav']) {
    await assert.rejects(analyzer.analyze(edit.editId, { file, expectedRevision: 1 }, owned), { reason: 'unsafe_path' });
  }
  const outside = path.join(root, 'outside.wav'); await fs.writeFile(outside, bytes);
  await fs.symlink(outside, path.join(dir, 'assets/linked.wav'));
  await assert.rejects(analyzer.analyze(edit.editId, { file: 'assets/linked.wav', expectedRevision: 1 }, owned), { reason: 'unsafe_link' });
  await fs.unlink(path.join(dir, 'assets/linked.wav'));
  await fs.writeFile(path.join(dir, 'assets/disguised.wav'), `#EXTM3U\n${outside}\n`);
  await assert.rejects(analyzer.analyze(edit.editId, { file: 'assets/disguised.wav', expectedRevision: 1 }, owned));
  await fs.unlink(path.join(dir, 'assets/disguised.wav'));
  await fs.appendFile(path.join(dir, 'assets/voice.wav'), 'changed');
  await assert.rejects(analyzer.analyze(edit.editId, { file: 'assets/voice.wav', expectedRevision: 1 }, owned), { reason: 'media_changed' });
});

test('parameter bounds forbid shell/filter injection and require a current revision', () => {
  assert.deepEqual(silenceParameters({ file: 'assets/voice.wav', expectedRevision: 0 }), { thresholdDb: -35, minDuration: .35 });
  for (const override of [{ thresholdDb: '-35;anything' }, { thresholdDb: -100 }, { minDuration: .01 }, { minDuration: Infinity },
    { command: 'anything' }, { expectedRevision: undefined }, { expectedRevision: -1 }]) {
    assert.throws(() => silenceParameters({ file: 'assets/voice.wav', expectedRevision: 0, ...override }));
  }
});

test('timeline mapping intersects source bounds and refuses automation rather than guessing', () => {
  const source = [{ start: 1, end: 3, duration: 2 }];
  const mapped = mapSilenceIntervals(source, [
    { clipId: 'kept', start: 10, duration: .5, sourceStart: 2, playbackRate: 2 },
    { clipId: 'deleted-gap', start: 0, duration: .5, sourceStart: 4, playbackRate: 1 },
    { clipId: 'curve', start: 0, duration: 1, sourceStart: 1, playbackRate: 1, automation: '{"speed":[]}' },
    { clipId: 'invalid', start: 0, duration: 1, sourceStart: 0, playbackRate: 0 },
  ], 5);
  assert.deepEqual(mapped.timelineIntervals, [{ clipId: 'kept', start: 10, end: 10.5, duration: .5, sourceStart: 2, sourceEnd: 3 }]);
  assert.deepEqual(mapped.mappingWarnings.map(w => w.reason), ['automation_requires_review', 'invalid_placement']);
  assert.deepEqual(parseSilenceIntervals('silence_start: -0.001\nsilence_end: 0.8\nsilence_start: 1.2', 2, .3),
    [{ start: 0, end: .8, duration: .8 }, { start: 1.2, end: 2, duration: .8 }]);
  assert.equal(parseSilenceIntervals('silence_start: 6.25e-05\nsilence_end: 0.8', 1, .3)[0].start, .000063);
});

test('local analysis cancellation and deadline stop even a process that ignores SIGTERM', { timeout: 8000 }, async () => {
  const hanging = ['-e', 'process.on("SIGTERM",()=>{});setInterval(()=>{},1000)'];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 100);
  const started = Date.now();
  try { await assert.rejects(runSilenceProcess(process.execPath, hanging, { signal: controller.signal }), { reason: 'analysis_cancelled' }); }
  finally { clearTimeout(timer); }
  assert.ok(Date.now() - started < 2500);
  await assert.rejects(runSilenceProcess(process.execPath, hanging, { timeoutMs: 100 }), { reason: 'analysis_timeout' });
  const cancelled = new AbortController(); cancelled.abort();
  await assert.rejects(runSilenceProcess('/does/not/exist', [], { signal: cancelled.signal }), { reason: 'analysis_cancelled' });
});

test('missing audio is not reported as a silence interval', async () => {
  const analyzer = createSilenceAnalysis({ workDir: () => '/owned/project' }, {
    info: async () => ({ revision: 0, duration: 3, hasAudio: false, placements: [] }),
  });
  await assert.rejects(analyzer.analyze('edit', { file: 'assets/no-audio.mp4', expectedRevision: 0 }, {}), { reason: 'audio_missing' });
  assert.equal(analyzer.busy(), 0);
  await analyzer.close();
});

test('private HTTP route enforces token, project ownership and revision before returning real silence evidence', { timeout: 20_000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-silence-http-'));
  const store = createProjectStore(root), edit = await store.ensure('owned-project');
  const dir = store.workDir(edit.editId); await fs.mkdir(path.join(dir, 'assets'));
  await fs.writeFile(path.join(dir, 'assets/voice.wav'), audioFixture());
  await fs.writeFile(path.join(dir, 'index.html'), '<html><body><div data-composition-id="main" data-duration="3"><audio class="clip" id="voice" src="assets/voice.wav" data-start="0" data-duration="3"></audio></div></body></html>');
  const token = crypto.randomBytes(24).toString('hex');
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    env: { ...process.env, BEEFTV_EDIT_HOST_TOKEN: token, BEEFTV_EDIT_DATA_DIR: root }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stopped = new Promise(resolve => child.once('close', resolve));
  t.after(async () => {
    child.kill('SIGTERM');
    const kill = setTimeout(() => child.kill('SIGKILL'), 2000);
    await stopped; clearTimeout(kill);
    await fs.rm(root, { recursive: true, force: true });
  });
  let stderr = ''; child.stderr.on('data', bytes => { stderr = (stderr + bytes).slice(-1000); });
  const endpoint = await new Promise((resolve, reject) => {
    let output = '';
    child.stdout.on('data', bytes => {
      output += bytes;
      for (const line of output.split('\n')) {
        try { const value = JSON.parse(line); if (/^http:\/\/127\.0\.0\.1:\d+$/.test(value.endpoint)) resolve(value.endpoint); } catch {}
      }
    });
    child.once('error', reject);
    child.once('close', () => reject(new Error(`test host exited: ${stderr}`)));
  });
  const request = (projectId, payload, authenticated = true) => fetch(`${endpoint}/edits/${edit.editId}/silences?projectId=${projectId}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(authenticated ? { 'X-Beeftv-Edit-Host': token } : {}) }, body: JSON.stringify(payload),
  });
  const input = { file: 'assets/voice.wav', expectedRevision: 0 };
  assert.equal((await request('owned-project', input, false)).status, 403);
  assert.equal((await request('other-project', input)).status, 403);
  const stale = await request('owned-project', { ...input, expectedRevision: 1 });
  assert.equal(stale.status, 409);
  const good = await request('owned-project', input);
  assert.equal(good.status, 200);
  const result = await good.json();
  assert.equal(result.code, 0); assert.equal(result.data.revision, 0);
  assert.equal(result.data.sourceIntervals.length, 2);
  assert.equal(result.data.timelineIntervals.length, 2);
  assert.equal(result.data.analysis.kind, 'amplitude-silence');
  assert.equal((await store.state(edit.editId)).revision, 0);
});
