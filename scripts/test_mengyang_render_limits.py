import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

from mengyang_render_limits import EXTRACT, PATCHES, patch_render_module


class RenderLimitsTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.host = self.root / 'edit-host'
        package = self.host / 'node_modules/hyperframes'
        (package / 'dist').mkdir(parents=True)
        (package / 'package.json').write_text(json.dumps({'version': '0.8.130'}))
        self.target = package / 'dist/chunk-K2FTXJYH.js'
        self.source = '\n'.join(before for before, _ in PATCHES)
        self.target.write_text(self.source)

    def test_idempotent_patch_keeps_the_hardlinked_source_intact(self):
        original = self.root / 'original.js'
        os.link(self.target, original)
        patch_render_module(self.host)
        inode = self.target.stat().st_ino
        self.assertNotEqual(original.stat().st_ino, inode)
        self.assertEqual(original.read_text(), self.source)
        patch_render_module(self.host)
        self.assertEqual(self.target.stat().st_ino, inode)

    def test_rejects_a_missing_anchor_without_touching_the_module(self):
        incompatible = self.source.replace(PATCHES[-1][0], '')
        self.target.write_text(incompatible)
        with self.assertRaisesRegex(ValueError, 'Incomplete or incompatible'):
            patch_render_module(self.host)
        self.assertEqual(self.target.read_text(), incompatible)

    @unittest.skipUnless(shutil.which('node'), 'Node is needed for the queue check')
    def test_video_and_audio_share_two_slots_and_recover_after_failure(self):
        patch_render_module(self.host)
        worker_signature = EXTRACT.replace('extractVideoFramesRange', 'extractVideoFramesRangeWithSlot')
        patched_queue, _ = self.target.read_text().split(worker_signature, 1)
        assertion = '''
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
let active = 0;
let peak = 0;
let started = 0;
async function extractVideoFramesRangeWithSlot(id) {
  started++;
  peak = Math.max(peak, ++active);
  try {
    await delay(1);
    if (id === 'bad') throw new Error('source decoder failure');
    return id;
  } finally {
    active--;
  }
}
const aborted = AbortSignal.abort();
const results = await Promise.allSettled([
  extractVideoFramesRange('bad'),
  extractVideoFramesRange('must-not-spawn', 0, 0, 1, null, aborted),
  ...Array.from({ length: 81 }, (_, i) => extractVideoFramesRange(i)),
  mengyangPrepareMedia(() => extractVideoFramesRangeWithSlot('audio')),
]);
assert.equal(peak, 2);
assert.equal(active, 0);
assert.equal(started, 83);
assert.equal(results[0].reason.message, 'source decoder failure');
assert.equal(results[1].reason.name, 'AbortError');
assert.deepEqual(results.slice(2).map(item => item.value), [
  ...Array.from({ length: 81 }, (_, i) => i), 'audio',
]);
'''
        subprocess.run(['node', '--input-type=module', '--eval', patched_queue + assertion], check=True, timeout=10)


if __name__ == '__main__':
    unittest.main()
