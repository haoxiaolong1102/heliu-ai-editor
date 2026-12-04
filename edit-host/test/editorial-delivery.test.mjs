import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { createVisualFrames } from '../visual-frames.mjs';
import { createEditorialDelivery } from '../editorial-delivery.mjs';
import { createProjectStore } from '../project-store.mjs';
import { createStudioGateway } from '../studio-gateway.mjs';
import { ensureHfIds } from '../hyperframes.mjs';
import { savedExport } from '../saved-exports.mjs';
import { setTimeout as delay } from 'node:timers/promises';

test('delivery probes current sources and actual matching exports without writing the timeline', { skip: process.env.SEAL_MEDIA_READ_TEST !== '1' }, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'seal-delivery-'));
  const store = createProjectStore(dir);
  const { editId } = await store.ensure('delivery-project');
  const visuals = createVisualFrames(store);
  t.after(async () => { visuals.close(); await fs.rm(dir, { recursive: true, force: true }); });
  const owned = { history: { flush: async () => {} } };
  const edit = path.join(store.workDir(editId), 'index.html');
  const source = path.join(store.workDir(editId), 'shot.mp4');
  await promisify(execFile)(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-f', 'lavfi',
    '-i', 'color=blue:size=160x90:rate=25:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=2',
    '-c:v', 'libx264', '-c:a', 'aac', '-shortest', source]);
  const save = (tail = '') => `<html><body><div data-composition-id="main" data-width="160" data-height="90" data-fps="25" data-duration="2">
    <video id="take" class="clip" src="shot.mp4" data-start="0" data-duration="2"></video>
    <div id="cc1" class="clip caption" data-start="0" data-duration="1">早上好</div>
    <div id="cc2" class="clip" data-timeline-role="subtitle" data-start="0.6" data-duration="1">字幕抽检</div>
    ${tail}</div></body></html>`;
  const frozen = save();
  await fs.writeFile(edit, frozen);
  const qc = createEditorialDelivery(store, visuals);
  const result = await qc.check(editId, { expectedRevision: 0 }, owned);
  assert.equal(result.revision, 0);
  assert.deepEqual(result.composition, { width: 160, height: 90, fps: 25, duration: 2,
    aspectRatio: '16:9', clipCount: 3, sceneCount: 0, invalidTimingClipCount: 0 });
  assert.equal(result.audio.audibleClipCount, 1);
  assert.equal(result.subtitles.simultaneousCueCount, 1);
  assert.deepEqual(result.previewTimes, [0.25, 1, 1.75]);
  assert.deepEqual(result.issues.map(issue => issue.code), ['caption_overlap']);
  assert.equal(result.export.status, 'not_checked');
  await assert.rejects(qc.check(editId, { expectedRevision: 1 }, owned), { reason: 'revision_conflict' });
  assert.equal(await fs.readFile(edit, 'utf8'), frozen);
  assert.equal((await store.state(editId)).revision, 0);

  const exported = path.join(store.editDir(editId), 'exports/export_first');
  await fs.mkdir(exported, { recursive: true });
  await fs.writeFile(path.join(exported, 'input.json'), JSON.stringify({ editId, exportId: 'export_first', revision: 0,
    createdAt: '2026-01-01T00:00:00Z', options: { format: 'mp4' } }));
  await fs.writeFile(path.join(exported, 'status.json'), JSON.stringify({ status: 'complete' }));
  await fs.copyFile(source, path.join(exported, 'output.mp4'));
  const ready = await qc.check(editId, { expectedRevision: 0 }, owned);
  assert.equal(ready.export.status, 'checked');
  assert.equal(ready.export.width, 160);
  assert.equal(ready.export.hasAudio, true);
  assert.equal(ready.export.audioSamples.length, 3);
  assert.ok(ready.export.audioSamples.every(sample => sample.peakDb > -45 && sample.peakDb < -1));
  const unavailable = await qc.check(editId, { expectedRevision: 0, exportId: 'export_other' }, owned);
  assert.ok(unavailable.issues.some(issue => issue.code === 'export_not_ready'));

  await fs.writeFile(edit, save('<audio class="clip" src="missing.wav" data-start="1" data-duration="2"></audio>'));
  const broken = await qc.check(editId, { expectedRevision: 0 }, owned);
  assert.ok(broken.issues.some(issue => issue.level === 'error' && issue.code === 'missing_media'));
  assert.ok(broken.issues.some(issue => issue.level === 'error' && issue.code === 'timeline_bounds'));
});

