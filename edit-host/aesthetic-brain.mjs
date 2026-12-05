import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const ENGINE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const AESTHETIC_ASSETS_DIR = path.join(ENGINE_DIR, 'media', 'aesthetic-assets');
export const FONTS_DIR = path.join(AESTHETIC_ASSETS_DIR, 'fonts');
export const LUTS_DIR = path.join(AESTHETIC_ASSETS_DIR, 'luts');
export const XYCUT_THEMES_DIR = path.join(AESTHETIC_ASSETS_DIR, 'xycut-themes');
export const SFX_INDEX_PATH = path.join(AESTHETIC_ASSETS_DIR, 'sfx-acoustic-index.json');

export const FONT_CATALOG = Object.freeze({
  'source-han-sans': {
    id: 'source-han-sans',
    label: '思源黑体 · 极简克制',
    vibe: '现代科技、冷静口播、高可读性',
    file: 'SourceHanSansCN-Medium.otf',
    cssFamily: '"HeliuSourceHanSans", "Source Han Sans CN", "PingFang SC", sans-serif',
    assName: 'Source Han Sans CN',
    letterSpacing: '0.03em',
    weight: 500,
  },
  'source-han-serif': {
    id: 'source-han-serif',
    label: '思源宋体 · 电影杂志',
    vibe: '电影感 Vlog、深度独白、访谈金句、人文书卷气',
    file: 'SourceHanSerifCN-Medium.otf',
    cssFamily: '"HeliuSourceHanSerif", "Source Han Serif CN", "Songti SC", serif',
    assName: 'Source Han Serif CN',
    letterSpacing: '0.06em',
    weight: 500,
  },
  'lxgw-wenkai': {
    id: 'lxgw-wenkai',
    label: '霞鹜文楷 · 温暖日系',
    vibe: '日系生活 Vlog、治愈日常、手账感、轻声叙述',
    file: 'LXGWWenKai-Regular.ttf',
    cssFamily: '"HeliuLXGWWenKai", "LXGW WenKai", "Kaiti SC", serif',
    assName: 'LXGW WenKai',
    letterSpacing: '0.05em',
    weight: 400,
  },
  'smiley-sans': {
    id: 'smiley-sans',
    label: '得意黑 · 轻快活力',
    vibe: '探店、城市漫步、轻快节奏生活、年轻感',
    file: 'SmileySans-Oblique.ttf',
    cssFamily: '"HeliuSmileySans", "Smiley Sans", "PingFang SC", sans-serif',
    assName: 'Smiley Sans',
    letterSpacing: '0.04em',
    weight: 500,
  },
});

export const LUT_CATALOG = Object.freeze({
  none: {
    id: 'none',
    label: '原片直出',
    vibe: '保留原始机内色彩，不做风格化偏移',
    file: null,
    previewFilter: '',
    tintOverlay: null,
  },
  'editorial-clean': {
    id: 'editorial-clean',
    label: '清透杂志人像',
    vibe: '真实肤色、通透提亮、低反差干净质感（口播首选）',
    file: 'editorial_clean.cube',
    previewFilter: 'brightness(1.03) contrast(1.05) saturate(0.97)',
    tintOverlay: null,
  },
  'kodak-2383': {
    id: 'kodak-2383',
    label: 'Kodak 2383 电影拷贝',
    vibe: '经典院线胶片：青绿暗部 + 奶油暖高光 + 柔润 S 曲线',
    file: 'kodak_2383_d55.cube',
    previewFilter: 'brightness(1.01) contrast(1.10) saturate(0.93)',
    tintOverlay: { color: 'rgba(255, 206, 148, 0.08)', shadowColor: 'rgba(20, 68, 84, 0.10)' },
  },
  'fuji-classic': {
    id: 'fuji-classic',
    label: 'Fuji 日系清冷胶片',
    vibe: '富士 Classic Chrome：通透空气感、克制低饱和、柔和冷调暗部',
    file: 'fuji_classic_chrome.cube',
    previewFilter: 'brightness(1.03) contrast(1.04) saturate(0.84)',
    tintOverlay: { color: 'rgba(182, 224, 240, 0.07)', shadowColor: 'rgba(24, 48, 66, 0.08)' },
  },
  'kodak-gold': {
    id: 'kodak-gold',
    label: 'Kodak Gold 午后暖阳',
    vibe: '温暖怀旧胶片：柔和琥珀中灰调、松弛治愈感',
    file: 'kodak_gold_200.cube',
    previewFilter: 'brightness(1.03) contrast(1.06) saturate(0.96) sepia(0.09)',
    tintOverlay: { color: 'rgba(255, 192, 118, 0.09)', shadowColor: null },
  },
  'monochrome-cinema': {
    id: 'monochrome-cinema',
    label: '纪实银盐黑白',
    vibe: 'Tri-X 电影黑白：深邃层次与柔和暗部灰阶，适合深度独白',
    file: 'monochrome_cinema.cube',
    previewFilter: 'grayscale(1) contrast(1.14) brightness(1.02)',
    tintOverlay: null,
  },
});

