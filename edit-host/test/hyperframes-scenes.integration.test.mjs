import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createProjectStore } from '../project-store.mjs';
import { initializeProject } from '../starter.mjs';
import { createStudioGateway } from '../studio-gateway.mjs';
import { createHypitScenes } from '../hypit-scenes.mjs';
import { createHyperframesScenes } from '../hyperframes-scenes.mjs';
import { savedExport } from '../saved-exports.mjs';
import { promisify } from 'node:util';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import puppeteer from 'puppeteer-core';
import { parseHTML } from 'linkedom';
const runFile = promisify(execFile);

test('playable HyperFrames samples preserve real incoming audio before the picture cut, without mutating the edit', { timeout: 120000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'beeftv-hyperframes-cuts-'));
  const store = createProjectStore(root);
  const edit = await store.ensure('hyperframes_cuts');
  await initializeProject(store.workDir(edit.editId));
  const author = createHyperframesScenes(store);
  let server;
  t.after(async () => {
    if (server && server.exitCode === null && server.signalCode === null) {
      const closed = new Promise(resolve => server.once('close', resolve));
      server.kill('SIGTERM'); await closed;
    }
    await author.close();
    await fs.rm(root, { recursive: true, force: true });
  });
  const ffmpeg = process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
  const source = path.join(store.workDir(edit.editId), 'assets');
  await Promise.all([
    runFile(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=160x90:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(source, 'before.mp4')]),
    runFile(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=30:d=2', '-f', 'lavfi', '-i', 'sine=frequency=825:sample_rate=48000:duration=2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(source, 'after.mp4')]),
  ]);
  const variants = [];
  for (const audioStart of [1, .65]) {
    const candidate = await author.create(edit.editId, { baseRevision: 0, duration: 2, width: 160, height: 90,
      html: `<video class="clip" id="before" data-start="0" data-track-index="0" data-media-start="0.2" data-duration="1" src="assets/before.mp4" muted playsinline></video>
        <video class="clip" id="after" data-start="1" data-track-index="0" data-media-start="0.5" data-duration="1" src="assets/after.mp4" muted playsinline></video>
        <audio class="clip" id="ambience" data-start="${audioStart}" data-track-index="1" data-media-start="${audioStart - .5}" data-duration="${2 - audioStart}" src="assets/after.mp4" data-volume="1"></audio>`,
      assets: ['before', 'after'].map(name => ({ source: `assets/${name}.mp4`, path: `assets/${name}.mp4` })),
      css: 'video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}',
      script: 'const tl=gsap.timeline({paused:true});' });
    await assert.rejects(author.renderPreview(edit.editId, candidate.candidateId), { reason: 'candidate_check_required' });
    const checked = await author.inspect(edit.editId, { candidateId: candidate.candidateId, command: 'check' });
    assert.equal(checked.ok, true, JSON.stringify({ report: checked.report, log: checked.log, stderr: checked.stderr }));
    const [receipt] = await Promise.all([author.renderPreview(edit.editId, candidate.candidateId), author.renderPreview(edit.editId, candidate.candidateId)]);
    assert.equal(receipt.hasAudio, true);
    assert.equal(receipt.baseRevision, 0);
    assert.equal(receipt.duration, 2);
    assert.deepEqual(await author.renderPreview(edit.editId, candidate.candidateId), receipt);
    variants.push(await author.readPreview(edit.editId, candidate.candidateId));
  }
  const sampleRms = async (file, time) => {
    const { stdout } = await runFile(ffmpeg, ['-v', 'error', '-ss', String(time), '-i', file, '-t', '0.08', '-vn', '-f', 's16le', '-ac', '1', '-'], { encoding: 'buffer' });
    assert.ok(stdout.length > 1000);
    let squares = 0;
    for (let i = 0; i < stdout.length; i += 2) squares += stdout.readInt16LE(i) ** 2;
    return Math.sqrt(squares / (stdout.length / 2));
  };
  assert.ok(await sampleRms(variants[0].file, .78) < 1, 'straight cut must not play the incoming sound before the picture cut');
  assert.ok(await sampleRms(variants[1].file, .78) > 100, 'J-cut must play the original incoming sound ahead of the picture cut');
  for (const { file } of variants) {
    assert.ok(await sampleRms(file, 1.2) > 100, 'the real audio continues under the incoming picture');
    const pixel = async time => (await runFile(ffmpeg, ['-v', 'error', '-ss', String(time), '-i', file,
      '-frames:v', '1', '-vf', 'scale=1:1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { encoding: 'buffer' })).stdout;
    const [red, , blue] = await pixel(.78);
    assert.ok(red > 175 && blue < 30, 'the outgoing picture remains visible during audio prelap');
    const [nextRed, , nextBlue] = await pixel(1.2);
    assert.ok(nextBlue > 175 && nextRed < 30, 'both versions cut picture at the same time');
  }
  assert.equal((await store.state(edit.editId)).revision, 0);

  const token = crypto.randomBytes(16).toString('hex');
  server = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    env: { ...process.env, BEEFTV_EDIT_HOST_TOKEN: token, BEEFTV_EDIT_DATA_DIR: root }, stdio: ['ignore', 'pipe', 'ignore'],
  });
  const endpoint = await new Promise((resolve, reject) => {
    const lines = createInterface({ input: server.stdout });
    lines.once('line', line => { lines.close(); resolve(JSON.parse(line).endpoint); });
    server.once('error', reject);
    server.once('close', code => reject(new Error(`Candidate preview host exited with code ${code}`)));
  });
  const { receipt } = variants[1];
  const mediaURL = `${endpoint}/edits/${edit.editId}/hyperframes/candidates/${receipt.candidateId}/preview`;
  const headers = { 'X-Beeftv-Edit-Host': token };
  assert.equal((await fetch(`${mediaURL}?projectId=hyperframes_cuts`)).status, 403);
  assert.equal((await fetch(`${mediaURL}?projectId=another_project`, { headers })).status, 403);
  const open = options => fetch(`${mediaURL}?projectId=hyperframes_cuts`, { ...options, headers: { ...headers, ...options?.headers } });
  const head = await open({ method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-type'), 'video/mp4');
  assert.equal(Number(head.headers.get('content-length')), receipt.size);
  assert.equal(head.headers.get('accept-ranges'), 'bytes');
  const part = await open({ headers: { Range: 'bytes=0-15' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 0-15/${receipt.size}`);
  assert.equal(Buffer.from(await part.arrayBuffer()).subarray(4, 8).toString(), 'ftyp');
  assert.equal((await open({ headers: { Range: `bytes=${receipt.size}-` } })).status, 416);
});

test('a full Vlog replaces the current sequence atomically only after a checked playable candidate', { timeout: 120000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'beeftv-vlog-approval-'));
  const store = createProjectStore(root);
  const edit = await store.ensure('vlog_approval');
  const project = store.workDir(edit.editId);
  await initializeProject(project);
  const gateway = createStudioGateway(store);
  const author = createHyperframesScenes(store);
  const scenes = createHypitScenes(store, gateway);
  t.after(async () => { await author.close(); await gateway.close(); await fs.rm(root, { recursive: true, force: true }); });
  const index = path.join(project, 'index.html');
  const { document } = parseHTML(await fs.readFile(index, 'utf8'));
  const composition = document.querySelector('[data-composition-id]');
  for (let i = 0; i < 2; i++) {
    const clip = document.createElement('div');
    for (const [key, value] of Object.entries({ id: `old-${i}`, class: 'clip', 'data-track-index': 0,
      'data-start': i * 2, 'data-duration': 2 })) clip.setAttribute(key, String(value));
    composition.appendChild(clip);
  }
  composition.setAttribute('data-duration', '4');
  await fs.writeFile(index, document.toString());
  const candidate = await author.create(edit.editId, { baseRevision: 0, width: 160, height: 90, duration: 2,
    html: '<div id="title" class="clip" data-start="0" data-duration="2" data-track-index="0">Coffee</div><audio id="score" class="clip" data-start="0" data-duration="2" data-track-index="1" src="assets/music.mp3" data-volume="0.5"></audio>',
    assets: [{ source: 'builtin-music:local-forecast-slower', path: 'assets/music.mp3' }],
    css: '#title{position:absolute;inset:0;background:#143068;color:white;font:24px sans-serif;display:grid;place-items:center}',
    script: 'const tl=gsap.timeline({paused:true});' });
  const sourceHash = candidate.sourceHash;
  const promote = { candidateId: candidate.candidateId, sourceHash, operationId: 'approved_vlog', replaceTimeline: true, track: 0, start: 0 };
  const checked = await author.inspect(edit.editId, { candidateId: candidate.candidateId, command: 'check' });
  assert.equal(checked.ok, true, checked.log);
  await assert.rejects(scenes.promote(edit.editId, promote), { reason: 'candidate_preview_required' });
  await author.renderPreview(edit.editId, candidate.candidateId);
  assert.equal((await store.state(edit.editId)).revision, 0);
  const applied = await scenes.promote(edit.editId, promote);
  assert.equal(applied.revision, 1);
  assert.deepEqual(applied.result.replacedClipIds, ['old-0', 'old-1']);
  const snapshot = await author.context(edit.editId, gateway);
  assert.equal(snapshot.duration, 2);
  assert.equal(snapshot.clips.length, 1);
  assert.equal(snapshot.clips[0].source, applied.result.sourceFile);
  assert.equal((await scenes.promote(edit.editId, promote)).replayed, true);
});

test('native GSAP candidate: real official check and screenshots, CAS promotion, split clock, frozen export and undo', { timeout: 180000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'beeftv-hyperframes-proof-'));
  const store = createProjectStore(root);
  const edit = await store.ensure('hyperframes_proof');
  await initializeProject(store.workDir(edit.editId));
  const samples = 48000 * 2;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(96000, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 440 / 48000) * 6000), 44 + i * 2);
  await fs.writeFile(path.join(store.workDir(edit.editId), 'assets/proof-tone.wav'), wav);
  await runFile(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=160x90:r=30:d=1',
    '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=30:d=1', '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an', '-y', path.join(store.workDir(edit.editId), 'assets/proof-video.mp4')], { windowsHide: true });
  const gateway = createStudioGateway(store);
  const author = createHyperframesScenes(store);
  const scenes = createHypitScenes(store, gateway);
  let browser;
  t.after(async () => {
    await browser?.close();
    await author.close(); await gateway.close();
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    await fs.rm(root, { recursive: true, force: true });
  });
  const input = { baseRevision: 0, duration: 2, width: 640, height: 360,
    html: '<video id="footage" class="clip" src="assets/footage.mp4" data-start="0" data-duration="2" data-track-index="2" muted playsinline width="160" height="90"></video><h1 id="title">Hello HyperFrames</h1><audio id="tone" class="clip" src="assets/tone.wav" data-start="0" data-duration="2" data-track-index="1" data-volume="0.4" data-automation="{&quot;version&quot;:1,&quot;lanes&quot;:[{&quot;target&quot;:&quot;volume&quot;,&quot;points&quot;:[{&quot;t&quot;:0,&quot;v&quot;:0},{&quot;t&quot;:0.5,&quot;v&quot;:0.4},{&quot;t&quot;:1.5,&quot;v&quot;:0.4},{&quot;t&quot;:2,&quot;v&quot;:0}]}]}"></audio>',
    assets: [{ source: 'assets/proof-tone.wav', path: 'assets/tone.wav' }, { source: 'assets/proof-video.mp4', path: 'assets/footage.mp4' }],
    css: ':root{background:#101216;color:#fff}#title{position:absolute;left:40px;top:90px;margin:0;font:700 38px sans-serif}',
    script: 'const tl=gsap.timeline({paused:true});tl.fromTo("#title",{y:30,opacity:0},{y:0,opacity:1,duration:.8},0);tl.to("#title",{x:30,duration:1.2},.8);' };
  const markup = parseHTML(`<html><body>${input.html}</body></html>`).document;
  const tone = markup.getElementById('tone');
  tone.setAttribute('data-fx-chain', JSON.stringify({ version: 1, nodes: [{ id: 'n1', type: 'gain', params: { gain: 0 } }] }));
  const automation = JSON.parse(tone.getAttribute('data-automation'));
  automation.lanes.push({ target: 'fx.n1.gain', points: [{ t: 0, v: -12 }, { t: .5, v: 0 }, { t: 1.5, v: 0 }, { t: 2, v: -12 }] });
  tone.setAttribute('data-automation', JSON.stringify(automation));
  input.html = markup.body.innerHTML;
  await assert.rejects(author.create(edit.editId, { ...input, script: 'fetch("https://example.com")' }), { reason: 'scene_api_forbidden' });
  const candidate = await author.create(edit.editId, input);
  await assert.rejects(scenes.promote(edit.editId, { candidateId: candidate.candidateId, operationId: 'unchecked' }), { reason: 'candidate_check_required' });
  const checked = await author.inspect(edit.editId, { candidateId: candidate.candidateId, command: 'check' });
  assert.equal(checked.ok, true, JSON.stringify({ report: checked.report, log: checked.log, stderr: checked.stderr }));
  assert.equal(checked.report.browserSkipped, false);
  assert.ok(checked.report.lint.filesScanned >= 2, 'The child scene must be statically linted too');
  const snapshot = await author.inspect(edit.editId, { candidateId: candidate.candidateId, command: 'snapshot' });
  assert.equal(snapshot.ok, true, snapshot.log + snapshot.stderr);
  assert.ok(snapshot.images.length >= 2);
  const owned = await gateway.open(edit.editId);
  const context = await author.context(edit.editId, gateway);
  assert.equal(context.revision, 0); assert.equal(context.clips.length, 0);
  const receipt = await scenes.promote(edit.editId, { candidateId: candidate.candidateId, operationId: 'add', start: 0 });
  assert.equal(receipt.revision, 1);
  assert.equal((await scenes.promote(edit.editId, { candidateId: candidate.candidateId, operationId: 'add', start: 0 })).replayed, true);
  await owned.history.flush();
  const entry = owned.history.list().at(-1);
  assert.equal(entry.label, 'Import HyperFrames scene');
  assert.equal(entry.who.name, 'HyperFrames');
  const undo = await store.transaction(edit.editId, { operationId: 'undo', expectedRevision: 1, requestKey: 'undo' }, async () => {
    const response = await owned.studio.app.request(`/api/projects/${edit.editId}/history/undo`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entryId: entry.id, who: { kind: 'agent', name: 'BeefTV' } }) });
    const result = await response.json(); assert.equal(result.ok, true); return result;
  });
  assert.equal((await author.context(edit.editId, gateway)).clips.length, 0);
  await store.transaction(edit.editId, { operationId: 'redo', expectedRevision: 2, requestKey: 'redo' }, async () => {
    const response = await owned.studio.app.request(`/api/projects/${edit.editId}/history/undo`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entryId: undo.result.entry.id, who: { kind: 'agent', name: 'BeefTV' } }) });
    assert.equal((await response.json()).ok, true);
  });
  assert.equal((await author.context(edit.editId, gateway)).clips.length, 1);
  const split = await store.transaction(edit.editId, { operationId: 'split', expectedRevision: 3, requestKey: 'split' }, async () => {
    const window = await owned.history.beginWindow({ kind: 'person', name: 'You' }, 'Split title');
    try {
      const response = await owned.studio.app.request(`/api/projects/${edit.editId}/file-mutations/split-element/index.html`, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target: { id: candidate.sceneId }, splitTime: 1, newId: 'title_second' }) });
      assert.equal(response.status, 200); return response.json();
    } finally { await window.close(); }
  });
  assert.equal(split.revision, 4);
  browser = await puppeteer.launch({ executablePath: process.env.HYPERFRAMES_BROWSER_PATH, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  const { ticket } = owned.ticket('http://127.0.0.1:5173');
  const launch = await fetch(`${owned.origin}/__session`, { method: 'POST', headers: { Origin: 'http://127.0.0.1:5173' }, body: new URLSearchParams({ ticket }), redirect: 'manual' });
  const [cookieName, cookieValue] = launch.headers.get('set-cookie').split(';')[0].split('=');
  await page.setCookie({ name: cookieName, value: cookieValue, url: owned.origin });
  await page.goto(`${owned.origin}/api/projects/${edit.editId}/preview`, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => window.__player?.renderSeek && document.getElementById('title_second')?.querySelector('audio'));
  const live = await page.evaluate(sceneId => {
    const volume = (time, mount) => { window.__player.renderSeek(time); return document.getElementById(mount).querySelector('audio').volume; };
    return [volume(.1, sceneId), volume(1.1, 'title_second'), volume(1.8, 'title_second')];
  }, candidate.sceneId);
  for (const [index, expected] of [.08, .4, .16].entries()) assert.ok(Math.abs(live[index] - expected) < .003, 'Live preview must use the original fade clock: ' + JSON.stringify(live));
  await assert.rejects(scenes.promote(edit.editId, { candidateId: candidate.candidateId, operationId: 'stale' }), { reason: 'revision_conflict' });
  const exported = await owned.render({ operationId: 'render', expectedRevision: 4, fps: 30, quality: 'draft' });
  const exportId = exported.result.exportId;
  await store.transaction(edit.editId, { operationId: 'post_export_change', expectedRevision: 4, requestKey: 'post_export_change' }, async dir => {
    await fs.writeFile(path.join(dir, 'notes.txt'), 'Manual edit after frozen export');
  });
  let output;
  for (let i = 0; i < 90; i++) {
    output = await savedExport(store, edit.editId, exportId);
    if (['complete', 'failed', 'cancelled'].includes(output.summary.status)) break;
    await delay(500);
  }
  const status = await fs.readFile(path.join(store.editDir(edit.editId), 'exports', exportId, 'status.json'), 'utf8');
  assert.equal(output.summary.status, 'complete', status);
  assert.equal(output.summary.inputRevision, 4);
  assert.ok((await fs.stat(output.file)).size > 1000);
  const { stdout: probe } = await runFile(process.env.PRODUCER_FFPROBE_PATH || 'ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'json', output.file], { windowsHide: true });
  assert.ok(JSON.parse(probe).streams.some(stream => stream.codec_type === 'audio'), 'Candidate audio must reach the frozen export');
  const { stdout: pcm } = await runFile(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-i', output.file, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1'], { windowsHide: true, encoding: 'buffer' });
  const rms = time => {
    let sum = 0, count = 0;
    for (let i = Math.round(time * 48000); i < Math.round((time + .08) * 48000) && i * 4 + 4 <= pcm.length; i++) { sum += pcm.readFloatLE(i * 4) ** 2; count++; }
    return Math.sqrt(sum / count);
  };
  const levels = [.08, .6, 1.1, 1.82].map(rms);
  assert.ok(levels[1] > levels[0] * 2 && levels[2] > levels[0] * 2 && levels[3] < levels[2] * .6,
    `Split audio must retain the original fade clock: ${JSON.stringify(levels)}`);
  assert.ok(levels[2] / levels[1] > .8 && levels[2] / levels[1] < 1.2, 'FX automation must retain the original source clock: ' + JSON.stringify(levels));
  const pixel = async time => (await runFile(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-ss', String(time), '-i', output.file,
    '-vf', 'format=rgb24,crop=1:1:50:20', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { windowsHide: true, encoding: 'buffer' })).stdout;
  const firstPixel = await pixel(.5), secondPixel = await pixel(1.5);
  assert.ok(firstPixel[0] > 180 && firstPixel[2] < 60, 'First half must show the red source frame');
  assert.ok(secondPixel[2] > 180 && secondPixel[0] < 60, 'Split video must use its blue source frame, not replay its opening');
  if (process.env.BEEFTV_HYPERFRAMES_PROOF_DIR) {
    const proof = path.resolve(process.env.BEEFTV_HYPERFRAMES_PROOF_DIR);
    await fs.mkdir(proof, { recursive: true });
    await fs.copyFile(output.file, path.join(proof, 'title-split.mp4'));
    await fs.writeFile(path.join(proof, 'title.png'), Buffer.from(snapshot.images[2]?.data || snapshot.images[0].data, 'base64'));
    await fs.writeFile(path.join(proof, 'check.json'), JSON.stringify({ ...checked, images: checked.images.map(image => ({ file: image.file })) }, null, 2));
  }
  await store.transaction(edit.editId, { operationId: 'undo_agent', expectedRevision: 5, requestKey: 'undo_agent' }, async () => {
    const response = await owned.studio.app.request(`/api/projects/${edit.editId}/history/undo`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entryId: entry.id, who: { kind: 'agent', name: 'BeefTV' } }) });
    const result = await response.json();
    // Later manual split is allowed to conflict; it must never be silently discarded.
    assert.equal(result.ok, false, JSON.stringify(result));
    assert.ok(result.conflict.files.includes('index.html'));
  });
  assert.equal(await fs.readFile(path.join(store.workDir(edit.editId), 'notes.txt'), 'utf8'), 'Manual edit after frozen export');
});
