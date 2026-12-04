import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { exportJianyingDraft } from '../jianying-export.mjs';
import { deleteStyleDna, extractStyleDnaFromProjectVideo, listStyleDna, readStyleDnaThumb } from '../style-dna.mjs';

const run = promisify(execFile);

test('exportJianyingDraft builds a valid multi-track JianyingPro draft and registers root_meta_info', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-jy-export-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const workDir = path.join(dir, 'project');
  const libDir = path.join(workDir, 'assets', 'library');
  const jyRoot = path.join(dir, 'com.lveditor.draft');
  await fs.mkdir(libDir, { recursive: true });
  await fs.mkdir(jyRoot, { recursive: true });
  await fs.writeFile(path.join(jyRoot, 'root_meta_info.json'), JSON.stringify({ all_draft_store: [], draft_ids: 0, root_path: jyRoot }));

  const ffmpeg = process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
  const vidPath = path.join(libDir, 'clip.mp4');
  const bgmPath = path.join(libDir, 'bgm.wav');
  await run(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=#224466:s=640x360:r=30:d=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', vidPath]);
  await run(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=4', '-c:a', 'pcm_s16le', bgmPath]);

  await fs.writeFile(path.join(workDir, 'index.html'), `<!doctype html><html><head><title>测试剪映导出</title></head><body>
    <div data-composition-id="main" data-width="1920" data-height="1080" data-fps="30" data-duration="4">
      <video id="v1" src="assets/library/clip.mp4" data-start="0" data-duration="2" data-media-offset="0.5" data-volume="1" data-track-index="0"></video>
      <video id="v2" src="assets/library/clip.mp4" data-start="2" data-duration="2" data-media-offset="1.5" data-volume="1" data-track-index="0"></video>
      <audio id="a1" src="assets/library/bgm.wav" data-start="0" data-duration="4" data-volume="0.10" data-track-index="1" data-label="轻配乐"></audio>
      <div id="text_caption_1" data-start="0.5" data-duration="2.5" data-track-kind="captions" style="color:#FDE047;font-size:48px;">你好这是校准字幕</div>
      <div id="template_card_1" data-beeftv-template-text="true" data-start="0.2" data-duration="3.0" style="color:#FFFFFF;font-size:44px;">章节标题卡</div>
    </div></body></html>`, 'utf8');

  const prevEnv = process.env.MENGYANG_JIANYING_DRAFTS_DIR;
  process.env.MENGYANG_JIANYING_DRAFTS_DIR = jyRoot;
  t.after(() => { if (prevEnv === undefined) delete process.env.MENGYANG_JIANYING_DRAFTS_DIR; else process.env.MENGYANG_JIANYING_DRAFTS_DIR = prevEnv; });

  const result = await exportJianyingDraft({ workDir: () => workDir }, 'test-edit', { name: '我的口播成片', installToJianying: true });
  assert.equal(result.ok, true);
  assert.equal(result.registeredInJianying, true);
  assert.equal(result.summary.videoClips, 2);
  assert.equal(result.summary.audioClips, 1);
  assert.equal(result.summary.textClips, 2);

  const info = JSON.parse(await fs.readFile(path.join(result.draftDir, 'draft_info.json'), 'utf8'));
  const content = JSON.parse(await fs.readFile(path.join(result.draftDir, 'draft_content.json'), 'utf8'));
  assert.equal(info.id, content.id);
  assert.equal(info.canvas_config.width, 1920);
  assert.equal(info.materials.videos.length, 2);
  assert.equal(info.materials.audios.length, 1);
  assert.equal(info.materials.texts.length, 2);
  const audioTrack = info.tracks.find(tr => tr.type === 'audio');
  assert.equal(audioTrack.segments[0].volume, 0.1);
  const captionMat = info.materials.texts.find(tx => tx.type === 'subtitle');
  assert.match(JSON.parse(captionMat.content).text, /你好这是校准字幕/);

  const rootMeta = JSON.parse(await fs.readFile(path.join(jyRoot, 'root_meta_info.json'), 'utf8'));
  assert.equal(rootMeta.all_draft_store.length, 1);
  assert.equal(rootMeta.all_draft_store[0].draft_id, info.id);
});

test('extractStyleDnaFromProjectVideo extracts palette, pacing, loudness, thumbnail and persists to personal library', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-style-dna-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const workDir = path.join(dir, 'project');
  const libDir = path.join(workDir, 'assets', 'library');
  const dnaDir = path.join(dir, 'dna-store');
  await fs.mkdir(libDir, { recursive: true });

  const ffmpeg = process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
  const refPath = path.join(libDir, 'old-hit.mp4');
  await run(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=#C26A2B:s=640x360:r=30:d=3', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', refPath]);

  const prevEnv = process.env.MENGYANG_STYLE_DNA_DIR;
  process.env.MENGYANG_STYLE_DNA_DIR = dnaDir;
  t.after(() => { if (prevEnv === undefined) delete process.env.MENGYANG_STYLE_DNA_DIR; else process.env.MENGYANG_STYLE_DNA_DIR = prevEnv; });

  const extracted = await extractStyleDnaFromProjectVideo({ workDir: () => workDir }, 'test-edit', { file: 'assets/library/old-hit.mp4', name: '暖橙爆款风格' });
  assert.equal(extracted.name, '暖橙爆款风格');
  assert.equal(extracted.palette.length, 5);
  assert.match(extracted.colorFilter, /brightness\(/);
  assert.equal(extracted.hasThumb, true);
  assert.ok(extracted.aiPrompt.includes('暖橙爆款风格'));

  const thumb = await readStyleDnaThumb(extracted.id);
  assert.ok(thumb && thumb.length > 500);

  const list = await listStyleDna();
  assert.equal(list[0].id, extracted.id);
  assert.ok(list.some(item => item.builtin === true));

  await deleteStyleDna(extracted.id);
  const afterDelete = await listStyleDna();
  assert.equal(afterDelete.some(item => item.id === extracted.id), false);
});
