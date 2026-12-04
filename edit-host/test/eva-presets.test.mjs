import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { parseHTML } from 'linkedom';
import puppeteer from 'puppeteer-core';
import { createProjectStore } from '../project-store.mjs';
import { createStudioGateway } from '../studio-gateway.mjs';
import { assembleProductTimeline } from '../studio-product-source.mjs';
import { initializeProject } from '../starter.mjs';
import { savedExport } from '../saved-exports.mjs';

async function example(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-eva-'));
  const store = createProjectStore(directory);
  const { editId } = await store.ensure('eva_presets');
  const work = store.workDir(editId);
  const gateway = createStudioGateway(store);
  t.after(async () => { await gateway.close(); await fs.rm(directory, { recursive: true, force: true }); });
  await initializeProject(work);
  const entry = path.join(work, 'index.html');
  const html = await fs.readFile(entry, 'utf8');
  const { document } = parseHTML(html);
  const base = document.querySelector('#main');
  base.setAttribute('data-width', '640');
  base.setAttribute('data-height', '360');
  base.setAttribute('data-duration', '10');
  base.innerHTML = '<div class="clip" id="existing" data-start="0" data-duration="10" data-track-index="0" style="position:absolute;inset:0;background:#154526"></div>';
  await fs.writeFile(entry, document.toString());
  const owned = await gateway.open(editId);
  const assemble = async (operationId, presets, timeline = {}) => (await store.transaction(editId, {
    operationId, expectedRevision: (await store.state(editId)).revision, requestKey: operationId,
  }, () => assembleProductTimeline(store, owned, editId, { presets, ...timeline }))).result;
  return { store, editId, entry, owned, work, assemble };
}

const cards = [
  { preset: 'eva-t01-keyword', start: 1, duration: 1.4, text: '关键概念' },
  { preset: 'eva-t13-chapter', start: 3, duration: 2.2, text: '章节二' },
  { preset: 'eva-t21-quote', start: 6, duration: 2.8, text: '把实拍内容留在画面中' },
];

test('EVA adds editable cards and reuses immutable sound without changing existing sources', async t => {
  const { entry, work, assemble } = await example(t);
  const originalSound = path.join(work, 'assets/sfx/sfx-pop.wav');
  await fs.mkdir(path.dirname(originalSound), { recursive: true });
  await fs.writeFile(originalSound, 'existing sound');
  const added = await assemble('add_eva', [...cards, { preset: 'eva-sfx-pop', start: 1, volume: .8 }]);
  assert.equal(added.duration, 10);
  assert.equal(added.clipIds.length, 4);
  const newer = await assemble('reuse_eva', [
    { preset: 'eva-sfx-pop', start: 3 },
    { preset: 'eva-sfx-pop', start: 6, duration: .3 },
  ]);
  assert.equal(newer.duration, 10);
  const source = await fs.readFile(entry, 'utf8');
  const { document } = parseHTML(source);
  assert.equal(document.querySelector('#existing').getAttribute('data-duration'), '10');
  assert.equal(document.querySelectorAll('script[data-mengyang-eva-motion]').length, 1);
  const graphics = [...document.querySelectorAll('#main [data-mengyang-eva-motion]')];
  assert.equal(graphics.length, 3);
  for (const [index, graphic] of graphics.entries()) {
    assert.equal(graphic.textContent, cards[index].text);
    assert.ok(graphic.hasAttribute('data-hf-id'));
    assert.equal(graphic.getAttribute('data-track-kind'), 'graphics');
    assert.equal(graphic.style.left, '6%');
    assert.equal(graphic.style.maxWidth, '41%');
    assert.ok(!graphic.style.inset);
  }
  const sounds = [...document.querySelectorAll('audio')];
  const files = sounds.map(sound => sound.getAttribute('src'));
  assert.equal(sounds[0].getAttribute('data-volume'), '0.35');
  assert.equal(sounds[1].getAttribute('data-volume'), '0.2');
  assert.equal(files[0], files[1]);
  assert.notEqual(files[1], files[2]);
  for (const file of new Set(files)) {
    const bytes = await fs.readFile(path.join(work, file));
    assert.equal(bytes.subarray(0, 4).toString(), 'RIFF');
    assert.equal(file, `assets/sfx/eva/eva-sfx-pop-${crypto.createHash('sha256').update(bytes).digest('hex')}.wav`);
    assert.equal(document.querySelectorAll(`meta[name="beeftv-asset-name"][content="${file}"]`).length, 1);
  }
  assert.equal(await fs.readFile(originalSound, 'utf8'), 'existing sound');
  await assert.rejects(assemble('blank', [{ preset: 'eva-t01-keyword', start: 1, text: ' ' }]), { reason: 'eva_text_required' });
  await assert.rejects(assemble('out_of_range', [{ preset: 'eva-t01-keyword', start: 9, text: '超出时间线' }]), { reason: 'invalid_eva_range' });
  assert.equal(await fs.readFile(entry, 'utf8'), source);
});