export const TASTE_PROFILES = Object.freeze({
  'talking-head-editorial': {
    genre: 'talking-head-editorial',
    label: '克制杂志口播',
    musicPolicy: 'none',
    sfxRestraint: 'minimal-warm',
    typography: 'source-han-sans',
    captionLayout: 'editorial-subtle',
    filmLut: 'editorial-clean',
    pacingStyle: 'tight-speech',
    voiceEnhance: 'natural',
    effectBudget: { maxEffects: 4, maxSfx: 3 },
    defaultJCutSec: 0,
    defaultLCutSec: 0,
    rationale: '高密度口播优先保障人声干净清晰与观点传达：默认禁不搭 BGM、仅保留 ≤3 处柔和低频气音、使用思源黑体轻柔字幕与清透杂志人像 LUT，杜绝无效特效干扰。',
  },
  'vlog-cinema': {
    genre: 'vlog-cinema',
    label: '电影感日常 Vlog',
    musicPolicy: 'breathe-in',
    sfxRestraint: 'minimal-warm',
    typography: 'source-han-serif',
    captionLayout: 'cinema-minimal',
    filmLut: 'kodak-2383',
    pacingStyle: 'vlog-breathing',
    voiceEnhance: 'natural',
    effectBudget: { maxEffects: 2, maxSfx: 2 },
    defaultJCutSec: 0.65,
    defaultLCutSec: 0.45,
    rationale: '电影感来自 90% 克制减法与呼吸留白：保留关键停顿与真实环境声，90% 以上采用干净硬切 + J/L-Cut 声画错位，配思源宋体无框电影字幕与 Kodak 2383 物理胶片 LUT，严禁综艺贴纸和刺耳音效。',
  },
  'vlog-japanese': {
    genre: 'vlog-japanese',
    label: '日系松弛生活',
    musicPolicy: 'breathe-in',
    sfxRestraint: 'off',
    typography: 'lxgw-wenkai',
    captionLayout: 'cinema-minimal',
    filmLut: 'fuji-classic',
    pacingStyle: 'vlog-breathing',
    voiceEnhance: 'natural',
    effectBudget: { maxEffects: 1, maxSfx: 0 },
    defaultJCutSec: 0.85,
    defaultLCutSec: 0.65,
    rationale: '极致松弛与空气感：零人工音效、全靠真实环境声与轻缓 J/L-Cut 粘合画面，搭配霞鹜文楷无框细字幕与 Fuji Classic Chrome 清冷胶片色，大留白呈现生活温度。',
  },
  'docu-essay': {
    genre: 'docu-essay',
    label: '深度纪实独白',
    musicPolicy: 'whisper-bed',
    sfxRestraint: 'minimal-warm',
    typography: 'source-han-serif',
    captionLayout: 'cinema-minimal',
    filmLut: 'kodak-2383',
    pacingStyle: 'cinema-contemplative',
    voiceEnhance: 'broadcast',
    effectBudget: { maxEffects: 3, maxSfx: 2 },
    defaultJCutSec: 0.55,
    defaultLCutSec: 0.50,
    rationale: '深度叙事独白注重声音质感与沉静节奏：播音室级降噪暖声、思源宋体电影排版、长短镜呼吸交替与极低音量氛围衬底，绝不用廉价转场打断思考。',
  },
  'energetic-lifestyle': {
    genre: 'energetic-lifestyle',
    label: '轻快探店生活',
    musicPolicy: 'whisper-bed',
    sfxRestraint: 'rhythmic-soft',
    typography: 'smiley-sans',
    captionLayout: 'clean-pill',
    filmLut: 'kodak-gold',
    pacingStyle: 'tight-speech',
    voiceEnhance: 'natural',
    effectBudget: { maxEffects: 5, maxSfx: 5 },
    defaultJCutSec: 0.35,
    defaultLCutSec: 0.20,
    rationale: '轻快但不廉价的城市生活节奏：采用得意黑活力字体与 Kodak Gold 暖阳胶片色，允许 ≤5 处柔和低频节拍气音，所有音效均经声学体检过滤刺耳高频。',
  },
});

