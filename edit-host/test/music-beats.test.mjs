import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectMusicOnsets } from '../music-beats.mjs';

test('measured music hits follow actual pulses and stay separate from silence', () => {
  const rate = 8000;
  const source = Buffer.alloc(rate * 9 * 2);
  for (let t = .25; t < 8.9; t += .5) {
    const start = Math.round(t * rate);
    for (let i = 0; i < 320; i++) {
      source.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 125 / rate) * 20000 * (1 - i / 320)), (start + i) * 2);
    }
  }
  const measured = detectMusicOnsets(source);
  assert.ok(Math.abs(measured.estimatedBpm - 120) <= 1);
  assert.ok(measured.pulseConfidence >= .7);
  assert.equal(measured.onsets.length, 18);
  assert.ok(measured.onsets.every(({ offset }, i) => Math.abs(offset - (.25 + i * .5)) <= .02));
  assert.deepEqual(detectMusicOnsets(Buffer.alloc(source.length)), { estimatedBpm: null, pulseConfidence: 0, onsets: [] });
});
