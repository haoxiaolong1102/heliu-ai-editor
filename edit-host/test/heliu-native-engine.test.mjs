import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createProjectStore } from '../project-store.mjs';
import { createHeliuNativeEngine, parseHtmlToNativeDoc, serializeNativeDocToHtml } from '../heliu-native-engine.mjs';

test('HeliuNLE native engine parses, edits, saves fast JSON + synced HTML, and issues loopback media URLs without HyperFrames Studio', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'heliu-native-nle-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = createProjectStore(root);
  const edit = await store.ensure('proj_nle');
  const workDir = store.workDir(edit.editId);
  await fs.mkdir(path.join(workDir, 'assets', 'library'), { recursive: true });
  await fs.mkdir(path.join(workDir, 'assets', 'sfx'), { recursive: true });
  await fs.writeFile(path.join(workDir, 'assets', 'library', 'clip.mp4'), Buffer.from('00000018ftypmp42'));
  await fs.writeFile(path.join(workDir, 'assets', 'sfx', 'sfx-pop.wav'), Buffer.from('RIFF....WAVE'));

  const initialHtml = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
    <meta name="beeftv-asset-name" content="assets/library/clip.mp4" data-label="口播原片.mp4">
    </head><body>
    <div id="main" data-composition-id="main" data-start="0" data-duration="12" data-width="1080" data-height="1920" data-fps="30">
      <video id="v1" class="clip" src="assets/library/clip.mp4" data-start="0" data-duration="6" data-media-start="1.5" data-track-index="0" data-label="片段1" style="filter:brightness(1.07) contrast(0.96) saturate(1.03)"></video>
      <audio id="a1" class="clip" src="assets/library/clip.mp4" data-start="0" data-duration="6" data-media-start="1.5" data-track-index="51" data-track-kind="audio" data-volume="1"></audio>
      <audio id="s1" class="clip" src="assets/sfx/sfx-pop.wav" data-start="2" data-duration="0.5" data-track-index="52" data-track-kind="audio" data-volume="0.25"></audio>
      <div id="c1" class="clip" data-start="0.5" data-duration="2" data-track-kind="captions" data-timeline-role="subtitle">测试字幕</div>
      <div id="q1" class="clip" data-start="1" data-duration="2.5" data-track-kind="graphics">顶部金句</div>
      <div id="fx1" class="clip" data-start="2" data-duration="1.4" data-track-kind="graphics" data-heliu-renoise-motion="rn-fx-light-leak" data-heliu-renoise-params='{"accent":"#ff8a3d"}'></div>
    </div></body></html>`;
  await fs.writeFile(path.join(workDir, 'index.html'), initialHtml);

  const engine = createHeliuNativeEngine(store);
  t.after(() => engine.close());

  const doc = await engine.loadDocument(edit.editId);
  assert.equal(doc.engine, 'heliu-nle');
  assert.equal(doc.width, 1080);
  assert.equal(doc.height, 1920);
  assert.equal(doc.clips.length, 6);
  assert.equal(doc.clips.find(c => c.id === 'a1')?.kind, 'audio');
  assert.equal(doc.clips.find(c => c.id === 's1')?.kind, 'sfx');
  assert.equal(doc.clips.find(c => c.id === 'fx1')?.preset, 'rn-fx-light-leak');

  // Edit caption text and save directly
  const editedClips = doc.clips.map(c => (c.id === 'c1' ? { ...c, text: '修改后的字幕' } : c));
  const saved = await engine.saveDocument(edit.editId, { ...doc, clips: editedClips });
  assert.equal(saved.ok, true);
  assert.equal(saved.revision, 1);

  const reloaded = await engine.loadDocument(edit.editId);
  assert.equal(reloaded.revision, 1);
  assert.equal(reloaded.clips.find(c => c.id === 'c1')?.text, '修改后的字幕');

  const syncedHtml = await fs.readFile(path.join(workDir, 'index.html'), 'utf8');
  assert.match(syncedHtml, /修改后的字幕/);

  // Verify direct loopback media server serves Range bytes without HyperFrames
  const mediaBase = await engine.issueMediaBaseUrl(edit.editId);
  const res = await fetch(`${mediaBase}/media/assets/library/clip.mp4`, { headers: { Range: 'bytes=0-11' } });
  assert.equal(res.status, 206);
  assert.match(await res.text(), /ftyp/);

  // Direct roundtrip sanity
  const parsedAgain = parseHtmlToNativeDoc(serializeNativeDocToHtml(reloaded, syncedHtml), { editId: edit.editId, projectId: 'proj_nle', revision: 1 });
  assert.equal(parsedAgain.clips.length, 6);
});