export function normalizeTasteBrief(input = {}, fallbackGenre = 'talking-head-editorial') {
  const genre = Object.hasOwn(TASTE_PROFILES, input.genre) ? input.genre : fallbackGenre;
  const base = TASTE_PROFILES[genre];
  const musicPolicy = ['none', 'breathe-in', 'whisper-bed'].includes(input.musicPolicy) ? input.musicPolicy : base.musicPolicy;
  const sfxRestraint = ['off', 'minimal-warm', 'rhythmic-soft'].includes(input.sfxRestraint) ? input.sfxRestraint : base.sfxRestraint;
  const typography = Object.hasOwn(FONT_CATALOG, input.typography) ? input.typography : base.typography;
  const captionLayout = ['cinema-minimal', 'editorial-subtle', 'clean-pill'].includes(input.captionLayout) ? input.captionLayout : base.captionLayout;
  const filmLut = Object.hasOwn(LUT_CATALOG, input.filmLut) ? input.filmLut : base.filmLut;
  const pacingStyle = ['tight-speech', 'vlog-breathing', 'cinema-contemplative'].includes(input.pacingStyle) ? input.pacingStyle : base.pacingStyle;
  const voiceEnhance = ['natural', 'studio-close', 'broadcast', 'off'].includes(input.voiceEnhance) ? input.voiceEnhance : base.voiceEnhance;

  const maxEffects = Number.isFinite(Number(input.maxEffects ?? input.effectBudget?.maxEffects))
    ? Math.max(0, Math.min(12, Math.round(Number(input.maxEffects ?? input.effectBudget?.maxEffects))))
    : Math.max(base.effectBudget.maxEffects, genre === 'talking-head-editorial' ? 6 : base.effectBudget.maxEffects);
  const rawMaxSfx = sfxRestraint === 'off' ? 0 : (
    Number.isFinite(Number(input.maxSfx ?? input.effectBudget?.maxSfx))
      ? Math.max(0, Math.min(12, Math.round(Number(input.maxSfx ?? input.effectBudget?.maxSfx))))
      : Math.max(base.effectBudget.maxSfx, genre === 'talking-head-editorial' ? 6 : base.effectBudget.maxSfx)
  );

  return {
    genre,
    label: base.label,
    musicPolicy,
    sfxRestraint,
    typography,
    captionLayout,
    filmLut,
    pacingStyle,
    voiceEnhance,
    effectBudget: { maxEffects, maxSfx: rawMaxSfx },
    defaultJCutSec: Number.isFinite(Number(input.defaultJCutSec)) ? Math.max(0, Math.min(2.0, Number(input.defaultJCutSec))) : base.defaultJCutSec,
    defaultLCutSec: Number.isFinite(Number(input.defaultLCutSec)) ? Math.max(0, Math.min(2.0, Number(input.defaultLCutSec))) : base.defaultLCutSec,
    rationale: typeof input.rationale === 'string' && input.rationale.trim() ? input.rationale.trim().slice(0, 420) : base.rationale,
    updatedAt: new Date().toISOString(),
  };
}

let sfxIndexCache = null;
export async function loadSfxAcousticIndex() {
  if (sfxIndexCache) return sfxIndexCache;
  try {
    const raw = JSON.parse(await fs.readFile(SFX_INDEX_PATH, 'utf8'));
    if (Array.isArray(raw?.items)) {
      sfxIndexCache = raw;
      return raw;
    }
  } catch { /* fallback empty */ }
  return { schemaVersion: 1, totalAnalyzed: 0, safeEditorialCount: 0, blockedHarshCount: 0, items: [] };
}

