import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { warmStudioPreviewRuntime } from '../studio-preview-warmup.mjs';

const scheduler = 'function schedule(E,u,Pa,Nc,fr,ro){!E||!Pa(E.el)||(Nc.set(E.el,u),fr.get(E.el)!==!0&&(fr.set(E.el,!0),ro(E.el)))}';

test('preview preloader seeks the next clip to its actual source in-point', () => {
  const run = vm.runInNewContext(`(${warmStudioPreviewRuntime(scheduler)})`);
  const first = { tagName: 'VIDEO', paused: false, currentTime: 13 };
  const next = { tagName: 'VIDEO', paused: true, currentTime: 0 };
  const predecessors = new WeakMap(), loaded = new WeakMap(), calls = [];
  const preload = video => { calls.push(video); };
  run({ el: next, mediaStart: 44.1 }, first, () => true, predecessors, loaded, preload);
  assert.equal(next.currentTime, 44.1);
  assert.equal(first.currentTime, 13);
  assert.equal(predecessors.get(next), first);
  assert.deepEqual(calls, [next]);
  run({ el: next, mediaStart: 44.1 }, first, () => true, predecessors, loaded, preload);
  assert.deepEqual(calls, [next]);
});

test('leaves active video, audio, errors and other runtime layouts alone', () => {
  const run = vm.runInNewContext(`(${warmStudioPreviewRuntime(scheduler)})`);
  for (const attributes of [{ paused: false }, { seeking: true }, { tagName: 'AUDIO' }, { error: true }]) {
    const el = { tagName: 'VIDEO', paused: true, currentTime: 1, ...attributes };
    run({ el, mediaStart: 20 }, {}, () => true, new WeakMap(), new WeakMap(), () => {});
    assert.equal(el.currentTime, 1);
  }
  assert.equal(warmStudioPreviewRuntime('unknown runtime'), 'unknown runtime');
  assert.equal(warmStudioPreviewRuntime(scheduler + scheduler), scheduler + scheduler);
});
