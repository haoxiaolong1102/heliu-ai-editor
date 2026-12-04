import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { parseHTML } from 'linkedom';
import puppeteer from 'puppeteer-core';
import { createProjectStore } from '../project-store.mjs';
import { createStudioGateway } from '../studio-gateway.mjs';
import { assembleProductTimeline } from '../studio-product-source.mjs';
import { initializeProject } from '../starter.mjs';
import { savedExport } from '../saved-exports.mjs';
import { resolveShotcraftPush, SHOTCRAFT_PRESETS, SHOTCRAFT_PUSH_PRESET } from '../shotcraft-transition.mjs';

test('Shotcraft uses the adjacent incoming clip and rejects a missing pair or overlapping effect', () => {
  const { document } = parseHTML('<main><video id="a" data-start="0" data-duration="2"></video><video id="b" data-start="2" data-duration="3"></video></main>');
  const video = [...document.querySelectorAll('video')];
  const item = { targetClipId: 'b', start: 2 };
  const ranges = [];
  assert.equal(resolveShotcraftPush(item, video, ranges).previous.id, 'a');
  assert.throws(() => resolveShotcraftPush(item, video, ranges), { reason: 'invalid_shotcraft_range' });
  assert.throws(() => resolveShotcraftPush({ ...item, start: 2.1 }, video, []), { reason: 'invalid_shotcraft_target' });
  assert.throws(() => resolveShotcraftPush({ ...item, duration: 1.3 }, video, []), { reason: 'invalid_shotcraft_range' });
});

test('every style in the pinned Shotcraft transition gallery has its own native preset', async () => {
  const gallery = new URL('../../agent-host/skills/video-shotcraft/gallery/api/transitions.json', import.meta.url);
  const { cards } = JSON.parse(await fs.readFile(gallery, 'utf8'));
  const expected = cards.flatMap(card => card.styles.map(style => `shotcraft-${style.key}`)).sort();
  assert.equal(expected.length, 19);
  assert.deepEqual(Object.keys(SHOTCRAFT_PRESETS).sort(), expected);
});

test('assembler preserves exact video frame counts and keeps arbitrary subframe precision policy', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-frame-clock-'));
  const store = createProjectStore(directory);
  const { editId } = await store.ensure('frame_clock');
  const work = store.workDir(editId);
  const gateway = createStudioGateway(store);
  t.after(async () => { await gateway.close(); await fs.rm(directory, { recursive: true, force: true }); });
  await initializeProject(work);
  const file = 'assets/frames.mp4';
  await promisify(execFile)(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=32x32:r=30:d=51',
    '-c:v', 'libx264', '-preset', 'ultrafast', path.join(work, file)]);
  const owned = await gateway.open(editId);
  const assemble = async (operationId, input) => (await store.transaction(editId, {
    operationId, expectedRevision: (await store.state(editId)).revision, requestKey: operationId,
  }, () => assembleProductTimeline(store, owned, editId, input))).result;
  const read = async () => parseHTML(await fs.readFile(path.join(work, 'index.html'), 'utf8')).document;
  const result = await assemble('precise-frame-clock', { videoClips: [
    { file, start: 0, duration: 484 / 30, sourceStart: 42 / 30 },
    { file, duration: 270 / 30, sourceStart: 554 / 30 },
    { file, start: 754 / 30, duration: 305 / 30, sourceStart: 854 / 30 },
    { file, start: 1059 / 30, duration: 320 / 30, sourceStart: 1192 / 30 },
  ] });
  const document = await read();
  assert.equal(result.duration, 1379 / 30);
  assert.equal(Number(document.querySelector('#main').getAttribute('data-duration')), 1379 / 30);
  const videos = [...document.querySelectorAll('video.clip')];
  assert.equal(Number(videos[0].getAttribute('data-duration')), 484 / 30);
  assert.equal(Number(videos[1].getAttribute('data-start')), 484 / 30);
  assert.equal(Number(videos[3].getAttribute('data-media-start')), 1192 / 30);

  const withCaption = await assemble('overlay-preserves-clock', { textOverlays: [{ text: '试验文字', start: .31, duration: .23 }] });
  assert.equal(withCaption.duration, 1379 / 30);
  assert.equal(Number((await read()).querySelector('#main').getAttribute('data-duration')), 1379 / 30);

  const mixed = await assemble('legacy-subframe-clock', { videoClips: [{ file, start: 0.0404, duration: 0.7316, sourceStart: 0.0504 }] });
  const subframe = (await read()).querySelector('video.clip');
  assert.deepEqual(['data-start', 'data-duration', 'data-media-start'].map(key => subframe.getAttribute(key)), ['0.04', '0.732', '0.05']);
  assert.equal(mixed.duration, 0.772);
});

