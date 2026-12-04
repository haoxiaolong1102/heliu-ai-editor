import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { parseHTML } from 'linkedom';
import { createProjectStore } from '../project-store.mjs';
import { createStudioGateway } from '../studio-gateway.mjs';
import { createLibraryMedia } from '../library-media.mjs';
import { initializeProject } from '../starter.mjs';

test('generated asset receipt replays across revisions without placing a timeline clip', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-generated-pool-'));
  const store = createProjectStore(root);
  const edit = await store.ensure('generated_pool_fixture');
  await initializeProject(store.workDir(edit.editId));
  const gateway = createStudioGateway(store);
  t.after(async () => { await gateway.close(); await fs.rm(root, { recursive: true, force: true }); });
  const media = createLibraryMedia(store, gateway);
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aA9sAAAAASUVORK5CYII=', 'base64');
  const input = { assetId: 'generated-image', resourceId: 'generated-image-source', title: '可复用原图',
    kind: 'image', mimeType: 'image/png', size: bytes.length, width: 1, height: 1,
    operationId: `genpool_${'a'.repeat(64)}`, expectedRevision: 0, addToTimeline: false };
  const first = await media.importMedia(edit.editId, input, Readable.from(bytes));
  assert.equal(first.result.clipId, null);
  const second = await media.importMedia(edit.editId, { ...input, expectedRevision: first.revision, title: '更名' }, Readable.from(bytes));
  assert.equal(second.replayed, true);
  assert.equal(second.result.file, first.result.file);
  assert.equal((await store.state(edit.editId)).revision, first.revision);
  const { document } = parseHTML(await fs.readFile(path.join(store.workDir(edit.editId), 'index.html'), 'utf8'));
  assert.equal(document.querySelectorAll('.clip').length, 0);
  assert.equal(document.querySelector('meta[data-beeftv-asset-id="generated-image"]').getAttribute('content'), first.result.file);
  await assert.rejects(media.importMedia(edit.editId, { ...input, expectedRevision: first.revision, addToTimeline: true }, Readable.from(bytes)), { reason: 'operation_reused' });
});

test('local video import probes the stored original, commits a verified copy, and preserves legacy operation replay', { skip: !process.env.PRODUCER_FFMPEG_PATH }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'beeftv-native-asset-'));
  const store = createProjectStore(path.join(root, 'edits'));
  const edit = await store.ensure('native_media_test');
  await initializeProject(store.workDir(edit.editId));
  const gateway = createStudioGateway(store);
  t.after(async () => { await gateway.close(); await fs.rm(root, { recursive: true, force: true }); });
  const media = createLibraryMedia(store, gateway);
  const sourceKey = 'saved/voice.mp4';
  const source = path.join(root, 'resources', sourceKey);
  await fs.mkdir(path.dirname(source), { recursive: true });
  await promisify(execFile)(process.env.PRODUCER_FFMPEG_PATH, [
    '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=160x120:d=1.2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.2', '-c:v', 'libx264', '-c:a', 'aac', source,
  ], { timeout: 12_000 });
  const bytes = await fs.readFile(source);
  const metadata = await media.inspectImport({ resourceKey: sourceKey, kind: 'video', size: bytes.length });
  assert.deepEqual(metadata, { width: 160, height: 120, durationMs: 1200, hasAudio: true });
  const input = { ...metadata, assetId: 'saved-native', resourceId: 'resource-native', title: 'Original', kind: 'video',
    mimeType: 'video/mp4', size: bytes.length, expectedRevision: 0, operationId: 'native_file', addToTimeline: false };
  const result = await media.importMedia(edit.editId, input, null, sourceKey);
  assert.equal(result.revision, 1);
  assert.equal(result.result.clipId, null);
  assert.deepEqual(await fs.readFile(path.join(store.workDir(edit.editId), result.result.file)), bytes);
  assert.equal((await media.importMedia(edit.editId, input, Readable.from(bytes))).replayed, true);
  await assert.rejects(media.inspectImport({ resourceKey: '../secret', kind: 'video', size: bytes.length }), { reason: 'unsafe_path' });
  await fs.writeFile(path.join(root, 'resources', 'invalid.mp4'), 'not a video');
  await assert.rejects(media.inspectImport({ resourceKey: 'invalid.mp4', kind: 'video', size: 11 }), { reason: 'media_probe_failed', status: 422 });
});

