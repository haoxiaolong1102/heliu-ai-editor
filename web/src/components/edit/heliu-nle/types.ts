export type HeliuTrackKind = 'video' | 'audio' | 'text' | 'fx';

export type HeliuClipKind = 'video' | 'image' | 'audio' | 'sfx' | 'caption' | 'quote' | 'renoise';

export type HeliuTransitionType =
  | 'none'
  | 'dissolve'
  | 'fade-black'
  | 'fade-white'
  | 'slide-left'
  | 'zoom-in'
  | 'light-leak'
  | 'glitch';

export type HeliuBlendMode = 'source-over' | 'screen' | 'overlay' | 'soft-light' | 'multiply';

export interface HeliuTransform {
  x: number;        // -100..100 (% of canvas width offset from center)
  y: number;        // -100..100 (% of canvas height offset from center)
  scale: number;    // 0.1..3.0
  rotation: number; // -180..180 deg
  opacity: number;  // 0..1
  blendMode: HeliuBlendMode;
}

export interface HeliuCrop {
  top: number;    // 0..45 %
  right: number;
  bottom: number;
  left: number;
}

export interface HeliuGrade {
  brightness: number;   // 0.4..1.6
  contrast: number;     // 0.4..1.6
  saturate: number;     // 0..2.0
  temperature?: number; // -1..1 (cool blue .. warm amber)
  vignette?: number;    // 0..1
  presetId?: string;
}

export interface HeliuReframe {
  x: number;
  y: number;
}

export interface HeliuTextStyle {
  fontSize?: number;    // relative multiplier 0.6..2.0
  color?: string;
  bgColor?: string;
  strokeColor?: string;
  yPercent?: number;    // 8..92
}

export interface HeliuKeyframe {
  time: number; // local seconds inside clip
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
}

export interface HeliuClip {
  id: string;
  kind: HeliuClipKind;
  trackId: string;
  start: number;
  duration: number;
  label: string;
  src?: string;
  sourceStart?: number;
  playbackRate?: number;
  volume?: number;
  muted?: boolean;
  hasAudio?: boolean;
  fit?: 'cover' | 'contain';
  transform?: HeliuTransform;
  crop?: HeliuCrop;
  grade?: HeliuGrade;
  reframe?: HeliuReframe;
  transitionIn?: { type: HeliuTransitionType; duration: number };
  fadeIn?: number;
  fadeOut?: number;
  audioLeadIn?: number;   // J-Cut: audio enters N seconds before visual cut
  audioTrailOut?: number; // L-Cut: audio lingers N seconds after visual cut
  text?: string;
  textStyle?: HeliuTextStyle;
  treatment?: string;
  preset?: string;
  accent?: string;
  params?: Record<string, unknown>;
  keyframes?: HeliuKeyframe[];
}

export interface HeliuTrack {
  id: string;
  code: string;
  label: string;
  kind: HeliuTrackKind;
  height: number;
  color: string;
  borderColor: string;
  textColor: string;
  muted?: boolean;
  hidden?: boolean;
  locked?: boolean;
}

export interface HeliuMarker {
  id: string;
  time: number;
  label: string;
  color: string;
}

export interface HeliuMediaItem {
  file: string;
  kind: 'video' | 'audio' | 'image';
  label: string;
  size: number;
  assetId?: string;
  resourceId?: string;
  sha256?: string;
  sortOrder?: number;
  sceneTag?: string;
  scriptLine?: string;
  usable?: boolean;
  aiNote?: string;
  suggestedTrim?: { start: number; end: number };
}

export interface HeliuMediaPlan {
  storyArcSummary: string;
  organizedAt: string;
  usableCount: number;
  rejectedCount: number;
}

export type HeliuVoiceEnhanceMode = 'natural' | 'studio-close' | 'broadcast' | 'off';

export interface HeliuFaceSafeZone {
  detected: boolean;
  faceBox?: { x: number; y: number; w: number; h: number };
  headTop?: number;
  chinBottom?: number;
  safeTopY: number;
  safeLowerY: number;
  recommendedTitleZone?: 'top' | 'lower-chest';
}

export interface HeliuSeamlessPreviewInfo {
  status: 'ready' | 'building' | 'none';
  key?: string;
  voiceMode?: HeliuVoiceEnhanceMode;
  includesPip?: boolean;
}