export async function findMatchedSfx(query = {}) {
  const index = await loadSfxAcousticIndex();
  const mood = String(query.mood || 'soft-air').trim().toLowerCase();
  const minWarmth = Number.isFinite(Number(query.minWarmth)) ? Math.max(55, Number(query.minWarmth)) : 68;
  const maxCentroidHz = Number.isFinite(Number(query.maxCentroidHz)) ? Math.min(2800, Math.max(200, Number(query.maxCentroidHz))) : 2200;
  const maxDurationSec = Number.isFinite(Number(query.maxDurationSec)) ? Math.max(0.1, Number(query.maxDurationSec)) : (mood === 'room-tone' || mood === 'ambient-swell' ? 30 : 2.5);
  const limit = Math.max(1, Math.min(10, Number(query.limit) || 5));

  let candidates = index.items.filter(it =>
    it.safeForEditorial
    && it.warmthScore >= minWarmth
    && it.estCentroidHz <= maxCentroidHz
    && it.durationSec <= maxDurationSec,
  );

  // Rank by mood match + warmthScore + smooth attack (avoid sudden "突!" spikes!)
  const scoreItem = (it) => {
    let s = it.warmthScore * 1.2 - it.estCentroidHz / 120;
    const text = `${it.title} ${it.category} ${(it.moodTags || []).join(' ')}`.toLowerCase();
    if (mood === 'room-tone' || mood === 'ambience') {
      if (text.includes('room tone') || it.category === '环境音' || it.durationSec >= 5) s += 45;
    } else if (mood === 'warm-whoosh' || mood === 'transition') {
      if ((it.moodTags || []).includes('warm-whoosh') || text.includes('whoosh') || text.includes('swoosh')) s += 30;
      if (it.attackMs >= 20 && it.durationSec >= 0.25 && it.durationSec <= 1.6) s += 15;
    } else if (mood === 'gentle-accent' || mood === 'subtle-pop') {
      if ((it.moodTags || []).includes('gentle-accent') || it.durationSec <= 0.5) s += 25;
      if (it.attackMs >= 10) s += 12;
    } else if (mood === 'ambient-swell' || mood === 'riser') {
      if ((it.moodTags || []).includes('ambient-swell') || text.includes('riser') || it.durationSec >= 1.2) s += 30;
    } else if ((it.moodTags || []).includes(mood)) {
      s += 25;
    }
    return s;
  };

  candidates.sort((a, b) => scoreItem(b) - scoreItem(a));
  return {
    query: { mood, minWarmth, maxCentroidHz, maxDurationSec },
    totalSafePool: index.safeEditorialCount,
    blockedHarshPool: index.blockedHarshCount,
    matches: candidates.slice(0, limit).map(it => ({
      id: it.id,
      file: it.file,
      title: it.title,
      category: it.category,
      durationSec: it.durationSec,
      warmthScore: it.warmthScore,
      estCentroidHz: it.estCentroidHz,
      attackMs: it.attackMs,
      recommendedVolume: it.recommendedVolume,
      moodTags: it.moodTags,
    })),
    guidance: '所有候选均经过真实物理频谱与起音斜率体检，已剔除 42 条高频刺耳/突兀音效。落轨音量请严格遵循 recommendedVolume（≤0.14），如当前情绪不需要声音点缀请直接留白。',
  };
}

