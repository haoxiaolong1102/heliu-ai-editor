#!/usr/bin/env python3
"""Build and atomically install only the local Mengyang macOS application."""

import argparse
import ctypes
import fcntl
import filecmp
import os
from pathlib import Path
import plistlib
import re
import shutil
import stat
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[1]
APP_PATH = Path('/Applications/合流剪辑工作台.app')
BUNDLE_ID = 'com.heliuai.studio'
EXECUTABLE = 'HeliuStudio'
RENAME_SWAP = 0x02
RENAME_EXCL = 0x04
VERSION = re.compile(r'[0-9]+\.[0-9]+\.[0-9]+')


class RecoveryRequired(RuntimeError):
    pass


def directory_identity(path):
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid():
        raise RuntimeError(f'拒绝替换非当前用户拥有的真实目录：{path}')
    return (info.st_dev, info.st_ino)


def inspect_bundle(app):
    identity = directory_identity(app)
    with (app / 'Contents/Info.plist').open('rb') as plist_file:
        info = plistlib.load(plist_file)
    version = info.get('CFBundleShortVersionString')
    if (info.get('CFBundleIdentifier') != BUNDLE_ID or info.get('CFBundleExecutable') != EXECUTABLE
            or not isinstance(version, str) or not VERSION.fullmatch(version)
            or info.get('CFBundleVersion') != version):
        raise RuntimeError(f'应用标识、可执行程序或版本不符合萌样发布格式：{app}')
    return identity, version


def verify_signature(app):
    subprocess.run(['/usr/bin/codesign', '--verify', '--deep', '--strict',
                    '-R', f'=identifier "{BUNDLE_ID}"', str(app)], check=True)


def verify_bundle(app, version):
    identity, actual_version = inspect_bundle(app)
    if actual_version != version:
        raise RuntimeError(f'待安装版本为 {actual_version}，要求安装 {version}')
    resources = app / 'Contents/Resources'
    for file in (app / 'Contents/MacOS' / EXECUTABLE,
                 resources / 'agent-host/runtime/bin/node', resources / 'agent-host/server.mjs',
                 resources / 'edit-host/runtime/bin/node', resources / 'edit-host/server.mjs',
                 resources / 'edit-host/runtime-manifest.json', resources / 'edit-host/hyperframes.mjs',
                 resources / 'edit-host/project-timelines.mjs', resources / 'edit-host/media-pool-folders.mjs',
                 resources / 'edit-host/public-video-import.mjs', resources / 'edit-host/reference-analysis.mjs',
                 resources / 'edit-host/voice-studio-engine.mjs', resources / 'agent-host/native-editor-agents.mjs',
                 resources / 'edit-host/local-narration.mjs', resources / 'edit-host/local-narration-worker.py',
                 resources / 'edit-host/yue2-music.mjs',
                 resources / 'edit-host/jianying-export.mjs', resources / 'edit-host/style-dna.mjs',
                 resources / 'edit-host/studio-precompiled/manifest.json'):
        if not file.is_file() or not file.resolve().is_relative_to(app.resolve()):
            raise RuntimeError(f'应用包缺少必要文件：{file.relative_to(app)}')
    verify_signature(app)
    return identity


def ensure_closed():
    probes = (['-x', EXECUTABLE], ['-f', re.escape(str(APP_PATH)) + r'/Contents/Resources/(agent-host|edit-host)/'])
    for flags in probes:
        status = subprocess.run(['/usr/bin/pgrep', *flags], stdout=subprocess.DEVNULL, check=False).returncode
        if status == 0:
            raise RuntimeError('萌样或它的剪辑运行端仍在运行。当前安装已停止，请先正常退出。')
        if status != 1:
            raise RuntimeError('无法核实萌样进程是否已退出。')


def rename_app(source, target, mode):
    rename = ctypes.CDLL(None, use_errno=True).renamex_np
    rename.argtypes = (ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint32)
    rename.restype = ctypes.c_int
    if rename(os.fsencode(source), os.fsencode(target), mode) != 0:
        number = ctypes.get_errno()
        raise OSError(number, os.strerror(number), str(source), None, str(target))


def install_staged(staged, target, version, verify=verify_bundle, is_closed=ensure_closed):
    new_identity = verify(staged, version)
    previous = inspect_bundle(target) if os.path.lexists(target) else None
    old_identity = previous[0] if previous else None
    if previous:
        if tuple(map(int, version.split('.'))) < tuple(map(int, previous[1].split('.'))):
            raise RuntimeError('本机安装助手拒绝降级。')
        verify_signature(target)
    is_closed()
    mode = RENAME_SWAP if previous else RENAME_EXCL
    try:
        rename_app(staged, target, mode)
        if verify(target, version) != new_identity:
            raise RuntimeError('安装后的应用与本次已验证打包产物不一致。')
        if previous and inspect_bundle(staged) != previous:
            raise RuntimeError('交换后的旧包与已记录身份不一致。')
    except BaseException:
        try:
            # A system call or interrupt may arrive immediately after the swap.
            # Only undo a swap when both paths still point to the recorded pair.
            actual = tuple(directory_identity(path) if os.path.lexists(path) else None for path in (staged, target))
            if actual == (old_identity, new_identity):
                rename_app(target, staged, mode)
            elif actual != (new_identity, old_identity):
                raise RuntimeError('交换后的应用身份已改变。')
        except BaseException as error:
            raise RecoveryRequired(f'自动还原失败，请保留并检查本次暂存目录：{staged.parent}') from error
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--binary', required=True, type=Path, help='Local Mengyang executable built from this workspace')
    parser.add_argument('--version', required=True, help='Version used in the signed app, e.g. 2.0.44')
    args = parser.parse_args()
    if sys.platform != 'darwin' or not VERSION.fullmatch(args.version):
        parser.error('需要 macOS 和由三个数字组成的版本。')
    if not args.binary.is_file() or not os.access(args.binary, os.X_OK):
        parser.error('请提供有效的本机已构建可执行程序。')
    lock = os.open(APP_PATH.parent / '.mengyang-studio-install.lock', os.O_NOFOLLOW | os.O_RDWR | os.O_CREAT, 0o600)
    try:
        info = os.fstat(lock)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise RuntimeError('安装锁不属于当前用户或权限过宽。')
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        ensure_closed()
        stage = Path(tempfile.mkdtemp(prefix='.mengyang-install-', dir=APP_PATH.parent))
        original_stage = directory_identity(stage)
        staged = stage / APP_PATH.name
        keep_stage = False
        try:
            subprocess.run([sys.executable, str(ROOT / 'scripts/package-mengyang-macos.py'),
                            '--binary', str(args.binary.resolve()), '--version', args.version,
                            '--destination', str(staged)], check=True)
            if not filecmp.cmp(ROOT / 'edit-host/hyperframes.mjs', staged / 'Contents/Resources/edit-host/hyperframes.mjs', shallow=False):
                raise RuntimeError('打包未包含当前工作区的 HyperFrames 脚本。')
            install_staged(staged, APP_PATH, args.version)
        except RecoveryRequired:
            keep_stage = True
            raise
        finally:
            if not keep_stage and directory_identity(stage) == original_stage:
                shutil.rmtree(stage)
        print(f'已安装并验证合流剪辑工作台 {args.version} · {APP_PATH}')
    finally:
        os.close(lock)


if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, OSError, ValueError, subprocess.CalledProcessError) as error:
        raise SystemExit(str(error)) from None
