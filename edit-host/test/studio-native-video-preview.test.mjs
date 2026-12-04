import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const client = fs.readFileSync(new URL('../studio-product-client.js', import.meta.url), 'utf8');
const origin = 'http://127.0.0.1:12345', editId = 'edit_fixture';
const prefix = '/__native/' + 'a'.repeat(64), preview = `/api/projects/${editId}/preview/`;
function fixture({ stalled = false, shortTimeouts = false } = {}) {
  const videos = [], draws = [], revoked = [], urls = [];
  let active = 0, maxActive = 0;
  class Video extends EventTarget {
    constructor() { super(); this.style = {}; this.readyState = 0; this.duration = 10; this.videoWidth = 1920; this.videoHeight = 1080; this.time = 0; videos.push(this); }
    load() { if (!this.src || stalled) return; queueMicrotask(() => { this.readyState = 2; this.dispatchEvent(new Event('loadeddata')); }); }
    set currentTime(time) { this.time = time; queueMicrotask(() => this.dispatchEvent(new Event('seeked'))); }
    get currentTime() { return this.time; }
    pause() { this.paused = true; }
    removeAttribute(key) { delete this[key]; }
    remove() { this.removed = true; active--; }
  }
  const document = { body: { appendChild() { active++; maxActive = Math.max(maxActive, active); } }, createElement(tag) {
    if (tag === 'video') return new Video();
    assert.equal(tag, 'canvas');
    return { width: 0, height: 0,
      getContext: () => ({ drawImage: (video, ...dimensions) => draws.push({ src: video.src, time: video.currentTime, dimensions }) }),
      toBlob: callback => queueMicrotask(() => callback(new Blob(['encoded-original-frame'], { type: 'image/jpeg' }))),
    };
  } };
  class LocalURL extends URL {
    static createObjectURL(blob) { assert.equal(blob.type, 'image/jpeg'); const url = `blob:frame-${urls.length}`; urls.push(url); return url; }
    static revokeObjectURL(url) { revoked.push(url); }
  }
  const window = { location: { origin, pathname: prefix + '/' }, __BEEFTV_EDIT__: { editId }, __BEEFTV_EDIT_ICONS__: {} };
  vm.runInNewContext(client, { window, parent: window, document, URL: LocalURL, DOMException, localStorage: { getItem: () => null }, Set, Map,
    setTimeout: (fn, delay) => setTimeout(fn, shortTimeouts ? Math.min(delay, 10) : delay), clearTimeout });
  return { preview: window.__BeeftvEditor.nativeVideoPreview, videos, draws, revoked, urls, maxActive: () => maxActive };
}

test('native decoder seeks real source times, returns image/filmstrip data and frees media on completion', async () => {
  const f = fixture();
  const result = await f.preview({ source: origin + prefix + preview + 'clip.mp4', sourceStart: 2, sourceRangeDuration: 4, frameCount: 3 });
  assert.deepEqual(f.draws.map(frame => frame.time), [2, 4, 6]);
  assert.ok(f.draws.every(frame => frame.src === origin + preview + 'clip.mp4'));
  assert.equal(result.value.kind, 'filmstrip'); assert.equal(result.value.urls.length, 3);
  assert.equal(result.weight, 320 * 180 * 4 * 3);
  assert.equal(f.videos[0].muted, true); assert.equal(f.videos[0].preload, 'auto');
  assert.equal(f.videos[0].paused, true); assert.equal(f.videos[0].removed, true); assert.equal(f.videos[0].src, undefined);
  assert.equal(f.revoked.length, 0); result.dispose(); assert.equal(f.revoked.length, 3);
});

test('asset poster uses a decoded original frame; concurrent work and frame count are bounded', async () => {
  const f = fixture();
  const results = await Promise.all(Array.from({ length: 4 }, () => f.preview({ source: preview + 'clip.mp4', sourceRangeDuration: 0, frameCount: 1 })));
  assert.deepEqual(f.draws.map(frame => frame.time), [0, 0, 0, 0], 'keep a real opening cover instead of seeking past it');
  assert.equal(f.maxActive(), 2); assert.ok(results.every(result => result.value.kind === 'image'));
  results.forEach(result => result.dispose());
  const bounded = await f.preview({ source: preview + 'clip.mp4', frameCount: 999 });
  assert.equal(bounded.value.urls.length, 6); assert.ok(f.draws.at(-1).time < 10); bounded.dispose();
});

test('foreign scopes fail before reading; cancellation and stalled decoding release media', async () => {
  const f = fixture();
  for (const source of ['https://external.invalid/video.mp4', origin + '/__native/' + 'b'.repeat(64) + preview + 'clip.mp4', '/api/projects/other/preview/clip.mp4']) {
    await assert.rejects(f.preview({ source }), /当前工程/);
  }
  assert.equal(f.videos.length, 0);
  const abort = new AbortController(); abort.abort();
  await assert.rejects(f.preview({ source: preview + 'clip.mp4' }, abort.signal), { name: 'AbortError' });
  assert.equal(f.videos.length, 0);
  const stalled = fixture({ stalled: true, shortTimeouts: true });
  await assert.rejects(stalled.preview({ source: preview + 'clip.mp4' }), /超时/);
  assert.equal(stalled.videos[0].removed, true);
  const waiting = fixture({ stalled: true });
  const controller = new AbortController();
  const task = waiting.preview({ source: preview + 'clip.mp4' }, controller.signal);
  await Promise.resolve(); controller.abort();
  await assert.rejects(task, { name: 'AbortError' }); assert.equal(waiting.videos[0].removed, true);
});
