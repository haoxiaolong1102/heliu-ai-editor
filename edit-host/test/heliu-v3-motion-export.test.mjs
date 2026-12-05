import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import { parseHtmlToNativeDoc, serializeNativeDocToHtml } from '../heliu-native-engine.mjs';
import { normalizeCardDimensions, buildEditorialCardHtml, buildEvaOrRenoiseOverlayHtml } from '../web-visual-studio.mjs';

test('normalizeCardDimensions preserves exact 9:16 and 16:9 aspect ratios for 4K sources without square cropping', () => {
  assert.deepEqual(normalizeCardDimensions(2160, 3840), { W: 1080, H: 1920 });
  assert.deepEqual(normalizeCardDimensions(3840, 2160), { W: 1920, H: 1080 });
  assert.deepEqual(normalizeCardDimensions(1080, 1920), { W: 1080, H: 1920 });
  assert.deepEqual(normalizeCardDimensions(1920, 1080), { W: 1920, H: 1080 });
});

test('parseHtmlToNativeDoc separates track=1 overlays into video-pip, bgm into kind=bgm, and EVA nodes into kind=eva', () => {
  const html = `<!doctype html><html><body>
    <div id="main" data-composition-id="main" data-width="2160" data-height="3840" data-fps="30" data-duration="20">
      <video id="m1" class="clip" src="assets/library/clip1.mp4" data-start="0" data-duration="10" data-track-index="0"></video>
      <img id="ov1" class="clip" src="assets/library/hook.png" data-start="0.5" data-duration="3.5" data-track-index="1" />
      <video id="ov2" class="clip" src="assets/library/card.mov" data-start="5" data-duration="3" data-track-index="1"></video>
      <div id="eva1" class="clip" data-start="6" data-duration="2.5" data-track-index="34" data-track-kind="graphics" data-mengyang-eva-motion="eva-t13-chapter">第一章</div>
      <audio id="bgm1" class="clip" src="assets/sfx/bgm-tech.mp3" data-start="0" data-duration="20" data-track-index="52"></audio>
      <audio id="sfx1" class="clip" src="assets/sfx/sfx-pop.ogg" data-start="0.5" data-duration="0.11" data-track-index="50"></audio>
    </div>
  </body></html>`;
  const doc = parseHtmlToNativeDoc(html, { editId: 'e1', projectId: 'p1', revision: 1 });
  assert.equal(doc.schemaVersion, 2);
  const byId = Object.fromEntries(doc.clips.map(c => [c.id, c]));
  assert.equal(byId.m1.trackId, 'video-main');
  assert.equal(byId.ov1.trackId, 'video-pip');
  assert.equal(byId.ov2.trackId, 'video-pip');
  assert.equal(byId.eva1.kind, 'eva');
  assert.equal(byId.eva1.preset, 'eva-t13-chapter');
  assert.equal(byId.bgm1.kind, 'bgm');
  assert.equal(byId.sfx1.kind, 'sfx');

  // Round-trip serialization preserves overlay track index and transparent background
  const outHtml = serializeNativeDocToHtml(doc, html);
  const { document: outDoc } = parseHTML(outHtml);
  assert.equal(outDoc.getElementById('ov1')?.getAttribute('data-track-index'), '1');
  assert.match(outDoc.getElementById('ov1')?.getAttribute('style') || '', /background:transparent/);
  assert.equal(outDoc.getElementById('bgm1')?.getAttribute('data-track-index'), '52');
  assert.equal(outDoc.getElementById('eva1')?.getAttribute('data-mengyang-eva-motion'), 'eva-t13-chapter');
});

test('all 6 curated genre-matched BGM tracks exist in edit-host/media/bgm', async () => {
  const bgmDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../media/bgm');
  const expected = ['bgm-tech.mp3', 'bgm-groove.mp3', 'bgm-chill.mp3', 'bgm-cinematic.mp3', 'bgm-suspense-pulse.mp3', 'bgm-vlog-sunny.mp3'];
  const sizes = new Set();
  for (const name of expected) {
    const st = await fs.stat(path.join(bgmDir, name));
    assert.ok(st.size > 100_000, `${name} should be a full mastered MP3`);
    sizes.add(st.size);
  }
  assert.ok(sizes.size >= 4, 'BGM tracks must be genuinely distinct files, not 6 copies of one track');
});

test('editorial cards and EVA kinetic overlays include deterministic window.renderAt spring clock', async () => {
  const cardHtml = await buildEditorialCardHtml({ template: 'feature-list', title: '测试标题', items: ['A', 'B'], width: 2160, height: 3840, duration: 4 });
  assert.match(cardHtml, /width:\s*1080px;\s*height:\s*1920px/);
  assert.match(cardHtml, /window\.renderAt\s*=/);
  assert.match(cardHtml, /window\.isHoldFrame\s*=/);

  const evaHtml = await buildEvaOrRenoiseOverlayHtml({ preset: 'eva-t13-chapter', text: '01 · 开场重点', width: 2160, height: 3840, duration: 2.5 });
  assert.match(evaHtml, /background:transparent/);
  assert.match(evaHtml, /window\.renderAt\s*=/);
});