const chrome = process.env.BEEFTV_TEST_CHROME;
test('EVA entrances and exits seek both directions through the native Studio preview', { skip: !chrome }, async t => {
  const { store, editId, owned, assemble } = await example(t);
  const added = await assemble('add_eva', cards);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
  t.after(() => browser.close());
  const origin = 'http://127.0.0.1:5173';
  const { ticket } = owned.ticket(origin);
  const launch = await fetch(`${owned.origin}/__session`, { method: 'POST', headers: { Origin: origin }, body: new URLSearchParams({ ticket }), redirect: 'manual' });
  const [name, value] = launch.headers.get('set-cookie').split(';')[0].split('=');
  const page = await browser.newPage();
  await page.setCookie({ name, value, url: owned.origin });
  const beforePreview = await store.snapshot(editId);
  await page.goto(`${owned.origin}/api/projects/${editId}/preview`, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => window.__player?.renderSeek);
  const frame = async (id, time) => page.evaluate(({ id, time }) => {
    window.__player.renderSeek(time);
    const el = document.getElementById(id);
    const style = getComputedStyle(el);
    return { opacity: Number(style.opacity), visibility: style.visibility, transform: style.transform, baseVisibility: getComputedStyle(document.getElementById('existing')).visibility };
  }, { id, time });
  for (const [index, id] of added.clipIds.entries()) {
    const { start, duration } = cards[index];
    assert.equal((await frame(id, start - .1)).visibility, 'hidden');
    assert.equal((await frame(id, start + .5)).opacity, 1);
    const opening = await frame(id, start + .0334);
    assert.ok(opening.opacity > 0 && opening.opacity < 1, JSON.stringify(opening));
    assert.notEqual(opening.transform, 'none');
    const closing = await frame(id, start + duration - .06);
    assert.ok(closing.opacity > 0 && closing.opacity < 1, JSON.stringify(closing));
    assert.equal((await frame(id, start + duration + .1)).visibility, 'hidden');
    assert.equal((await frame(id, start + .5)).baseVisibility, 'visible');
  }
  assert.deepEqual(await store.snapshot(editId), beforePreview);
});

