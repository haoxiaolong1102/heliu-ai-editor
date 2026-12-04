#!/usr/bin/env python3
"""Bound local HyperFrames media preparation in the pinned Mengyang bundle."""
import argparse
import json
import os
from pathlib import Path
import tempfile


LIMITER = '''// Mengyang keeps long, heavily cut sources from opening one FFmpeg per clip.
var mengyangMediaPrepSlots = [Promise.resolve(), Promise.resolve()];
var mengyangMediaPrepNextSlot = 0;
async function mengyangPrepareMedia(task) {
  const slot = mengyangMediaPrepNextSlot;
  mengyangMediaPrepNextSlot = (slot + 1) % mengyangMediaPrepSlots.length;
  const previous = mengyangMediaPrepSlots[slot];
  let release;
  mengyangMediaPrepSlots[slot] = new Promise(resolve => { release = resolve; });
  await previous;
  try {
    return await task();
  } finally {
    release();
  }
}
'''

EXTRACT = 'async function extractVideoFramesRange(videoPath, videoId, startTime, duration, options, signal, config, outputDirOverride) {\n'
EXTRACT_WRAPPER = EXTRACT + '''  return mengyangPrepareMedia(() => {
    signal?.throwIfAborted();
    return extractVideoFramesRangeWithSlot(videoPath, videoId, startTime, duration, options, signal, config, outputDirOverride);
  });
}
''' + EXTRACT.replace('extractVideoFramesRange', 'extractVideoFramesRangeWithSlot')

PATCHES = (
    (EXTRACT, LIMITER + EXTRACT_WRAPPER),
    (
        '  const sampleCfrAtOutputFps = !options.finalFrameOnly && !metadata.isVFR;\n  const args = [];',
        '  const sampleCfrAtOutputFps = !options.finalFrameOnly && !metadata.isVFR;\n  const args = ["-threads", "1", "-filter_threads", "1"];',
    ),
    (
        '  const encodeArgs = ["-q:v", format === "jpg" ? String(Math.ceil((100 - quality) / 3)) : "0"];',
        '  const encodeArgs = ["-threads", "1", "-q:v", format === "jpg" ? String(Math.ceil((100 - quality) / 3)) : "0"];',
    ),
    (
        '      [...args, "-an", "-sn", "-dn", "-c:v", "rawvideo", "-f", "nut", "pipe:1"],\n      [\n        "-f",',
        '      [...args, "-an", "-sn", "-dn", "-c:v", "rawvideo", "-threads", "1", "-f", "nut", "pipe:1"],\n      [\n        "-threads", "1", "-filter_threads", "1",\n        "-f",',
    ),
    (
        '  await Promise.all(\n    elements.map(async (element) => {\n      if (effectiveSignal.aborted) {',
        '  await Promise.all(\n    elements.map(element => mengyangPrepareMedia(async () => {\n      if (effectiveSignal.aborted) {',
    ),
    (
        '            `Audio processing failed for element ${element.id}: ${err instanceof Error ? err.message : String(err)}`\n          )\n        });\n      }\n    })\n  ).catch((err) => {',
        '            `Audio processing failed for element ${element.id}: ${err instanceof Error ? err.message : String(err)}`\n          )\n        });\n      }\n    }))\n  ).catch((err) => {',
    ),
)


def patch_render_module(edit_host):
    edit_host = Path(edit_host).resolve(strict=True)
    if Path('/Applications/Seal.app').resolve() in edit_host.parents:
        raise ValueError('Refusing to patch the original Seal application')
    package = edit_host / 'node_modules/hyperframes'
    if json.loads((package / 'package.json').read_text())['version'] != '0.8.130':
        raise ValueError('Media preparation patch requires HyperFrames 0.8.130')
    target = (package / 'dist/chunk-K2FTXJYH.js').resolve(strict=True)
    if not target.is_relative_to(edit_host):
        raise ValueError('Media preparation module resolves outside this bundle')
    source = target.read_text(encoding='utf-8')
    if all(source.count(after) == 1 for _, after in PATCHES):
        return target
    if 'mengyangPrepareMedia' in source or any(source.count(before) != 1 for before, _ in PATCHES):
        raise ValueError('Incomplete or incompatible HyperFrames media preparation patch')
    for before, after in PATCHES:
        source = source.replace(before, after, 1)
    # The staging bundle may share this file's inode with the original package.
    mode = target.stat().st_mode & 0o777
    with tempfile.NamedTemporaryFile('w', dir=target.parent, prefix='.mengyang-render-', delete=False, encoding='utf-8') as stream:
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
    print(patch_render_module(arguments.edit_host))