test('native MP4 export supports both requested layouts and preserves the ordinary export and timeline', {
  skip: process.env.SEAL_VISUAL_RENDER_TEST !== '1', timeout: 75_000,
}, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'seal-video-variant-'));
  const store = createProjectStore(dir);
  const { editId } = await store.ensure('delivery-variants');
  const gateway = createStudioGateway(store);
  const visuals = createVisualFrames(store);
  t.after(async () => { visuals.close(); await gateway.close(); await fs.rm(dir, { recursive: true, force: true }); });
  const index = path.join(store.workDir(editId), 'index.html');
  const original = ensureHfIds('<!doctype html><html><head><style>html,body{margin:0}#main{width:320px;height:180px;background:#bf3100}</style></head><body><div id="main" data-composition-id="main" data-width="320" data-height="180" data-duration="0.6" data-fps="30" data-no-timeline><div class="clip" id="title" data-start="0" data-duration="0.6" data-track-index="0" style="color:white">萌样</div></div></body></html>');
  await fs.writeFile(index, original);
  const owned = await gateway.open(editId);
  await assert.rejects(owned.render({ operationId: 'illegal', expectedRevision: 0, aspectRatio: '1:1' }), { reason: 'invalid_export_options' });
  const variants = { native: undefined, portrait: '9:16', landscape: '16:9' };
  const outputs = [];
  for (const [variant, aspectRatio] of Object.entries(variants)) {
    const result = await owned.render({ operationId: variant, expectedRevision: 0, quality: 'draft',
      aspectRatio });
    const id = result.result.exportId;
    let ready;
    for (let index = 0; index < 100; index++) {
      ready = await savedExport(store, editId, id);
      if (['failed', 'complete'].includes(ready.summary.status)) break;
      await delay(300);
    }
    assert.equal(ready.summary.status, 'complete', ready.summary.error);
    outputs.push({ ...ready, probe: await visuals.probe(ready.file) });
  }
  const [native, portrait, landscape] = outputs;
  assert.deepEqual([native.probe.width, native.probe.height], [320, 180]);
  assert.deepEqual([portrait.probe.width, portrait.probe.height], [1080, 1920]);
  assert.equal(portrait.summary.aspectRatio, '9:16');
  assert.equal(portrait.summary.inputRevision, 0);
  assert.equal(portrait.probe.duration, native.probe.duration);
  assert.deepEqual([landscape.probe.width, landscape.probe.height], [1920, 1080]);
  assert.equal(landscape.probe.duration, native.probe.duration);
  assert.equal(landscape.summary.aspectRatio, '16:9');
  const measure = async (x, y) => {
    const pixels = await promisify(execFile)(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg',
      ['-v', 'error', '-i', portrait.file, '-vf', `crop=2:2:${x}:${y},format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'],
      { encoding: 'buffer' });
    return [...pixels.stdout.subarray(0, 3)];
  };
  assert.ok((await measure(540, 960))[0] > 140, 'landscape picture is centered in the portrait output');
  assert.ok((await measure(540, 100))[0] < 45, 'the top padding stays dark');
  const qc = await createEditorialDelivery(store, visuals).check(editId, { expectedRevision: 0, exportId: portrait.summary.exportId }, owned);
  assert.ok(!qc.issues.some(issue => issue.level === 'error'), JSON.stringify(qc.issues));
  assert.equal(await fs.readFile(index, 'utf8'), original);
  assert.equal((await store.state(editId)).revision, 0);
});
