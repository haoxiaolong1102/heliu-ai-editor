import assert from 'node:assert/strict';
import test from 'node:test';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { parseHTML } from 'linkedom';
import { applyFineCut, compileFineCut, compileTranscriptCut } from '../fine-cut.mjs';
import { createProjectStore } from '../project-store.mjs';

const file = 'assets/voice.mp4';
const html = `<!doctype html><html><head><title>Editor fixture</title></head><body><main data-composition-id="main" data-duration="14">
  <video id="p1" class="clip" src="${file}" data-start="0" data-duration="10" data-track-index="0" data-media-start="5" data-volume=".66" style="transform:scale(1.2)" data-beeftv-asset-id="asset"></video>
  <video id="p2" class="clip" src="${file}" data-start="10" data-duration="4" data-track-index="0" data-media-start="20"></video>
  <div id="caption" class="clip caption" data-track-index="3" data-start="4" data-duration="4" style="color:red"><b>字幕原文</b></div>
  <div id="effect" class="clip" data-track-index="4" data-start="11" data-duration="2" style="opacity:.7">图形</div>
</main></body></html>`;
const cuts = [
  { clipId: 'p1', file, timelineStart: 2, timelineEnd: 3, sourceStart: 7, sourceEnd: 8 },
  { clipId: 'p1', file, timelineStart: 6, timelineEnd: 7.25, sourceStart: 11, sourceEnd: 12.25 },
];

test('single ripple compilation preserves all kept source and subtitle text, track order, style and bindings', () => {
  const compiled = compileFineCut(html, { cuts });
  const { document } = parseHTML(compiled.html);
  const videos = [...document.querySelectorAll('video')];
  assert.deepEqual(videos.map(node => ['data-start', 'data-duration', 'data-media-start'].map(name => Number(node.getAttribute(name)))),
    [[0, 2, 5], [2, 3, 8], [5, 2.75, 12.25], [7.75, 4, 20]]);
  assert.equal(videos[0].id, 'p1');
  assert.equal(new Set(videos.map(node => node.getAttribute('data-hf-id'))).size, 4);
  assert.ok(videos.slice(0,3).every(node => node.getAttribute('data-beeftv-asset-id') === 'asset'
    && node.getAttribute('data-volume') === '.66' && node.getAttribute('style') === 'transform:scale(1.2)'));
  const caption = document.getElementById('caption');
  assert.equal(caption.querySelector('b').textContent, '字幕原文');
  assert.equal(caption.getAttribute('style'), 'color:red');
  assert.equal(caption.getAttribute('data-start'), '3');
  assert.equal(caption.getAttribute('data-duration'), '2.75');
  const effect = document.getElementById('effect');
  assert.equal(effect.getAttribute('data-start'), '8.75');
  assert.equal(effect.getAttribute('style'), 'opacity:.7');
  assert.equal(compiled.duration, 11.75);
  assert.equal(compiled.removedSeconds, 2.25);
  assert.deepEqual(compiled.joins, [2, 5]);
});

test('refuse stale source coordinates, complete caption loss and overlapping non-caption tracks', () => {
  assert.throws(() => compileFineCut(html, { cuts: [{ ...cuts[0], sourceStart: 1 }] }), { reason: 'invalid_fine_cut' });
  assert.throws(() => compileFineCut(html, { cuts: [{ clipId: 'p1', file, timelineStart: 4, timelineEnd: 8, sourceStart: 9, sourceEnd: 13 }] }), { reason: 'invalid_fine_cut' });
  assert.throws(() => compileFineCut(html, { cuts: [{ clipId: 'p2', file, timelineStart: 11, timelineEnd: 12, sourceStart: 21, sourceEnd: 22 }] }), { reason: 'invalid_fine_cut' });
  assert.throws(() => compileFineCut(html.replace('id="p1"', 'id="p1" data-automation="{}"'), { cuts }), { reason: 'invalid_fine_cut' });
});

test('native transaction persists one version, and idempotent retries and stale revisions never recut', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'seal-fast-cut-test-'));
  try {
    const store = createProjectStore(dir);
    const { editId } = await store.ensure('fixture');
    await fs.writeFile(path.join(store.workDir(editId), 'index.html'), html);
    let opened = 0, closed = 0;
    const owned = { history: { beginWindow: async () => { opened++; return { close: async () => { closed++; } }; } } };
    const apply = options => store.transaction(editId, options, () => applyFineCut(store, owned, editId, { cuts }));
    const options = { operationId: 'fine1', expectedRevision: 0, requestKey: 'source-clip-v0' };
    const receipt = await apply(options);
    assert.equal(receipt.revision, 1);
    assert.equal(receipt.result.cuts, 2);
    assert.equal((await apply(options)).replayed, true);
    await assert.rejects(apply({ ...options, operationId: 'fine2' }), { reason: 'revision_conflict' });
    assert.deepEqual([opened, closed], [1, 1]);
    assert.equal((await store.state(editId)).revision, 1);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('word cut resolves a trimmed variable source offset at fixed speed and ripples real overlay, sound and caption tracks', () => {
  const layered = html.replace('data-media-start="5"', 'data-media-start="5" data-playback-rate="2"').replace('</main>', `
    <audio id="bed" class="clip" src="assets/music.wav" data-start="0" data-duration="14" data-track-index="5" data-volume=".2"></audio>
    <video id="overlay" class="clip" src="assets/broll.mp4" data-start="1" data-duration="4" data-media-start="99" data-track-index="6" muted></video>
    </main>`);
  const compiled = compileTranscriptCut(layered, { file, clipId: 'p1', words: { start: 9, end: 10.25, count: 1 }, lockedTracks: [] });
  assert.equal(compiled.removedSeconds, .625);
  assert.equal(compiled.duration, 13.375);
  assert.equal(compiled.join, 2);
  const { document } = parseHTML(compiled.html);
  function ranges(selector) {
    return [...document.querySelectorAll(selector)].map(node => ['data-start','data-duration','data-media-start'].map(name => Number(node.getAttribute(name))));
  }
  assert.deepEqual(ranges(`video[src="${file}"]`), [[0, 2, 5], [2, 7.375, 10.25], [9.375, 4, 20]]);
  assert.deepEqual(ranges('audio[src="assets/music.wav"]'), [[0, 2, 0], [2, 11.375, 2.625]]);
  assert.deepEqual(ranges('video[src="assets/broll.mp4"]'), [[1, 1, 99], [2, 2.375, 100.625]]);
  assert.equal(document.getElementById('caption').querySelector('b').textContent, '字幕原文');
  assert.deepEqual(ranges('#caption'), [[3.375, 4, 0]]);
  assert.throws(() => compileTranscriptCut(compiled.html, { file, clipId: 'p1', words: { start: 9, end: 10.25 }, lockedTracks: [] }),
    /已经被裁掉一部分/);
  assert.throws(() => compileTranscriptCut(layered, { file, clipId: 'p1', words: { start: 9, end: 10.25 }, lockedTracks: ['5'] }), /锁定轨道/);
  assert.throws(() => compileTranscriptCut(layered.replace('id="overlay"', 'id="overlay" data-automation="{}"'),
    { file, clipId: 'p1', words: { start: 9, end: 10.25 }, lockedTracks: [] }), /无法安全剪切/);
});
