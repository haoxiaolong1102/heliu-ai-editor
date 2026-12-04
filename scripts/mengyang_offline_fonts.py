#!/usr/bin/env python3
"""Apply the pinned, render-worker-only local font policy to a Mengyang bundle.

The upstream font module downloads supplementary Google faces even for bundled
fonts. Keep upstream behavior unless the Mengyang export worker sets its flag.
Every write replaces the inode, so a hard-linked original Seal stays unchanged.
"""
import argparse
import json
import os
from pathlib import Path
import tempfile


PATCHES = (
    (
        'const googleFaces = canonicalFamily ? await fetchFamilyFaces(canonicalFamily, optional, options, fontText) : [];',
        'const googleFaces = canonicalFamily && process.env.MENGYANG_OFFLINE_RENDER_FONTS !== "1" ? await fetchFamilyFaces(canonicalFamily, optional, options, fontText) : [];',
    ),
    (
        '  return await googleFamilyFaceRules(lookupFamily, emitFamily, optional, options, fontText) ?? (options.allowSystemFontCapture && !pageNamedThisFile(lookupFamily, options) ? await systemFamilyFaceRules(lookupFamily, emitFamily, options.log) : null);',
        '  // Mengyang export keeps implicit font resolution local; authored font-face stays unchanged.\n'
        '  if (process.env.MENGYANG_OFFLINE_RENDER_FONTS === "1") {\n'
        '    return options.allowSystemFontCapture ? systemFamilyFaceRules(lookupFamily, emitFamily, options.log) : null;\n'
        '  }\n'
        '  return await googleFamilyFaceRules(lookupFamily, emitFamily, optional, options, fontText) ?? (options.allowSystemFontCapture && !pageNamedThisFile(lookupFamily, options) ? await systemFamilyFaceRules(lookupFamily, emitFamily, options.log) : null);',
    ),
)


def patch_font_module(edit_host):
    edit_host = Path(edit_host).resolve(strict=True)
    if Path('/Applications/Seal.app').resolve() in edit_host.parents:
        raise ValueError('Refusing to patch the original Seal application')
    package = edit_host / 'node_modules/hyperframes'
    if json.loads((package / 'package.json').read_text())['version'] != '0.8.130':
        raise ValueError('Offline font patch requires HyperFrames 0.8.130')
    target = (package / 'dist/chunk-WPHMNO44.js').resolve(strict=True)
    if not target.is_relative_to(edit_host):
        raise ValueError('Font module resolves outside this bundle')
    source = target.read_text()
    if all(source.count(new) == 1 for _, new in PATCHES):
        return target
    if 'MENGYANG_OFFLINE_RENDER_FONTS' in source:
        raise ValueError('Incomplete or incompatible offline font patch')
    for before, after in PATCHES:
        if source.count(before) != 1:
            raise ValueError('HyperFrames offline font patch anchor mismatch')
        source = source.replace(before, after, 1)
    mode = target.stat().st_mode & 0o777
    with tempfile.NamedTemporaryFile('w', dir=target.parent, prefix='.mengyang-font-', delete=False, encoding='utf-8') as stream:
        temporary = Path(stream.name)
        try:
            stream.write(source)
            stream.flush()
            os.fsync(stream.fileno())
            os.chmod(temporary, mode)
            os.replace(temporary, target)
        finally:
            temporary.unlink(missing_ok=True)
    return target


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--edit-host', type=Path, required=True)
    arguments = parser.parse_args()
    patch_font_module(arguments.edit_host)
    print('Pinned offline font patch applied.')