test('workspace audio/wave assets can be placed on the timeline', { skip: !process.env.PRODUCER_FFMPEG_PATH }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'beeftv-library-wav-'));
  const store = createProjectStore(root);
  const edit = await store.ensure('workspace_wave');
  await initializeProject(store.workDir(edit.editId));
  const gateway = createStudioGateway(store);
  t.after(async () => { await gateway.close(); await fs.rm(root, { recursive: true, force: true }); });
  const source = path.join(root, 'voice.wav');
  await promisify(execFile)(process.env.PRODUCER_FFMPEG_PATH, [
    '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:a', 'pcm_s16le', source,
  ], { timeout: 12_000 });
  const bytes = await fs.readFile(source);
  const receipt = await createLibraryMedia(store, gateway).importMedia(edit.editId, {
    assetId: 'workspace_voice', resourceId: 'voice_resource', title: '旁白', kind: 'audio', mimeType: 'audio/wave',
    size: bytes.length, durationMs: 1000, operationId: 'voice_import', expectedRevision: 0,
  }, Readable.from(bytes));
  assert.match(receipt.result.file, /^assets\/library\/[a-f0-9]{64}\.wav$/);
  const { document } = parseHTML(await fs.readFile(path.join(store.workDir(edit.editId), 'index.html'), 'utf8'));
  assert.equal(document.getElementById(receipt.result.clipId).tagName, 'AUDIO');
});

test('library imports retain asset provenance, append clips, replay once, reject stale writes and undo', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'beeftv-library-'));
  const store = createProjectStore(root);
  const edit = await store.ensure('library_test');
  await initializeProject(store.workDir(edit.editId));
  const gateway = createStudioGateway(store);
  t.after(async () => { await gateway.close(); await fs.rm(root, { recursive: true, force: true }); });
  const media = createLibraryMedia(store, gateway);
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aA9sAAAAASUVORK5CYII=', 'base64');
  const input = { assetId: 'asset:original', resourceId: 'resource-original', title: '<图像>', sourceFileName: '我的<图像>.PNG', kind: 'image', mimeType: 'image/png',
    size: bytes.length, width: 1, height: 1, operationId: 'import_image', expectedRevision: 0 };
  const receipt = await media.importMedia(edit.editId, input, Readable.from(bytes));
  assert.equal(receipt.revision, 1);
  assert.equal(receipt.result.start, 0);
  assert.equal((await media.importMedia(edit.editId, input, Readable.from(bytes))).replayed, true);
  await assert.rejects(media.importMedia(edit.editId, { ...input, operationId: 'stale' }, Readable.from(bytes)), { reason: 'revision_conflict' });
  await assert.rejects(media.importMedia(edit.editId, { ...input, operationId: 'broken', expectedRevision: 1 }, Readable.from(bytes.subarray(0, 5))), { reason: 'media_size_mismatch' });
  const read = async () => parseHTML(await fs.readFile(path.join(store.workDir(edit.editId), 'index.html'), 'utf8')).document;
  let document = await read();
  const image = document.querySelector('img');
  assert.equal(image.getAttribute('data-beeftv-asset-id'), input.assetId);
  assert.equal(image.getAttribute('data-label'), input.title);
  const name = document.querySelector('meta[name="beeftv-asset-name"]');
  assert.equal(name.getAttribute('data-label'), input.sourceFileName);
  assert.equal(name.getAttribute('content'), image.getAttribute('src'));
  assert.match(image.getAttribute('src'), /^assets\/library\/[a-f0-9]{64}\.png$/, 'original name never becomes a disk path');
  assert.equal(image.getAttribute('data-duration'), '5');
  assert.equal(image.getAttribute('data-start'), '0');
  assert.ok(image.getAttribute('data-hf-id'));
  assert.deepEqual(await fs.readFile(path.join(store.workDir(edit.editId), image.getAttribute('src'))), bytes);
  const second = await media.importMedia(edit.editId, { ...input, operationId: 'import_second', expectedRevision: 1 }, Readable.from(bytes));
  assert.equal(second.result.start, 5);
  assert.equal((await read()).querySelectorAll('img').length, 2);
  assert.equal((await read()).querySelectorAll('meta[name="beeftv-asset-name"]').length, 1, 'one name per content-addressed resource');
  const owned = await gateway.open(edit.editId);
  await owned.history.flush();
  assert.equal(owned.history.list().length, 2, 'Rejected or replayed imports create no history entry');
  await store.transaction(edit.editId, { operationId: 'undo_import', expectedRevision: 2, requestKey: 'undo' }, async () => {
    const response = await owned.studio.app.request(`/api/projects/${edit.editId}/history/step`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ direction: 'back' }),
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.ok, true, JSON.stringify(result));
  });
  document = await read();
  assert.equal(document.querySelectorAll('img').length, 1);
  document.querySelector('img').remove();
  assert.equal(document.querySelector('meta[name="beeftv-asset-name"]').getAttribute('data-label'), input.sourceFileName,
    'source identity survives deletion of its last timeline clip');
  assert.deepEqual(await fs.readdir(path.join(store.editDir(edit.editId), 'incoming')), []);
});

