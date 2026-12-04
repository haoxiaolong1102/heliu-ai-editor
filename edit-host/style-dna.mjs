import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { failure, sourcePath } from './project-store.mjs';
import { parseReferenceSamples } from './reference-analysis.mjs';

const execute = promisify(execFile);

export function styleDnaRootDir() {
  if (process.env.MENGYANG_STYLE_DNA_DIR) return path.resolve(process.env.MENGYANG_STYLE_DNA_DIR);
  return path.join(os.homedir(), '.heliu', 'style-dna');
}

// 6 套 100% 合规开源审美内置风格（对齐剪映最受欢迎的 6 大口播/Vlog 视觉体系，零第三方商业字体侵权）
export const BUILTIN_STYLE_DNA = [
  {
    id: 'builtin-clean-minimal',
    builtin: true,
    name: '高定极简白字（口播首选）',
    sourceLabel: '内置开源审美',
    mood: '清透人像',
    aspect: '16:9',
    fps: 30,
    avgShotSeconds: 4.2,
    pacingLabel: '紧凑口播 · 4.2s/镜',
    recommendedMotion: 'zoom-in',
    colorFilter: 'brightness(1.05) contrast(1.06) saturate(1.08)',
    palette: ['#181B24', '#F5C842', '#FCFCF6', '#64748B', '#38BDF8'],
    captionStyle: {
      fontFamily: '"PingFang SC", "Noto Sans SC", sans-serif',
      fontLabel: '思源黑体 / 苹方（开源无衬线）',
      color: '#FCFCF6',
      accentColor: '#F5C842',
      background: 'rgba(14,16,22,0.72)',
      fontSize: 46,
      shadow: '0 3px 12px rgba(0,0,0,0.85)',
    },
    audioTargetDb: -16.5,
    bgmVolume: 0.12,
    aiPrompt: '请按「高定极简白字」风格剪辑：画面轻度提亮清透（brightness 1.05, contrast 1.06），每 4 秒左右切换一次缓慢推进运镜，底部居中白色 46px 清晰黑投影字幕，章节标题用左侧亮黄竖条+半透明磨砂底板，配乐压低至 12% 衬底。',
  },
  {
    id: 'builtin-variety-yellow',
    builtin: true,
    name: '爆款综艺黄字黑描边',
    sourceLabel: '内置开源审美',
    mood: '高饱和活力',
    aspect: '9:16',
    fps: 30,
    avgShotSeconds: 2.3,
    pacingLabel: '快节奏卡点 · 2.3s/镜',
    recommendedMotion: 'punch-in',
    colorFilter: 'brightness(1.06) contrast(1.12) saturate(1.18)',
    palette: ['#FDE047', '#111827', '#FF4D8D', '#FFFFFF', '#38BDF8'],
    captionStyle: {
      fontFamily: '"PingFang SC", "Noto Sans SC", sans-serif',
      fontLabel: '粗体无衬线 + 强对比黄字',
      color: '#FDE047',
      accentColor: '#FF4D8D',
      background: 'rgba(17,24,39,0.82)',
      fontSize: 52,
      shadow: '0 4px 0 #000000, 0 6px 14px rgba(0,0,0,0.85)',
    },
    audioTargetDb: -14.5,
    bgmVolume: 0.16,
    aiPrompt: '请按「爆款综艺黄字」风格剪辑：节奏紧凑约 2.3 秒一个景别急推（punch-in），画面色彩饱满提亮，字幕使用醒目亮黄色 52px 粗体加厚黑投影，重点词配合弹出音效与综艺章节条，配乐音量 16%。',
  },
  {
    id: 'builtin-warm-film',
    builtin: true,
    name: '暖调胶片 Vlog',
    sourceLabel: '内置开源审美',
    mood: '暖调胶片',
    aspect: '16:9',
    fps: 24,
    avgShotSeconds: 5.8,
    pacingLabel: '舒缓叙事 · 5.8s/镜',
    recommendedMotion: 'handheld',
    colorFilter: 'sepia(0.16) contrast(1.08) saturate(1.14) brightness(1.02)',
    palette: ['#D97706', '#292524', '#FEF3C7', '#92400E', '#F59E0B'],
    captionStyle: {
      fontFamily: '"Songti SC", "Noto Serif SC", serif',
      fontLabel: '思源宋体 / 衬线文艺',
      color: '#FEF3C7',
      accentColor: '#F59E0B',
      background: 'rgba(28,25,23,0.68)',
      fontSize: 40,
      shadow: '0 2px 10px rgba(0,0,0,0.75)',
    },
    audioTargetDb: -18.0,
    bgmVolume: 0.18,
    aiPrompt: '请按「暖调胶片 Vlog」风格剪辑：画面套用暖棕胶片调色，呼吸手持微动运镜，镜头保留 5-6 秒舒缓呼吸感，使用奶油米白衬线体字幕与柔和淡入淡出转场，配乐音量 18%。',
  },
  {
    id: 'builtin-cyber-tech',
    builtin: true,
    name: '青橙科技评测',
    sourceLabel: '内置开源审美',
    mood: '青橙电影',
    aspect: '16:9',
    fps: 30,
    avgShotSeconds: 3.1,
    pacingLabel: '干脆利落 · 3.1s/镜',
    recommendedMotion: 'zoom-in',
    colorFilter: 'contrast(1.14) saturate(1.12) hue-rotate(-6deg)',
    palette: ['#0F172A', '#38BDF8', '#F97316', '#E2E8F0', '#22D3EE'],
    captionStyle: {
      fontFamily: '"PingFang SC", "Noto Sans SC", sans-serif',
      fontLabel: '极客科技无衬线',
      color: '#E2E8F0',
      accentColor: '#38BDF8',
      background: 'rgba(15,23,42,0.84)',
      fontSize: 44,
      shadow: '0 2px 12px rgba(0,0,0,0.9)',
    },
    audioTargetDb: -16.0,
    bgmVolume: 0.14,
    aiPrompt: '请按「青橙科技评测」风格剪辑：画面青橙电影对比色调，3 秒节奏切点搭配清脆科技 Whoosh/Ding 音效，字幕用冷白无衬线体配电光青章节信息条，配乐音量 14%。',
  },
];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const toHex = (r, g, b) => '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase();

