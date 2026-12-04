import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readUsedTimelineMedia } from '../studio-used-media.mjs';

test('used inventory lists placed source once, recognizes nested render media, and leaves unused files out', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-used-media-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  for (const branch of ['assets/library', 'scenes/card/assets', 'scenes/unused']) {
    await fs.mkdir(path.join(directory, branch), { recursive: true });
  }
  const put = (file, content = '') => fs.writeFile(path.join(directory, file), content);
  await put('assets/library/real.mp4');
  await put('assets/library/reference.mp4');
  await put('scenes/card/assets/voice.wav');
  await put('scenes/card/assets/drawing.webp');
  await put('scenes/card/assets/backdrop.png');
  await put('scenes/card/assets/unused.jpg');
  await put('scenes/unused/sound.wav');
  await fs.link(path.join(directory, 'assets/library/real.mp4'), path.join(directory, 'scenes/card/assets/real.mp4'));
  await put('index.html', `
    <!doctype html><html><head><meta name="beeftv-asset-name" content="assets/library/real.mp4" data-label="口播原片.mp4"></head><body>
    <main data-composition-id="main">
      <video id="start" class="clip" data-start="0" src="assets/library/real.mp4" data-has-audio="true"></video>
      <video id="trim" class="clip" data-start="8" src="assets/library/real.mp4" data-has-audio="true" muted></video>
      <video id="unused" class="clip" data-start="5" src="assets/library/reference.mp4" data-hidden></video>
      <div id="card" class="clip" data-start="10" data-duration="4" data-playback-start="2" data-composition-src="scenes/card/scene.html"></div>
      <div id="caption" class="clip" data-start="11" data-track-kind="captions">真实字幕</div>
    </main></body></html>`);
  await put('scenes/card/scene.html', `
    <!doctype html><html><body><template>
      <style>.hero{background-image:url(assets/backdrop.png)}.missing{background-image:url(assets/unused.jpg)}</style>
      <main data-composition-id="card-scene">
        <section id="part" data-start="3" data-duration="1" class="hero">
          <audio src="assets/voice.wav" data-label="生成旁白"></audio><img src="assets/drawing.webp" alt="生成的插画">
          <audio src="assets/real.mp4"></audio>
        </section>
        <img src="assets/unused.jpg" data-start="0" data-duration="1">
        <audio src="https://test.example/external.wav"></audio>
      </main>
    </template></body></html>`);
  const index = await readUsedTimelineMedia({ workDir: () => directory }, 'used-fixture');
  assert.deepEqual(index.assets.map(item => [item.label, item.kind]), [
    ['口播原片.mp4', 'video'], ['生成旁白', 'audio'], ['生成的插画', 'image'], ['backdrop.png', 'image'],
  ]);
  const [video, voice] = index.assets;
  assert.equal(video.file, 'assets/library/real.mp4');
  assert.equal(video.paths.length, 2);
  assert.deepEqual(video.uses.map(use => [use.time, use.embeddedAudio, use.audioOnly]), [
    [0, true, false], [8, false, false], [11, false, true],
  ]);
  assert.deepEqual(voice.uses.map(use => [use.clipId, use.time, use.insideComposition]), [['card', 11, true]]);
  assert.deepEqual(index.graphics.map(item => [item.label, item.kind, item.parts]), [
    ['图文合成', 'composition', 1], ['真实字幕', 'caption', undefined],
  ]);
});
