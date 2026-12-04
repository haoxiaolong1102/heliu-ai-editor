#!/usr/bin/env python3
"""Package the local Mengyang derivative without modifying the installed Seal.

Large immutable runtimes use same-volume hard links. Replacing the Seal bundle
later does not break these links; patched JavaScript always gets a new inode.
"""
import argparse
import os
import plistlib
import shutil
import subprocess
from pathlib import Path
from mengyang_offline_fonts import patch_font_module
from mengyang_render_limits import patch_render_module

ROOT = Path(__file__).resolve().parents[1]
STANDALONE_BASE = ROOT.parent / '.tools/mengyang-seal-build/standalone-base'
SEAL = Path('/Applications/Seal.app/Contents') if Path('/Applications/Seal.app/Contents').exists() else STANDALONE_BASE
PLUGINS_CANDIDATES = [
    STANDALONE_BASE / 'Resources/plugin-packages',
    Path.home() / 'Library/Application Support/HeliuStudio/plugin-packages',
    Path.home() / 'Library/Application Support/Seal/official-plugins-compatible-v1.7.9',
]
PLUGINS = next((p for p in PLUGINS_CANDIDATES if p.exists()), PLUGINS_CANDIDATES[0])


def linked_copy(source, destination):
    try:
        os.link(source, destination)
    except OSError:
        shutil.copy2(source, destination)
    return destination


def replace_copy(source, destination):
    destination.parent.mkdir(parents=True, exist_ok=True)
    tmp = destination.with_name(destination.name + '.mengyang-new')
    shutil.copy2(source, tmp)
    os.replace(tmp, destination)


