import json
import os
from pathlib import Path
import tempfile
import unittest

from mengyang_offline_fonts import PATCHES, patch_font_module


class FontPatchTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.host = self.root / 'edit-host'
        package = self.host / 'node_modules/hyperframes'
        (package / 'dist').mkdir(parents=True)
        self.package_json = package / 'package.json'
        self.package_json.write_text(json.dumps({'version': '0.8.130'}))
        self.target = package / 'dist/chunk-WPHMNO44.js'
        self.source = '\n'.join(before for before, _ in PATCHES)
        self.target.write_text(self.source)

    def test_hardlinked_original_is_unchanged_and_retry_is_idempotent(self):
        original = self.root / 'original.js'
        os.link(self.target, original)
        patch_font_module(self.host)
        self.assertEqual(original.read_text(), self.source)
        self.assertNotEqual(original.stat().st_ino, self.target.stat().st_ino)
        patched = self.target.read_text()
        inode = self.target.stat().st_ino
        patch_font_module(self.host)
        self.assertEqual(self.target.read_text(), patched)
        self.assertEqual(self.target.stat().st_ino, inode)

    def test_rejects_version_change_without_writing(self):
        self.package_json.write_text(json.dumps({'version': '0.8.131'}))
        with self.assertRaisesRegex(ValueError, 'requires HyperFrames'):
            patch_font_module(self.host)
        self.assertEqual(self.target.read_text(), self.source)

    def test_rejects_anchor_change_and_partial_patch_without_writing(self):
        for content in ('changed upstream', self.source.replace(*PATCHES[0])):
            with self.subTest(content=content[:20]):
                self.target.write_text(content)
                with self.assertRaises(ValueError):
                    patch_font_module(self.host)
                self.assertEqual(self.target.read_text(), content)

    def test_rejects_symlink_escape_without_writing(self):
        outside = self.root / 'original.js'
        self.target.rename(outside)
        self.target.symlink_to(outside)
        with self.assertRaisesRegex(ValueError, 'outside this bundle'):
            patch_font_module(self.host)
        self.assertEqual(outside.read_text(), self.source)


if __name__ == '__main__':
    unittest.main()
