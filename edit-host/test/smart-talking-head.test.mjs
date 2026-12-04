import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { parseHTML } from 'linkedom';
import { ensureHfIds } from '../hyperframes.mjs';
import { createProjectStore } from '../project-store.mjs';
import { createStudioGateway } from '../studio-gateway.mjs';

const run = promisify(execFile);
const suffix = '/api/beeftv/smart-talking-head';
const source = 'assets/subject.mp4';
const near = (actual, expected) => assert.ok(Math.abs(Number(actual) - expected) < .025, `expected ${expected}, got ${actual}`);

test('installed Studio one-click speech route ripples only current speech while preserving captions, overlapping cutaways and source clocks', {
  skip: !process.env.PRODUCER_FFMPEG_PATH,
}, async t => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-smart-speech-'));
  const store = createProjectStore(temporary);
  const { editId } = await store.ensure('smart-speech');
  const work = store.workDir(editId);
  const gateway = createStudioGateway(store);
  t.after(async () => { await gateway.close(); await fs.rm(temporary, { recursive: true, force: true }); });
  await fs.mkdir(path.join(work, 'assets'), { recursive: true });
  await run(process.env.PRODUCER_FFMPEG_PATH, [
    '-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'color=s=160x90:r=30:d=4',
    '-f', 'lavfi', '-i', "aevalsrc=if(between(t\\,1.25\\,2.5)\\,0\\,0.2*sin(2*PI*440*t)):s=48000:d=4",
    '-c:v', 'libx264', '-c:a', 'aac', '-shortest', path.join(work, source),
  ]);
  const original = ensureHfIds(`<!doctype html><html><head></head><body><div id="main" data-composition-id="main"
    data-width="160" data-height="90" data-fps="30" data-duration="4">
    <video id="speech" class="clip" src="${source}" data-track-index="0" data-start="0" data-duration="4" data-media-start="0"
      data-has-audio="true" data-beeftv-asset-id="raw" data-volume=".83" style="transform:scale(1.1)"></video>
    <video id="cutaway" class="clip" src="${source}" data-track-index="4" data-start="2.70" data-duration=".5" data-media-start=".25"
      data-volume=".6" muted style="object-fit:contain"></video>
    <div id="spoken" class="clip caption" data-track-index="20" data-start="2.65" data-duration=".4" style="color:red"><b>人工字幕</b></div>
    <div id="across" class="clip caption" data-track-index="20" data-start="1.18" data-duration="1.45">保留原字</div>
    <audio id="dialogue" class="clip" src="${source}" data-track-index="51" data-start="2.70" data-duration=".5" data-media-start="2.7"></audio>
  </div></body></html>`);
  const entry = path.join(work, 'index.html');
  await fs.writeFile(entry, original);
  const owned = await gateway.open(editId);
  const parentOrigin = 'wails://wails';
  const { ticket } = owned.ticket(parentOrigin);
  const launch = await fetch(`${owned.origin}/__session`, { method: 'POST', headers: { Origin: parentOrigin },
    body: new URLSearchParams({ ticket }), redirect: 'manual' });
  assert.equal(launch.status, 303);
  const native = launch.headers.get('location').split('/#')[0];
  async function post(route, operation, revision, body) {
    const response = await fetch(`${owned.origin}${native}${route}`, { method: 'POST', headers: {
      Origin: owned.origin, 'Content-Type': 'application/json', 'X-Beeftv-Operation': operation,
      'X-Beeftv-Edit-Revision': String(revision),
    }, body: JSON.stringify(body) });
    assert.equal(response.status, 200);
    return response.json();
  }
  const result = await post(suffix, 'first_cut', 0, { mode: 'full' });
  assert.equal(result.pauseCount, 1);
  near(result.duration, 2.97);
  const changed = await fs.readFile(entry, 'utf8');
  const { document } = parseHTML(changed);
  const clips = [...document.querySelectorAll('video[data-track-index="0"]')];
  assert.equal(clips.length, 2);
  assert.equal(clips[0].id, 'speech');
  near(clips[1].getAttribute('data-media-start'), 2.39);
  assert.ok(clips.every(clip => clip.getAttribute('data-has-audio') === 'true' && clip.getAttribute('data-volume') === '.83'
    && clip.getAttribute('style') === 'transform:scale(1.1)' && clip.getAttribute('data-beeftv-asset-id') === 'raw'));
  const cutaway = document.getElementById('cutaway');
  assert.equal(cutaway.getAttribute('data-track-index'), '4');
  assert.equal(cutaway.getAttribute('data-media-start'), '.25');
  assert.equal(cutaway.getAttribute('style'), 'object-fit:contain');
  assert.ok(cutaway.hasAttribute('muted'));
  near(cutaway.getAttribute('data-start'), 1.67);
  assert.equal(cutaway.getAttribute('data-duration'), '.5');
  const spoken = document.getElementById('spoken');
  near(spoken.getAttribute('data-start'), 1.62);
  assert.equal(spoken.querySelector('b').textContent, '人工字幕');
  assert.equal(spoken.getAttribute('style'), 'color:red');
  const across = document.getElementById('across');
  near(across.getAttribute('data-start'), 1.18);
  near(across.getAttribute('data-duration'), .42);
  assert.equal(across.textContent, '保留原字');
  const dialogue = document.getElementById('dialogue');
  near(dialogue.getAttribute('data-start'), 1.67);
  assert.equal(dialogue.getAttribute('data-media-start'), '2.7');

  const repeated = await post(suffix, 'second_cut', 1, { mode: 'full' });
  assert.equal(repeated.pauseCount, 0);
  assert.equal(await fs.readFile(entry, 'utf8'), changed);
  assert.equal((await store.state(editId)).revision, 1);

  await post(`/api/projects/${editId}/history/step`, 'undo_cut', 1, { direction: 'back' });
  assert.equal(await fs.readFile(entry, 'utf8'), original);
  const current = await fs.readFile(entry, 'utf8');
  const protectedSource = current.replace('data-start="2.70" data-duration=".5" data-media-start=".25"',
    'data-start="1.80" data-duration=".5" data-media-start=".25"');
  assert.notEqual(protectedSource, current);
  await fs.writeFile(entry, protectedSource);
  const protectedResult = await post(suffix, 'protected_cut', 2, { mode: 'full' });
  assert.equal(protectedResult.pauseCount, 0);
  assert.match(protectedResult.summary, /已有轨道/);
  assert.equal(await fs.readFile(entry, 'utf8'), protectedSource);

  await fs.writeFile(entry, original);
  const natural = await post(suffix, 'natural_cut', 2, { mode: 'natural-pauses' });
  assert.equal(natural.pauseCount, 1);
  near(natural.duration, 3.05);
  const naturalDocument = parseHTML(await fs.readFile(entry, 'utf8')).document;
  const naturalClips = [...naturalDocument.querySelectorAll('video[data-track-index="0"]')];
  assert.equal(naturalClips.length, 2);
  near(naturalClips[0].getAttribute('data-duration'), 1.40);
  near(naturalClips[1].getAttribute('data-media-start'), 2.35);
  assert.equal(naturalDocument.querySelector('[data-smart-bg],[data-smart-pkg]'), null);
});
