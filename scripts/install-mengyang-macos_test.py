import importlib.util
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location('mengyang_installer', Path(__file__).with_name('install-mengyang-macos.py'))
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


@unittest.skipUnless(sys.platform == 'darwin', 'Uses macOS code signing and atomic bundle renames')
class AtomicInstallTests(unittest.TestCase):
    def setUp(self):
        root = self.enterContext(tempfile.TemporaryDirectory(prefix='mengyang-installer-test-'))
        root = Path(root)
        self.target = root / installer.APP_PATH.name
        self.staged = root / 'package' / installer.APP_PATH.name

    def write_bundle(self, app, version, bundle_id=installer.BUNDLE_ID):
        binary = app / 'Contents/MacOS' / installer.EXECUTABLE
        binary.parent.mkdir(parents=True)
        shutil.copyfile('/usr/bin/true', binary)
        binary.chmod(0o755)
        (app / 'Contents/Info.plist').write_bytes(plistlib.dumps({
            'CFBundleIdentifier': bundle_id, 'CFBundleExecutable': installer.EXECUTABLE, 'CFBundlePackageType': 'APPL',
            'CFBundleShortVersionString': version, 'CFBundleVersion': version,
        }))
        for relative in ('agent-host/runtime/bin/node', 'agent-host/server.mjs', 'edit-host/runtime/bin/node',
                         'edit-host/server.mjs', 'edit-host/runtime-manifest.json', 'edit-host/hyperframes.mjs', 'edit-host/yue2-music.mjs',
                         'edit-host/studio-precompiled/manifest.json'):
            resource = app / 'Contents/Resources' / relative
            resource.parent.mkdir(parents=True, exist_ok=True)
            resource.write_text(version)
        subprocess.run(['/usr/bin/codesign', '--force', '--sign', '-', '--timestamp=none', str(app)],
                       check=True, capture_output=True)
        return installer.directory_identity(app)

    def test_first_install_moves_verified_build_into_place(self):
        new = self.write_bundle(self.staged, '2.0.44')
        installer.install_staged(self.staged, self.target, '2.0.44', is_closed=lambda: None)
        self.assertEqual(installer.inspect_bundle(self.target), (new, '2.0.44'))
        self.assertFalse(self.staged.exists())

    def test_atomic_install_keeps_exact_old_bundle_in_stage_until_cleanup(self):
        old = self.write_bundle(self.target, '2.0.43')
        new = self.write_bundle(self.staged, '2.0.44')
        installer.install_staged(self.staged, self.target, '2.0.44', is_closed=lambda: None)
        self.assertEqual(installer.inspect_bundle(self.staged), (old, '2.0.43'))
        self.assertEqual(installer.inspect_bundle(self.target), (new, '2.0.44'))

    def test_failed_post_install_verification_restores_original_bundle(self):
        old = self.write_bundle(self.target, '2.0.43')
        new = self.write_bundle(self.staged, '2.0.44')

        def reject_installed(path, version):
            if path == self.target:
                raise RuntimeError('post-install check failed')
            return installer.verify_bundle(path, version)

        with self.assertRaisesRegex(RuntimeError, 'post-install check failed'):
            installer.install_staged(self.staged, self.target, '2.0.44', verify=reject_installed, is_closed=lambda: None)
        self.assertEqual(installer.verify_bundle(self.target, '2.0.43'), old)
        self.assertEqual(installer.verify_bundle(self.staged, '2.0.44'), new)

    def test_unrelated_target_is_never_replaced(self):
        old = self.write_bundle(self.target, '2.0.43', bundle_id='example.unrelated')
        new = self.write_bundle(self.staged, '2.0.44')
        with self.assertRaisesRegex(RuntimeError, '应用标识'):
            installer.install_staged(self.staged, self.target, '2.0.44', is_closed=lambda: None)
        self.assertEqual(installer.directory_identity(self.target), old)
        self.assertEqual(installer.directory_identity(self.staged), new)

    def test_interrupt_after_swap_preserves_original_bundle(self):
        old = self.write_bundle(self.target, '2.0.43')
        new = self.write_bundle(self.staged, '2.0.44')
        rename = installer.rename_app

        def interrupted(source, target, mode):
            rename(source, target, mode)
            if source == self.staged:
                raise KeyboardInterrupt

        with patch.object(installer, 'rename_app', interrupted), self.assertRaises(KeyboardInterrupt):
            installer.install_staged(self.staged, self.target, '2.0.44', is_closed=lambda: None)
        self.assertEqual(installer.verify_bundle(self.target, '2.0.43'), old)
        self.assertEqual(installer.verify_bundle(self.staged, '2.0.44'), new)


if __name__ == '__main__':
    unittest.main()