test('director sound cues create independently editable music and camera audio without extending picture', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-shotcraft-sound-'));
  const store = createProjectStore(directory);
  const { editId } = await store.ensure('shotcraft_sound');
  const work = store.workDir(editId);
  await initializeProject(work);
  const gateway = createStudioGateway(store);
  t.after(async () => { await gateway.close(); await fs.rm(directory, { recursive: true, force: true }); });
  const owned = await gateway.open(editId);
  const ffmpeg = process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
  const runFile = promisify(execFile);
  await runFile(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=128x128:d=4', '-f', 'lavfi', '-i', 'sine=440:d=4',
    '-c:v', 'libx264', '-c:a', 'aac', '-shortest', path.join(work, 'assets/camera.mp4')]);
  await runFile(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=220:d=4', path.join(work, 'assets/music.wav')]);
  const assemble = async (id, input) => (await store.transaction(editId, {
    operationId: id, expectedRevision: (await store.state(editId)).revision, requestKey: id,
  }, () => assembleProductTimeline(store, owned, editId, input))).result;
  const old = await assemble('old-music', { audioClips: [{ file: 'assets/music.wav', start: 2, duration: 4 }] });
  const result = await assemble('sound-design', {
    videoClips: [{ file: 'assets/camera.mp4', sourceStart: .5, duration: 3, volume: 0 }],
    replaceAudioClipIds: old.clipIds,
    audioClips: [
      { file: 'assets/camera.mp4', start: 0, sourceStart: .2, duration: 1, volume: .85, trackIndex: 52 },
      { file: 'assets/music.wav', start: 1.5, sourceStart: .3, duration: 1, volume: .3, trackIndex: 51 },
    ],
  });
  assert.equal(result.duration, 3);
  assert.deepEqual(result.removedAudioClipIds, old.clipIds);
  const { document } = parseHTML(await fs.readFile(path.join(work, 'index.html'), 'utf8'));
  assert.equal(document.querySelector('video.clip').getAttribute('data-volume'), '0');
  assert.deepEqual([...document.querySelectorAll('audio.clip')].map(node =>
    ['src', 'data-track-index', 'data-start', 'data-media-start', 'data-volume'].map(key => node.getAttribute(key))), [
    ['assets/camera.mp4', '52', '0', '0.2', '0.85'], ['assets/music.wav', '51', '1.5', '0.3', '0.3'],
  ]);
  const removed = await assemble('soundless-end', { videoClips: [{ file: 'assets/camera.mp4', duration: 2, volume: 0 }],
    replaceAudioClipIds: result.clipIds.slice(1) });
  assert.equal(removed.duration, 2);
  assert.equal(removed.removedAudioClipIds.length, 2);
});