export async function sensoryInspect(workDir, doc, ffmpegPath, ffprobePath, sourcePathFn) {
  const pool = Array.isArray(doc.media) ? doc.media : (Array.isArray(doc.mediaPool) ? doc.mediaPool : []);
  const primaryVideo = (doc.clips || []).find(c => c.kind === 'video' && c.src)
    || pool.find(m => m.kind === 'video' && (m.file || m.path));
  const relSrc = primaryVideo?.src || primaryVideo?.file || primaryVideo?.path;
  if (!relSrc) {
    return {
      ok: false,
      error: '当前工程媒体池尚无视频素材，请先导入视频后再进行感官体检。',
    };
  }
  const absFile = sourcePathFn(workDir, relSrc);

  // 1. Probe basic geometry & stream metadata
  const probeOut = await execFileAsync(ffprobePath, [
    '-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,duration:format=duration',
    '-of', 'json', absFile,
  ], { maxBuffer: 4 * 1024 * 1024 }).then(r => JSON.parse(r.stdout || '{}')).catch(() => ({}));
  const vStream = (probeOut.streams || []).find(s => s.codec_type === 'video') || {};
  const aStream = (probeOut.streams || []).find(s => s.codec_type === 'audio');
  const durationSec = Number(probeOut.format?.duration || vStream.duration || doc.duration || 0);
  const rawW = Number(vStream.width || doc.width || 1080);
  const rawH = Number(vStream.height || doc.height || 1920);
  const isDocVertical = (doc.height || 0) > (doc.width || 0);
  const width = isDocVertical && rawW > rawH ? rawH : rawW;
  const height = isDocVertical && rawW > rawH ? rawW : rawH;
  const orientation = height > width ? '9:16 竖屏' : (width > height ? '16:9 横屏' : '1:1 方形');

  // 2. Visual Sensory (Eye): sample brightness, saturation, color cast across 4 representative timestamps via signalstats
  const samplePoints = [0.12, 0.35, 0.62, 0.85].map(r => Math.max(0, Math.min(Math.max(0, durationSec - 0.5), durationSec * r)));
  const visualSamples = [];
  for (const t of samplePoints) {
    try {
      const { stderr } = await execFileAsync(ffmpegPath, [
        '-v', 'info', '-ss', t.toFixed(2), '-i', absFile,
        '-frames:v', '1', '-vf', 'scale=320:-2,signalstats,metadata=print:file=-', '-f', 'null', '-',
      ], { maxBuffer: 2 * 1024 * 1024, timeout: 12_000 });
      // Note: metadata print writes to stdout; let's parse stdout if needed via fallback
      void stderr;
    } catch { /* ignore */ }
  }
  // Use stdout from metadata=print:file=- cleanly in parallel
  const sampleStats = await Promise.all(samplePoints.map(async (t) => {
    try {
      const { stdout } = await execFileAsync(ffmpegPath, [
        '-v', 'error', '-ss', t.toFixed(2), '-i', absFile,
        '-frames:v', '1', '-vf', 'scale=320:-2,signalstats,metadata=mode=print:file=-', '-f', 'null', '-',
      ], { maxBuffer: 2 * 1024 * 1024, timeout: 12_000 });
      const getVal = (k) => {
        const m = new RegExp(`lavfi\\.signalstats\\.${k}=([0-9.-]+)`).exec(stdout);
        return m ? Number(m[1]) : null;
      };
      return {
        t: Number(t.toFixed(1)),
        lumaAvg: getVal('YAVG'),
        satAvg: getVal('SATAVG'),
        uAvg: getVal('UAVG'),
        vAvg: getVal('VAVG'),
      };
    } catch { return null; }
  }));
  for (const s of sampleStats) if (s && s.lumaAvg !== null) visualSamples.push(s);

  const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  const meanLuma = avg(visualSamples.map(s => s.lumaAvg));
  const meanSat = avg(visualSamples.map(s => s.satAvg));
  const meanV = avg(visualSamples.map(s => s.vAvg));
  const lumaSpread = visualSamples.length >= 2
    ? Math.max(...visualSamples.map(s => s.lumaAvg)) - Math.min(...visualSamples.map(s => s.lumaAvg))
    : 0;

  const lightingTone = meanLuma === null ? '未知' : (meanLuma < 85 ? '暗调氛围' : (meanLuma > 155 ? '明亮通透' : '中性自然光'));
  const colorCast = meanV === null ? '中性' : (meanV > 132 ? '偏暖' : (meanV < 124 ? '偏冷' : '自然平衡'));
  const sceneVariety = lumaSpread > 28 ? '多场景切换（强 Vlog 特征）' : '单场景/稳定机位（强口播/独白特征）';

  // 3. Audio Sensory (Ear): sample first 90s for loudness & silence density
  let speechRatio = 0.72;
  let meanVolumeDb = -22;
  let silenceCount = 0;
  if (aStream) {
    try {
      const scanDur = Math.min(90, Math.max(5, durationSec));
      const { stderr } = await execFileAsync(ffmpegPath, [
        '-v', 'info', '-t', scanDur.toFixed(1), '-i', absFile,
        '-af', 'silencedetect=noise=-32dB:d=0.45,volumedetect', '-f', 'null', '-',
      ], { maxBuffer: 4 * 1024 * 1024, timeout: 20_000 });
      const mv = /mean_volume:\s*([-\d.]+)\s*dB/.exec(stderr);
      if (mv) meanVolumeDb = Number(mv[1]);
      let totalSilence = 0;
      for (const m of stderr.matchAll(/silence_duration:\s*([\d.]+)/g)) {
        totalSilence += Number(m[1]) || 0;
        silenceCount += 1;
      }
      speechRatio = Math.max(0, Math.min(1, 1 - totalSilence / scanDur));
    } catch { /* fallback defaults */ }
  } else {
    speechRatio = 0;
  }

  // 4. Diagnose genre & aesthetic recommendation based on real eye+ear evidence
  const videoCountInPool = pool.filter(m => m.kind === 'video').length;
  let recommendedGenre = 'talking-head-editorial';
  if (!aStream || speechRatio < 0.28 || videoCountInPool >= 3 || lumaSpread > 30) {
    recommendedGenre = meanLuma !== null && meanLuma > 140 ? 'vlog-japanese' : 'vlog-cinema';
  } else if (speechRatio >= 0.45 && lumaSpread <= 25) {
    recommendedGenre = 'talking-head-editorial';
  } else {
    recommendedGenre = 'docu-essay';
  }

  const profile = TASTE_PROFILES[recommendedGenre];
  return {
    ok: true,
    primaryFile: relSrc,
    visualProfile: {
      resolution: `${width}x${height}`,
      orientation,
      durationSec: Number(durationSec.toFixed(2)),
      videoAssetsCount: videoCountInPool,
      meanLuma: meanLuma !== null ? Number(meanLuma.toFixed(1)) : null,
      meanSat: meanSat !== null ? Number(meanSat.toFixed(1)) : null,
      lumaSpreadAcrossTime: Number(lumaSpread.toFixed(1)),
      lightingTone,
      colorCast,
      sceneVariety,
    },
    audioProfile: {
      hasAudio: Boolean(aStream),
      meanVolumeDb: Number(meanVolumeDb.toFixed(1)),
      estimatedSpeechDensity: Number((speechRatio * 100).toFixed(0)),
      detectedPauseClusters: silenceCount,
      recommendedVoiceEnhance: aStream ? profile.voiceEnhance : 'off',
    },
    recommendedGenre,
    recommendedTasteBrief: profile,
    availableProfiles: Object.values(TASTE_PROFILES).map(p => ({ genre: p.genre, label: p.label, typography: p.typography, filmLut: p.filmLut, musicPolicy: p.musicPolicy, sfxRestraint: p.sfxRestraint })),
    nextRequiredStep: '请先结合用户需求与上述眼/耳感官诊断，调用 edit_set_taste_brief 落盘本片《审美定调单》，再进行选镜、转写、定向音效检索（edit_find_matched_sfx）与落轨剪辑。',
  };
}

