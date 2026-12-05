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
  searchFredTalkCatalog,
} from '../remotion-engine.mjs';
import { auditTimelineAesthetics } from '../aesthetic-brain.mjs';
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

    // Verify FredTalk 2.5 native Remotion templates (OP05 flip MP4 + transparent capsule VP9 alpha .webm)
    const ftCatalog = await searchFredTalkCatalog({ query: '对比 结论', limit: 4 });
    assert.equal(ftCatalog.instantRemotionPresets.length, 8);
    assert.equal(ftCatalog.designRules.purpleLight, '#8554E8');

    const ftFlipPath = path.join(tmpDir, 'ft_op05.mp4');
    const ftFlip = await renderRemotionCard({
      spec: {
        template: 'ft-op05-flip',
        title: '合流工作台一键成片',
        subtitle: 'Remotion 4 × FredTalk 2.5',
        highlight: '一键成片',
        items: ['素材太乱、反复返工', '自动排序 + FredTalk 精剪直出'],
        width: 1920,
        height: 1080,
        duration: 2.2,
      },
      outPath: ftFlipPath,
      animated: true,
    });
    assert.equal(ftFlip.engine, 'remotion');
    assert.equal(ftFlip.hasAlpha, false);
    const ftFlipStat = await fs.stat(ftFlip.actualOutPath);
    assert.ok(ftFlipStat.size > 40_000);

    const ftCapPath = path.join(tmpDir, 'ft_cap.webm');
    const ftCap = await renderRemotionCard({
      spec: {
        template: 'ft-capsule-overlay',
        title: 'FredTalk 2.5 原生接入',
        highlight: 'FredTalk 2.5',
        width: 1920,
        height: 1080,
        duration: 1.5,
      },
      outPath: ftCapPath,
      animated: true,
    });
    assert.equal(ftCap.hasAlpha, true);
    assert.ok(ftCap.actualOutPath.endsWith('.webm'));
    const ftCapStat = await fs.stat(ftCap.actualOutPath);
    assert.ok(ftCapStat.size > 10_000);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('auditTimelineAesthetics allows V2 video-pip overlays without false main-track collision', async () => {
  const res = await auditTimelineAesthetics({
    duration: 20,
    voiceEnhance: 'natural',
    tasteBrief: { genre: 'talking-head-editorial', musicPolicy: 'none', sfxRestraint: 'minimal-warm' },
    clips: [
      { id: 'v1', kind: 'video', trackId: 'video-main', start: 0, duration: 10, src: 'assets/library/a.mp4' },
      { id: 'v2', kind: 'video', trackId: 'video-main', start: 10, duration: 10, src: 'assets/library/b.mp4' },
      { id: 'pip1', kind: 'video', trackId: 'video-pip', start: 0.5, duration: 3.5, src: 'assets/library/ft_cap.webm' },
      { id: 'pip2', kind: 'video', trackId: 'video-pip', start: 11, duration: 3.5, src: 'assets/library/ft_op05.mp4' },
    ],
  });
  assert.equal(res.pass, true, `Expected audit pass, got blockers: ${JSON.stringify(res.blockers)}`);
  assert.equal(res.blockers.length, 0);
});