test('EVA’s normal MP4 export contains the editable overlay and sound cue', {
  skip: !chrome || process.env.BEEFTV_TEST_RENDER !== '1', timeout: 90_000,
}, async t => {
  process.env.HYPERFRAMES_BROWSER_PATH = chrome;
  process.env.PRODUCER_HEADLESS_SHELL_PATH = chrome;
  const { store, editId, owned, assemble } = await example(t);
  await assemble('add_eva', [cards[0], { preset: 'eva-sfx-pop', start: 1 }]);
  const revision = (await store.state(editId)).revision;
  const exported = await owned.render({ operationId: 'eva_render', expectedRevision: revision, fps: 12, quality: 'draft' });
  let output;
  for (let attempt = 0; attempt < 160; attempt++) {
    output = await savedExport(store, editId, exported.result.exportId);
    if (['complete', 'failed', 'cancelled'].includes(output.summary.status)) break;
    await delay(350);
  }
  assert.equal(output.summary.status, 'complete', output.summary.error);
  const runFile = promisify(execFile);
  const { stdout: encodedProbe } = await runFile(process.env.PRODUCER_FFPROBE_PATH || 'ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', output.file]);
  const probe = JSON.parse(encodedProbe);
  assert.equal(Number(probe.format.duration), 10);
  assert.equal(probe.streams.find(stream => stream.codec_type === 'video')?.height, 360);
  assert.ok(probe.streams.some(stream => stream.codec_type === 'audio'));
  const ffmpeg = process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
  async function pixel(time, x, y) {
    const { stdout } = await runFile(ffmpeg, ['-v', 'error', '-ss', String(time), '-i', output.file,
      '-vf', `format=rgb24,crop=1:1:${x}:${y}`, '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'], { encoding: 'buffer' });
    return [...stdout];
  }
  const hidden = await pixel(.5, 43, 34);
  const visible = await pixel(1.5, 43, 34);
  const content = await pixel(1.5, 300, 180);
  assert.ok(hidden[0] < 50 && content[0] < 50, 'content is visible away from the overlay');
  assert.ok(visible[0] > 180 && visible[1] > 200, `keyword’s lime color survives MP4 encoding: ${visible}`);
  const { stdout: pcm } = await runFile(ffmpeg, ['-v', 'error', '-i', output.file, '-vn', '-ac', '1', '-ar', '8000', '-f', 'f32le', 'pipe:1'], { encoding: 'buffer' });
  const peak = time => {
    let level = 0;
    for (let index = Math.round(time * 8000); index < (time + .07) * 8000; index++) {
      level = Math.max(level, Math.abs(pcm.readFloatLE(index * 4)));
    }
    return level;
  };
  assert.ok(peak(.5) < .005);
  assert.ok(peak(1) > .05, 'export must include the pop cue');
  assert.ok(peak(1.5) < .005);
});

