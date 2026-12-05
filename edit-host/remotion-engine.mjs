import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_DIR = path.join(__dirname, 'remotion-studio');
const CACHE_ROOT = path.join(os.homedir(), '.cache', 'heliu-remotion');

// Preserve exact canvas aspect ratio (e.g. 4K vertical 2160x3840 -> 1080x1920, NEVER square-clamped!)
export function normalizeRemotionDimensions(rawW, rawH) {
  let w = Number(rawW) || 1080;
  let h = Number(rawH) || 1920;
  if (!Number.isFinite(w) || w <= 0) w = 1080;
  if (!Number.isFinite(h) || h <= 0) h = 1920;
  const maxSide = Math.max(w, h);
  if (maxSide > 1920) {
    const scale = 1920 / maxSide;
    w = Math.round(w * scale);
    h = Math.round(h * scale);
  }
  const minSide = Math.min(w, h);
  if (minSide < 480) {
    const scale = 480 / minSide;
    w = Math.round(w * scale);
    h = Math.round(h * scale);
  }
  w = Math.max(480, Math.round(w / 2) * 2);
  h = Math.max(480, Math.round(h / 2) * 2);
  return { W: w, H: h };
}

function findRemotionNodeModules() {
  const candidates = [
    process.env.HELIU_REMOTION_NODE_MODULES,
    path.join(STUDIO_DIR, 'node_modules'),
    path.join(CACHE_ROOT, 'runtime', 'node_modules'),
    path.join(__dirname, 'node_modules'),
    '/Volumes/拓展1t/海西传媒/海西工作台_宣传片/node_modules',
  ].filter(Boolean);
  for (const dir of candidates) {
    if (
      existsSync(path.join(dir, '@remotion', 'bundler', 'package.json'))
      && existsSync(path.join(dir, '@remotion', 'renderer', 'package.json'))
      && existsSync(path.join(dir, 'remotion', 'package.json'))
    ) {
      return dir;
    }
  }
  return null;
}