def localize_whisper_runtime(resources):
    bin_dir = resources / 'edit-host/media/asr/bin'
    for binary in (bin_dir / 'whisper-cli', *bin_dir.glob('*.dylib')):
        if not binary.is_file() or binary.is_symlink():
            continue
        paths = subprocess.check_output(['/usr/bin/otool', '-l', str(binary)], text=True).splitlines()
        rpaths = [paths[i + 2].strip().removeprefix('path ').rsplit(' (offset ', 1)[0]
                  for i, line in enumerate(paths) if line.strip() == 'cmd LC_RPATH']
        external = [p for p in rpaths if p.startswith('/') and not p.startswith(('/usr/lib/', '/System/'))]
        signature_ok = subprocess.run(['/usr/bin/codesign', '--verify', '--strict', str(binary)],
                                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0
        if not external and signature_ok:
            continue
        # Break hard links before changing a dylib or executable from the base app.
        pending = binary.with_name(binary.name + '.mengyang-runtime')
        shutil.copy2(binary, pending)
        for path in external:
            subprocess.run(['/usr/bin/install_name_tool', '-delete_rpath', path, str(pending)], check=True)
        if external and not any(p in ('@executable_path', '@loader_path') for p in rpaths):
            subprocess.run(['/usr/bin/install_name_tool', '-add_rpath', '@loader_path', str(pending)], check=True)
        subprocess.run(['/usr/bin/codesign', '--force', '--sign', '-', '--timestamp=none', str(pending)], check=True)
        subprocess.run(['/usr/bin/codesign', '--verify', '--strict', str(pending)], check=True)
        os.replace(pending, binary)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--binary', type=Path, required=True)
    parser.add_argument('--destination', type=Path, default=Path('/Applications/合流剪辑工作台.app'))
    parser.add_argument('--version', default='1.0.0')
    args = parser.parse_args()
    app = args.destination
    if app.exists() or app.is_symlink():
        raise SystemExit('Destination already exists; refusing to overwrite a running application')
    contents = app / 'Contents'
    resources = contents / 'Resources'
    macos = contents / 'MacOS'
    macos.mkdir(parents=True)
    resources.mkdir()
    try:
        shutil.copy2(args.binary, macos / 'HeliuStudio')
        for folder in ('agent-host', 'edit-host'):
            shutil.copytree(SEAL / 'Resources' / folder, resources / folder,
                            symlinks=True, copy_function=linked_copy)
        shutil.copytree(PLUGINS, resources / 'plugin-packages', symlinks=True, copy_function=linked_copy)
        shutil.copytree(SEAL / 'MacOS/cli', macos / 'cli', symlinks=True, copy_function=linked_copy)
        for name in ('LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md'):
            shutil.copy2(ROOT / name, resources / name)
        shutil.copy2(ROOT / 'release/licenses/colly-LICENSE.txt', resources / 'colly-LICENSE.txt')
        for name in ('session-owner.mjs', 'turn-context.mjs', 'skill-read-bridge.mjs', 'server.mjs', 'canvas-turn.mjs', 'operation-bridge.mjs', 'edit-bridge.mjs',
                     'creator-bridge.mjs', 'hyperframes-bridge.mjs', 'workflow-journal.mjs',
                     'creative-planning.mjs', 'creative-shot-matches.mjs', 'public-video-search.mjs', 'douyin-browser-crawl.mjs', 'full-control-loader.mjs',
                     'editorial-workflow.mjs', 'editorial-sound-preview.mjs', 'editorial-asr-evidence.mjs', 'cut-evidence-validation.mjs', 'fine-cut-fast.mjs', 'fine-cut-runner.mjs', 'shotcraft-native.mjs', 'eva-workflow.mjs',
                     'gemini-acp.mjs', 'gemini-account-provider.mjs', 'codex-cut-review.mjs',
                     'codex-director.mjs', 'codex-director-mcp.mjs', 'codex-edit.mjs', 'codex-edit-checkpoint.mjs', 'codex-production.mjs',
                     'editorial-vlog-tools.mjs', 'editorial-vlog-preview.mjs', 'vlog-continuation.mjs',
                     'voice-studio.mjs', 'native-editor-agents.mjs', 'tool-display.mjs'):
            replace_copy(ROOT / 'agent-host' / name, resources / 'agent-host' / name)
        shutil.copytree(ROOT / 'agent-host/editorial-knowledge', resources / 'agent-host/editorial-knowledge',
                        ignore=shutil.ignore_patterns('*.test.mjs'), dirs_exist_ok=True)
        for skill_dir in ('eva-video-style', 'mengyang-action', 'video-shotcraft', 'fredtalk-style', 'renoise-motion-kit', 'renoise-creative-direction', 'renoise-video-fission'):
            if (ROOT / 'agent-host/skills' / skill_dir).exists():
                shutil.copytree(ROOT / 'agent-host/skills' / skill_dir, resources / 'agent-host/skills' / skill_dir,
                                dirs_exist_ok=True)
        for name in ('hyperframes.mjs', 'bundled-runtime.mjs', 'studio-gateway.mjs', 'studio-preview-warmup.mjs', 'studio-composition-contents.mjs', 'yue2-music.mjs', 'source-transcripts.mjs', 'public-video-import.mjs', 'reference-analysis.mjs', 'voice-studio-engine.mjs', 'local-narration.mjs', 'local-narration-worker.py', 'studio-precompile.mjs', 'studio-parent-origin.mjs', 'studio-native-session.mjs',
                     'hyperframes-scenes.mjs', 'studio-client.js', 'studio-localization.mjs', 'studio-product-client.js', 'studio-used-media.mjs', 'jianying-export.mjs', 'style-dna.mjs',
                     'studio-product-source.mjs', 'timeline-text-style.mjs', 'renoise-motion.mjs', 'shotcraft-transition.mjs', 'shotcraft-motion.mjs', 'shotcraft-library.mjs', 'studio-product.css', 'playable-templates.mjs', 'talking-head-styles.mjs',
                     'speech-template.mjs', 'server.mjs', 'fine-cut.mjs', 'visual-frames.mjs', 'project-poster.mjs', 'editorial-delivery.mjs', 'saved-exports.mjs',
                     'silence-analysis.mjs', 'music-beats.mjs', 'library-media.mjs', 'studio-product.mjs',
                     'project-store.mjs', 'project-timelines.mjs', 'media-pool-folders.mjs',
                     'render-workers.mjs', 'render-worker.mjs', 'render-snapshots.mjs', 'hyperframes-scenes.mjs', 'hypit-scenes.mjs'):
            replace_copy(ROOT / 'edit-host' / name, resources / 'edit-host' / name)
        stock_posters = ROOT / 'edit-host/media/mengyang-assets/stock-previews'
        for poster in stock_posters.glob('stock-vid-*.jpg'):
            replace_copy(poster, resources / 'edit-host/media/mengyang-assets/stock-previews' / poster.name)
        cc0_audio = ROOT / 'edit-host/media/mengyang-assets/cc0-sfx'
        for asset in cc0_audio.iterdir():
            if asset.is_file():
                replace_copy(asset, resources / 'edit-host/media/mengyang-assets/cc0-sfx' / asset.name)
            elif asset.is_dir():
                shutil.copytree(asset, resources / 'edit-host/media/mengyang-assets/cc0-sfx' / asset.name, dirs_exist_ok=True)
        template_media = ROOT / 'edit-host/media/playable-templates'
        for asset in template_media.iterdir():
            if asset.is_file():
                replace_copy(asset, resources / 'edit-host/media/playable-templates' / asset.name)
        for asset in (ROOT / 'edit-host/media/director-vlog').iterdir():
            if asset.is_file():
                replace_copy(asset, resources / 'edit-host/media/director-vlog' / asset.name)
        shotcraft_previews = ROOT / 'edit-host/media/shotcraft-previews'
        for preview in shotcraft_previews.glob('*.mp4'):
            replace_copy(preview, resources / 'edit-host/media/shotcraft-previews' / preview.name)
        patch_font_module(resources / 'edit-host')
        patch_render_module(resources / 'edit-host')
        icon = ROOT / 'build/heliu/HeliuStudio.icns'
        shutil.copy2(icon, resources / 'HeliuStudio.icns')
        (resources / 'HELIU-NOTICE.txt').write_text(
            '合流剪辑工作台 · heliuai.com\n基于 Seal v1.7.9 的本机衍生版本。\n'
            '原始作者与第三方许可见 LICENSE、NOTICE、THIRD_PARTY_NOTICES.md。\n'
            '来源：https://github.com/wenlei-xu/Seal/tree/v1.7.9\n', encoding='utf-8')
        with (contents / 'Info.plist').open('wb') as f:
            plistlib.dump({
                'CFBundleExecutable': 'HeliuStudio',
                'CFBundleIdentifier': 'com.heliuai.studio',
                'CFBundleName': '合流剪辑工作台',
                'CFBundleDisplayName': '合流剪辑工作台',
                'CFBundleIconFile': 'HeliuStudio',
                'CFBundlePackageType': 'APPL',
                'CFBundleShortVersionString': args.version,
                'CFBundleVersion': args.version,
                'LSMinimumSystemVersion': '12.0',
                'LSApplicationCategoryType': 'public.app-category.video',
                'NSHighResolutionCapable': True,
                'NSHumanReadableCopyright': '合流 · heliuai.com · 基于 Seal / BeefTV · MIT',
                'NSMicrophoneUsageDescription': '为视频录制配音。',
                'NSRemovableVolumesUsageDescription': '读取您选择的视频素材和保存剪辑工程。',
            }, f)
        editor = resources / 'edit-host'
        subprocess.run([str(editor / 'runtime/bin/node'), str(editor / 'studio-precompile.mjs')], check=True)
        localize_whisper_runtime(resources)
        subprocess.run(['codesign', '--force', '--deep', '--sign', '-', '--timestamp=none', str(app)], check=True)
        subprocess.run(['codesign', '--verify', '--deep', '--strict', str(app)], check=True)
        if Path('/Applications/Seal.app').exists():
            subprocess.run(['codesign', '--verify', '--deep', '--strict', '/Applications/Seal.app'], check=True)
    except Exception:
        # Only remove the exact new package created by this invocation.
        shutil.rmtree(app)
        raise
    print(app)


if __name__ == '__main__':
    main()