test('EVA moves actual presenter pixels and wipes between real shots in preview and the normal MP4', {
  skip: !chrome || process.env.BEEFTV_TEST_RENDER !== '1', timeout: 120_000,
}, async t => {
  process.env.HYPERFRAMES_BROWSER_PATH = chrome;
  process.env.PRODUCER_HEADLESS_SHELL_PATH = chrome;
  const { store, editId, entry, work, owned, assemble } = await example(t);
  const ffmpeg = process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
  const runFile = promisify(execFile);
  const assets = [['outgoing', 'red', 400], ['incoming', 'blue', 700]];
  await Promise.all(assets.map(([name, color, tone]) => runFile(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', `color=${color}:s=640x360:r=24:d=5`,
    '-f', 'lavfi', '-i', `sine=frequency=${tone}:sample_rate=44100:duration=5`, '-c:v', 'libx264', '-preset', 'ultrafast',
    '-c:a', 'aac', '-shortest', path.join(work, 'assets', `${name}.mp4`)])));
  await assemble('source_shots', [], { videoClips: assets.map(([id], i) => ({ id, file: `assets/${id}.mp4`, duration: 5,
    start: i * 5, fit: 'contain', volume: .9 })) });
  const { document: before } = parseHTML(await fs.readFile(entry, 'utf8'));
  const presets = [
    { preset: 'eva-window-card', targetClipId: 'outgoing', start: 1, duration: 2 },
    { preset: 'eva-window-focus', targetClipId: 'outgoing', start: 3.12, duration: 1.6 },
    { preset: 'eva-transition-wipe', targetClipId: 'incoming', start: 5, duration: .4 },
    { preset: 'eva-window-circle', targetClipId: 'incoming', start: 6, duration: 2 },
    { preset: 'eva-t08-highlight', start: 1.3, duration: 1.5, text: '实拍要点' },
  ];
  await assert.rejects(assemble('off_boundary', [{ ...presets[2], start: 5.3 }]), { reason: 'invalid_eva_target' });
  await assert.rejects(assemble('overlap', [presets[0], { ...presets[1], start: 2.6 }]), { reason: 'invalid_eva_range' });
  const added = await assemble('native_video_treatments', presets);
  assert.equal(added.duration, 10);
  assert.equal(added.effects.length, presets.length);
  const { document: after } = parseHTML(await fs.readFile(entry, 'utf8'));
  for (const [id] of assets) assert.equal(after.getElementById(id).outerHTML, before.getElementById(id).outerHTML);
  for (const [index, clip] of added.effects.entries()) {
    assert.equal(clip.preset, presets[index].preset);
    assert.equal(clip.targetClipId, presets[index].targetClipId);
    assert.equal(after.getElementById(clip.id).getAttribute('data-track-kind'), 'graphics');
  }
  const wipe = after.getElementById(added.effects[2].id);
  assert.match(wipe.querySelector('img').getAttribute('src'), /^assets\/eva\/wipes\/outgoing-[0-9a-f]{64}\.jpg$/);

  const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
  t.after(() => browser.close());
  const origin = 'http://127.0.0.1:5173';
  const { ticket } = owned.ticket(origin);
  const launch = await fetch(`${owned.origin}/__session`, { method: 'POST', headers: { Origin: origin }, body: new URLSearchParams({ ticket }), redirect: 'manual' });
  const [name, value] = launch.headers.get('set-cookie').split(';')[0].split('=');
  const page = await browser.newPage();
  await page.setCookie({ name, value, url: owned.origin });
  await page.goto(`${owned.origin}/api/projects/${editId}/preview`, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => window.__player?.renderSeek);
  const live = (time, clipId) => page.evaluate(({ time, clipId }) => {
    window.__player.renderSeek(time);
    const style = getComputedStyle(document.getElementById(clipId));
    return { width: parseFloat(style.width), height: parseFloat(style.height), radius: parseFloat(style.borderRadius),
      fit: style.objectFit, wipe: style.clipPath };
  }, { time, clipId });
  assert.equal((await live(.4, 'outgoing')).width, 640);
  const card = await live(2, 'outgoing');
  assert.ok(card.width < 400 && card.radius === 0, JSON.stringify(card));
  assert.equal(card.fit, 'contain');
  assert.equal((await live(.4, 'outgoing')).width, 640);
  assert.ok((await live(3.9, 'outgoing')).width > card.width);
  assert.equal((await live(4.8, 'outgoing')).width, 640);
  assert.match((await live(5.2, 'incoming')).wipe, /inset\(0(?:px|%) 50%/);
  assert.equal((await live(5.5, 'incoming')).wipe, 'none');
  const circle = await live(7, 'incoming');
  assert.ok(circle.width < 200 && Math.abs(circle.width - circle.height) < 1);
  assert.equal(circle.fit, 'contain');
  assert.equal((await live(8.5, 'incoming')).width, 640);
  assert.equal((await live(7, 'incoming')).width, circle.width);
  await page.close();

  const revision = (await store.state(editId)).revision;
  const exported = await owned.render({ operationId: 'eva_full_mp4', expectedRevision: revision, fps: 12, quality: 'draft' });
  let output;
  for (let attempt = 0; attempt < 180; attempt++) {
    output = await savedExport(store, editId, exported.result.exportId);
    if (['complete', 'failed', 'cancelled'].includes(output.summary.status)) break;
    await delay(400);
  }
  assert.equal(output.summary.status, 'complete', output.summary.error);
  const { stdout: probes } = await runFile(process.env.PRODUCER_FFPROBE_PATH || 'ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', output.file]);
  assert.equal(Number(JSON.parse(probes).format.duration), 10);
  assert.ok(JSON.parse(probes).streams.some(stream => stream.codec_type === 'audio' && Number(stream.duration) >= 9.99));
  async function pixel(time, x, y) {
    const { stdout } = await runFile(ffmpeg, ['-v', 'error', '-ss', String(time), '-i', output.file,
      '-vf', `format=rgb24,crop=1:1:${x}:${y}`, '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'], { encoding: 'buffer' });
    return [...stdout];
  }
  const p = await Promise.all([pixel(4.9, 610, 180), pixel(5.19, 25, 180), pixel(5.19, 610, 180),
    pixel(5.5, 610, 180), pixel(2, 550, 180), pixel(2, 20, 180)]);
  assert.ok(p[0][0] > 225, p);
  assert.ok(p[1][2] > 225 && p[2][0] > 225, `native wipe encodes both real shots in one frame: ${JSON.stringify(p)}`);
  assert.ok(p[3][2] > 225, p);
  assert.ok(p[4][0] > 225 && p[5][0] < 50, `actual image changed size in the exporter: ${JSON.stringify(p)}`);
});
