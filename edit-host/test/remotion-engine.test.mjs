import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  detectRemotionEngine,
  exportRemotionProject,
  normalizeRemotionDimensions,
  renderRemotionCard,
} from '../remotion-engine.mjs';
import { detectProVideoTools } from '../pro-tool-bridge.mjs';

const exec = promisify(execFile);

test('normalizeRemotionDimensions preserves exact 9:16 and 16:9 ratios without square cropping', () => {
  assert.deepEqual(normalizeRemotionDimensions(2160, 3840), { W: 1080, H: 1920 });
  assert.deepEqual(normalizeRemotionDimensions(3840, 2160), { W: 1920, H: 1080 });
});

test('detectProVideoTools reports unified Remotion 4 engine instead of legacy FFmpeg filter hack', async () => {
  const info = await detectProVideoTools();
  assert.equal(info.remotionEngine.installed, true);
  assert.match(info.remotionEngine.version, /Remotion 4/);
  assert.equal(info.codeMotionEngine.installed, true);
  assert.ok(info.codeMotionEngine.capabilities.includes('remotion-vp9-alpha-overlays'));
  assert.ok(!info.codeMotionEngine.capabilities.includes('ffmpeg-filter'));
});

test('Remotion renders true VP9 alpha .webm overlay and exports standalone editable Remotion React workspace', async () => {
  const engine = detectRemotionEngine();
  assert.equal(engine.installed, true);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'heliu-remotion-test-'));
  try {
    const webmOut = path.join(tmpDir, 'pill.webm');
    const res = await renderRemotionCard({
      spec: { template: 'hook-pill', tag: '01', title: 'Remotion 真透明测试', subtitle: 'VP9 Alpha 零黑屏', width: 2160, height: 3840, duration: 1.2 },
      outPath: webmOut,
      animated: true,
    });
    assert.equal(res.engine, 'remotion');
    assert.equal(res.hasAlpha, true);
    assert.equal(res.width, 1080);
    assert.equal(res.height, 1920);
    const st = await fs.stat(res.actualOutPath);
    assert.ok(st.size > 10_000 && st.size < 5_000_000, `unexpected webm size: ${st.size}`);

    // Verify FFmpeg bundled libvpx-vp9 cleanly composites this VP9 alpha overlay without error
    const ffmpeg = '/Users/eason/Desktop/合流剪辑工作台.app/Contents/Resources/edit-host/media/ffmpeg/bin/ffmpeg';
    const checkPng = path.join(tmpDir, 'composite_check.png');
    await exec(ffmpeg, [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', 'color=c=#1a365d:s=1080x1920:d=1.2',
      '-c:v', 'libvpx-vp9', '-i', res.actualOutPath,
      '-filter_complex', '[0:v][1:v]overlay=0:0:shortest=1[vout]',
      '-map', '[vout]', '-ss', '0.6', '-frames:v', '1', checkPng,
    ]);
    const pngStat = await fs.stat(checkPng);
    assert.ok(pngStat.size > 15_000);

    // Verify standalone Remotion project export
    const exportDir = path.join(tmpDir, 'exported-remotion');
    const exp = await exportRemotionProject({
      doc: {
        width: 2160, height: 3840, fps: 30, duration: 5,
        clips: [
          { id: 'ov1', kind: 'video', trackId: 'video-pip', start: 0, duration: 1.2, src: 'pill.webm' },
          { id: 'c1', kind: 'caption', trackId: 'captions', start: 0.2, duration: 2, text: '测试无框字幕' },
        ],
      },
      workDir: tmpDir,
      outDir: exportDir,
    });
    assert.equal(exp.width, 1080);
    assert.equal(exp.height, 1920);
    assert.equal(exp.mediaCount, 1);
    const tlCode = await fs.readFile(path.join(exportDir, 'src', 'HeliuTimeline.tsx'), 'utf8');
    assert.match(tlCode, /OffthreadVideo/);
    assert.match(tlCode, /HeliuEvaRenoiseOverlay/);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});