test('all Shotcraft styles bind to an atomic video layout, render on seek, and allow replacement', {
  skip: !process.env.HYPERFRAMES_BROWSER_PATH || process.env.BEEFTV_TEST_RENDER !== '1', timeout: 90_000,
}, async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-shotcraft-variants-'));
  const store = createProjectStore(directory);
  const { editId } = await store.ensure('shotcraft_variants');
  const work = store.workDir(editId);
  await initializeProject(work);
  const gateway = createStudioGateway(store);
  t.after(async () => { await gateway.close(); await fs.rm(directory, { recursive: true, force: true }); });
  const owned = await gateway.open(editId);
  const runFile = promisify(execFile);
  const ffmpeg = process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
  const inputFiles = ['assets/pattern.mp4', 'assets/grid.mp4'];
  await Promise.all(inputFiles.map((name, i) => runFile(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i',
    i === 0 ? 'testsrc2=s=360x640:r=30:d=3.4' : 'smptebars=s=360x640:r=30:d=3.4',
    '-c:v', 'libx264', '-preset', 'ultrafast', path.join(work, name)])));
  const assemble = async (operationId, input) => (await store.transaction(editId, {
    operationId, expectedRevision: (await store.state(editId)).revision, requestKey: operationId,
  }, () => assembleProductTimeline(store, owned, editId, input))).result;
  const variants = Object.values(SHOTCRAFT_PRESETS);
  const presetInputs = variants.map(({ preset, duration }, i) => ({ preset, duration, targetClipId: `shot-${i + 1}`, start: (i + 1) * 3 }));
  const result = await assemble('all-styles', {
    width: 360, height: 640,
    videoClips: Array.from({ length: 20 }, (_, i) => ({ id: `shot-${i}`, file: inputFiles[i % 2], duration: 3, start: i * 3 })),
    presets: presetInputs,
  });
  assert.equal(result.duration, 60);
  assert.equal(result.effects.length, 19);
  for (const [index, effect] of result.effects.entries()) {
    assert.equal(effect.preset, presetInputs[index].preset);
    assert.equal(effect.targetClipId, presetInputs[index].targetClipId);
  }

  await runFile(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=440:d=4', path.join(work, 'assets/music.wav')]);
  const previousMusic = await assemble('original-music', { audioClips: [{ file: 'assets/music.wav', start: 60, duration: 4 }] });
  assert.equal(previousMusic.duration, 64);
  const trimmed = { file: 'assets/music.wav', start: 0, duration: 2 };
  await assert.rejects(() => assemble('invalid-music-replacement', {
    replaceAudioClipIds: [previousMusic.clipIds[0], 'shot-1'], audioClips: [trimmed],
  }), { reason: 'invalid_audio_replacement' });
  const music = await assemble('trimmed-music', { replaceAudioClipIds: previousMusic.clipIds, audioClips: [trimmed] });
  assert.deepEqual(music.removedAudioClipIds, previousMusic.clipIds);
  assert.equal(music.duration, 60);

  const initial = result.effects[0];
  const { document: before } = parseHTML(await fs.readFile(path.join(work, 'index.html'), 'utf8'));
  const oldId = before.getElementById(initial.id).getAttribute('data-hf-id');
  const revision = (await store.state(editId)).revision;
  const adjust = { replacePresetClipId: initial.id, presets: [{
    preset: 'shotcraft-circle-match-iris', targetClipId: initial.targetClipId, start: initial.start,
    duration: .92, anchorX: .39, anchorY: .61, accent: '#f3bc66',
  }] };
  await assert.rejects(() => assemble('reject-wrong-anchor', {
    ...adjust, presets: [{ ...adjust.presets[0], anchorX: 1.9 }],
  }), { reason: 'invalid_shotcraft_settings' });
  assert.equal((await store.state(editId)).revision, revision);
  const changed = await assemble('edit-in-place', adjust);
  const { document: after } = parseHTML(await fs.readFile(path.join(work, 'index.html'), 'utf8'));
  assert.equal(changed.effects[0].id, initial.id);
  assert.equal(after.getElementById(initial.id).getAttribute('data-hf-id'), oldId);
  assert.equal(after.querySelectorAll('[data-mengyang-shotcraft-motion]').length, 19);
  assert.deepEqual(JSON.parse(after.getElementById(initial.id).getAttribute('data-shotcraft-settings')),
    { anchorX: .39, anchorY: .61, accent: '#f3bc66' });
  for (const clip of before.querySelectorAll('video.clip')) assert.equal(after.getElementById(clip.id).outerHTML, clip.outerHTML);

  const browser = await puppeteer.launch({ executablePath: process.env.HYPERFRAMES_BROWSER_PATH, headless: true });
  t.after(() => browser.close());
  const origin = 'http://127.0.0.1:5173';
  const { ticket } = owned.ticket(origin);
  const launch = await fetch(`${owned.origin}/__session`, { method: 'POST', headers: { Origin: origin }, body: new URLSearchParams({ ticket }), redirect: 'manual' });
  const [name, value] = launch.headers.get('set-cookie').split(';')[0].split('=');
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setCookie({ name, value, url: owned.origin });
  await page.goto(`${owned.origin}/api/projects/${editId}/preview`, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => window.__player?.renderSeek);
  const rendered = await page.evaluate(effects => effects.map(({ id, start, duration }) => {
    const node = document.getElementById(id);
    window.__player.renderSeek(start + duration * .23);
    const capture = () => [...node.querySelectorAll('img,div,span,rect,path,ellipse,circle,text')].map(element =>
      [...element.attributes].filter(({ name }) => ['style', 'transform', 'opacity', 'd', 'r', 'rx'].includes(name)).map(({ value }) => value).join('|')).join('\n');
    const a = capture();
    window.__player.renderSeek(start + duration * .64);
    const b = capture();
    window.__player.renderSeek(start + duration + .03);
    const target = document.getElementById(node.dataset.mengyangShotcraftIncoming);
    return { changed: a !== b, afterTransform: target.style.transform, afterFilter: target.style.filter };
  }), [changed.effects[0], ...result.effects.slice(1)]);
  assert.deepEqual(errors, []);
  assert.ok(rendered.every(effect => effect.changed && !effect.afterTransform && !effect.afterFilter), JSON.stringify(rendered));
  const visibleFrames = new Set();
  for (const effect of result.effects.slice(1)) {
    await page.evaluate(time => window.__player.renderSeek(time), effect.start + effect.duration * .37);
    visibleFrames.add(createHash('sha256').update(await page.screenshot()).digest('hex'));
  }
  assert.equal(visibleFrames.size, 18, 'The 18 newly ported styles should all draw different native preview frames');
  await page.close();
});