export type HeliuTasteGenre =
  | 'talking-head-editorial'
  | 'vlog-cinema'
  | 'vlog-japanese'
  | 'docu-essay'
  | 'energetic-lifestyle';

export type HeliuTypographyId = 'source-han-sans' | 'source-han-serif' | 'lxgw-wenkai' | 'smiley-sans';
export type HeliuCaptionLayout = 'cinema-minimal' | 'editorial-subtle' | 'clean-pill';
export type HeliuFilmLutId = 'none' | 'editorial-clean' | 'kodak-2383' | 'fuji-classic' | 'kodak-gold' | 'monochrome-cinema';
export type HeliuMusicPolicy = 'none' | 'breathe-in' | 'whisper-bed';
export type HeliuSfxRestraint = 'off' | 'minimal-warm' | 'rhythmic-soft';
export type HeliuPacingStyle = 'tight-speech' | 'vlog-breathing' | 'cinema-contemplative';

export interface HeliuTasteBrief {
  genre: HeliuTasteGenre;
  label: string;
  musicPolicy: HeliuMusicPolicy;
  sfxRestraint: HeliuSfxRestraint;
  typography: HeliuTypographyId;
  captionLayout: HeliuCaptionLayout;
  filmLut: HeliuFilmLutId;
  pacingStyle: HeliuPacingStyle;
  voiceEnhance: HeliuVoiceEnhanceMode;
  effectBudget: { maxEffects: number; maxSfx: number };
  defaultJCutSec?: number;
  defaultLCutSec?: number;
  rationale: string;
  updatedAt?: string;
}

export interface HeliuCanvasThemePalette {
  paper: string;
  frame: string;
  ink: string;
  accent: string;
  marker: string;
  talkAccent: string;
  ruleA: string;
  ruleB: string;
  dark: boolean;
}

export interface HeliuCanvasThemeItem {
  id: string;
  name: string;
  description: string;
  sourceRepo: string;
  license: string;
  coverFile: string;
  plate16x9: string;
  plate9x16: string;
  recommendedFont: HeliuTypographyId;
  pattern: string;
  palette: HeliuCanvasThemePalette;
}

export interface HeliuCanvasTemplate {
  id: string;
  name: string;
  layout: 'window' | 'presenter';
  windowPosition: 'right' | 'left' | 'bottom-right';
  plate16x9: string;
  plate9x16: string;
  recommendedFont: HeliuTypographyId;
  pattern: string;
  palette: HeliuCanvasThemePalette;
  coverTitle?: string;
  coverSubtitle?: string;
}

export function computePresenterWindowRect(width: number, height: number, windowPosition: 'right' | 'left' | 'bottom-right' = 'right') {
  const isVertical = height > width;
  if (isVertical) {
    const w = Math.round(width * 0.37);
    const h = Math.round(height * 0.27);
    const y = Math.round(height * 0.54);
    const x = windowPosition === 'left' ? Math.round(width * 0.07) : Math.round(width * 0.56);
    return { x, y, w, h, radius: Math.round(Math.min(width, height) * 0.022) };
  }
  if (windowPosition === 'bottom-right') {
    return {
      x: Math.round(width * 0.69),
      y: Math.round(height * 0.48),
      w: Math.round(width * 0.25),
      h: Math.round(height * 0.36),
      radius: Math.round(Math.min(width, height) * 0.022),
    };
  }
  const w = Math.round(width * 0.315);
  const h = Math.round(height * 0.64);
  const y = Math.round(height * 0.14);
  const x = windowPosition === 'left' ? Math.round(width * 0.06) : Math.round(width * 0.625);
  return { x, y, w, h, radius: Math.round(Math.min(width, height) * 0.024) };
}

export interface HeliuTimelineDoc {
  schemaVersion: number;
  engine: 'heliu-nle';
  editId: string;
  projectId: string;
  revision: number;
  width: number;
  height: number;
  fps: number;
  duration: number;
  media: HeliuMediaItem[];
  mediaPlan?: HeliuMediaPlan | null;
  faceSafeZone?: HeliuFaceSafeZone | null;
  seamlessPreview?: HeliuSeamlessPreviewInfo | null;
  tracks?: HeliuTrack[];
  markers?: HeliuMarker[];
  voiceEnhance?: HeliuVoiceEnhanceMode;
  tasteBrief?: HeliuTasteBrief;
  canvasTemplate?: HeliuCanvasTemplate | null;
  clips: HeliuClip[];
  proxyStatus?: Record<string, 'ready' | 'building' | 'native'>;
}