function findBrowserExecutable() {
  if (process.env.HELIU_CHROME_PATH && existsSync(process.env.HELIU_CHROME_PATH)) {
    return process.env.HELIU_CHROME_PATH;
  }
  const home = os.homedir();
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    path.join(home, 'Library', 'Caches', 'ms-playwright', 'chromium_headless_shell-1255', 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'),
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

let cachedModules = null;
function loadRemotionApi() {
  if (cachedModules) return cachedModules;
  const nm = findRemotionNodeModules();
  if (!nm) return null;
  const req = createRequire(path.join(nm, '_heliu_resolve.cjs'));
  const bundler = req('@remotion/bundler');
  const renderer = req('@remotion/renderer');
  const remotionPkg = req('remotion/package.json');
  cachedModules = {
    nodeModulesDir: nm,
    version: remotionPkg.version || '4.x',
    bundle: bundler.bundle,
    selectComposition: renderer.selectComposition,
    renderMedia: renderer.renderMedia,
    renderStill: renderer.renderStill,
    browserExecutable: findBrowserExecutable(),
  };
  return cachedModules;
}

export function detectRemotionEngine() {
  const api = loadRemotionApi();
  if (!api) {
    return {
      installed: false,
      version: null,
      nodeModulesDir: null,
      browserExecutable: findBrowserExecutable(),
      installHint: '未检测到 Remotion 4 运行时。在 edit-host/remotion-studio 中执行 npm install 或设置 HELIU_REMOTION_NODE_MODULES 即可启用 Remotion React 动效引擎。',
    };
  }
  return {
    installed: true,
    version: `Remotion ${api.version} + React`,
    nodeModulesDir: api.nodeModulesDir,
    browserExecutable: api.browserExecutable,
    capabilities: [
      'remotion-react-cards',
      'remotion-vp9-alpha-overlays',
      'remotion-eva-renoise',
      'remotion-fredtalk-2.5',
      'remotion-custom-tsx',
      'remotion-project-export',
    ],
  };
}

// Pre-bundle edit-host/remotion-studio ONCE per source hash so subsequent card renders take only ~2-4s!
let bundlePromise = null;
let bundleHashCache = '';

async function computeStudioSourceHash() {
  const files = [
    path.join(STUDIO_DIR, 'src', 'index.ts'),
    path.join(STUDIO_DIR, 'src', 'Root.tsx'),
    path.join(STUDIO_DIR, 'src', 'compositions', 'MotionCard.tsx'),
    path.join(STUDIO_DIR, 'src', 'compositions', 'EvaRenoiseOverlay.tsx'),
    path.join(STUDIO_DIR, 'src', 'compositions', 'FredTalkScene.tsx'),
  ];
  const h = crypto.createHash('sha1');
  for (const f of files) {
    const content = await fs.readFile(f, 'utf8').catch(() => '');
    h.update(f).update('\0').update(content).update('\0');
  }
  return h.digest('hex').slice(0, 12);
}

export function warmRemotionBundle() {
  ensureRemotionBundle().catch(() => {});
}

const FREDTALK_TEMPLATES = new Set([
  'ft-op05-flip',
  'ft-109-02-split',
  'ft-102-03-gather',
  'ft-hd02-handoff',
  'ft-ex08-conclusion',
  'ft-109-05-focus',
  'ft-capsule-overlay',
  'ft-108-callout',
]);

export const FREDTALK_BUILTIN_PRESETS = [
  { id: 'ft-op05-flip', label: 'OP05 · 痛点白卡 3D 翻面揭示结果', transparent: false, use: '痛点开场/反转揭示' },
  { id: 'ft-109-02-split', label: '109-02 · 暗色窗口侧移 + 右侧逐条紫高光清单', transparent: false, use: '要点列举/能力拆解' },
  { id: 'ft-102-03-gather', label: '102-03 · 三卡归入中心黑徽章展开全貌', transparent: false, use: '多素材汇总/系统整合' },
  { id: 'ft-hd02-handoff', label: 'HD02 · 旧卡缩小留位 + 新卡滑入接管', transparent: false, use: '对比切换/前后迭代' },
  { id: 'ft-ex08-conclusion', label: 'EX08 · 双组要素收束合一大黑卡结论', transparent: false, use: '深度总结/高冲击结论' },
  { id: 'ft-109-05-focus', label: '109-05 · 三行白卡 + 紫色左向箭头逐行聚焦', transparent: false, use: '片尾三要点/步骤预告' },
  { id: 'ft-capsule-overlay', label: 'FredTalk 黑胶囊透明叠层（#19191c + #D6BEFF）', transparent: true, use: '口播上方关键词/钩子' },
  { id: 'ft-108-callout', label: 'FredTalk 白底浮卡透明叠层（无描边软投影）', transparent: true, use: '口播角标/补充说明' },
];

let fredTalkCatalogCache = null;

function findFredTalkCatalogPath() {
  const candidates = [
    process.env.HELIU_FREDTALK_CATALOG,
    '/Volumes/拓展1t/FredTalk/library/catalog.json',
    path.join(os.homedir(), 'FredTalk', 'library', 'catalog.json'),
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return null;
}

export async function searchFredTalkCatalog({ query = '', use = '', limit = 6 } = {}) {
  const catalogPath = findFredTalkCatalogPath();
  if (!fredTalkCatalogCache && catalogPath) {
    try {
      const raw = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
      const items = Array.isArray(raw?.items) ? raw.items : [];
      fredTalkCatalogCache = items
        .filter(it => it && typeof it === 'object')
        .map(it => ({
          id: String(it.id || ''),
          name: String(it.name || it.title || ''),
          sceneType: String(it.sceneType || it.category || ''),
          summary: String(it.summary || it.description || it.motionSummary || '').slice(0, 180),
          uses: Array.isArray(it.uses) ? it.uses : [],
          source: String(it.source || ''),
        }));
    } catch {
      fredTalkCatalogCache = [];
    }
  }
  const all = Array.isArray(fredTalkCatalogCache) ? fredTalkCatalogCache : [];
  const terms = String(query || '').trim().toLowerCase().split(/[\s,，、/+]+/).filter(Boolean);
  const useFilter = String(use || '').trim().toLowerCase();
  const scored = all.map(item => {
    const hay = `${item.id} ${item.name} ${item.sceneType} ${item.summary} ${item.uses.join(' ')}`.toLowerCase();
    let score = 0;
    for (const t of terms) {
      if (hay.includes(t)) score += 3;
    }
    if (useFilter && hay.includes(useFilter)) score += 4;
    if (!terms.length && !useFilter) score = 1;
    return { item, score };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);

  return {
    catalogAvailable: Boolean(catalogPath),
    catalogPath: catalogPath || null,
    totalComponents: all.length,
    matches: scored.slice(0, Math.max(1, Math.min(12, Number(limit) || 6))).map(x => x.item),
    instantRemotionPresets: FREDTALK_BUILTIN_PRESETS,
    designRules: {
      canvas: '#ffffff',
      darkSurface: '#19191c',
      purpleLight: '#8554E8',
      purpleDark: '#D6BEFF',
      cardRadius: 24,
      cardShadow: '0 16px 25px 0 rgba(0,0,0,0.1333)',
      noStrokeBorders: true,
      motionCurve: 'settle() bezier(.22,1,.36,1) — 无抖动过冲回弹',
    },
  };
}

async function ensureRemotionBundle() {
  const api = loadRemotionApi();
  if (!api) {
    throw new Error('Remotion 运行时未就绪，请检查 @remotion/bundler 与 @remotion/renderer 安装路径。');
  }
  const srcHash = await computeStudioSourceHash();
  const outDir = path.join(CACHE_ROOT, `bundle-${srcHash}`);
  if (existsSync(path.join(outDir, 'index.html'))) {
    return { api, serveUrl: outDir };
  }
  if (bundlePromise && bundleHashCache === srcHash) {
    const serveUrl = await bundlePromise;
    return { api, serveUrl };
  }
  bundleHashCache = srcHash;
  bundlePromise = (async () => {
    await fs.mkdir(CACHE_ROOT, { recursive: true });
    // Symlink shared node_modules into studio dir if studio dir has no own node_modules,
    // so webpack resolves react & remotion cleanly without duplicating 300MB.
    const studioNm = path.join(STUDIO_DIR, 'node_modules');
    if (!existsSync(studioNm) && api.nodeModulesDir !== studioNm) {
      await fs.symlink(api.nodeModulesDir, studioNm, 'dir').catch(() => {});
    }
    const tmpOut = `${outDir}.tmp-${crypto.randomBytes(4).toString('hex')}`;
    try {
      await api.bundle({
        entryPoint: path.join(STUDIO_DIR, 'src', 'index.ts'),
        outDir: tmpOut,
        webpackOverride: (cfg) => ({
          ...cfg,
          resolve: {
            ...(cfg.resolve || {}),
            modules: [api.nodeModulesDir, ...(cfg.resolve?.modules || ['node_modules'])],
          },
        }),
      });
      await fs.rm(outDir, { recursive: true, force: true }).catch(() => {});
      await fs.rename(tmpOut, outDir);
      return outDir;
    } catch (err) {
      await fs.rm(tmpOut, { recursive: true, force: true }).catch(() => {});
      bundlePromise = null;
      throw err;
    }
  })();
  const serveUrl = await bundlePromise;
  return { api, serveUrl };
}

export async function renderRemotionCard({ spec = {}, outPath, animated = true }) {
  const { api, serveUrl } = await ensureRemotionBundle();
  const { W, H } = normalizeRemotionDimensions(spec.width, spec.height);
  const template = String(spec.template || 'hero-stat');
  const isFredTalk = FREDTALK_TEMPLATES.has(template);
  const isTransparent = Boolean(spec.transparentBackground)
    || template === 'hook-pill'
    || template === 'key-point'
    || template === 'ft-capsule-overlay'
    || template === 'ft-108-callout';
  const fps = 30;
  const dur = Math.max(1.0, Math.min(12, Number(spec.duration) || 3.5));
  const durationInFrames = Math.max(15, Math.round(dur * fps));

  const compositionId = isFredTalk ? 'HeliuFredTalk' : 'HeliuMotionCard';
  const inputProps = isFredTalk
    ? {
        template,
        title: spec.title || '核心结论',
        subtitle: spec.subtitle || '',
        highlight: spec.highlight || spec.tag || spec.badge || '',
        items: Array.isArray(spec.items) ? spec.items : undefined,
        transparent: isTransparent,
        width: W,
        height: H,
        fps,
        durationInFrames,
      }
    : {
        template,
        title: spec.title || '核心结论',
        subtitle: spec.subtitle || '',
        badge: spec.badge || '要点拆解',
        tag: spec.tag || (template === 'hook-pill' ? 'LIVE' : '01'),
        accent: spec.accent || '#d4f075',
        theme: spec.theme === 'paper' ? 'paper' : 'dark',
        transparentBackground: isTransparent,
        cta: spec.cta,
        footer: spec.footer,
        items: Array.isArray(spec.items) ? spec.items : undefined,
        leftTitle: spec.leftTitle,
        rightTitle: spec.rightTitle,
        leftValue: spec.leftValue,
        rightValue: spec.rightValue,
        leftItems: Array.isArray(spec.leftItems) ? spec.leftItems : undefined,
        rightItems: Array.isArray(spec.rightItems) ? spec.rightItems : undefined,
        statValue: spec.statValue,
        statLabel: spec.statLabel,
        note: spec.note,
        width: W,
        height: H,
        fps,
        durationInFrames,
      };

  const composition = await api.selectComposition({
    serveUrl,
    id: compositionId,
    inputProps,
    ...(api.browserExecutable ? { browserExecutable: api.browserExecutable } : {}),
  });

  if (!animated) {
    const pngOut = outPath.endsWith('.png') ? outPath : outPath.replace(/\.[^.]+$/, '.png');
    await api.renderStill({
      composition,
      serveUrl,
      output: pngOut,
      inputProps,
      frame: Math.min(durationInFrames - 1, Math.round(fps * 0.95)),
      imageFormat: 'png',
      ...(api.browserExecutable ? { browserExecutable: api.browserExecutable } : {}),
    });
    return { kind: 'image', engine: 'remotion', width: W, height: H, hasAlpha: isTransparent, actualOutPath: pngOut };
  }

  const targetOut = isTransparent && !outPath.endsWith('.webm')
    ? outPath.replace(/\.[^.]+$/, '.webm')
    : (!isTransparent && !outPath.endsWith('.mp4') ? outPath.replace(/\.[^.]+$/, '.mp4') : outPath);

  if (isTransparent) {
    await api.renderMedia({
      composition,
      serveUrl,
      outputLocation: targetOut,
      inputProps,
      codec: 'vp9',
      pixelFormat: 'yuva420p',
      imageFormat: 'png',
      muted: true,
      concurrency: Math.min(4, Math.max(2, os.cpus().length >> 1)),
      ...(api.browserExecutable ? { browserExecutable: api.browserExecutable } : {}),
    });
  } else {
    await api.renderMedia({
      composition,
      serveUrl,
      outputLocation: targetOut,
      inputProps,
      codec: 'h264',
      pixelFormat: 'yuv420p',
      crf: 18,
      imageFormat: 'jpeg',
      jpegQuality: 92,
      muted: true,
      concurrency: Math.min(4, Math.max(2, os.cpus().length >> 1)),
      ...(api.browserExecutable ? { browserExecutable: api.browserExecutable } : {}),
    });
  }

  return {
    kind: 'video',
    engine: 'remotion',
    width: W,
    height: H,
    duration: dur,
    hasAlpha: isTransparent,
    actualOutPath: targetOut,
  };
}

export async function renderRemotionOverlay({
  preset = 'eva-t01-keyword',
  text = '',
  accent = '#d4ff2e',
  width = 1080,
  height = 1920,
  duration = 2.6,
  outPath,
  fps = 30,
}) {
  const { api, serveUrl } = await ensureRemotionBundle();
  const { W, H } = normalizeRemotionDimensions(width, height);
  const safeFps = Math.max(15, Math.min(30, Math.round(Number(fps) || 30)));
  const dur = Math.max(0.6, Math.min(12, Number(duration) || 2.6));
  const durationInFrames = Math.max(15, Math.round(dur * safeFps));

  const inputProps = { preset, text, accent, width: W, height: H, fps: safeFps, durationInFrames };
  const composition = await api.selectComposition({
    serveUrl,
    id: 'HeliuOverlay',
    inputProps,
    ...(api.browserExecutable ? { browserExecutable: api.browserExecutable } : {}),
  });

  const targetOut = outPath.endsWith('.webm') ? outPath : outPath.replace(/\.[^.]+$/, '.webm');
  await api.renderMedia({
    composition,
    serveUrl,
    outputLocation: targetOut,
    inputProps,
    codec: 'vp9',
    pixelFormat: 'yuva420p',
    imageFormat: 'png',
    muted: true,
    concurrency: Math.min(4, Math.max(2, os.cpus().length >> 1)),
    ...(api.browserExecutable ? { browserExecutable: api.browserExecutable } : {}),
  });
  return { kind: 'video', engine: 'remotion', width: W, height: H, duration: dur, hasAlpha: true, actualOutPath: targetOut };
}

// Render AI-authored custom React TSX Remotion composition!
export async function renderRemotionCustomScene({
  code,
  width = 1080,
  height = 1920,
  fps = 30,
  duration = 3.5,
  outPath,
  transparent = false,
}) {
  const api = loadRemotionApi();
  if (!api) {
    throw new Error('Remotion 运行时未安装，无法执行自定义 TSX 动效渲染。');
  }
  const { W, H } = normalizeRemotionDimensions(width, height);
  const safeFps = Math.max(15, Math.min(60, Math.round(Number(fps) || 30)));
  const dur = Math.max(0.6, Math.min(20, Number(duration) || 3.5));
  const durationInFrames = Math.max(15, Math.round(dur * safeFps));

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'heliu-remotion-custom-'));
  try {
    await fs.symlink(api.nodeModulesDir, path.join(tmpDir, 'node_modules'), 'dir').catch(() => {});
    const srcDir = path.join(tmpDir, 'src');
    await fs.mkdir(srcDir, { recursive: true });
    await fs.writeFile(path.join(srcDir, 'CustomScene.tsx'), String(code || ''), 'utf8');
    await fs.writeFile(path.join(srcDir, 'Root.tsx'), `
import React from 'react';
import { Composition } from 'remotion';
import * as Mod from './CustomScene';
const Scene: React.FC = (Mod as any).default || (Mod as any).CustomScene || (Mod as any).Scene || (() => null);
export const Root: React.FC = () => (
  <Composition id="CustomScene" component={Scene} durationInFrames={${durationInFrames}} fps={${safeFps}} width={${W}} height={${H}} />
);
`, 'utf8');
    await fs.writeFile(path.join(srcDir, 'index.ts'), `import { registerRoot } from 'remotion';\nimport { Root } from './Root';\nregisterRoot(Root);\n`, 'utf8');

    const serveUrl = await api.bundle({
      entryPoint: path.join(srcDir, 'index.ts'),
      webpackOverride: (cfg) => ({
        ...cfg,
        resolve: {
          ...(cfg.resolve || {}),
          modules: [api.nodeModulesDir, ...(cfg.resolve?.modules || ['node_modules'])],
        },
      }),
    });
    const composition = await api.selectComposition({
      serveUrl,
      id: 'CustomScene',
      ...(api.browserExecutable ? { browserExecutable: api.browserExecutable } : {}),
    });

    const targetOut = transparent && !outPath.endsWith('.webm')
      ? outPath.replace(/\.[^.]+$/, '.webm')
      : (!transparent && !outPath.endsWith('.mp4') ? outPath.replace(/\.[^.]+$/, '.mp4') : outPath);

    await api.renderMedia({
      composition,
      serveUrl,
      outputLocation: targetOut,
      codec: transparent ? 'vp9' : 'h264',
      ...(transparent ? { pixelFormat: 'yuva420p', imageFormat: 'png' } : { pixelFormat: 'yuv420p', crf: 18 }),
      muted: true,
      concurrency: Math.min(4, Math.max(2, os.cpus().length >> 1)),
      ...(api.browserExecutable ? { browserExecutable: api.browserExecutable } : {}),
    });
    return { kind: 'video', engine: 'remotion-custom', width: W, height: H, duration: dur, hasAlpha: transparent, actualOutPath: targetOut };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

// Export a clean, standalone editable Remotion React workspace mirroring the user's edited timeline!
export async function exportRemotionProject({ doc, workDir, outDir }) {
  const { W, H } = normalizeRemotionDimensions(doc.width, doc.height);
  const fps = Math.max(24, Math.min(60, Math.round(Number(doc.fps) || 30)));
  const totalSec = Math.max(1, Number(doc.duration) || 10);
  const totalFrames = Math.max(30, Math.round(totalSec * fps));

  await fs.mkdir(path.join(outDir, 'src', 'compositions'), { recursive: true });
  await fs.mkdir(path.join(outDir, 'public', 'media'), { recursive: true });

  // Copy core Remotion studio components into exported project
  await fs.copyFile(path.join(STUDIO_DIR, 'package.json'), path.join(outDir, 'package.json'));
  await fs.copyFile(path.join(STUDIO_DIR, 'remotion.config.ts'), path.join(outDir, 'remotion.config.ts'));
  await fs.copyFile(path.join(STUDIO_DIR, 'src', 'compositions', 'MotionCard.tsx'), path.join(outDir, 'src', 'compositions', 'MotionCard.tsx'));
  await fs.copyFile(path.join(STUDIO_DIR, 'src', 'compositions', 'EvaRenoiseOverlay.tsx'), path.join(outDir, 'src', 'compositions', 'EvaRenoiseOverlay.tsx'));

  // Copy referenced timeline media files into public/media/
  const mediaMap = new Map();
  for (const clip of doc.clips || []) {
    if (!clip.src || mediaMap.has(clip.src)) continue;
    const absSrc = path.join(workDir, clip.src);
    if (!existsSync(absSrc)) continue;
    const flatName = clip.src.replace(/[^a-zA-Z0-9._-]/g, '_');
    await fs.copyFile(absSrc, path.join(outDir, 'public', 'media', flatName));
    mediaMap.set(clip.src, `media/${flatName}`);
  }

  const timelineData = {
    width: W,
    height: H,
    fps,
    durationInFrames: totalFrames,
    clips: (doc.clips || []).map(c => ({
      id: c.id,
      kind: c.kind,
      trackId: c.trackId,
      startFrame: Math.max(0, Math.round((Number(c.start) || 0) * fps)),
      durationInFrames: Math.max(1, Math.round((Number(c.duration) || 1) * fps)),
      sourceStartFrame: Math.max(0, Math.round((Number(c.sourceStart) || 0) * fps)),
      src: c.src ? (mediaMap.get(c.src) || null) : null,
      text: c.text || '',
      preset: c.preset || '',
      accent: c.accent || '#d4f075',
      volume: Number.isFinite(Number(c.volume)) ? Number(c.volume) : 1,
    })),
  };

  await fs.writeFile(path.join(outDir, 'src', 'timeline-data.json'), JSON.stringify(timelineData, null, 2), 'utf8');
  await fs.writeFile(path.join(outDir, 'src', 'HeliuTimeline.tsx'), `import React from 'react';
import { AbsoluteFill, Audio, Img, OffthreadVideo, Sequence, staticFile } from 'remotion';
import { HeliuEvaRenoiseOverlay } from './compositions/EvaRenoiseOverlay';
import timeline from './timeline-data.json';

export const HeliuTimeline: React.FC = () => {
  const mainClips = timeline.clips.filter(c => (c.kind === 'video' || c.kind === 'image') && c.trackId === 'video-main' && c.src);
  const pipClips = timeline.clips.filter(c => (c.kind === 'video' || c.kind === 'image') && c.trackId === 'video-pip' && c.src);
  const motionClips = timeline.clips.filter(c => (c.kind === 'eva' || c.kind === 'renoise' || c.kind === 'quote') && c.text);
  const captionClips = timeline.clips.filter(c => c.kind === 'caption' && c.text);
  const audioClips = timeline.clips.filter(c => (c.kind === 'audio' || c.kind === 'sfx' || c.kind === 'bgm') && c.src);

  return (
    <AbsoluteFill style={{ backgroundColor: '#090b10', fontFamily: '"PingFang SC", "Source Han Sans CN", sans-serif' }}>
      {mainClips.map(c => (
        <Sequence key={c.id} from={c.startFrame} durationInFrames={c.durationInFrames}>
          {c.kind === 'image' ? (
            <Img src={staticFile(c.src!)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : (
            <OffthreadVideo src={staticFile(c.src!)} startFrom={c.sourceStartFrame} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          )}
        </Sequence>
      ))}
      {pipClips.map(c => (
        <Sequence key={c.id} from={c.startFrame} durationInFrames={c.durationInFrames}>
          {c.kind === 'image' ? (
            <Img src={staticFile(c.src!)} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
          ) : (
            <OffthreadVideo src={staticFile(c.src!)} muted style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
          )}
        </Sequence>
      ))}
      {motionClips.map(c => (
        <Sequence key={c.id} from={c.startFrame} durationInFrames={c.durationInFrames}>
          <HeliuEvaRenoiseOverlay preset={c.preset || 'eva-t21-quote'} text={c.text} accent={c.accent} width={timeline.width} height={timeline.height} fps={timeline.fps} durationInFrames={c.durationInFrames} />
        </Sequence>
      ))}
      {captionClips.map(c => (
        <Sequence key={c.id} from={c.startFrame} durationInFrames={c.durationInFrames}>
          <AbsoluteFill style={{ justifyContent: 'flex-end', alignItems: 'center', paddingBottom: '8.5%', pointerEvents: 'none' }}>
            <div style={{ color: '#fff', fontSize: Math.round(Math.min(timeline.width, timeline.height) * 0.043), fontWeight: 700, textAlign: 'center', maxWidth: '86%', textShadow: '0 2px 10px rgba(0,0,0,0.85), 0 0 3px rgba(0,0,0,0.95)' }}>
              {c.text}
            </div>
          </AbsoluteFill>
        </Sequence>
      ))}
      {audioClips.map(c => (
        <Sequence key={c.id} from={c.startFrame} durationInFrames={c.durationInFrames}>
          <Audio src={staticFile(c.src!)} volume={Math.min(1, Math.max(0, c.volume))} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
`, 'utf8');
  await fs.writeFile(path.join(outDir, 'src', 'Root.tsx'), `import React from 'react';
import { Composition } from 'remotion';
import { HeliuTimeline } from './HeliuTimeline';
import timeline from './timeline-data.json';

export const RemotionRoot: React.FC = () => (
  <Composition id="HeliuMain" component={HeliuTimeline} durationInFrames={timeline.durationInFrames} fps={timeline.fps} width={timeline.width} height={timeline.height} />
);
`, 'utf8');
  await fs.writeFile(path.join(outDir, 'src', 'index.ts'), `import { registerRoot } from 'remotion';\nimport { RemotionRoot } from './Root';\nregisterRoot(RemotionRoot);\n`, 'utf8');

  return { outputDir: outDir, width: W, height: H, fps, durationInFrames: totalFrames, mediaCount: mediaMap.size };
}