test('Shotcraft moves both source panels in native preview and export while preserving the original clips', {
  skip: !process.env.HYPERFRAMES_BROWSER_PATH || process.env.BEEFTV_TEST_RENDER !== '1', timeout: 90_000,
}, async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-shotcraft-test-'));
  const store = createProjectStore(directory);
  const { editId } = await store.ensure('shotcraft_transition');
  const work = store.workDir(editId);
  const gateway = createStudioGateway(store);
  t.after(async () => { await gateway.close(); await fs.rm(directory, { recursive: true, force: true }); });
  await initializeProject(work);
  const entry = path.join(work, 'index.html');
  const owned = await gateway.open(editId);
  const runFile = promisify(execFile);
  const ffmpeg = process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
  const sources = [['outgoing', 'red'], ['incoming', 'blue']];
  await Promise.all(sources.map(([id, color]) => runFile(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', `color=${color}:s=360x640:r=30:d=2.3`,
    '-c:v', 'libx264', '-preset', 'ultrafast', path.join(work, 'assets', `${id}.mp4`)])));
  const assemble = async (operationId, input) => (await store.transaction(editId, {
    operationId, expectedRevision: (await store.state(editId)).revision, requestKey: operationId,
  }, () => assembleProductTimeline(store, owned, editId, input))).result;
  await assemble('shots', { width: 360, height: 640, videoClips: sources.map(([id], i) => ({ id, file: `assets/${id}.mp4`, duration: 2, start: i * 2, volume: 0 })) });
  const { document: legacy } = parseHTML(await fs.readFile(entry, 'utf8'));
  assert.equal(legacy.getElementById('incoming').getAttribute('data-has-audio'), 'false');
  assert.equal(legacy.getElementById('outgoing').getAttribute('data-has-audio'), 'false');
  // Older AI-assembled projects dropped this attribute. Export must still work
  // without silently changing the current timeline revision or authored markup.
  legacy.getElementById('outgoing').removeAttribute('data-has-audio');
  await fs.writeFile(entry, legacy.toString());
  const { document: before } = parseHTML(await fs.readFile(entry, 'utf8'));
  const result = await assemble('push', { presets: [{ preset: SHOTCRAFT_PUSH_PRESET, targetClipId: 'incoming', start: 2 }] });
  const { document: after } = parseHTML(await fs.readFile(entry, 'utf8'));
  assert.equal(result.duration, 4);
  assert.equal(result.effects[0].preset, SHOTCRAFT_PUSH_PRESET);
  for (const [id] of sources) assert.equal(after.getElementById(id).outerHTML, before.getElementById(id).outerHTML);
  const effect = after.getElementById(result.effects[0].id);
  assert.equal(effect.getAttribute('data-mengyang-shotcraft-outgoing'), 'outgoing');
  assert.match(effect.querySelector('[data-shotcraft-outgoing-frame]').getAttribute('data-shotcraft-frame'), /^assets\/shotcraft\/wipes\/outgoing-[0-9a-f]{64}\.jpg$/);

  const browser = await puppeteer.launch({ executablePath: process.env.HYPERFRAMES_BROWSER_PATH, headless: true });
  t.after(() => browser.close());
  const origin = 'http://127.0.0.1:5173';
  const { ticket } = owned.ticket(origin);
  const launch = await fetch(`${owned.origin}/__session`, { method: 'POST', headers: { Origin: origin }, body: new URLSearchParams({ ticket }), redirect: 'manual' });
  const [name, value] = launch.headers.get('set-cookie').split(';')[0].split('=');
  const page = await browser.newPage();
  await page.setCookie({ name, value, url: owned.origin });
  await page.goto(`${owned.origin}/api/projects/${editId}/preview`, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => window.__player?.renderSeek);
  const live = time => page.evaluate(({ time, id }) => {
    window.__player.renderSeek(time);
    const transition = document.getElementById(id);
    const shift = node => new DOMMatrix(getComputedStyle(node).transform).m42;
    return [shift(document.getElementById('incoming')), shift(transition.querySelector('[data-shotcraft-outgoing-frame]'))];
  }, { time, id: result.effects[0].id });
  assert.deepEqual(await live(1.8), [0, 0]);
  const offsets = await live(2.08);
  assert.ok(offsets[0] > 30 && offsets[1] < -30 && Math.abs(offsets[0] - offsets[1] - 640) < 1, JSON.stringify(offsets));
  assert.equal((await live(3))[0], 0);
  assert.equal((await live(1.8))[0], 0);
  assert.deepEqual(await live(2.08), offsets);
  await page.close();

  const exported = await owned.render({ operationId: 'shotcraft_render', expectedRevision: (await store.state(editId)).revision, fps: 30, quality: 'draft' });
  let output;
  for (let attempt = 0; attempt < 130; attempt++) {
    output = await savedExport(store, editId, exported.result.exportId);
    if (['complete', 'failed', 'cancelled'].includes(output.summary.status)) break;
    await delay(400);
  }
  assert.equal(output.summary.status, 'complete', output.summary.error);
  const manifest = JSON.parse(await fs.readFile(path.join(path.dirname(output.file), 'input.json'), 'utf8'));
  assert.notEqual(manifest.files['index.html'], manifest.renderFiles['index.html']);
  assert.equal(parseHTML(await fs.readFile(entry, 'utf8')).document.getElementById('outgoing').hasAttribute('data-has-audio'), false);
  async function pixel(time, y) {
    const { stdout } = await runFile(ffmpeg, ['-v', 'error', '-ss', String(time), '-i', output.file,
      '-vf', `format=rgb24,crop=1:1:180:${y}`, '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'], { encoding: 'buffer' });
    return [...stdout];
  }
  const [beforeCut, outgoingTop, incomingBottom, afterCut] = await Promise.all([pixel(1.9, 90), pixel(2.067, 90), pixel(2.067, 550), pixel(3, 90)]);
  assert.ok(beforeCut[0] > 225 && outgoingTop[0] > 225, JSON.stringify({ beforeCut, outgoingTop }));
  assert.ok(incomingBottom[2] > 225 && afterCut[2] > 225, JSON.stringify({ incomingBottom, afterCut }));
});