export interface HeliuExportJob {
  jobId: string;
  editId: string;
  status: 'running' | 'complete' | 'failed';
  progress: number;
  stage: string;
  outputPath: string | null;
  sizeBytes: number;
  error: string | null;
  createdAt: string;
  completedAt?: string;
}

export const DEFAULT_HELIU_TRACKS: HeliuTrack[] = [
  { id: 'fx-renoise', code: 'FX', label: '特效', kind: 'fx', height: 26, color: '#332319', borderColor: '#d97746', textColor: '#f3d2be' },
  { id: 'graphics', code: 'T2', label: '金句', kind: 'text', height: 26, color: '#332b19', borderColor: '#d4a64a', textColor: '#f5e4bc' },
  { id: 'captions', code: 'C1', label: '字幕', kind: 'text', height: 28, color: '#423026', borderColor: '#a66b46', textColor: '#f3e5dc' },
  { id: 'video-pip', code: 'V2', label: '画中画', kind: 'video', height: 42, color: '#2b2842', borderColor: '#7c6ee6', textColor: '#e9e5ff' },
  { id: 'video-main', code: 'V1', label: '视频', kind: 'video', height: 52, color: '#223146', borderColor: '#4c84c8', textColor: '#e8f1fc' },
  { id: 'audio-speech', code: 'A1', label: '原声', kind: 'audio', height: 40, color: '#1e3324', borderColor: '#4aa865', textColor: '#d9f2df' },
  { id: 'audio-sfx', code: 'A2', label: '音效', kind: 'audio', height: 26, color: '#1b3136', borderColor: '#3aa3b5', textColor: '#d4f0f5' },
];

export const DEFAULT_TRANSFORM: HeliuTransform = {
  x: 0,
  y: 0,
  scale: 1,
  rotation: 0,
  opacity: 1,
  blendMode: 'source-over',
};

export const RENOISE_PRESET_CATALOG = [
  { key: 'rn-fx-light-leak', label: '胶片暖阳漏光', badge: '光效', duration: 1.6, accent: '#ff8a3d', text: '' },
  { key: 'rn-fx-film-grain', label: '35mm 胶片颗粒', badge: '质感', duration: 10.0, accent: '#ffffff', text: '' },
  { key: 'rn-lower-third', label: '擦幕人物名片条', badge: '花字', duration: 3.6, accent: '#7ff5d6', text: '合流创作者\n自研原生引擎实战' },
  { key: 'rn-kinetic-headline', label: '逐字弹跳大标题', badge: '花字', duration: 3.0, accent: '#d4f075', text: '让每一帧画面都更有力量\n高光词:画面,力量' },
  { key: 'rn-pointer-callout', label: '脉冲折线标注气泡', badge: '标注', duration: 3.0, accent: '#d4f075', text: '核心重点 · 零延迟代理预览' },
  { key: 'rn-rolling-counter', label: '弹性数字滚动计数', badge: '数据', duration: 3.2, accent: '#d4f075', text: '60fps\n全自研时间线渲染' },
  { key: 'rn-step-progress', label: '联动进度步骤条', badge: '结构', duration: 4.0, accent: '#d4f075', text: '审片 | 精剪 | 字幕 | 动效 | 成片' },
  { key: 'rn-fx-glitch-burst', label: '条带撕裂故障特效', badge: '冲击', duration: 1.4, accent: '#7ff5d6', text: '' },
] as const;

