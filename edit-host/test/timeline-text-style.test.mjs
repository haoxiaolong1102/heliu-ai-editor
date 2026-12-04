import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseHTML } from 'linkedom';
import puppeteer from 'puppeteer-core';
import { createProjectStore } from '../project-store.mjs';
import { createStudioGateway } from '../studio-gateway.mjs';
import { assembleProductTimeline } from '../studio-product-source.mjs';
import { initializeProject } from '../starter.mjs';
import { savedExport } from '../saved-exports.mjs';
import { styledTimelineText, timelineFadeAttributes } from '../timeline-text-style.mjs';

test('styled layers validate usable native motion and fades without executing text as markup', () => {
  const { document } = parseHTML('<div id="main" data-width="1920" data-height="1080"></div>');
  const root = document.getElementById('main');
  const cue = { treatment: 'documentary-emphasis', text: '第 4 次', accentText: '4', motion: { preset: 'soft-pop', frames: 8 } };
  const styled = styledTimelineText(cue, root, .6, 30);
  assert.equal(styled.lane, 36);
  assert.equal(styled.caption, false);
  assert.match(styled.style, /PingFang SC/);
  assert.match(styledTimelineText({ text: '怎么去', treatment: 'documentary-chapter' }, root, 1, 30).style, /Songti SC/);
  const partial = styledTimelineText({ text: '字幕', treatment: 'documentary-caption',
    style: 'color:#fff;font-family:"PingFang SC";background-color:#06142c' }, root, 1, 30);
  assert.match(partial.style, /position:absolute.*z-index:40.*bottom:8%/);
  assert.match(partial.style, /color:#fff;font-family:"PingFang SC";background-color:#06142c$/);
  assert.equal(partial.fontFamily, '"PingFang SC"');
  assert.throws(() => styledTimelineText({ ...cue, caption: true }, root, .6, 30), { reason: 'invalid_text_treatment' });
  assert.throws(() => styledTimelineText({ ...cue, accentText: '5' }, root, .6, 30), { reason: 'invalid_text_accent' });
  assert.throws(() => styledTimelineText(cue, root, .2, 30), { reason: 'invalid_text_motion' });
  assert.throws(() => timelineFadeAttributes({ fadeIn: .4, fadeOut: .3 }, .6), { reason: 'invalid_clip_fade' });
  assert.deepEqual(timelineFadeAttributes({ fadeIn: .4, fadeOut: .6 }, 2), { 'data-fade-in': .4, 'data-fade-out': .6 });
});

test('native clip framing keeps untouched styles and matches preview and export', async t => {
  const pathRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-shot-framing-'));
  const store = createProjectStore(pathRoot);
  const gateway = createStudioGateway(store);
  t.after(async () => { await gateway.close(); await fs.rm(pathRoot, { recursive: true, force: true }); });
  const { editId } = await store.ensure('native_shot_framing');
  const work = store.workDir(editId);
  const entry = path.join(work, 'index.html');
  await initializeProject(work);
  const video = 'assets/split.mp4';
  const ffmpeg = process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
  const run = promisify(execFile);
  await run(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i',
    'color=blue:s=320x180:r=30:d=2,drawbox=x=0:y=0:w=160:h=180:color=red:t=fill',
    '-c:v', 'libx264', '-preset', 'ultrafast', path.join(work, video)]);
  const owned = await gateway.open(editId);
  const make = (name, input, expectedRevision) => store.transaction(editId, {
    operationId: name, requestKey: name, expectedRevision,
  }, () => assembleProductTimeline(store, owned, editId, input));
  const base = { file: video, sourceStart: 0, duration: .6 };
  const initial = (await store.state(editId)).revision;
  const result = await make('compose-framing', { width: 288, height: 512,
    videoClips: [
      { ...base, id: 'left', reframe: { x: 0, y: 50 }, grade: { brightness: .8 } },
      { ...base, id: 'right', reframe: { x: 100, y: 50 } },
      { ...base, id: 'legacy', fit: 'contain' },
    ],
  }, initial);
  const newRevision = result.revision;
  const html = await fs.readFile(entry, 'utf8');
  const { document } = parseHTML(html);
  assert.equal(document.getElementById('legacy').getAttribute('style'),
    'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#090b10;z-index:1');
  assert.equal(document.getElementById('left').style.getPropertyValue('object-position'), '0% 50%');
  assert.equal(document.getElementById('left').style.getPropertyValue('filter'), 'brightness(0.8)');
  assert.equal(document.getElementById('right').style.getPropertyValue('object-position'), '100% 50%');
  assert.deepEqual(result.result.pictureLayers.map(({ id, sourceStart, reframe, grade }) => ({ id, sourceStart, reframe, grade })), [
    { id: 'left', sourceStart: 0, reframe: { x: 0, y: 50 }, grade: { brightness: .8 } },
    { id: 'right', sourceStart: 0, reframe: { x: 100, y: 50 }, grade: undefined },
  ]);
  for (const [fields, reason] of [
    [{ reframe: { x: '50', y: 50 } }, 'invalid_picture_reframe'],
    [{ reframe: { x: 0, y: 101 } }, 'invalid_picture_reframe'],
    [{ reframe: { x: 50, y: 50, zoom: 1 } }, 'invalid_picture_reframe'],
    [{ reframe: null }, 'invalid_picture_reframe'],
    [{ grade: { saturation: 1.4 } }, 'invalid_picture_grade'],
    [{ grade: { filter: 'url(example)' } }, 'invalid_picture_grade'],
  ]) {
    await assert.rejects(make('reject-framing', { videoClips: [{ ...base, ...fields }] }, newRevision), { reason });
  }
  await assert.rejects(make('stale-framing', { videoClips: [{ ...base, reframe: { x: 10, y: 50 } }] }, initial), { reason: 'revision_conflict' });
  assert.equal(await fs.readFile(entry, 'utf8'), html);
  assert.equal((await store.state(editId)).revision, newRevision);

  if (!process.env.HYPERFRAMES_BROWSER_PATH || process.env.BEEFTV_TEST_RENDER !== '1') return;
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
  const computed = await page.evaluate(() => ['left', 'right', 'legacy'].map(id => {
    const style = getComputedStyle(document.getElementById(id));
    return [style.objectFit, style.objectPosition, style.filter];
  }));
  assert.deepEqual(computed, [['cover', '0% 50%', 'brightness(0.8)'], ['cover', '100% 50%', 'none'], ['contain', '50% 50%', 'none']]);
  await page.close();

  const request = await owned.render({ operationId: 'render-framing', expectedRevision: newRevision, fps: 30, quality: 'draft' });
  let output;
  for (let attempt = 0; attempt < 130; attempt++) {
    output = await savedExport(store, editId, request.result.exportId);
    if (['complete', 'failed', 'cancelled'].includes(output.summary.status)) break;
    await delay(250);
  }
  assert.equal(output.summary.status, 'complete', output.summary.error);
  const pixel = async time => {
    const { stdout } = await run(ffmpeg, ['-v', 'error', '-ss', String(time), '-i', output.file, '-frames:v', '1',
      '-vf', 'crop=2:2:142:254', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { encoding: 'buffer' });
    return [...stdout.subarray(0, 3)];
  };
  const [left, right] = await Promise.all([.30, .90].map(pixel));
  assert.ok(left[0] > 170 && left[0] < 230 && left[2] < 25, `left crop and grade missing: ${left}`);
  assert.ok(right[2] > 220 && right[0] < 25, `right crop missing: ${right}`);
});

test('native project retains independent graphics, B-roll dissolve and a one-frame audio cue', async t => {
  const pathRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-timeline-style-'));
  const store = createProjectStore(pathRoot);
  const { editId } = await store.ensure('native_styling');
  const work = store.workDir(editId);
  const entry = path.join(work, 'index.html');
  const gateway = createStudioGateway(store);
  t.after(async () => { await gateway.close(); await fs.rm(pathRoot, { recursive: true, force: true }); });
  await initializeProject(work);
  const [mainFile, topFile, audioFile] = ['assets/main.mp4', 'assets/top.mp4', 'assets/tone.wav'];
  const ffmpeg = process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
  const run = promisify(execFile);
  await Promise.all([
    ...[[mainFile, 'blue'], [topFile, 'red']].map(([file, color]) => run(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', `color=${color}:s=320x180:r=30:d=3`,
      '-c:v', 'libx264', '-preset', 'ultrafast', path.join(work, file)])),
    run(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=440:d=3', path.join(work, audioFile)]),
  ]);
  const owned = await gateway.open(editId);
  const assemble = async (id, input) => (await store.transaction(editId, {
    operationId: id, expectedRevision: (await store.state(editId)).revision, requestKey: id,
  }, () => assembleProductTimeline(store, owned, editId, input))).result;
  await assemble('old-visual', { videoClips: [{ file: mainFile, id: 'old_main', duration: 3 },
    { file: topFile, id: 'old_overlay', track: 2, duration: 3 }] });
  await assemble('overlay-only', { replaceVideoClipIds: ['old_overlay'], videoClips: [
    { file: topFile, id: 'old_overlay', track: 2, start: .5, duration: 1 },
  ] });
  const interim = parseHTML(await fs.readFile(entry, 'utf8')).document;
  assert.equal(interim.getElementById('old_main').getAttribute('data-duration'), '3');
  assert.equal(interim.getElementById('old_overlay').getAttribute('data-start'), '0.5');
  const result = await assemble('native-style', {
    width: 320, height: 180, replaceVideoClipIds: ['old_overlay'],
    videoClips: [{ id: 'speaker', file: mainFile, start: 0, duration: 3 },
      { id: 'b_roll', file: topFile, start: 0, duration: 1, track: 1, fadeOut: 8 / 30 }],
    audioClips: [{ file: audioFile, start: 0, duration: 3, fadeIn: .4, fadeOut: .6, volume: .08 },
      { file: audioFile, start: .2, duration: 1 / 30, trackIndex: 52, volume: .2 }],
    textOverlays: [
      { text: '字幕内容\n两行显示', start: .2, duration: 2, treatment: 'documentary-caption' },
      { text: '怎么去', start: .2, duration: 1.3, treatment: 'documentary-chapter' },
      { text: '第 4 次', accentText: '4', start: 1, duration: 1.4, treatment: 'documentary-emphasis', motion: { preset: 'soft-pop', frames: 8 } },
    ],
  });
  const { document } = parseHTML(await fs.readFile(entry, 'utf8'));
  assert.deepEqual(result.removedVideoClipIds, ['old_overlay']);
  assert.equal(document.getElementById('old_main'), null);
  assert.equal(document.getElementById('old_overlay'), null);
  assert.deepEqual(result.textLayers.map(row => row.track), [40, 34, 36]);
  assert.equal(document.getElementById(result.textLayers[0].id).getAttribute('data-timeline-role'), 'subtitle');
  assert.equal(document.getElementById(result.textLayers[2].id).textContent, '第 4 次');
  assert.equal(document.getElementById(result.textLayers[2].id).getAttribute('data-beeftv-template-text'), 'true');
  assert.equal(Number(document.getElementById('b_roll').getAttribute('data-mengyang-visual-fade-out')), 8 / 30);
  assert.match(document.getElementById('b_roll').getAttribute('style'), /z-index:2/);
  const [bed, cue] = document.querySelectorAll('audio.clip');
  assert.equal(bed.getAttribute('data-fade-in'), '0.4');
  assert.equal(bed.getAttribute('data-fade-out'), '0.6');
  assert.equal(Number(cue.getAttribute('data-duration')), 1 / 30);
  assert.equal(result.duration, 3);

  if (!process.env.HYPERFRAMES_BROWSER_PATH || process.env.BEEFTV_TEST_RENDER !== '1') return;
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
  const states = await page.evaluate(id => {
    const values = (time, clip) => {
      window.__player.renderSeek(time);
      return [Number(getComputedStyle(clip).opacity), getComputedStyle(clip).transform];
    };
    const text = document.getElementById(id);
    const bRoll = document.getElementById('b_roll');
    const [, textScaleStart] = values(1.04, text);
    const [, textScaleEnd] = values(1.36, text);
    const [fadeFull] = values(.6, bRoll);
    const [fadeHalf] = values(26 / 30, bRoll);
    const [fadeFullAgain] = values(.6, bRoll);
    return { textScaleStart, textScaleEnd, fadeFull, fadeHalf, fadeFullAgain, accent: text.querySelector('span')?.textContent };
  }, result.textLayers[2].id);
  assert.equal(states.accent, '4');
  assert.notEqual(states.textScaleStart, states.textScaleEnd);
  assert.ok(states.fadeHalf > .3 && states.fadeHalf < .7, JSON.stringify(states));
  assert.equal(states.fadeFull, 1);
  assert.equal(states.fadeFullAgain, 1);
  await page.close();

  const request = await owned.render({ operationId: 'native_style_render', expectedRevision: (await store.state(editId)).revision, fps: 30, quality: 'draft' });
  let output;
  for (let attempt = 0; attempt < 130; attempt++) {
    output = await savedExport(store, editId, request.result.exportId);
    if (['complete', 'failed', 'cancelled'].includes(output.summary.status)) break;
    await delay(250);
  }
  assert.equal(output.summary.status, 'complete', output.summary.error);
  const framePixel = async time => {
    const { stdout } = await run(ffmpeg, ['-v', 'error', '-ss', String(time), '-i', output.file,
      '-frames:v', '1', '-vf', 'crop=2:2:250:150', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { encoding: 'buffer' });
    return [...stdout.subarray(0, 3)];
  };
  const [[redIn, , blueIn], [redMix, , blueMix], [redOut, , blueOut]] = await Promise.all([.60, 26 / 30, 1.35].map(framePixel));
  assert.ok(redIn > 220 && blueIn < 25 && redOut < 25 && blueOut > 220);
  assert.ok(redMix > 80 && blueMix > 80, `Not an actual overlay dissolve: ${redMix}, ${blueMix}`);
  const audioMean = async (start, length) => {
    const { stderr } = await run(ffmpeg, ['-v', 'info', '-ss', String(start), '-i', output.file,
      '-t', String(length), '-vn', '-af', 'volumedetect', '-f', 'null', '-']);
    return Number(/mean_volume: (-?[\d.]+) dB/.exec(stderr)?.[1]);
  };
  const [middle, startFade, endFade, clickLevel] = await Promise.all([
    audioMean(.8, .15), audioMean(.04, .075), audioMean(2.88, .075), audioMean(.202, .025),
  ]);
  assert.ok(middle > startFade + 6 && middle > endFade + 6, `Fade did not reach export: ${middle}, ${startFade}, ${endFade}`);
  assert.ok(clickLevel > middle + 5, `One-frame audio cue did not reach export: ${clickLevel}, ${middle}`);
});