test('pool imports are durable and visible before placement, and later placement reuses the same media', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-media-pool-'));
  const store = createProjectStore(root);
  const edit = await store.ensure('pool_test');
  const project = store.workDir(edit.editId);
  await initializeProject(project);
  const gateway = createStudioGateway(store);
  t.after(async () => { await gateway.close(); await fs.rm(root, { recursive: true, force: true }); });
  const media = createLibraryMedia(store, gateway);
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aA9sAAAAASUVORK5CYII=', 'base64');
  const input = { assetId: 'image-in-pool', resourceId: 'image-original', title: '测试图像', sourceFileName: '原始素材.png',
    kind: 'image', mimeType: 'image/png', size: bytes.length, width: 1, height: 1,
    addToTimeline: false, operationId: 'pool_import', expectedRevision: 0 };
  const read = async () => parseHTML(await fs.readFile(path.join(project, 'index.html'), 'utf8')).document;
  const before = (await read()).querySelector('[data-composition-id]');
  const { revision, result } = await media.importMedia(edit.editId, input, Readable.from(bytes));
  assert.equal(revision, 1);
  assert.equal(result.clipId, null);
  assert.equal(result.start, null);
  assert.deepEqual(await fs.readFile(path.join(project, result.file)), bytes);
  const fromPool = await read();
  assert.equal(fromPool.querySelectorAll('.clip').length, 0);
  const composition = fromPool.querySelector('[data-composition-id]');
  for (const name of ['data-duration', 'data-width', 'data-height']) {
    assert.equal(composition.getAttribute(name), before.getAttribute(name));
  }
  const source = fromPool.querySelector('meta[name="beeftv-asset-name"]');
  assert.equal(source.getAttribute('content'), result.file);
  assert.equal(source.getAttribute('data-label'), input.sourceFileName);
  assert.equal(source.getAttribute('data-beeftv-resource-id'), input.resourceId);
  assert.equal((await media.importMedia(edit.editId, input, Readable.from(bytes))).replayed, true);
  const owned = await gateway.open(edit.editId);
  const response = await owned.studio.app.request(`/api/projects/${edit.editId}`);
  assert.equal(response.status, 200);
  assert.ok((await response.json()).files.includes(result.file), 'the iframe lists a pool-only import');
  const added = await media.importMedia(edit.editId, { ...input, addToTimeline: true, operationId: 'place_import', expectedRevision: 1 }, Readable.from(bytes));
  const clip = (await read()).getElementById(added.result.clipId);
  assert.equal(clip.getAttribute('src'), result.file);
  assert.deepEqual(await fs.readdir(path.join(project, 'assets', 'library')), [path.basename(result.file)]);
});

test('video imports use measured audio stream presence for HyperFrames', { skip: !process.env.PRODUCER_FFMPEG_PATH || !process.env.PRODUCER_FFPROBE_PATH }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'beeftv-library-video-'));
  const store = createProjectStore(root);
  const edit = await store.ensure('library_video_test');
  await initializeProject(store.workDir(edit.editId));
  const gateway = createStudioGateway(store);
  t.after(async () => { await gateway.close(); await fs.rm(root, { recursive: true, force: true }); });
  const media = createLibraryMedia(store, gateway);
  for (const [index, hasAudio] of [false, true].entries()) {
    const source = path.join(root, `${index}.mp4`);
    await promisify(execFile)(process.env.PRODUCER_FFMPEG_PATH, [
      '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x96:d=1',
      ...(hasAudio ? ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:a', 'aac', '-shortest'] : ['-an']),
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', source,
    ], { windowsHide: true, timeout: 12_000 });
    const video = await fs.readFile(source);
    const id = `video_${index}`;
    const receipt = await media.importMedia(edit.editId, {
      assetId: id, resourceId: id, title: id, kind: 'video', mimeType: 'video/mp4', size: video.length,
      durationMs: 1000, width: 64, height: 96, operationId: id, expectedRevision: index,
    }, Readable.from(video));
    const { document } = parseHTML(await fs.readFile(path.join(store.workDir(edit.editId), 'index.html'), 'utf8'));
    assert.equal(document.getElementById(receipt.result.clipId).getAttribute('data-has-audio'), String(hasAudio));
    assert.deepEqual(await fs.readFile(path.join(store.workDir(edit.editId), receipt.result.file)), video);
  }
});