async function loadCatalog() {
  const file = path.join(styleDnaRootDir(), 'catalog.json');
  try {
    const raw = await fs.readFile(file, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

async function saveCatalog(items) {
  const dir = styleDnaRootDir();
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, 'catalog.json');
  const tmp = `${file}.tmp.${process.pid}`;
  await fs.writeFile(tmp, JSON.stringify({ version: 1, items }, null, 2), 'utf8');
  await fs.rename(tmp, file);
}

export async function listStyleDna() {
  const saved = await loadCatalog();
  return [...saved, ...BUILTIN_STYLE_DNA];
}

export async function deleteStyleDna(id) {
  const saved = await loadCatalog();
  const next = saved.filter(item => item.id !== id);
  if (next.length === saved.length) throw failure('内置风格不可删除或该风格不存在', 404);
  await saveCatalog(next);
  const thumb = path.join(styleDnaRootDir(), 'thumbs', `${id}.jpg`);
  await fs.rm(thumb, { force: true }).catch(() => {});
  return { ok: true, id };
}

export async function readStyleDnaThumb(id) {
  if (!/^[a-z0-9_-]{4,64}$/i.test(String(id || ''))) return null;
  const thumb = path.join(styleDnaRootDir(), 'thumbs', `${id}.jpg`);
  try { return await fs.readFile(thumb); } catch { return null; }
}

function quantizePaletteFromRgb(buf, width, height) {
  // Quantize RGB into 5-bit buckets (32^3) to extract 5 distinct dominant colors fast & deterministically
  const buckets = new Map();
  const totalPixels = Math.floor(buf.length / 3);
  const step = Math.max(1, Math.floor(totalPixels / 12000));
  let sumR = 0, sumG = 0, sumB = 0, cnt = 0;
  let subBrightR = 0, subBrightG = 0, subBrightB = 0, subBrightCnt = 0;
  const subStartRow = Math.floor(height * 0.72);

  for (let i = 0; i < totalPixels; i += step) {
    const off = i * 3;
    const r = buf[off], g = buf[off + 1], b = buf[off + 2];
    sumR += r; sumG += g; sumB += b; cnt++;

    const row = Math.floor(i / width) % height;
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    if (row >= subStartRow && luma >= 195) {
      subBrightR += r; subBrightG += g; subBrightB += b; subBrightCnt++;
    }

    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const prev = buckets.get(key);
    if (prev) { prev.r += r; prev.g += g; prev.b += b; prev.n++; }
    else buckets.set(key, { r, g, b, n: 1 });
  }

  const ranked = [...buckets.values()].sort((a, b) => b.n - a.n);
  const picked = [];
  for (const b of ranked) {
    const cr = b.r / b.n, cg = b.g / b.n, cb = b.b / b.n;
    const distinct = picked.every(p => Math.hypot(p.r - cr, p.g - cg, p.b - cb) > 46);
    if (distinct) picked.push({ r: cr, g: cg, b: cb });
    if (picked.length >= 5) break;
  }
  while (picked.length < 5) picked.push({ r: 30 + picked.length * 40, g: 36 + picked.length * 36, b: 48 + picked.length * 34 });

  // Detect probable subtitle text color from bottom 28% high-luma pixels
  let captionColor = '#FCFCF6';
  let accentColor = '#F5C842';
  if (subBrightCnt > 12) {
    const sr = subBrightR / subBrightCnt, sg = subBrightG / subBrightCnt, sb = subBrightB / subBrightCnt;
    if (sr > 215 && sg > 195 && sb < 150) { captionColor = '#FDE047'; accentColor = '#FDE047'; }
    else if (sb > 215 && sg > 180 && sr < 150) { captionColor = '#38BDF8'; accentColor = '#38BDF8'; }
    else { captionColor = toHex(sr, sg, sb); }
  }
  // Pick most chromatic color from palette as accent
  let bestSat = 0;
  for (const p of picked) {
    const sat = Math.max(p.r, p.g, p.b) - Math.min(p.r, p.g, p.b);
    if (sat > bestSat && Math.max(p.r, p.g, p.b) > 95) {
      bestSat = sat;
      accentColor = toHex(p.r, p.g, p.b);
    }
  }

  return {
    palette: picked.map(p => toHex(p.r, p.g, p.b)),
    avgRgb: cnt ? { r: sumR / cnt, g: sumG / cnt, b: sumB / cnt } : { r: 128, g: 128, b: 128 },
    captionColor,
    accentColor,
  };
}

function synthesizeColorRecipe(samples, avgRgb) {
  const avgLuma = samples.length ? samples.reduce((s, f) => s + f.luma, 0) / samples.length : 128;
  const avgSat = samples.length ? samples.reduce((s, f) => s + (f.saturation || 40), 0) / samples.length : 45;
  const warmth = avgRgb.r - avgRgb.b; // > 12 warm, < -12 cool

  const brightness = clamp(1 + (avgLuma - 122) / 650, 0.92, 1.12);
  const contrast = clamp(1 + (avgSat > 55 ? 0.10 : 0.06), 1.02, 1.18);
  const saturate = clamp(0.88 + avgSat / 180, 0.85, 1.28);
  const parts = [
    `brightness(${brightness.toFixed(2)})`,
    `contrast(${contrast.toFixed(2)})`,
    `saturate(${saturate.toFixed(2)})`,
  ];
  let mood = '清透原色';
  if (avgSat < 18) { mood = '高反差黑白'; parts.unshift('grayscale(0.85)'); }
  else if (warmth > 18) { mood = '暖调胶片'; parts.push('sepia(0.12)'); }
  else if (warmth < -14) { mood = '冷调青橙'; parts.push('hue-rotate(-6deg)'); }
  else if (avgLuma > 138) { mood = '明亮通透'; }
  else if (avgLuma < 95) { mood = '暗黑电影'; }

  return { mood, colorFilter: parts.join(' ') };
}

export async function extractStyleDnaFromProjectVideo(store, editId, input = {}) {
  const relFile = String(input.file || '').trim().replace(/^\.\//, '');
  if (!relFile) throw failure('请选择媒体池中的一条成品视频来提取风格 DNA', 400);
  const workDir = await fs.realpath(store.workDir(editId));
  const absFile = sourcePath(workDir, relFile);
  const stat = await fs.stat(absFile).catch(() => null);
  if (!stat?.isFile()) throw failure('找不到该视频文件，请先将其导入媒体池', 404);

  const ffmpeg = process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
  const ffprobe = process.env.PRODUCER_FFPROBE_PATH || 'ffprobe';

  // 1. Probe dimensions, fps, duration
  const { stdout: probeOut } = await execute(ffprobe, [
    '-v', 'error', '-show_format', '-show_streams', '-of', 'json', absFile,
  ], { maxBuffer: 2 * 1024 * 1024, timeout: 15_000 });
  const probe = JSON.parse(probeOut || '{}');
  const vStream = (probe.streams || []).find(s => s.codec_type === 'video');
  const aStream = (probe.streams || []).find(s => s.codec_type === 'audio');
  if (!vStream) throw failure('所选文件不含视频画面，无法提取视觉风格', 400);

  const width = Number(vStream.width) || 1920;
  const height = Number(vStream.height) || 1080;
  const duration = Math.max(0.5, Number(probe.format?.duration || vStream.duration || 10));
  const [fNum, fDen] = String(vStream.avg_frame_rate || vStream.r_frame_rate || '30/1').split('/').map(Number);
  const fps = Math.round(clamp(fDen > 0 ? fNum / fDen : 30, 15, 60));
  const ratio = width / height;
  const aspect = Math.abs(ratio - 16 / 9) < 0.12 ? '16:9' : Math.abs(ratio - 9 / 16) < 0.12 ? '9:16' : Math.abs(ratio - 1) < 0.1 ? '1:1' : `${width}×${height}`;

  const scanSeconds = Math.min(duration, 45);
  const sampleFps = 2;

  // 2. Scene cuts + signalstats
  let samples = [];
  try {
    const { stdout: scOut } = await execute(ffmpeg, [
      '-v', 'error', '-nostdin', '-i', absFile, '-t', String(scanSeconds),
      '-vf', `fps=${sampleFps},scale=160:-2,scdet=t=10,signalstats,metadata=mode=print:file=-`,
      '-an', '-f', 'null', '-',
    ], { maxBuffer: 6 * 1024 * 1024, timeout: 30_000 });
    samples = parseReferenceSamples(scOut);
  } catch { /* fallback to RGB palette only */ }

  const cutTimes = [];
  for (const frame of samples) {
    if (frame.score >= 12 && frame.time > 0.5 && frame.time < scanSeconds - 0.5) {
      if (!cutTimes.length || frame.time - cutTimes[cutTimes.length - 1] > 0.6) cutTimes.push(frame.time);
    }
  }
  const avgShotSeconds = Math.round((scanSeconds / (cutTimes.length + 1)) * 10) / 10;
  const pacingLabel = avgShotSeconds <= 2.6 ? `快节奏强卡点 · ${avgShotSeconds}s/镜`
    : avgShotSeconds <= 5.2 ? `紧凑口播 · ${avgShotSeconds}s/镜`
    : `自然舒缓 · ${avgShotSeconds}s/镜`;
  const recommendedMotion = avgShotSeconds <= 2.8 ? 'punch-in' : avgShotSeconds <= 5.5 ? 'zoom-in' : 'handheld';

  // 3. Extract 6 sampled RGB24 frames (96x54) for real dominant color palette + bottom subtitle color detection
  const rgbW = 96, rgbH = 54;
  let paletteInfo = { palette: ['#181B24', '#F5C842', '#FCFCF6', '#64748B', '#38BDF8'], avgRgb: { r: 128, g: 128, b: 128 }, captionColor: '#FCFCF6', accentColor: '#F5C842' };
  try {
    const stepRate = Math.max(0.15, 6 / scanSeconds);
    const { stdout: rgbBuf } = await execute(ffmpeg, [
      '-v', 'error', '-nostdin', '-i', absFile, '-t', String(scanSeconds),
      '-vf', `fps=${stepRate.toFixed(3)},scale=${rgbW}:${rgbH}`,
      '-frames:v', '6', '-an', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1',
    ], { encoding: 'buffer', maxBuffer: 4 * 1024 * 1024, timeout: 20_000 });
    if (rgbBuf?.length >= rgbW * rgbH * 3) {
      paletteInfo = quantizePaletteFromRgb(rgbBuf, rgbW, rgbH);
    }
  } catch { /* keep default palette */ }

  const { mood, colorFilter } = synthesizeColorRecipe(samples, paletteInfo.avgRgb);

  // 4. Measure audio loudness if audio stream exists
  let audioTargetDb = -16.5;
  if (aStream) {
    try {
      const { stderr: volOut } = await execute(ffmpeg, [
        '-v', 'info', '-nostdin', '-i', absFile, '-t', String(Math.min(duration, 30)),
        '-vn', '-af', 'volumedetect', '-f', 'null', '-',
      ], { maxBuffer: 2 * 1024 * 1024, timeout: 15_000 });
      const meanMatch = /mean_volume:\s*(-?[\d.]+)\s*dB/i.exec(volOut || '');
      if (meanMatch) audioTargetDb = Math.round(Number(meanMatch[1]) * 10) / 10;
    } catch { /* keep default */ }
  }
  const bgmVolume = audioTargetDb > -15 ? 0.15 : 0.11;

  // 5. Save real poster thumbnail to persistent Style DNA library
  const id = `dna_${crypto.randomBytes(6).toString('hex')}`;
  const thumbsDir = path.join(styleDnaRootDir(), 'thumbs');
  await fs.mkdir(thumbsDir, { recursive: true });
  const thumbPath = path.join(thumbsDir, `${id}.jpg`);
  const posterSeek = Math.min(Math.max(0.5, duration * 0.2), Math.max(0.5, duration - 0.5));
  let hasThumb = false;
  try {
    await execute(ffmpeg, [
      '-y', '-v', 'error', '-ss', posterSeek.toFixed(2), '-i', absFile,
      '-vframes', '1', '-vf', 'scale=480:-2', '-q:v', '4', thumbPath,
    ], { timeout: 15_000 });
    hasThumb = true;
  } catch { /* thumbnail optional */ }

  const baseName = path.basename(relFile, path.extname(relFile));
  const styleName = String(input.name || '').trim().slice(0, 60) || `${baseName} · 风格 DNA`;

  const entry = {
    id,
    builtin: false,
    name: styleName,
    sourceLabel: path.basename(relFile),
    createdAt: new Date().toISOString(),
    hasThumb,
    mood,
    aspect,
    width,
    height,
    fps,
    cutCount: cutTimes.length,
    avgShotSeconds,
    pacingLabel,
    recommendedMotion,
    colorFilter,
    palette: paletteInfo.palette,
    captionStyle: {
      fontFamily: '"PingFang SC", "Noto Sans SC", sans-serif',
      fontLabel: '系统/开源简体无衬线',
      color: paletteInfo.captionColor,
      accentColor: paletteInfo.accentColor,
      background: 'rgba(14,16,22,0.74)',
      fontSize: height > width ? 42 : 46,
      shadow: '0 3px 12px rgba(0,0,0,0.85)',
    },
    audioTargetDb,
    bgmVolume,
    aiPrompt: `请严格复刻我存入素材库的「${styleName}」剪辑风格：画幅 ${aspect}（${fps}fps），镜头平均节奏约 ${avgShotSeconds} 秒/镜（推荐运镜 ${recommendedMotion}），色彩倾向「${mood}」（滤镜配方 ${colorFilter}，主色板 ${paletteInfo.palette.join(' ')}），字幕主色 ${paletteInfo.captionColor}、强调色 ${paletteInfo.accentColor}，成片响度基准约 ${audioTargetDb} dB，配乐铺底音量约 ${Math.round(bgmVolume * 100)}%。`,
  };

  const saved = await loadCatalog();
  saved.unshift(entry);
  await saveCatalog(saved.slice(0, 60));
  return entry;
}