export const TRANSITION_CATALOG: Array<{ type: HeliuTransitionType; label: string; desc: string; defaultDuration: number }> = [
  { type: 'none', label: '无转场', desc: '硬切直出', defaultDuration: 0 },
  { type: 'dissolve', label: '柔和叠化', desc: '经典平滑淡入', defaultDuration: 0.45 },
  { type: 'fade-black', label: '黑场渐隐', desc: '章节呼吸停顿', defaultDuration: 0.55 },
  { type: 'fade-white', label: '白闪冲击', desc: '情绪高潮闪白', defaultDuration: 0.35 },
  { type: 'slide-left', label: '左推滑动', desc: '节奏推进切换', defaultDuration: 0.4 },
  { type: 'zoom-in', label: '推镜缩放', desc: '动感拉近切入', defaultDuration: 0.4 },
  { type: 'light-leak', label: '暖光漏光转场', desc: '胶片情绪过渡', defaultDuration: 0.6 },
  { type: 'glitch', label: '故障撕裂', desc: '科技卡点切换', defaultDuration: 0.35 },
];

export const FILM_LOOK_PRESETS: Array<{ id: string; label: string; swatch: [string, string]; grade: HeliuGrade }> = [
  { id: 'natural', label: '原片还原', swatch: ['#3b4252', '#707b91'], grade: { brightness: 1, contrast: 1, saturate: 1, temperature: 0, vignette: 0, presetId: 'natural' } },
  { id: 'clean-vlog', label: '清透口播人像', swatch: ['#e6c7a8', '#7fa8c9'], grade: { brightness: 1.07, contrast: 0.96, saturate: 1.04, temperature: 0.08, vignette: 0.12, presetId: 'clean-vlog' } },
  { id: 'kodak-warm', label: '暖阳胶片 Kodak', swatch: ['#f59e0b', '#7c2d12'], grade: { brightness: 1.04, contrast: 1.08, saturate: 1.14, temperature: 0.28, vignette: 0.28, presetId: 'kodak-warm' } },
  { id: 'teal-orange', label: '青橙电影感', swatch: ['#0d9488', '#ea580c'], grade: { brightness: 0.98, contrast: 1.16, saturate: 1.18, temperature: -0.14, vignette: 0.36, presetId: 'teal-orange' } },
  { id: 'air-jp', label: '日系空气感', swatch: ['#bae6fd', '#fef3c7'], grade: { brightness: 1.12, contrast: 0.88, saturate: 0.92, temperature: -0.10, vignette: 0.05, presetId: 'air-jp' } },
  { id: 'dark-matte', label: '暗调高级灰', swatch: ['#334155', '#0f172a'], grade: { brightness: 0.92, contrast: 1.14, saturate: 0.72, temperature: -0.08, vignette: 0.42, presetId: 'dark-matte' } },
  { id: 'retro-hk', label: '复古港风夜色', swatch: ['#10b981', '#be123c'], grade: { brightness: 0.96, contrast: 1.22, saturate: 1.26, temperature: 0.18, vignette: 0.45, presetId: 'retro-hk' } },
  { id: 'mono-doc', label: '纪实黑白', swatch: ['#e2e8f0', '#1e293b'], grade: { brightness: 1.02, contrast: 1.24, saturate: 0, temperature: 0, vignette: 0.32, presetId: 'mono-doc' } },
];

export const CAPTION_STYLE_PRESETS: Array<{ id: string; label: string; style: HeliuTextStyle }> = [
  { id: 'doc-navy', label: '纪录片深蓝胶囊', style: { fontSize: 1, color: '#f6f8fc', bgColor: 'rgba(7, 26, 48, 0.86)', yPercent: 90 } },
  { id: 'clean-stroke', label: '极简白字黑描边', style: { fontSize: 1.08, color: '#ffffff', bgColor: 'transparent', strokeColor: '#000000', yPercent: 89 } },
  { id: 'variety-lime', label: '高能荧光黑底', style: { fontSize: 1.12, color: '#d4f075', bgColor: 'rgba(12, 13, 18, 0.90)', yPercent: 89 } },
  { id: 'cinema-gold', label: '电影字幕暖金', style: { fontSize: 1.04, color: '#fde68a', bgColor: 'transparent', strokeColor: '#090b10', yPercent: 91 } },
  { id: 'frosted-white', label: '清透磨砂浅条', style: { fontSize: 0.98, color: '#111827', bgColor: 'rgba(255, 255, 255, 0.88)', yPercent: 89 } },
];