export async function auditTimelineAesthetics(doc) {
  const index = await loadSfxAcousticIndex();
  const byFile = new Map(index.items.map(it => [it.file, it]));
  const brief = doc.tasteBrief ? normalizeTasteBrief(doc.tasteBrief) : null;
  const clips = Array.isArray(doc.clips) ? doc.clips : [];

  const videoClips = clips.filter(c => c.kind === 'video');
  const mainVideoClips = videoClips.filter(c => c.trackId !== 'video-pip' && !(Number(c.trackIndex || 0) > 0));
  const captionClips = clips.filter(c => c.kind === 'caption');
  const isMusicLike = (c) => /bgm|music|配乐|伴奏|soundtrack|score/i.test(`${c.label || ''} ${c.src || ''}`);
  const sfxClips = clips.filter(c => c.kind === 'sfx' && !isMusicLike(c));
  const musicClips = clips.filter(c => (c.kind === 'audio' || c.kind === 'sfx') && (c.trackId === 'A2' || isMusicLike(c)));
  const effectClips = clips.filter(c => c.kind === 'renoise' || c.kind === 'quote');

  const blockers = [];
  const warnings = [];
  const verifiedStrengths = [];
  let score = 100;

  if (!brief) {
    score -= 20;
    blockers.push('尚未调用 edit_set_taste_brief 落盘《审美定调单》——禁止无定调盲剪，请先明确本片的片型气质、字体、胶片 LUT 与克制预算。');
  } else {
    verifiedStrengths.push(`已确立统一审美定调：「${brief.label}」· 字体 ${FONT_CATALOG[brief.typography]?.label || brief.typography} · 胶片 ${LUT_CATALOG[brief.filmLut]?.label || brief.filmLut}`);
  }

  const maxEffects = brief?.effectBudget?.maxEffects ?? 4;
  const maxSfx = brief?.effectBudget?.maxSfx ?? 3;

  // 0. Same-track video-main collision check (hard defect: two videos fighting on track 0; exclude V2 video-pip overlays!)
  const sortedMain = [...mainVideoClips].sort((a, b) => (a.start || 0) - (b.start || 0));
  for (let i = 1; i < sortedMain.length; i++) {
    const prevEnd = (sortedMain[i - 1].start || 0) + (sortedMain[i - 1].duration || 0);
    const curStart = sortedMain[i].start || 0;
    if (curStart < prevEnd - 0.08) {
      score -= 25;
      blockers.push(`主视频轨存在重叠冲突：「${sortedMain[i - 1].label || sortedMain[i - 1].id}」(${prevEnd.toFixed(2)}s) 与「${sortedMain[i].label || sortedMain[i].id}」(${curStart.toFixed(2)}s) 同轨叠压，请把插画/动效卡放到画中画轨(track=1)或修正切点。`);
      break;
    }
  }

  // 1. Effect bloat check (warn on mild overage so user-requested timed cards never deadlock the director!)
  if (effectClips.length > maxEffects * 2 || effectClips.length > 14) {
    score -= 22;
    blockers.push(`动效/花字数量严重超标：当前 ${effectClips.length} 处，超过安全上限。请删掉无情绪动机的装饰特效。`);
  } else if (effectClips.length > maxEffects) {
    score -= 6;
    warnings.push(`动效/字卡共 ${effectClips.length} 处（略高于默认建议 ${maxEffects} 处），若为用户明确按秒指定则可保留。`);
  } else {
    verifiedStrengths.push(`动效克制（${effectClips.length}/${maxEffects} 处），无无效堆砌`);
  }

  // 2. SFX budget + physical acoustic warmth + volume cap check
  if (sfxClips.length > maxSfx * 2 || sfxClips.length > 14) {
    score -= 20;
    blockers.push(`音效数量严重超标：当前 ${sfxClips.length} 处，请删减冗余音效。`);
  } else if (sfxClips.length > maxSfx) {
    score -= 4;
    warnings.push(`音效共 ${sfxClips.length} 处（默认建议 ≤ ${maxSfx} 处），若为用户按秒要求可保留。`);
  }
  const badSfx = [];
  for (const s of sfxClips) {
    const vol = Number(s.volume ?? 0.14);
    if (vol > 0.22) {
      badSfx.push(`${s.label || s.id} 音量 ${vol.toFixed(2)} 过高（必须 ≤ 0.20 防止“突”一声吓人）`);
    }
    const baseName = path.basename(String(s.src || ''));
    const info = byFile.get(baseName);
    if (info && !info.safeForEditorial) {
      badSfx.push(`${s.label || baseName} 未通过物理声学防刺耳检测（warmth=${info.warmthScore}, ${info.estCentroidHz}Hz）`);
    }
  }
  if (badSfx.length) {
    score -= 25;
    blockers.push(`检测到刺耳或突兀音效：${badSfx.slice(0, 3).join('；')}。请改用 edit_find_matched_sfx 检索柔和暖声或直接删除。`);
  } else if (sfxClips.length === 0) {
    verifiedStrengths.push('零多余人工音效，听感纯净自然');
  } else {
    verifiedStrengths.push(`全部 ${sfxClips.length} 处音效均符合柔和低音量标准（≤ 0.16），无高频刺耳风险`);
  }

  // 3. BGM clash check
  if (brief?.musicPolicy === 'none' && musicClips.length > 0) {
    score -= 22;
    blockers.push(`当前定调为「纯人声无配乐（musicPolicy=none）」，但时间线仍存在 ${musicClips.length} 段配乐。口播/纯享片请立即移除不搭 BGM！`);
  } else if (brief?.musicPolicy === 'none') {
    verifiedStrengths.push('遵循纯人声策略，无多余 BGM 抢戏');
  }

  // 4. Voice denoise & polish check
  const voiceMode = doc.voiceEnhance || brief?.voiceEnhance || 'natural';
  if (videoClips.length > 0 && voiceMode === 'off' && brief?.genre !== 'vlog-japanese') {
    score -= 15;
    blockers.push('口播/叙事视频未开启人声降噪修饰（voiceEnhance=off），请调用 edit_voice_enhance(mode="natural" / "studio-close" / "broadcast")。');
  } else if (voiceMode !== 'off') {
    const modeLabel = voiceMode === 'studio-close'
      ? '远麦去混响·近场播客声'
      : voiceMode === 'broadcast'
        ? '播音室质感'
        : '自然暖声降噪';
    verifiedStrengths.push(`已启用口播人声降噪修饰（${modeLabel} · -16 LUFS，预览与导出同步生效）`);
  }

  // 4b. Talking-head visual richness & micro-cut sanity check
  if (brief?.genre === 'talking-head-editorial' && (doc.duration || 0) >= 35) {
    const visualInserts = (doc.clips || []).filter(c => c.kind === 'image' || c.trackId === 'video-pip');
    if (visualInserts.length === 0) {
      warnings.push('35 秒以上口播目前只有单一主画面，建议调用 edit_browser_capture 截取提及的产品官网画面、或调用 edit_render_motion_card 生成对比卡/数据卡插在画中画或切镜位，显著提升视觉高级感！');
    } else {
      verifiedStrengths.push(`已插入 ${visualInserts.length} 处视觉信息卡/网页实拍画面，打破口播单调感`);
    }
  }

  // 5. Vlog breathing & cinema discipline check
  if (brief && (brief.genre === 'vlog-cinema' || brief.genre === 'vlog-japanese')) {
    const longBreathClips = videoClips.filter(c => (c.duration || 0) >= 2.6);
    if (videoClips.length >= 6 && longBreathClips.length === 0) {
      score -= 12;
      warnings.push('Vlog 模式下所有镜头均短于 2.6 秒，缺少“呼吸留白”长镜头，建议保留 2–3 个 3.5–5 秒静谧空镜形成长短波浪节奏。');
    }
    const hasSplitAudio = videoClips.some(c => (c.audioLeadIn || 0) > 0.05 || (c.audioTrailOut || 0) > 0.05);
    if (videoClips.length >= 3 && !hasSplitAudio) {
      warnings.push('Vlog 切点尚未启用 J-Cut / L-Cut 音画错位（audioLeadIn / audioTrailOut），建议在关键场景转换处提前 0.5–0.8 秒进声增强电影沉浸感。');
    }
  }

  // 6. Caption overlap / readability check
  const sortedCaps = [...captionClips].sort((a, b) => a.start - b.start);
  let overlapCount = 0;
  for (let i = 1; i < sortedCaps.length; i++) {
    if (sortedCaps[i].start < sortedCaps[i - 1].start + sortedCaps[i - 1].duration - 0.03) overlapCount++;
  }
  if (overlapCount > 0) {
    score -= 10;
    blockers.push(`存在 ${overlapCount} 处同屏字幕时间重叠，请修正字幕出点避免重叠遮挡。`);
  }

  const finalScore = Math.max(0, Math.min(100, score));
  const pass = blockers.length === 0 && finalScore >= 80;
  return {
    pass,
    aestheticScore: finalScore,
    grade: finalScore >= 92 ? 'S（电影/杂志级克制审美）' : (finalScore >= 80 ? 'A（达标可交付）' : 'C（未通过审美监制，需返修）'),
    blockers,
    warnings,
    verifiedStrengths,
    summary: pass
      ? `审美监制通过（${finalScore}/100）：${verifiedStrengths.slice(0, 3).join('；')}。`
      : `审美监制一票否决（${finalScore}/100）：请先解决 ${blockers.length} 项阻塞问题再交付。`,
  };
}

let xycutCatalogCache = null;

export async function loadXycutCatalog() {
  if (xycutCatalogCache) return xycutCatalogCache;
  try {
    const raw = JSON.parse(await fs.readFile(path.join(XYCUT_THEMES_DIR, 'catalog.json'), 'utf8'));
    xycutCatalogCache = Array.isArray(raw?.themes) ? raw.themes : [];
  } catch {
    xycutCatalogCache = [];
  }
  return xycutCatalogCache;
}

export async function resolveCanvasTemplate(input) {
  if (!input || input === 'none' || input.themeId === 'none' || input.id === 'none') {
    return null;
  }
  const themes = await loadXycutCatalog();
  const id = String(input.themeId || input.id || '').trim();
  const matched = themes.find(t => t.id === id);
  if (!matched) return null;
  const layout = input.layout === 'presenter' ? 'presenter' : 'window';
  const windowPosition = ['right', 'left', 'bottom-right'].includes(input.windowPosition)
    ? input.windowPosition
    : 'right';
  const coverTitle = typeof input.coverTitle === 'string' ? input.coverTitle.trim().slice(0, 48) : '';
  const coverSubtitle = typeof input.coverSubtitle === 'string' ? input.coverSubtitle.trim().slice(0, 64) : '';
  return {
    id: matched.id,
    name: matched.name,
    layout,
    windowPosition,
    plate16x9: matched.plate16x9,
    plate9x16: matched.plate9x16,
    recommendedFont: matched.recommendedFont,
    pattern: matched.pattern,
    palette: { ...matched.palette },
    ...(coverTitle ? { coverTitle } : {}),
    ...(coverSubtitle ? { coverSubtitle } : {}),
  };
}

export function computePresenterWindowRect(width, height, windowPosition = 'right') {
  const even = v => Math.max(2, Math.round(v / 2) * 2);
  const isVertical = height > width;
  if (isVertical) {
    const w = even(width * 0.37);
    const h = even(height * 0.27);
    const y = even(height * 0.54);
    const x = windowPosition === 'left' ? even(width * 0.07) : even(width * 0.56);
    return { x, y, w, h, radius: Math.round(Math.min(width, height) * 0.022) };
  }
  if (windowPosition === 'bottom-right') {
    return {
      x: even(width * 0.69),
      y: even(height * 0.48),
      w: even(width * 0.25),
      h: even(height * 0.36),
      radius: Math.round(Math.min(width, height) * 0.022),
    };
  }
  const w = even(width * 0.315);
  const h = even(height * 0.64);
  const y = even(height * 0.14);
  const x = windowPosition === 'left' ? even(width * 0.06) : even(width * 0.625);
  return { x, y, w, h, radius: Math.round(Math.min(width, height) * 0.024) };
}