export const HELIU_FONT_OPTIONS: Array<{ id: HeliuTypographyId; label: string; vibe: string; file: string; familyName: string; cssFamily: string }> = [
  { id: 'source-han-sans', label: '思源黑体', vibe: '极简克制口播', file: 'SourceHanSansCN-Medium.otf', familyName: 'HeliuSourceHanSans', cssFamily: '"HeliuSourceHanSans", "Source Han Sans CN", "PingFang SC", sans-serif' },
  { id: 'source-han-serif', label: '思源宋体', vibe: '电影独白/杂志', file: 'SourceHanSerifCN-Medium.otf', familyName: 'HeliuSourceHanSerif', cssFamily: '"HeliuSourceHanSerif", "Source Han Serif CN", "Songti SC", serif' },
  { id: 'lxgw-wenkai', label: '霞鹜文楷', vibe: '日系温暖手账', file: 'LXGWWenKai-Regular.ttf', familyName: 'HeliuLXGWWenKai', cssFamily: '"HeliuLXGWWenKai", "LXGW WenKai", "Kaiti SC", serif' },
  { id: 'smiley-sans', label: '得意黑', vibe: '轻快活力探店', file: 'SmileySans-Oblique.ttf', familyName: 'HeliuSmileySans', cssFamily: '"HeliuSmileySans", "Smiley Sans", "PingFang SC", sans-serif' },
];

export const HELIU_LUT_OPTIONS: Array<{
  id: HeliuFilmLutId;
  label: string;
  vibe: string;
  swatch: [string, string];
  previewFilter: string;
  tintOverlay?: { color: string; shadowColor?: string };
}> = [
  { id: 'none', label: '原片直出', vibe: '保留机内原色', swatch: ['#3b4252', '#707b91'], previewFilter: '' },
  { id: 'editorial-clean', label: '清透杂志人像', vibe: '口播真实肤色', swatch: ['#e6c7a8', '#8fb1cc'], previewFilter: 'brightness(1.03) contrast(1.05) saturate(0.97)' },
  { id: 'kodak-2383', label: 'Kodak 2383 电影拷贝', vibe: '院线青暗暖高光', swatch: ['#1e5768', '#e6b882'], previewFilter: 'brightness(1.01) contrast(1.10) saturate(0.93)', tintOverlay: { color: 'rgba(255, 206, 148, 0.08)', shadowColor: 'rgba(20, 68, 84, 0.10)' } },
  { id: 'fuji-classic', label: 'Fuji 日系清冷胶片', vibe: '空气感低饱和', swatch: ['#99c2d4', '#dce6ea'], previewFilter: 'brightness(1.03) contrast(1.04) saturate(0.84)', tintOverlay: { color: 'rgba(182, 224, 240, 0.07)', shadowColor: 'rgba(24, 48, 66, 0.08)' } },
  { id: 'kodak-gold', label: 'Kodak Gold 午后暖阳', vibe: '怀旧琥珀暖调', swatch: ['#d99443', '#7c4420'], previewFilter: 'brightness(1.03) contrast(1.06) saturate(0.96) sepia(0.09)', tintOverlay: { color: 'rgba(255, 192, 118, 0.09)' } },
  { id: 'monochrome-cinema', label: '纪实银盐黑白', vibe: 'Tri-X 电影灰阶', swatch: ['#e2e8f0', '#1e293b'], previewFilter: 'grayscale(1) contrast(1.14) brightness(1.02)' },
];

export const HELIU_TASTE_PRESETS: HeliuTasteBrief[] = [
  {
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
    rationale: '纯人声降噪修饰、禁用不搭 BGM，思源黑体轻柔字幕 + 清透杂志人像 LUT，全片柔和气音 ≤ 3 处。',
  },
  {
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
    rationale: '90% 干净硬切 + 呼吸留白 + J/L-Cut 声画错位，思源宋体无框电影字幕 + Kodak 2383 物理胶片 LUT。',
  },
  {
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
    rationale: '零人工音效、全靠真实环境声粘合，霞鹜文楷无框细字 + Fuji Classic Chrome 清冷空气感。',
  },
  {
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
    defaultLCutSec: 0.5,
    rationale: '播音室暖声质感 + 沉静长短交替 + 思源宋体电影排版，绝不打断叙事思考。',
  },
  {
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
    defaultLCutSec: 0.2,
    rationale: '得意黑活力排版 + Kodak Gold 午后暖阳，允许 ≤ 5 处声学体检通过的柔和低频点缀。',
  },
];
