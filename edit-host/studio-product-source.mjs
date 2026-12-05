import fs from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';

const __productDir = path.dirname(fileURLToPath(import.meta.url));
const REAL_CC0_SFX_DIR = path.join(__productDir, 'media', 'mengyang-assets', 'cc0-sfx');
const REAL_CC0_BGM_DIR = path.join(__productDir, 'media', 'bgm');
const REAL_CC0_BGM_FALLBACK = path.join(__productDir, 'media', 'director-vlog', 'local-forecast-slower-46s.mp3');

const REAL_PRESET_BGM_MAP = {
  'bgm-tech': 'bgm-tech.mp3',
  'bgm-groove': 'bgm-groove.mp3',
  'bgm-chill': 'bgm-chill.mp3',
  'bgm-cinematic': 'bgm-cinematic.mp3',
  'bgm-suspense-pulse': 'bgm-suspense-pulse.mp3',
  'bgm-vlog-sunny': 'bgm-vlog-sunny.mp3',
};

const REAL_PRESET_AUDIO_MAP = {
  'sfx-pop': 'pop.ogg',
  'sfx-whoosh': 'whoosh.ogg',
  'sfx-swoosh-fast': 'whoosh.ogg',
  'sfx-riser': 'riser.ogg',
  'sfx-tick-countdown': 'tick.ogg',
  'sfx-typing': 'tick.ogg',
  'sfx-shutter': 'tick.ogg',
  'sfx-camera-burst': 'tick.ogg',
  'sfx-ding': 'click.ogg',
  'sfx-chime-confirm': 'click.ogg',
  'sfx-impact': 'impact.ogg',
  'sfx-sub-drop': 'impact.ogg',
  'sfx-alert-beep': 'click.ogg',
  'sfx-glitch-zap': 'whoosh.ogg',
  'eva-sfx-pop': 'pop.ogg',
  'eva-sfx-whoosh': 'whoosh.ogg',
  'eva-sfx-ding': 'click.ogg',
  'eva-sfx-impact': 'impact.ogg',
  'eva-sfx-click': 'click.ogg',
  'eva-sfx-riser': 'riser.ogg',
  'eva-sfx-applause': 'impact.ogg',
};

async function materializeRealCc0Audio(workDir, presetKey) {
  const isBgm = presetKey.startsWith('bgm-');
  let srcPath = null;
  if (isBgm) {
    const mapped = REAL_PRESET_BGM_MAP[presetKey] || 'bgm-tech.mp3';
    const candidate = path.join(REAL_CC0_BGM_DIR, mapped);
    const st = await fs.stat(candidate).catch(() => null);
    srcPath = st?.isFile() ? candidate : REAL_CC0_BGM_FALLBACK;
  } else if (REAL_PRESET_AUDIO_MAP[presetKey]) {
    srcPath = path.join(REAL_CC0_SFX_DIR, REAL_PRESET_AUDIO_MAP[presetKey]);
  }
  if (!srcPath) return null;
  const st = await fs.stat(srcPath).catch(() => null);
  if (!st?.isFile()) return null;
  const ext = path.extname(srcPath).toLowerCase() || '.ogg';
  const relPath = `assets/sfx/${presetKey}${ext}`;
  await fs.mkdir(path.join(workDir, 'assets', 'sfx'), { recursive: true });
  await fs.copyFile(srcPath, path.join(workDir, relPath));
  return relPath;
}

async function tryAutoMaterializeCc0Audio(workDir, rawRel) {
  const base = path.basename(String(rawRel || '').trim());
  if (!base || !/\.(ogg|mp3|wav|m4a)$/i.test(base)) return null;
  const stem = base.replace(/\.[^.]+$/, '');
  const candidates = [
    path.join(REAL_CC0_SFX_DIR, base),
    ...(REAL_PRESET_BGM_MAP[stem] ? [path.join(REAL_CC0_BGM_DIR, REAL_PRESET_BGM_MAP[stem])] : []),
    ...(REAL_PRESET_AUDIO_MAP[stem] ? [path.join(REAL_CC0_SFX_DIR, REAL_PRESET_AUDIO_MAP[stem])] : []),
    ...(base === 'local-forecast-slower-46s.mp3' ? [REAL_CC0_BGM_FALLBACK] : []),
    ...(/^bgm-/i.test(base) ? [path.join(REAL_CC0_BGM_DIR, 'bgm-tech.mp3'), REAL_CC0_BGM_FALLBACK] : []),
  ];
  for (const src of candidates) {
    const st = await fs.stat(src).catch(() => null);
    if (st?.isFile()) {
      const rel = `assets/sfx/${base}`;
      await fs.mkdir(path.join(workDir, 'assets', 'sfx'), { recursive: true });
      await fs.copyFile(src, path.join(workDir, rel));
      return { rel, abs: path.join(workDir, rel) };
    }
  }
  return null;
}
import { failure, atomicProjectSource, sourcePath } from './project-store.mjs';
import { ensureHfIds } from './hyperframes.mjs';
import { parseSilenceIntervals, runSilenceProcess } from './silence-analysis.mjs';
import { readVideoAudioPresence } from './library-media.mjs';
import { bindShotcraftTransition, installShotcraftMotionScript, resolveShotcraftTransition, SHOTCRAFT_PRESETS } from './shotcraft-transition.mjs';
import { installTimelineStyleScript, styledTimelineText, timelineFadeAttributes } from './timeline-text-style.mjs';
import { bindRenoiseMotionNode, installRenoiseMotionScript, isRenoiseMotionPreset, RENOISE_MOTION_KEYS, RENOISE_MOTION_PRESETS } from './renoise-motion.mjs';

export const PRODUCT_PRESET_KEYS = [
  'intro-title-card', 'chapter-divider', 'quote-highlight-card', 'outro-end-card',
  'bg-aurora-grid', 'bg-warm-cinema', 'bg-cyber-glass', 'bg-morandi-studio', 'bg-emerald-forest', 'bg-sunset-lounge',
  'flash-white', 'dip-black', 'lime-wipe', 'glitch-cut', 'film-burn', 'blur-dissolve',
  'iris-circle', 'split-shutter', 'neon-sweep', 'zoom-vignette',
  'tr-anticipation-zoom', 'tr-whip-pan', 'tr-impact-shake', 'tr-luma-blend', 'tr-rack-focus',
  'tr-organic-dissolve', 'tr-page-curl', 'tr-soft-wipe', 'tr-clean-line-wipe',
  'shutter-bars', 'filter-cinema-teal', 'filter-vintage-warm', 'filter-bw-high', 'filter-vignette', 'frame-viewfinder',
  'lut-film-70s', 'lut-film-ag200', 'lut-film-tx3200', 'lut-dg-clean', 'lut-dg-warm', 'lut-sf-moody', 'lut-sf-greens',
  'lut-slog3-709', 'lut-canon-709', 'lut-ice-blue',
  'fx-dome-magnifier', 'fx-tilt-shift', 'fx-crt', 'fx-ascii-rain', 'fx-shake', 'fx-luma-key', 'fx-rect-mask', 'fx-circle-mask', 'fx-local-mosaic',
  'cap-kinetic-focus', 'cap-editorial-reveal', 'cap-neon-pulse',
  'cap-cinema-bar', 'cap-bold-yellow', 'cap-glass-pill', 'cap-red-impact', 'cap-warm-doc',
  'sticker-lime-card', 'sticker-chapter', 'sticker-quote', 'sticker-speaker', 'sticker-warning', 'sticker-step', 'sticker-rec', 'sticker-like',
  'sticker-highlight-box', 'sticker-arrow-tip', 'sticker-countdown', 'sticker-lower-minimal',
  'mg-data-stat', 'mg-key-takeaway', 'mg-pros-cons', 'mg-timeline-node',
  ...RENOISE_MOTION_KEYS,
  'sfx-whoosh', 'sfx-swoosh-fast', 'sfx-pop', 'sfx-ding', 'sfx-impact', 'sfx-riser', 'sfx-shutter', 'sfx-typing',
  'sfx-sub-drop', 'sfx-chime-confirm', 'sfx-alert-beep', 'sfx-tick-countdown', 'sfx-camera-burst', 'sfx-glitch-zap',
  'bgm-groove', 'bgm-chill', 'bgm-tech', 'bgm-cinematic', 'bgm-vlog-sunny', 'bgm-suspense-pulse',
];

const EVA_PRESETS = {
  'eva-t01-keyword': { kind: 'fx', label: 'EVA · 酸柠关键词', duration: 1.4 },
  'eva-t08-highlight': { kind: 'fx', label: 'EVA · 荧光笔划重点', duration: 2.1 },
  'eva-t10-hud': { kind: 'fx', label: 'EVA · HUD 科技标注', duration: 2.2 },
  'eva-t13-chapter': { kind: 'fx', label: 'EVA · 科技蓝章节', duration: 2.2 },
  'eva-t15-learning': { kind: 'fx', label: 'EVA · 学习风提示卡', duration: 2.5 },
  'eva-t21-quote': { kind: 'fx', label: 'EVA · 杂志式金句', duration: 2.8 },
  'eva-t23-steps': { kind: 'fx', label: 'EVA · 创意波普步骤卡', duration: 2.6 },
  'eva-window-card': { kind: 'fx', target: 'window', label: 'EVA · 圆角讲者窗口', duration: 2.6, trackIndex: 36 },
  'eva-window-focus': { kind: 'fx', target: 'window', label: 'EVA · 主讲人焦点窗', duration: 2.2, trackIndex: 36 },
  'eva-window-circle': { kind: 'fx', target: 'window', label: 'EVA · 圆形讲者窗口', duration: 2.6, trackIndex: 36 },
  'eva-transition-wipe': { kind: 'fx', target: 'transition', label: 'EVA · 双镜头擦除转场', duration: .4, trackIndex: 36 },
  'eva-transition-flash': { kind: 'fx', target: 'transition', label: 'EVA · 闪白卡点转场', duration: .26, trackIndex: 36 },
  'eva-sfx-pop': { kind: 'audio', label: 'EVA · 轻弹', duration: 0.22, synth: 'pop' },
  'eva-sfx-whoosh': { kind: 'audio', label: 'EVA · 掠过', duration: 0.55, synth: 'whoosh' },
  'eva-sfx-ding': { kind: 'audio', label: 'EVA · 提示铃', duration: 0.48, synth: 'ding' },
  'eva-sfx-impact': { kind: 'audio', label: 'EVA · 重音', duration: 0.36, synth: 'impact' },
  'eva-sfx-click': { kind: 'audio', label: 'EVA · 轻点', duration: .15, synth: 'click' },
  'eva-sfx-riser': { kind: 'audio', label: 'EVA · 上升音', duration: .65, synth: 'riser' },
  'eva-sfx-applause': { kind: 'audio', label: 'EVA · 掌声', duration: 1.2, synth: 'applause' },
};

function evaOverlayStyle(key, root) {
  const width = Number(root.getAttribute('data-width')) || 1080;
  const height = Number(root.getAttribute('data-height')) || 1920;
  const shortSide = Math.min(width, height);
  const px = (fraction) => `${Math.max(1, Math.round(shortSide * fraction))}px`;
  const sans = '"PingFang SC","Noto Sans CJK SC",system-ui,sans-serif';
  const maxWidth = width < height ? '72%' : '41%';
  const base = `position:absolute;left:6%;max-width:${maxWidth};box-sizing:border-box;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;pointer-events:none;z-index:34;line-height:1.2`;
  if (key === 'eva-t01-keyword') {
    return `${base};top:8%;padding:${px(.01)} ${px(.019)};border-radius:${px(.006)};background:#d4ff2e;color:#0b0b0d;font-family:${sans};font-size:${px(.05)};font-weight:900;box-shadow:0 ${px(.005)} ${px(.018)} #0b0b0d80;transform-origin:left center`;
  }
  if (key === 'eva-t13-chapter') {
    return `${base};top:16%;padding:${px(.012)} ${px(.018)};border-left:${px(.004)} solid #22e3ff;background:linear-gradient(105deg,#2a2cf2 45%,#111662ed);color:#f4f2ec;font-family:${sans};font-size:${px(.038)};font-weight:750;letter-spacing:.035em;box-shadow:0 0 ${px(.025)} #22e3ff36`;
  }
  if (key === 'eva-t08-highlight') {
    return `${base};bottom:24%;padding:${px(.012)} ${px(.018)};background-color:#111022eb;color:#f4f2ec;background-image:linear-gradient(0deg,#398250 0 12%,transparent 12%);background-size:0% 100%;background-position:left bottom;background-repeat:no-repeat;font-family:${sans};font-size:${px(.042)};font-weight:850`;
  }
  if (key === 'eva-t10-hud') {
    return `${base};top:10%;padding:${px(.015)} ${px(.021)};border:1px solid #22e3ff;outline:1px dashed #22e3ff88;outline-offset:${px(.006)};background:#071927e8;color:#22e3ff;font-family:${sans};font-size:${px(.037)};font-weight:750;letter-spacing:.065em`;
  }
  if (key === 'eva-t15-learning' || key === 'eva-t23-steps') {
    const palette = key === 'eva-t15-learning' ? '#ffdf80' : '#ffafce';
    return `${base};top:21%;padding:${px(.02)} ${px(.024)};border-radius:${px(.024)};border:2px solid #151320;background:${palette};box-shadow:${px(.008)} ${px(.008)} #151320;color:#151320;font-family:${sans};font-size:${px(.045)};font-weight:850`;
  }
  return `${base};bottom:20%;padding:${px(.014)} ${px(.024)};border-left:${px(.002)} solid #f4f2ec;background:#0b0b0dc9;color:#f4f2ec;font-family:"Songti SC","Noto Serif CJK SC",serif;font-size:${px(.041)};font-weight:600;line-height:1.28`;
}

const EVA_MOTION_SCRIPT = `(() => {
  if (!window.gsap) return;
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  const clips = root?.querySelectorAll('[data-mengyang-eva-motion]');
  if (!clips?.length) return;
  const timelines = window.__timelines ||= {};
  const id = root.getAttribute('data-composition-id');
  const timeline = timelines[id] ||= window.gsap.timeline({ paused: true });
  const canvasWidth = Number(root.dataset.width);
  const canvasHeight = Number(root.dataset.height);
  const short = Math.min(canvasWidth, canvasHeight);
  const portrait = canvasWidth < canvasHeight;
  const layout = (variant) => {
    if (variant === 'eva-window-circle') {
      const diameter = (portrait ? .7 : .6) * short;
      return { centerX: portrait ? 64 : 78, centerY: portrait ? 54 : 53, width: diameter / canvasWidth * 100,
        height: diameter / canvasHeight * 100, round: 50, videoScale: .7 };
    }
    if (variant === 'eva-window-focus') return { centerX: 60, centerY: 48, width: portrait ? 74 : 70, height: 78, round: 5, videoScale: .91 };
    return { centerX: portrait ? 60 : 71, centerY: portrait ? 51 : 50, width: portrait ? 74 : 52, height: portrait ? 69 : 73,
      round: 5, videoScale: .91 };
  };
  function animateTarget(clip, motion, start, duration) {
    const target = document.getElementById(clip.dataset.mengyangEvaTarget);
    if (!(target instanceof HTMLVideoElement) || !root.contains(target)) { clip.style.display = 'none'; return; }
    const targetStart = Number(target.dataset.start);
    const targetEnd = targetStart + Number(target.dataset.duration);
    const end = start + duration;
    if (start < targetStart - .001 || end > targetEnd + .001) { clip.style.display = 'none'; return; }
    if (motion === 'eva-transition-flash') {
      if (Math.abs(start - targetStart) > .001) { clip.style.display = 'none'; return; }
      timeline.fromTo(clip, { opacity: .86 }, { opacity: 0, duration, ease: 'power2.out', immediateRender: false }, start);
      return;
    }
    const p = { amount: 0 };
    if (motion === 'eva-transition-wipe') {
      if (Math.abs(start - targetStart) > .001) { clip.style.display = 'none'; return; }
      const previous = document.getElementById(clip.dataset.mengyangEvaOutgoing);
      if (!(previous instanceof HTMLVideoElement) || !root.contains(previous) ||
        Math.abs(Number(previous.dataset.start) + Number(previous.dataset.duration) - start) > .003 ||
        previous.dataset.mediaStart !== clip.dataset.mengyangEvaOutgoingIn || previous.dataset.duration !== clip.dataset.mengyangEvaOutgoingDuration ||
        previous.dataset.playbackRate !== clip.dataset.mengyangEvaOutgoingRate || previous.getAttribute('src') !== clip.dataset.mengyangEvaOutgoingFile) {
        clip.style.display = 'none';
        return;
      }
      const original = target.style.clipPath;
      const update = () => {
        target.style.clipPath = p.amount >= .99999 ? original : 'inset(0 ' + ((1 - p.amount) * 100) + '% 0 0)';
      };
      timeline.fromTo(p, { amount: 0 }, { amount: 1, duration, ease: 'power3.inOut', onUpdate: update, immediateRender: false }, start);
      return;
    }
    const frame = layout(motion);
    const keys = ['left', 'right', 'top', 'bottom', 'width', 'height', 'zIndex', 'borderRadius', 'boxShadow', 'objectFit', 'objectPosition'];
    const saved = Object.fromEntries(keys.map(key => [key, target.style[key] || '']));
    const halo = clip.firstElementChild;
    let active = false;
    const interpolate = (a, b) => a + (b - a) * p.amount;
    function box(node, width, height, centerX, centerY) {
      node.style.left = (centerX - width / 2) + '%';
      node.style.top = (centerY - height / 2) + '%';
      node.style.width = width + '%';
      node.style.height = height + '%';
    }
    const update = () => {
      if (p.amount <= .00001) {
        if (active) Object.assign(target.style, saved);
        active = false;
        clip.style.opacity = '0';
        return;
      }
      active = true;
      clip.style.opacity = p.amount;
      const centerX = interpolate(50, frame.centerX);
      const centerY = interpolate(50, frame.centerY);
      const width = interpolate(100, frame.width);
      const height = interpolate(100, frame.height);
      box(halo, width, height, centerX, centerY);
      halo.style.borderRadius = frame.round * p.amount + '%';
      const videoScale = interpolate(1, frame.videoScale);
      box(target, width * videoScale, height * videoScale, centerX, centerY);
      Object.assign(target.style, { right: 'auto', bottom: 'auto', zIndex: Math.max(2, Number(saved.zIndex) || 0),
        borderRadius: '0', objectFit: 'contain', objectPosition: 'center', boxShadow: 'none' });
    };
    const change = Math.min(.48, duration * .35);
    timeline.to(p, { amount: 1, duration: change, ease: 'power4.inOut', onUpdate: update }, start);
    timeline.to(p, { amount: 0, duration: change, ease: 'power4.inOut', onUpdate: update }, end - change);
  }
  for (const clip of clips) {
    const start = Number(clip.dataset.start);
    const duration = Number(clip.dataset.duration);
    const motion = clip.dataset.mengyangEvaMotion;
    if (clip.dataset.mengyangEvaTarget) { animateTarget(clip, motion, start, duration); continue; }
    const entry = Math.min(duration * .4, motion === 'eva-t21-quote' ? .36 : .24);
    const exit = Math.min(duration * .3, .22);
    const highlight = motion === 'eva-t08-highlight';
    const from = motion === 'eva-t01-keyword' || motion === 'eva-t23-steps'
      ? { opacity: 0, scale: .82 }
      : motion === 'eva-t13-chapter' || motion === 'eva-t10-hud' ? { opacity: 0, xPercent: -12 } : { opacity: 0, y: 14 };
    const ease = motion === 'eva-t01-keyword' || motion === 'eva-t23-steps'
      ? 'back.out(1.9)' : motion === 'eva-t13-chapter' || motion === 'eva-t10-hud' ? 'expo.out' : 'power2.out';
    timeline.fromTo(clip, from, {
      opacity: 1, scale: 1, xPercent: 0, y: 0, duration: entry, ease, immediateRender: false,
    }, start);
    if (highlight) timeline.fromTo(clip, { backgroundSize: '0% 100%' }, {
      backgroundSize: '100% 100%', duration: Math.min(duration * .5, .5), ease: 'power3.out', immediateRender: false,
    }, start);
    timeline.to(clip, { opacity: 0, duration: exit, ease: 'power1.in' }, start + duration - exit);
  }
})();`;

async function immutableEvaFile(workDir, directory, name, extension, bytes) {
  const hash = crypto.createHash('sha256').update(bytes).digest('hex');
  const relative = `${directory}/${name}-${hash}.${extension}`;
  const destination = sourcePath(workDir, relative);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  try {
    await fs.writeFile(destination, bytes, { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const info = await fs.lstat(destination);
    if (!info.isFile() || info.size !== bytes.length || !(await fs.readFile(destination)).equals(bytes)) {
      throw failure('eva_asset_conflict', 'EVA 素材路径已有不同内容，无法安全复用', 409);
    }
  }
  return relative;
}

async function readTransitionFrame(workDir, clip, root, { shotcraft = false, incoming = false } = {}) {
  const badSource = () => shotcraft
    ? failure('invalid_shotcraft_target', 'Shotcraft 转场需要能够读取镜头原文件和实际边界帧', 400)
    : failure('invalid_eva_target', 'EVA 擦除需要一段源文件可读、未使用变速曲线的前镜头');
  const file = clip.getAttribute('src').replace(/^\.\//, '');
  const source = sourcePath(workDir, file);
  const info = await fs.lstat(source).catch(() => null);
  if (!info?.isFile() || clip.hasAttribute('data-automation')) {
    throw badSource();
  }
  const fps = Number(root.getAttribute('data-fps')) || 30;
  const sourceStart = Number(clip.getAttribute('data-media-start') || 0);
  const sourceRate = Number(clip.getAttribute('data-playback-rate') || 1);
  const duration = Number(clip.getAttribute('data-duration'));
  const time = sourceStart + (incoming ? 0 : Math.max(0, duration - 1.5 / fps) * sourceRate);
  if (!Number.isFinite(time) || time < 0 || sourceRate <= 0) throw badSource();
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-transition-frame-'));
  try {
    const output = path.join(temporary, 'frame.jpg');
    try {
      await runSilenceProcess(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', ['-nostdin', '-hide_banner', '-v', 'error',
        '-ss', String(time), '-i', source, '-map', '0:v:0', '-frames:v', '1', '-an', '-sn', '-dn',
        '-vf', 'scale=1280:1280:force_original_aspect_ratio=decrease', '-q:v', '3', output], { timeoutMs: 15_000 });
      return await fs.readFile(output);
    } catch {
      throw shotcraft ? failure('shotcraft_transition_frame_unavailable', 'Shotcraft 未能读取镜头的边界帧')
        : failure('eva_transition_frame_unavailable', 'EVA 擦除未能读取前镜头的最后一帧');
    }
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
}

const PRODUCT_PRESETS = {
  // 片头 / 过场 / 片尾底板
  'intro-title-card': { kind: 'fx', label: '高能酸柠片头大字卡', duration: 2.5, trackIndex: 31, text: '合流剪辑工作台 · 今日看点', style: 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 40%,#1d2331 0%,#090b10 100%);color:#D4FF33;font-family:system-ui,sans-serif;font-size:64px;font-weight:900;letter-spacing:0.04em;text-align:center;box-shadow:inset 0 0 0 4px rgba(212,255,51,0.28);z-index:31' },
  'chapter-divider': { kind: 'fx', label: '黑金章节转折过场卡', duration: 2.0, trackIndex: 31, text: 'CHAPTER · 核心实操拆解', style: 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#07080c;color:#F8FAFC;font-family:system-ui,sans-serif;font-size:54px;font-weight:800;letter-spacing:0.08em;border-top:6px solid #D4FF33;border-bottom:6px solid #D4FF33;z-index:31' },
  'quote-highlight-card': { kind: 'fx', label: '全屏高光金句底板', duration: 3.0, trackIndex: 31, text: '“ 真正决定成片质感的，是呼吸节奏与视觉重音。 ”', style: 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:0 10%;background:linear-gradient(135deg,#0f1219 0%,#1b202e 100%);color:#FFFFFF;font-family:system-ui,sans-serif;font-size:48px;font-weight:800;line-height:1.4;text-align:center;z-index:31' },
  'outro-end-card': { kind: 'fx', label: '片尾互动关注引导卡', duration: 3.0, trackIndex: 31, text: '感谢观看 · 点赞收藏不迷路', style: 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 50%,#181d29 0%,#08090d 100%);color:#D4FF33;font-family:system-ui,sans-serif;font-size:56px;font-weight:900;letter-spacing:0.03em;z-index:31' },

  // 多变动态背景底板（6款 · 铺在底层 trackIndex:0, z-index:1，专治口播背景太干）
  'bg-aurora-grid': { kind: 'fx', label: '深海极光流体网格背景', duration: 5.0, trackIndex: 0, style: 'position:absolute;inset:0;background:radial-gradient(circle at 22% 28%,rgba(0,245,212,0.28) 0%,transparent 48%),radial-gradient(circle at 80% 72%,rgba(212,255,51,0.22) 0%,transparent 52%),repeating-linear-gradient(90deg,rgba(255,255,255,0.035) 0px,rgba(255,255,255,0.035) 1px,transparent 1px,transparent 48px),repeating-linear-gradient(0deg,rgba(255,255,255,0.035) 0px,rgba(255,255,255,0.035) 1px,transparent 1px,transparent 48px),linear-gradient(135deg,#080c18 0%,#10192d 52%,#070a12 100%);pointer-events:none;z-index:1' },
  'bg-warm-cinema': { kind: 'fx', label: '暖金胶片散景呼吸背景', duration: 5.0, trackIndex: 0, style: 'position:absolute;inset:0;background:radial-gradient(circle at 76% 24%,rgba(255,166,77,0.32) 0%,transparent 50%),radial-gradient(circle at 20% 78%,rgba(234,88,12,0.24) 0%,transparent 55%),linear-gradient(135deg,#18110c 0%,#291c14 50%,#0e0a08 100%);box-shadow:inset 0 0 120px rgba(0,0,0,0.65);pointer-events:none;z-index:1' },
  'bg-cyber-glass': { kind: 'fx', label: '赛博霓虹暗纹流光背景', duration: 5.0, trackIndex: 0, style: 'position:absolute;inset:0;background:radial-gradient(circle at 18% 82%,rgba(56,189,248,0.28) 0%,transparent 50%),radial-gradient(circle at 84% 22%,rgba(168,85,247,0.26) 0%,transparent 50%),repeating-radial-gradient(circle at 50% 50%,rgba(255,255,255,0.03) 0,rgba(255,255,255,0.03) 2px,transparent 2px,transparent 28px),linear-gradient(145deg,#090a14 0%,#14172b 55%,#090a12 100%);pointer-events:none;z-index:1' },
  'bg-morandi-studio': { kind: 'fx', label: '高级莫兰迪杂志画报底板', duration: 5.0, trackIndex: 0, style: 'position:absolute;inset:0;background:radial-gradient(circle at 75% 30%,rgba(226,232,240,0.16) 0%,transparent 52%),linear-gradient(135deg,#1e242b 0%,#2d3540 52%,#161a20 100%);box-shadow:inset 0 0 0 24px rgba(255,255,255,0.04);pointer-events:none;z-index:1' },
  'bg-emerald-forest': { kind: 'fx', label: '森系暗调柔光底板', duration: 5.0, trackIndex: 0, style: 'position:absolute;inset:0;background:radial-gradient(circle at 26% 32%,rgba(16,185,129,0.26) 0%,transparent 52%),radial-gradient(circle at 78% 74%,rgba(212,255,51,0.18) 0%,transparent 50%),linear-gradient(135deg,#071410 0%,#0f2922 52%,#060d0b 100%);pointer-events:none;z-index:1' },
  'bg-sunset-lounge': { kind: 'fx', label: '落日琥珀流光底板', duration: 5.0, trackIndex: 0, style: 'position:absolute;inset:0;background:radial-gradient(circle at 82% 26%,rgba(251,113,133,0.28) 0%,transparent 48%),radial-gradient(circle at 24% 72%,rgba(245,158,11,0.25) 0%,transparent 52%),linear-gradient(135deg,#1c0d18 0%,#2b1620 50%,#0f090c 100%);pointer-events:none;z-index:1' },

  // 镜头转场（15款高级转场）
  'flash-white': { kind: 'fx', label: '闪白卡点转场', duration: 0.35, trackIndex: 36, style: 'position:absolute;inset:0;background:radial-gradient(circle,rgba(255,255,255,0.96) 0%,rgba(255,255,255,0.78) 100%);pointer-events:none;z-index:36' },
  'dip-black': { kind: 'fx', label: '黑场映画过渡', duration: 0.6, trackIndex: 36, style: 'position:absolute;inset:0;background:rgba(8,9,12,0.92);pointer-events:none;z-index:36' },
  'lime-wipe': { kind: 'fx', label: '酸柠光效划像', duration: 0.45, trackIndex: 36, style: 'position:absolute;inset:0;background:linear-gradient(105deg,transparent 15%,rgba(212,255,51,0.88) 48%,rgba(255,255,255,0.95) 52%,transparent 85%);pointer-events:none;z-index:36' },
  'glitch-cut': { kind: 'fx', label: '赛博故障切屏', duration: 0.3, trackIndex: 36, style: 'position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(0,245,212,0.34) 0px,rgba(0,245,212,0.34) 4px,rgba(255,51,102,0.34) 4px,rgba(255,51,102,0.34) 8px,transparent 8px,transparent 16px);pointer-events:none;z-index:36' },
  'film-burn': { kind: 'fx', label: '暖光胶片漏光', duration: 0.55, trackIndex: 36, style: 'position:absolute;inset:0;background:radial-gradient(circle at 24% 38%,rgba(255,148,46,0.82) 0%,rgba(255,62,32,0.42) 48%,transparent 82%);pointer-events:none;z-index:36' },
  'blur-dissolve': { kind: 'fx', label: '柔焦模糊叠化', duration: 0.5, trackIndex: 36, style: 'position:absolute;inset:0;backdrop-filter:blur(18px) brightness(1.12);-webkit-backdrop-filter:blur(18px) brightness(1.12);background:rgba(255,255,255,0.08);pointer-events:none;z-index:36' },
  'iris-circle': { kind: 'fx', label: '聚光灯圆形开合', duration: 0.5, trackIndex: 36, style: 'position:absolute;inset:0;background:radial-gradient(circle at 50% 50%,transparent 28%,rgba(6,7,10,0.95) 68%);pointer-events:none;z-index:36' },
  'split-shutter': { kind: 'fx', label: '双开快门切屏', duration: 0.4, trackIndex: 36, style: 'position:absolute;inset:0;box-shadow:inset 0 220px 0 #08090d,inset 0 -220px 0 #08090d;pointer-events:none;z-index:36' },
  'neon-sweep': { kind: 'fx', label: '双色霓虹扫光', duration: 0.45, trackIndex: 36, style: 'position:absolute;inset:0;background:linear-gradient(120deg,transparent 20%,rgba(0,245,212,0.75) 45%,rgba(212,255,51,0.85) 55%,transparent 80%);pointer-events:none;z-index:36' },
  'zoom-vignette': { kind: 'fx', label: '暗角冲击聚焦', duration: 0.4, trackIndex: 36, style: 'position:absolute;inset:0;box-shadow:inset 0 0 180px 64px rgba(0,0,0,0.88);backdrop-filter:contrast(1.22);-webkit-backdrop-filter:contrast(1.22);pointer-events:none;z-index:36' },
  'tr-anticipation-zoom': { kind: 'fx', label: '预判急推转场', duration: 0.42, trackIndex: 36, style: 'position:absolute;inset:0;backdrop-filter:blur(8px) contrast(1.28) brightness(1.14);-webkit-backdrop-filter:blur(8px) contrast(1.28) brightness(1.14);box-shadow:inset 0 0 140px 48px rgba(10,12,18,0.82);pointer-events:none;z-index:36' },
  'tr-whip-pan': { kind: 'fx', label: '极速甩镜模糊', duration: 0.32, trackIndex: 36, style: 'position:absolute;inset:0;background:linear-gradient(90deg,rgba(12,14,20,0.85) 0%,rgba(212,255,51,0.35) 35%,rgba(255,255,255,0.65) 50%,rgba(0,245,212,0.35) 65%,rgba(12,14,20,0.85) 100%);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);pointer-events:none;z-index:36' },
  'tr-impact-shake': { kind: 'fx', label: '重音震屏切镜', duration: 0.35, trackIndex: 36, style: 'position:absolute;inset:0;box-shadow:inset 0 0 0 14px rgba(212,255,51,0.75),inset 0 0 120px rgba(255,51,85,0.48);backdrop-filter:contrast(1.35) saturate(1.3);-webkit-backdrop-filter:contrast(1.35) saturate(1.3);pointer-events:none;z-index:36' },
  'tr-luma-blend': { kind: 'fx', label: '柔光亮度溶叠', duration: 0.55, trackIndex: 36, style: 'position:absolute;inset:0;background:radial-gradient(circle at 50% 45%,rgba(255,250,235,0.86) 0%,rgba(255,214,153,0.38) 55%,transparent 92%);backdrop-filter:brightness(1.25) contrast(0.92);-webkit-backdrop-filter:brightness(1.25) contrast(0.92);pointer-events:none;z-index:36' },
  'tr-rack-focus': { kind: 'fx', label: '虚焦景深切换', duration: 0.5, trackIndex: 36, style: 'position:absolute;inset:0;backdrop-filter:blur(22px) saturate(1.22);-webkit-backdrop-filter:blur(22px) saturate(1.22);background:radial-gradient(circle at 50% 50%,transparent 22%,rgba(10,12,18,0.48) 100%);pointer-events:none;z-index:36' },
  'tr-organic-dissolve': { kind: 'fx', label: '流体有机溶解转场', duration: 0.52, trackIndex: 36, style: 'position:absolute;inset:0;background:radial-gradient(circle at 35% 40%,rgba(0,245,212,0.52) 0%,rgba(168,85,247,0.38) 48%,transparent 85%);backdrop-filter:blur(12px) contrast(1.18);-webkit-backdrop-filter:blur(12px) contrast(1.18);pointer-events:none;z-index:36' },
  'tr-page-curl': { kind: 'fx', label: '胶片卷页划像转场', duration: 0.48, trackIndex: 36, style: 'position:absolute;inset:0;background:linear-gradient(135deg,transparent 35%,rgba(255,255,255,0.68) 48%,rgba(15,23,42,0.88) 54%,transparent 72%);pointer-events:none;z-index:36' },
  'tr-soft-wipe': { kind: 'fx', label: '柔光羽化擦除转场', duration: 0.45, trackIndex: 36, style: 'position:absolute;inset:0;background:linear-gradient(90deg,transparent 10%,rgba(248,250,252,0.62) 50%,transparent 90%);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);pointer-events:none;z-index:36' },
  'tr-clean-line-wipe': { kind: 'fx', label: '极简流光线划像', duration: 0.38, trackIndex: 36, style: 'position:absolute;inset:0;background:linear-gradient(90deg,transparent 46%,#D4FF33 49%,#00F5D4 51%,transparent 54%);pointer-events:none;z-index:36' },

  // 电影调色滤镜、画幅遮罩与大师胶片 LUT
  'shutter-bars': { kind: 'fx', label: '宽银幕电影遮幅', duration: 4.0, trackIndex: 35, style: 'position:absolute;inset:0;box-shadow:inset 0 68px 0 #050507,inset 0 -68px 0 #050507;pointer-events:none;z-index:35' },
  'filter-cinema-teal': { kind: 'fx', label: '青橙电影感调色层', duration: 4.0, trackIndex: 35, style: 'position:absolute;inset:0;backdrop-filter:contrast(1.12) saturate(1.18) hue-rotate(-6deg);-webkit-backdrop-filter:contrast(1.12) saturate(1.18) hue-rotate(-6deg);background:linear-gradient(180deg,rgba(0,168,181,0.08) 0%,rgba(255,122,45,0.08) 100%);pointer-events:none;z-index:35' },
  'filter-vintage-warm': { kind: 'fx', label: '复古胶片暖调层', duration: 4.0, trackIndex: 35, style: 'position:absolute;inset:0;backdrop-filter:sepia(0.28) contrast(1.08) brightness(1.03);-webkit-backdrop-filter:sepia(0.28) contrast(1.08) brightness(1.03);background:rgba(255,196,120,0.07);pointer-events:none;z-index:35' },
  'filter-bw-high': { kind: 'fx', label: '高反差纪实黑白层', duration: 4.0, trackIndex: 35, style: 'position:absolute;inset:0;backdrop-filter:grayscale(1) contrast(1.26);-webkit-backdrop-filter:grayscale(1) contrast(1.26);pointer-events:none;z-index:35' },
  'filter-vignette': { kind: 'fx', label: '暗角聚焦氛围层', duration: 4.0, trackIndex: 35, style: 'position:absolute;inset:0;background:radial-gradient(circle at 50% 50%,transparent 52%,rgba(4,5,8,0.68) 100%);pointer-events:none;z-index:35' },
  'frame-viewfinder': { kind: 'fx', label: '4K 单反取景框遮罩', duration: 4.0, trackIndex: 35, text: '┼', style: 'position:absolute;inset:4%;display:flex;align-items:center;justify-content:center;border:2px solid rgba(255,255,255,0.42);border-radius:12px;color:rgba(212,255,51,0.75);font-size:36px;pointer-events:none;z-index:35' },
  // 胶片级色彩预设 (70s, AG200, TX3200) 与 3D LUT 映画调色
  'lut-film-70s': { kind: 'fx', label: '70s 复古胶片调色', duration: 5.0, trackIndex: 35, style: 'position:absolute;inset:0;backdrop-filter:saturate(0.68) contrast(1.06) sepia(0.22) brightness(1.04);-webkit-backdrop-filter:saturate(0.68) contrast(1.06) sepia(0.22) brightness(1.04);background:linear-gradient(180deg,rgba(223,145,92,0.12) 0%,rgba(96,58,28,0.14) 100%);pointer-events:none;z-index:35' },
  'lut-film-ag200': { kind: 'fx', label: 'AG200 富士柔暖调', duration: 5.0, trackIndex: 35, style: 'position:absolute;inset:0;backdrop-filter:saturate(0.84) contrast(1.09) brightness(1.05);-webkit-backdrop-filter:saturate(0.84) contrast(1.09) brightness(1.05);background:radial-gradient(circle at 50% 45%,rgba(255,232,204,0.08) 0%,rgba(28,45,62,0.14) 100%);pointer-events:none;z-index:35' },
  'lut-film-tx3200': { kind: 'fx', label: 'TX3200 银盐颗粒黑白', duration: 5.0, trackIndex: 35, style: 'position:absolute;inset:0;backdrop-filter:grayscale(1) contrast(1.34) brightness(1.04);-webkit-backdrop-filter:grayscale(1) contrast(1.34) brightness(1.04);background:radial-gradient(circle,transparent 55%,rgba(0,0,0,0.45) 100%);pointer-events:none;z-index:35' },
  'lut-dg-clean': { kind: 'fx', label: '萌样净透人像 LUT', duration: 5.0, trackIndex: 35, style: 'position:absolute;inset:0;backdrop-filter:brightness(1.06) contrast(1.05) saturate(1.08);-webkit-backdrop-filter:brightness(1.06) contrast(1.05) saturate(1.08);background:linear-gradient(135deg,rgba(255,245,238,0.06) 0%,rgba(218,240,255,0.06) 100%);pointer-events:none;z-index:35' },
  'lut-dg-warm': { kind: 'fx', label: '萌样暖金怀旧 LUT', duration: 5.0, trackIndex: 35, style: 'position:absolute;inset:0;backdrop-filter:sepia(0.18) saturate(1.16) contrast(1.08);-webkit-backdrop-filter:sepia(0.18) saturate(1.16) contrast(1.08);background:linear-gradient(180deg,rgba(255,180,90,0.10) 0%,rgba(40,22,12,0.16) 100%);pointer-events:none;z-index:35' },
  'lut-sf-moody': { kind: 'fx', label: '萌样情绪暗青 LUT', duration: 5.0, trackIndex: 35, style: 'position:absolute;inset:0;backdrop-filter:contrast(1.18) saturate(0.86) hue-rotate(-10deg);-webkit-backdrop-filter:contrast(1.18) saturate(0.86) hue-rotate(-10deg);background:linear-gradient(180deg,rgba(12,56,74,0.15) 0%,rgba(8,12,20,0.25) 100%);pointer-events:none;z-index:35' },
  'lut-sf-greens': { kind: 'fx', label: '萌样森系氧气绿 LUT', duration: 5.0, trackIndex: 35, style: 'position:absolute;inset:0;backdrop-filter:contrast(1.08) saturate(1.12) hue-rotate(8deg);-webkit-backdrop-filter:contrast(1.08) saturate(1.12) hue-rotate(8deg);background:linear-gradient(180deg,rgba(16,185,129,0.08) 0%,rgba(6,40,30,0.16) 100%);pointer-events:none;z-index:35' },
  'lut-slog3-709': { kind: 'fx', label: 'Sony S-Log3 还原 709', duration: 5.0, trackIndex: 35, style: 'position:absolute;inset:0;backdrop-filter:contrast(1.24) saturate(1.22) brightness(1.03);-webkit-backdrop-filter:contrast(1.24) saturate(1.22) brightness(1.03);background:linear-gradient(180deg,rgba(255,250,242,0.04) 0%,rgba(12,20,34,0.08) 100%);pointer-events:none;z-index:35' },
  'lut-canon-709': { kind: 'fx', label: 'Canon Log3 还原 709', duration: 5.0, trackIndex: 35, style: 'position:absolute;inset:0;backdrop-filter:contrast(1.20) saturate(1.18) brightness(1.04);-webkit-backdrop-filter:contrast(1.20) saturate(1.18) brightness(1.04);background:linear-gradient(180deg,rgba(255,236,224,0.05) 0%,rgba(20,16,28,0.08) 100%);pointer-events:none;z-index:35' },
  'lut-ice-blue': { kind: 'fx', label: '极地冰蓝冷调 LUT', duration: 5.0, trackIndex: 35, style: 'position:absolute;inset:0;backdrop-filter:contrast(1.14) saturate(0.92) hue-rotate(-14deg);-webkit-backdrop-filter:contrast(1.14) saturate(0.92) hue-rotate(-14deg);background:linear-gradient(180deg,rgba(56,189,248,0.14) 0%,rgba(15,23,42,0.22) 100%);pointer-events:none;z-index:35' },
  // 镜头像素级视觉特效
  'fx-dome-magnifier': { kind: 'fx', label: '球面放大镜聚焦环', duration: 3.5, trackIndex: 35, style: 'position:absolute;left:32%;top:20%;width:36%;height:52%;border-radius:999px;border:3px solid rgba(212,255,51,0.85);box-shadow:0 0 0 9999px rgba(6,8,14,0.52),0 18px 48px rgba(0,0,0,0.65);backdrop-filter:contrast(1.12) brightness(1.08);-webkit-backdrop-filter:contrast(1.12) brightness(1.08);pointer-events:none;z-index:35' },
  'fx-tilt-shift': { kind: 'fx', label: '移轴微缩景深层', duration: 4.0, trackIndex: 35, style: 'position:absolute;inset:0;background:linear-gradient(180deg,rgba(8,10,16,0.55) 0%,transparent 24%,transparent 76%,rgba(8,10,16,0.55) 100%);pointer-events:none;z-index:35' },
  'fx-crt': { kind: 'fx', label: 'CRT 复古扫描线滤镜', duration: 4.0, trackIndex: 35, style: 'position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(0,0,0,0.26) 0px,rgba(0,0,0,0.26) 2px,transparent 2px,transparent 5px),radial-gradient(circle,transparent 58%,rgba(0,0,0,0.62) 100%);box-shadow:inset 0 0 32px rgba(0,245,212,0.18);pointer-events:none;z-index:35' },
  'fx-ascii-rain': { kind: 'fx', label: '赛博字符流光特效', duration: 3.5, trackIndex: 35, text: '0101 HELIU STUDIO MATRIX 1010', style: 'position:absolute;inset:0;display:flex;align-items:flex-end;justify-content:space-between;padding:18px 28px;background:repeating-linear-gradient(90deg,rgba(0,245,212,0.06) 0px,rgba(0,245,212,0.06) 2px,transparent 2px,transparent 24px);color:rgba(212,255,51,0.45);font-family:ui-monospace,monospace;font-size:18px;font-weight:700;letter-spacing:0.2em;pointer-events:none;z-index:35' },
  'fx-shake': { kind: 'fx', label: '手持呼吸临场边框', duration: 3.0, trackIndex: 35, style: 'position:absolute;inset:2%;border:2px solid rgba(255,77,141,0.55);border-radius:18px;box-shadow:0 0 42px rgba(255,77,141,0.22);pointer-events:none;z-index:35' },
  'fx-luma-key': { kind: 'fx', label: '高光柔化氛围滤光层', duration: 4.0, trackIndex: 35, style: 'position:absolute;inset:0;background:radial-gradient(circle at 72% 24%,rgba(255,184,0,0.28) 0%,rgba(255,77,141,0.14) 45%,transparent 78%);mix-blend-mode:screen;pointer-events:none;z-index:35' },
  'fx-rect-mask': { kind: 'fx', label: '画中画精致圆角画框', duration: 4.0, trackIndex: 35, style: 'position:absolute;inset:5%;border-radius:26px;border:2.5px solid rgba(212,255,51,0.65);box-shadow:0 0 0 9999px rgba(7,9,14,0.68);pointer-events:none;z-index:35' },
  'fx-circle-mask': { kind: 'fx', label: '聚光圆形人像遮罩', duration: 4.0, trackIndex: 35, style: 'position:absolute;left:28%;top:12%;width:44%;height:76%;border-radius:999px;border:3px solid rgba(0,245,212,0.75);box-shadow:0 0 0 9999px rgba(7,9,14,0.72);pointer-events:none;z-index:35' },
  'fx-local-mosaic': { kind: 'fx', label: '局部隐私柔焦遮罩', duration: 3.5, trackIndex: 35, style: 'position:absolute;left:35%;top:68%;width:30%;height:14%;border-radius:12px;backdrop-filter:blur(18px) saturate(1.2);-webkit-backdrop-filter:blur(18px) saturate(1.2);background:rgba(255,255,255,0.12);border:1px solid rgba(255,255,255,0.24);pointer-events:none;z-index:35' },
  // 律动动态字幕模板 (Kinetic Typography Captions)
  'cap-kinetic-focus': { kind: 'sticker', label: '律动高光重音字幕', duration: 3.0, trackIndex: 40, text: '真正的高级感 · 来自节奏与留白', style: 'position:absolute;left:10%;width:80%;bottom:10%;padding:14px 28px;border-radius:18px;background:rgba(10,12,18,0.88);border:2px solid #D9FF53;color:#D9FF53;font-family:system-ui,sans-serif;font-size:40px;font-weight:900;letter-spacing:0.02em;text-align:center;box-shadow:0 16px 40px rgba(0,0,0,0.62);z-index:40' },
  'cap-editorial-reveal': { kind: 'sticker', label: '杂志社论竖线字幕', duration: 3.2, trackIndex: 40, text: '核心洞察：用极简界面释放生产力', style: 'position:absolute;left:8%;width:84%;bottom:10%;padding:16px 26px;border-radius:12px;background:rgba(15,17,24,0.92);border-left:7px solid #FF805B;color:#FFFFFF;font-family:system-ui,sans-serif;font-size:36px;font-weight:800;text-align:left;box-shadow:0 16px 38px rgba(0,0,0,0.58);z-index:40' },
  'cap-neon-pulse': { kind: 'sticker', label: '多巴胺霓虹胶囊字幕', duration: 3.0, trackIndex: 40, text: '一键出片 · 霓虹节奏', style: 'position:absolute;left:14%;width:72%;bottom:10%;padding:14px 28px;border-radius:999px;background:linear-gradient(90deg,rgba(24,16,38,0.92) 0%,rgba(42,20,58,0.92) 100%);border:2px solid #FF8FDF;color:#FFFFFF;font-family:system-ui,sans-serif;font-size:38px;font-weight:900;text-align:center;box-shadow:0 0 28px rgba(255,143,223,0.45),0 14px 36px rgba(0,0,0,0.55);z-index:40' },
  'cap-cinema-bar': { kind: 'sticker', label: '电影黑底白字字幕', duration: 3.2, trackIndex: 40, text: '克制而有力的电影感表达', style: 'position:absolute;left:10%;width:80%;bottom:8%;padding:12px 26px;border-radius:8px;background:rgba(6,8,12,0.82);color:#F8FAFC;font-family:"PingFang SC","Noto Sans CJK SC",system-ui,sans-serif;font-size:34px;font-weight:600;letter-spacing:0.08em;text-align:center;z-index:40' },
  'cap-bold-yellow': { kind: 'sticker', label: '爆款黄字黑描边字幕', duration: 3.0, trackIndex: 40, text: '记住这一句就够了！', style: 'position:absolute;left:8%;width:84%;bottom:12%;padding:8px 16px;color:#FFE600;font-family:"PingFang SC","Noto Sans CJK SC",system-ui,sans-serif;font-size:46px;font-weight:900;text-align:center;text-shadow:-3px -3px 0 #090A0F,3px -3px 0 #090A0F,-3px 3px 0 #090A0F,3px 3px 0 #090A0F,0 8px 24px rgba(0,0,0,0.72);z-index:40' },
  'cap-glass-pill': { kind: 'sticker', label: '极简毛玻璃白字字幕', duration: 3.2, trackIndex: 40, text: '极简清爽 · 科技测评专用', style: 'position:absolute;left:12%;width:76%;bottom:10%;padding:13px 26px;border-radius:16px;background:rgba(20,24,34,0.56);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border:1px solid rgba(255,255,255,0.22);color:#FFFFFF;font-family:system-ui,sans-serif;font-size:36px;font-weight:750;text-align:center;box-shadow:0 12px 32px rgba(0,0,0,0.38);z-index:40' },
  'cap-red-impact': { kind: 'sticker', label: '红白高能冲击字幕', duration: 2.8, trackIndex: 40, text: '90% 的人都踩过这个坑', style: 'position:absolute;left:10%;width:80%;bottom:12%;padding:14px 28px;border-radius:12px;background:#E11D48;color:#FFFFFF;font-family:system-ui,sans-serif;font-size:40px;font-weight:900;text-align:center;box-shadow:0 14px 36px rgba(225,29,72,0.48);z-index:40' },
  'cap-warm-doc': { kind: 'sticker', label: '暖金纪录片人文字幕', duration: 3.4, trackIndex: 40, text: '每个细节，都藏着故事的温度', style: 'position:absolute;left:10%;width:80%;bottom:9%;padding:12px 24px;border-bottom:2px solid #E9BD67;background:rgba(12,10,9,0.72);color:#FEF3C7;font-family:"Songti SC","Noto Serif CJK SC",serif;font-size:36px;font-weight:600;letter-spacing:0.05em;text-align:center;z-index:40' },

  // 综艺花字与角标贴纸（16款含 MG 信息图表字卡）
  'sticker-highlight-box': { kind: 'sticker', label: '荧光高亮重点框', duration: 3.0, trackIndex: 32, text: '重点区域', style: 'position:absolute;left:28%;top:28%;width:44%;height:32%;display:flex;align-items:flex-start;justify-content:flex-start;padding:10px 14px;border-radius:16px;border:4px solid #D4FF33;background:rgba(212,255,51,0.08);color:#D4FF33;font-family:system-ui,sans-serif;font-size:24px;font-weight:800;box-shadow:0 0 28px rgba(212,255,51,0.32);z-index:32' },
  'sticker-arrow-tip': { kind: 'sticker', label: '动态指向标注签', duration: 2.8, trackIndex: 32, text: '看这里 ↘', style: 'position:absolute;left:18%;top:22%;padding:10px 22px;border-radius:999px;background:#FF4D4F;color:#FFFFFF;font-family:system-ui,sans-serif;font-size:32px;font-weight:900;box-shadow:0 10px 26px rgba(255,77,79,0.45);z-index:32' },
  'sticker-countdown': { kind: 'sticker', label: '3-2-1 开场倒计时卡', duration: 2.5, trackIndex: 32, text: '03 · 即将揭晓', style: 'position:absolute;left:32%;top:36%;width:36%;padding:22px 24px;border-radius:22px;background:rgba(10,12,18,0.92);border:2.5px solid #8A7AFF;text-align:center;color:#FFFFFF;font-family:ui-monospace,system-ui,sans-serif;font-size:44px;font-weight:900;letter-spacing:0.06em;box-shadow:0 20px 48px rgba(0,0,0,0.62);z-index:32' },
  'sticker-lower-minimal': { kind: 'sticker', label: '极简采访/出处字幕条', duration: 3.5, trackIndex: 32, text: '资料来源 · 现场实拍记录', style: 'position:absolute;left:6%;bottom:18%;padding:10px 20px;border-left:4px solid #8A7AFF;background:rgba(15,17,24,0.82);color:#E2E8F0;font-family:system-ui,sans-serif;font-size:26px;font-weight:650;z-index:32' },
  'sticker-lime-card': { kind: 'sticker', label: '酸柠黄重点字卡', duration: 2.8, trackIndex: 32, text: '核心看点', style: 'position:absolute;left:7%;top:10%;padding:12px 24px;border-radius:999px;background:#D4FF33;color:#0A0B0E;font-family:system-ui,sans-serif;font-size:34px;font-weight:800;letter-spacing:0.02em;box-shadow:0 10px 28px rgba(0,0,0,0.45);z-index:32' },
  'sticker-chapter': { kind: 'sticker', label: '右上角章节角标', duration: 3.5, trackIndex: 32, text: 'PART 01 · 重点解析', style: 'position:absolute;right:6%;top:7%;padding:10px 20px;border-radius:12px;background:rgba(12,13,18,0.82);border:1.5px solid rgba(212,255,51,0.55);color:#F5F7FA;font-family:system-ui,sans-serif;font-size:26px;font-weight:700;z-index:32' },
  'sticker-quote': { kind: 'sticker', label: '底部金句横幅', duration: 3.2, trackIndex: 32, text: '「 这一段建议收藏反复观看 」', style: 'position:absolute;left:10%;width:80%;bottom:13%;padding:14px 24px;border-radius:16px;background:rgba(10,11,14,0.84);border-left:5px solid #D4FF33;text-align:center;color:#FFFFFF;font-family:system-ui,sans-serif;font-size:36px;font-weight:700;box-shadow:0 12px 32px rgba(0,0,0,0.5);z-index:32' },
  'sticker-speaker': { kind: 'sticker', label: '人物出场名片条', duration: 3.5, trackIndex: 32, text: '主讲人 · 核心观点分享', style: 'position:absolute;left:7%;bottom:16%;padding:12px 26px;border-radius:14px;background:linear-gradient(90deg,rgba(15,17,24,0.92) 0%,rgba(28,32,44,0.85) 100%);border-left:6px solid #D4FF33;color:#FFFFFF;font-family:system-ui,sans-serif;font-size:30px;font-weight:800;z-index:32' },
  'sticker-warning': { kind: 'sticker', label: '高能避坑提醒标', duration: 2.8, trackIndex: 32, text: '关键细节注意', style: 'position:absolute;left:7%;top:11%;padding:12px 24px;border-radius:12px;background:#FF3355;color:#FFFFFF;font-family:system-ui,sans-serif;font-size:32px;font-weight:800;box-shadow:0 10px 28px rgba(255,51,85,0.4);z-index:32' },
  'sticker-step': { kind: 'sticker', label: '步骤编号序号牌', duration: 3.2, trackIndex: 32, text: 'STEP 01 · 实操演示', style: 'position:absolute;left:6%;top:8%;padding:10px 22px;border-radius:10px;background:#0C0E14;border:2px solid #D4FF33;color:#D4FF33;font-family:ui-monospace,system-ui,sans-serif;font-size:28px;font-weight:800;z-index:32' },
  'sticker-rec': { kind: 'sticker', label: '取景框 REC 标记', duration: 4.0, trackIndex: 32, text: '● REC  4K 60FPS', style: 'position:absolute;left:6%;top:6%;padding:8px 16px;border-radius:8px;background:rgba(255,46,77,0.88);color:#FFFFFF;font-family:ui-monospace,monospace;font-size:24px;font-weight:700;letter-spacing:0.06em;z-index:32' },
  'sticker-like': { kind: 'sticker', label: '互动引导三连标', duration: 3.0, trackIndex: 32, text: '点赞 · 收藏 · 关注', style: 'position:absolute;left:22%;width:56%;bottom:12%;padding:12px 20px;border-radius:999px;background:rgba(15,17,24,0.88);border:1.5px solid rgba(212,255,51,0.65);text-align:center;color:#D4FF33;font-family:system-ui,sans-serif;font-size:28px;font-weight:800;z-index:32' },
  'mg-data-stat': { kind: 'sticker', label: '数据增长信息卡', duration: 3.5, trackIndex: 32, text: '效率提升 +320%\n核心指标全面突破', style: 'position:absolute;right:4.5%;top:18%;width:21%;padding:18px 20px;border-radius:18px;background:linear-gradient(145deg,rgba(14,18,28,0.94) 0%,rgba(24,32,48,0.90) 100%);border:1.5px solid rgba(0,245,212,0.55);color:#F8FAFC;font-family:system-ui,sans-serif;font-size:24px;font-weight:800;line-height:1.45;white-space:pre-wrap;box-shadow:0 18px 42px rgba(0,0,0,0.55);z-index:32' },
  'mg-key-takeaway': { kind: 'sticker', label: '侧边悬浮结论卡', duration: 3.5, trackIndex: 32, text: '核心结论\n• 精简冗余停顿\n• 视觉重心上移\n• 动态背景轮换', style: 'position:absolute;right:3.5%;top:16%;width:20.5%;padding:18px 20px;border-radius:20px;background:linear-gradient(160deg,rgba(12,15,24,0.94) 0%,rgba(22,28,42,0.92) 100%);border:1.5px solid rgba(212,255,51,0.62);color:#F8FAFC;font-family:system-ui,sans-serif;font-size:22px;font-weight:700;line-height:1.55;white-space:pre-wrap;box-shadow:0 20px 48px rgba(0,0,0,0.62);z-index:32' },
  'mg-pros-cons': { kind: 'sticker', label: '避坑正反对比卡', duration: 3.6, trackIndex: 32, text: '原片 · 构图过满\n精剪 · 紧凑画框', style: 'position:absolute;right:4%;bottom:20%;width:22%;padding:16px 20px;border-radius:18px;background:rgba(12,14,22,0.92);border-left:5px solid #00F5D4;color:#FFFFFF;font-family:system-ui,sans-serif;font-size:22px;font-weight:800;line-height:1.5;white-space:pre-wrap;box-shadow:0 16px 38px rgba(0,0,0,0.55);z-index:32' },
  'mg-timeline-node': { kind: 'sticker', label: '章节进度指示条', duration: 3.5, trackIndex: 32, text: '01 痛点拆解  ──●──  02 方案实操', style: 'position:absolute;left:25%;width:50%;top:6%;padding:10px 22px;border-radius:999px;background:rgba(10,12,18,0.88);border:1.5px solid rgba(255,255,255,0.18);text-align:center;color:#D4FF33;font-family:ui-monospace,system-ui,sans-serif;font-size:22px;font-weight:800;letter-spacing:0.04em;box-shadow:0 10px 28px rgba(0,0,0,0.45);z-index:32' },

  // 转场卡点音效（8款）+ 氛围配乐 BGM（4款）
  'sfx-whoosh': { kind: 'audio', label: '呼啸转场 Whoosh', duration: 0.45, synth: 'whoosh' },
  'sfx-swoosh-fast': { kind: 'audio', label: '极速甩镜 Swoosh', duration: 0.25, synth: 'swoosh' },
  'sfx-pop': { kind: 'audio', label: '清脆气泡卡点 Pop', duration: 0.22, synth: 'pop' },
  'sfx-ding': { kind: 'audio', label: '高光提示铃声 Ding', duration: 0.65, synth: 'ding' },
  'sfx-impact': { kind: 'audio', label: '重音低频冲击 Impact', duration: 0.75, synth: 'impact' },
  'sfx-riser': { kind: 'audio', label: '情绪蓄力上升 Riser', duration: 1.2, synth: 'riser' },
  'sfx-shutter': { kind: 'audio', label: '快门咔嚓定格 Shutter', duration: 0.25, synth: 'shutter' },
  'sfx-typing': { kind: 'audio', label: '清脆键盘字幕打字音', duration: 0.8, synth: 'typing' },
  'sfx-sub-drop': { kind: 'audio', label: '重低音下潜 Sub Drop', duration: 1.1, synth: 'subdrop' },
  'sfx-chime-confirm': { kind: 'audio', label: '清脆确认提示 Confirm', duration: 0.48, synth: 'confirm' },
  'sfx-alert-beep': { kind: 'audio', label: '避坑警示音 Alert', duration: 0.42, synth: 'alert' },
  'sfx-tick-countdown': { kind: 'audio', label: '倒计时滴答 Tick', duration: 1.2, synth: 'tick' },
  'sfx-camera-burst': { kind: 'audio', label: '相机连拍卡点 Burst', duration: 0.65, synth: 'burst' },
  'sfx-glitch-zap': { kind: 'audio', label: '电流故障切镜 Glitch', duration: 0.34, synth: 'glitch' },
  'bgm-groove': { kind: 'audio', label: '轻快律动垫乐 Groove', duration: 6.0, synth: 'groove' },
  'bgm-chill': { kind: 'audio', label: '温暖治愈 Lo-Fi 垫乐', duration: 6.0, synth: 'chill' },
  'bgm-tech': { kind: 'audio', label: '科技感脉冲律动 Cyber', duration: 6.0, synth: 'tech' },
  'bgm-cinematic': { kind: 'audio', label: '电影感深沉氛围 Ambient', duration: 6.0, synth: 'cinematic' },
  'bgm-vlog-sunny': { kind: 'audio', label: '轻快阳光 Vlog 节拍', duration: 6.0, synth: 'sunny' },
  'bgm-suspense-pulse': { kind: 'audio', label: '悬念推进节奏 Pulse', duration: 6.0, synth: 'suspense' },
};


function synthesizeWavBuffer(synthKind, durationSec) {
  const sampleRate = 44100;
  const numSamples = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = Buffer.alloc(44 + numSamples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + numSamples * 2, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(numSamples * 2, 40);
  let phase = 0;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const progress = i / numSamples;
    let sample = 0;
    if (synthKind === 'whoosh' || synthKind === 'swoosh') {
      const env = Math.sin(Math.PI * progress);
      const freq = (synthKind === 'swoosh' ? 240 : 140) + (synthKind === 'swoosh' ? 920 : 620) * Math.sin(Math.PI * progress);
      phase += (2 * Math.PI * freq) / sampleRate;
      const noise = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      sample = env * (0.55 * Math.sin(phase) + 0.35 * (noise * 2 - 1));
    } else if (synthKind === 'pop') {
      const env = Math.exp(-t * 22);
      const freq = 320 + 580 * progress;
      phase += (2 * Math.PI * freq) / sampleRate;
      sample = env * Math.sin(phase) * 0.85;
    } else if (synthKind === 'ding') {
      const env = Math.exp(-t * 5.2);
      sample = env * (0.65 * Math.sin(2 * Math.PI * 1046.5 * t) + 0.3 * Math.sin(2 * Math.PI * 2093 * t));
    } else if (synthKind === 'impact') {
      const env = Math.exp(-t * 4.5);
      const freq = 42 + 95 * Math.exp(-t * 14);
      phase += (2 * Math.PI * freq) / sampleRate;
      sample = Math.tanh(env * Math.sin(phase) * 1.6) * 0.85;
    } else if (synthKind === 'click') {
      const click = Math.exp(-t * 150);
      sample = click * (.6 * Math.sin(2 * Math.PI * 1900 * t) + .24 * Math.sin(2 * Math.PI * 2600 * t));
    } else if (synthKind === 'applause') {
      const fraction = x => x - Math.floor(x);
      const burst = [17.7, 23.3, 11.9].reduce((sum, frequency, j) => sum + Math.exp(-fraction(t * frequency + j * .271) * 24), 0);
      const noise = fraction(Math.sin(i * 78.237) * 16565.474) - .5;
      sample = noise * burst * Math.min(1, t * 16, (durationSec - t) * 5) * .58;
    } else if (synthKind === 'riser') {
      const env = Math.pow(progress, 1.8) * Math.min(1, (1 - progress) * 12);
      const freq = 120 + 880 * Math.pow(progress, 2.2);
      phase += (2 * Math.PI * freq) / sampleRate;
      sample = env * 0.75 * Math.sin(phase);
    } else if (synthKind === 'shutter') {
      const click1 = t < 0.06 ? Math.exp(-t * 65) * Math.sin(2 * Math.PI * 1600 * t) : 0;
      const click2 = t >= 0.09 ? Math.exp(-(t - 0.09) * 55) * Math.sin(2 * Math.PI * 1250 * (t - 0.09)) : 0;
      sample = (click1 + click2) * 0.85;
    } else if (synthKind === 'typing') {
      const step = (t * 9) % 1;
      const env = step < 0.35 ? Math.exp(-step * 38) : 0;
      sample = env * 0.75 * Math.sin(2 * Math.PI * (1450 + 220 * Math.floor(t * 9)) * t);
    } else if (synthKind === 'subdrop') {
      const env = Math.exp(-t * 2.4);
      const freq = 96 * Math.exp(-t * 1.8) + 28;
      phase += (2 * Math.PI * freq) / sampleRate;
      sample = Math.tanh(env * Math.sin(phase) * 1.4) * 0.9;
    } else if (synthKind === 'confirm') {
      const env1 = t < 0.14 ? Math.exp(-t * 16) : 0;
      const env2 = t >= 0.11 ? Math.exp(-(t - 0.11) * 9) : 0;
      sample = env1 * 0.5 * Math.sin(2 * Math.PI * 659.25 * t) + env2 * 0.6 * Math.sin(2 * Math.PI * 987.77 * t);
    } else if (synthKind === 'alert') {
      const pulse = (t * 6) % 1 < 0.55 ? 1 : 0;
      const env = pulse * Math.min(1, (durationSec - t) * 12);
      sample = env * 0.55 * (Math.sin(2 * Math.PI * 880 * t) + 0.35 * Math.sin(2 * Math.PI * 1320 * t));
    } else if (synthKind === 'tick') {
      const step = (t * 2.5) % 1;
      const env = Math.exp(-step * 55);
      sample = env * 0.8 * Math.sin(2 * Math.PI * 1760 * t);
    } else if (synthKind === 'burst') {
      const step = (t * 6) % 1;
      const env = step < 0.25 ? Math.exp(-step * 60) : 0;
      const noise = ((Math.sin(i * 45.123) * 19381.17) % 1) * 2 - 1;
      sample = env * (0.55 * Math.sin(2 * Math.PI * 1500 * t) + 0.4 * noise);
    } else if (synthKind === 'glitch') {
      const gate = Math.sin(2 * Math.PI * 38 * t) > 0 ? 1 : 0.2;
      const env = Math.sin(Math.PI * progress) * gate;
      const noise = ((Math.sin(i * 91.771) * 43758.545) % 1) * 2 - 1;
      sample = env * (0.45 * Math.sign(Math.sin(2 * Math.PI * (260 + 900 * progress) * t)) + 0.45 * noise);
    } else if (synthKind === 'sunny') {
      const fade = Math.min(1, t * 4, (durationSec - t) * 4);
      const step = Math.floor(t * 2) % 4;
      const roots = [261.63, 293.66, 329.63, 392.0];
      const f = roots[step];
      const pluck = Math.exp(-((t * 4) % 1) * 6.5);
      sample = fade * (0.38 * pluck * Math.sin(2 * Math.PI * f * 2 * t) + 0.2 * Math.sin(2 * Math.PI * f * t));
    } else if (synthKind === 'suspense') {
      const fade = Math.min(1, t * 3, (durationSec - t) * 3);
      const beat = Math.exp(-((t * 2) % 1) * 9);
      sample = fade * (0.45 * beat * Math.sin(2 * Math.PI * 55 * t) + 0.24 * Math.sin(2 * Math.PI * 116.54 * t));
    } else if (synthKind === 'chill') {
      const fade = Math.min(1, t * 4, (durationSec - t) * 4);
      const chord = 0.24 * (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277.18 * t) + Math.sin(2 * Math.PI * 329.63 * t) + Math.sin(2 * Math.PI * 415.3 * t));
      const pulse = 0.75 + 0.25 * Math.sin(2 * Math.PI * 1.5 * t);
      sample = fade * chord * pulse;
    } else if (synthKind === 'tech') {
      const fade = Math.min(1, t * 4, (durationSec - t) * 4);
      const step = Math.floor(t * 4) % 4;
      const notes = [110, 146.83, 164.81, 130.81];
      const gate = Math.exp(-((t * 4) % 1) * 5.5);
      sample = fade * (0.45 * gate * Math.sin(2 * Math.PI * notes[step] * t) + 0.2 * Math.sin(2 * Math.PI * notes[step] * 2 * t));
    } else if (synthKind === 'cinematic') {
      const fade = Math.min(1, t * 2.5, (durationSec - t) * 2.5);
      sample = fade * 0.32 * (Math.sin(2 * Math.PI * 65.41 * t) + 0.7 * Math.sin(2 * Math.PI * 98.0 * t) + 0.5 * Math.sin(2 * Math.PI * 130.81 * t));
    } else {
      const beat = (t * 2) % 1;
      const kick = Math.exp(-beat * 14) * Math.sin(2 * Math.PI * (55 + 80 * Math.exp(-beat * 25)) * beat);
      const chord = 0.22 * (Math.sin(2 * Math.PI * 261.63 * t) + Math.sin(2 * Math.PI * 329.63 * t) + Math.sin(2 * Math.PI * 392.0 * t));
      const fade = Math.min(1, t * 8, (durationSec - t) * 8);
      sample = fade * (0.55 * kick + chord);
    }
    const pcm = Math.max(-32767, Math.min(32767, Math.round(sample * 28000)));
    buffer.writeInt16LE(pcm, 44 + i * 2);
  }
  return buffer;
}

export async function addProductText(store, owned, editId, input) {
  if (input && typeof input.preset === 'string' && (PRODUCT_PRESETS[input.preset] || isRenoiseMotionPreset(input.preset))) {
    const presetKey = input.preset;
    const isRenoise = isRenoiseMotionPreset(presetKey);
    const preset = isRenoise ? RENOISE_MOTION_PRESETS[presetKey] : PRODUCT_PRESETS[presetKey];
    const start = Number.isFinite(Number(input.start)) && Number(input.start) >= 0 ? Math.round(Number(input.start) * 100) / 100 : 0;
    const workDir = store.workDir(editId);
    const entry = path.join(workDir, 'index.html');
    const { document } = parseHTML(await fs.readFile(entry, 'utf8'));
    const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
    if (!root) throw failure('composition_missing', '工程中没有找到主画面', 409);
    const historyWindow = await owned.history.beginWindow({ kind: 'person', name: 'You' }, `添加${preset.label}`);
    try {
      let duration = Number(root.getAttribute('data-duration')) || 0;
      const id = `${preset.kind}_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;
      if (preset.kind === 'audio') {
        const realRel = await materializeRealCc0Audio(workDir, presetKey);
        let relPath;
        if (realRel) {
          relPath = realRel;
        } else {
          const relDir = 'assets/sfx';
          relPath = `${relDir}/${presetKey}.wav`;
          await fs.mkdir(path.join(workDir, relDir), { recursive: true });
          await fs.writeFile(path.join(workDir, relPath), synthesizeWavBuffer(preset.synth, preset.duration));
        }
        let head = document.querySelector('head');
        if (!head) {
          head = document.createElement('head');
          document.documentElement?.insertBefore(head, document.body || null);
        }
        if (!document.querySelector(`meta[name="beeftv-asset-name"][content="${relPath}"]`)) {
          const meta = document.createElement('meta');
          meta.setAttribute('name', 'beeftv-asset-name');
          meta.setAttribute('content', relPath);
          meta.setAttribute('data-label', `${preset.label}.wav`);
          head.appendChild(meta);
        }
        const node = document.createElement('audio');
        for (const [k, v] of Object.entries({
          id,
          class: 'clip',
          src: relPath,
          'data-start': start,
          'data-duration': preset.duration,
          'data-track-index': 50,
          'data-track-kind': 'audio',
          'data-volume': presetKey.startsWith('bgm-') ? '0.45' : '0.85',
          'data-label': preset.label,
        })) node.setAttribute(k, String(v));
        root.appendChild(node);
      } else {
        const node = document.createElement('div');
        for (const [k, v] of Object.entries({
          id,
          class: 'clip',
          'data-start': start,
          'data-duration': preset.duration,
          'data-track-index': preset.trackIndex || 34,
          'data-track-kind': 'graphics',
          'data-label': preset.label,
          style: preset.style || '',
        })) node.setAttribute(k, String(v));
        if (isRenoise) bindRenoiseMotionNode(node, presetKey, input);
        else if (preset.text) node.textContent = preset.text;
        root.appendChild(node);
        if (isRenoise) installRenoiseMotionScript(document, root);
      }
      duration = Math.max(duration, start + preset.duration);
      root.setAttribute('data-duration', String(duration));
      await atomicProjectSource(store, editId, 'index.html', ensureHfIds(document.toString()));
      return { clipIds: [id] };
    } finally {
      await historyWindow.close();
    }
  }
  const cues = input.cues || [{ text: input.text, start: input.start, duration: input.duration }];
  if (!Array.isArray(cues) || !cues.length || cues.length > 1000) throw failure('invalid_captions', '字幕条数须为 1 至 1000 条', 400);
  for (const cue of cues) {
    if (typeof cue.text !== 'string' || !cue.text.trim() || cue.text.length > 4000 || !Number.isFinite(cue.start)
      || cue.start < 0 || !Number.isFinite(cue.duration) || cue.duration <= 0 || cue.start + cue.duration > 86400) {
      throw failure('invalid_text', '文字内容和开始、结束时间无效', 400);
    }
  }
  const entry = path.join(store.workDir(editId), 'index.html');
  const { document } = parseHTML(await fs.readFile(entry, 'utf8'));
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  if (!root) throw failure('composition_missing', '工程中没有找到主画面', 409);
  const clipIds = [];
  const historyWindow = await owned.history.beginWindow({ kind: 'person', name: 'You' }, input.caption ? '添加字幕' : '添加文字');
  try {
    let duration = Number(root.getAttribute('data-duration')) || 0;
    for (const cue of cues) {
      const node = document.createElement('div');
      const id = `text_${crypto.randomUUID().replaceAll('-', '')}`;
      for (const [key, value] of Object.entries({ id, class: 'clip', 'data-start': cue.start, 'data-duration': cue.duration,
        'data-track-index': input.caption ? 40 : 30, 'data-track-kind': input.caption ? 'captions' : 'graphics',
        'data-label': cue.text.trim().slice(0, 80) })) node.setAttribute(key, String(value));
      node.setAttribute('style', `position:absolute;left:8%;width:84%;${input.caption ? 'bottom:8%' : 'top:42%'};text-align:center;color:#fff;font-family:system-ui,sans-serif;font-size:${input.caption ? '40' : '64'}px;line-height:1.3;white-space:pre-wrap;text-shadow:0 2px 8px #0009;z-index:${input.caption ? 40 : 30}`);
      node.textContent = cue.text;
      root.appendChild(node); clipIds.push(id); duration = Math.max(duration, cue.start + cue.duration);
    }
    root.setAttribute('data-duration', String(duration));
    await atomicProjectSource(store, editId, 'index.html', ensureHfIds(document.toString()));
    return { clipIds };
  } finally { await historyWindow.close(); }
}

const PICTURE_GRADE = {
  brightness: { min: .8, max: 1.2, filter: 'brightness' },
  contrast: { min: .8, max: 1.2, filter: 'contrast' },
  saturation: { min: .75, max: 1.25, filter: 'saturate' },
};

function validatePictureAppearance({ reframe, grade }) {
  if (reframe !== undefined && (!reframe || typeof reframe !== 'object' || Array.isArray(reframe)
    || Object.keys(reframe).length !== 2 || !['x', 'y'].every(key =>
      Object.hasOwn(reframe, key) && Number.isFinite(reframe[key]) && reframe[key] >= 0 && reframe[key] <= 100))) {
    throw failure('invalid_picture_reframe', '逐镜取景须提供 x、y 两个 0 至 100 的数值百分比', 400);
  }
  if (grade !== undefined && (!grade || typeof grade !== 'object' || Array.isArray(grade)
    || !Object.keys(grade).length || !Object.entries(grade).every(([key, value]) =>
      Object.hasOwn(PICTURE_GRADE, key) && Number.isFinite(value)
      && value >= PICTURE_GRADE[key].min && value <= PICTURE_GRADE[key].max))) {
    throw failure('invalid_picture_grade', '逐镜调色只支持规定范围内的亮度、对比度和饱和度', 400);
  }
  return { reframe, grade };
}

export async function assembleProductTimeline(store, owned, editId, rawInput = {}, { who = { kind: 'agent', name: 'Seal' } } = {}) {
  const input = rawInput?.payload && typeof rawInput.payload === 'object' ? rawInput.payload : rawInput;
  const workDir = store.workDir(editId);
  const entry = path.join(workDir, 'index.html');
  const { document } = parseHTML(await fs.readFile(entry, 'utf8'));
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  if (!root) throw failure('composition_missing', '工程中没有找到主画面', 409);

  const videoClips = Array.isArray(input.videoClips) ? input.videoClips : null;
  const presets = Array.isArray(input.presets) ? input.presets : [];
  const textOverlays = Array.isArray(input.textOverlays) ? input.textOverlays : [];
  const audioClips = Array.isArray(input.audioClips) ? input.audioClips : [];
  const replacedVideo = [];
  if (input.replaceVideoClipIds !== undefined) {
    const ids = input.replaceVideoClipIds;
    if (!videoClips?.length || !Array.isArray(ids) || !ids.length || ids.length > 600 || new Set(ids).size !== ids.length ||
      ids.some(id => typeof id !== 'string' || !id || id.length > 120)) {
      throw failure('invalid_video_replacement', '替换画面需要新镜头和 1–600 个不同的现有画面片段 ID', 400);
    }
    for (const id of ids) {
      const node = document.getElementById(id);
      if (!node || !root.contains(node) || !node.matches('video.clip[src],img.clip[src]')) {
        throw failure('invalid_video_replacement', '待替换片段须是当前工程的原生画面', 400);
      }
      replacedVideo.push(node);
    }
  }
  const replacedAudio = [];
  if (input.replaceAudioClipIds !== undefined) {
    const ids = input.replaceAudioClipIds;
    if ((!audioClips.length && !videoClips?.length) || !Array.isArray(ids) || !ids.length || ids.length > 32 || new Set(ids).size !== ids.length ||
      ids.some(id => typeof id !== 'string' || !id || id.length > 120)) {
      throw failure('invalid_audio_replacement', '替换音频需要新音频和 1–32 个不同的现有音频片段 ID', 400);
    }
    for (const id of ids) {
      const node = document.getElementById(id);
      if (!node || !root.contains(node) || !node.matches('audio.clip[src]')) {
        throw failure('invalid_audio_replacement', '待替换片段须是当前工程的原生音频', 400);
      }
      replacedAudio.push(node);
    }
  }
  const replacementId = input.replacePresetClipId;
  const replaced = typeof replacementId === 'string' ? document.getElementById(replacementId) : null;
  if (replacementId !== undefined && (!replaced || !root.contains(replaced) || !Object.hasOwn(SHOTCRAFT_PRESETS, replaced.getAttribute('data-mengyang-shotcraft-motion'))
    || presets.length !== 1 || !Object.hasOwn(SHOTCRAFT_PRESETS, presets[0]?.preset)
    || videoClips?.length || audioClips.length || textOverlays.length || input.replaceOverlays || input.width || input.height)) {
    throw failure('invalid_shotcraft_replacement', '只能单独修改当前时间线上一条 Shotcraft 转场', 400);
  }
  if (!videoClips?.length && !presets.length && !textOverlays.length && !audioClips.length && !(input.width && input.height)) {
    throw failure('invalid_assembly', '请提供至少一项时间线镜头、内置包装或音效编排', 400);
  }

  // Index existing media provenance attributes by relative file path so assembled clips preserve resource bindings.
  const provenance = new Map();
  for (const node of document.querySelectorAll('.clip[src]')) {
    const rel = String(node.getAttribute('src') || '').replace(/^\.\//, '');
    if (rel && !provenance.has(rel)) {
      provenance.set(rel, {
        assetId: node.getAttribute('data-beeftv-asset-id'),
        resourceId: node.getAttribute('data-beeftv-resource-id'),
        sha256: node.getAttribute('data-beeftv-resource-sha256'),
        label: node.getAttribute('data-label'),
        hasAudio: node.hasAttribute('muted') ? 'false' : node.getAttribute('data-has-audio'),
      });
    }
  }

  // Validate all referenced files exist in the project before mutating DOM.
  // Auto-materialize bundled CC0 SFX / BGM files if referenced by bare filename or assets/sfx/<name>.
  const media = new Map();
  for (const item of [...(videoClips || []), ...audioClips]) {
    if (!item || typeof item.file !== 'string' || !item.file.trim()) throw failure('invalid_media_file', '镜头缺少有效的工程相对路径 file', 400);
    let rel = item.file.replace(/^\.\//, '');
    if (media.has(rel)) continue;
    let target = sourcePath(workDir, rel);
    let info = await fs.stat(target).catch(() => null);
    if (!info || !info.isFile()) {
      const autoAudio = audioClips.includes(item) ? await tryAutoMaterializeCc0Audio(workDir, rel) : null;
      if (autoAudio) {
        item.file = autoAudio.rel;
        rel = autoAudio.rel;
        target = autoAudio.abs;
        info = await fs.stat(target).catch(() => null);
      }
    }
    if (!info || !info.isFile()) throw failure('media_not_found', `工程内未找到素材文件：${rel}`, 404);
    media.set(rel, target);
  }
  const pictureAppearance = (videoClips || []).map(validatePictureAppearance);
  const unlabeledVideos = [...new Set((videoClips || []).map(item => item.file.replace(/^\.\//, '')))]
    .filter(rel => !/\.(png|jpe?g|webp|gif|svg|avif)$/i.test(rel) && !['true', 'false'].includes(provenance.get(rel)?.hasAudio));
  const audioPresence = new Map();
  for (let i = 0; i < unlabeledVideos.length; i += 4) {
    await Promise.all(unlabeledVideos.slice(i, i + 4).map(async rel => audioPresence.set(rel, await readVideoAudioPresence(media.get(rel)))));
  }
  const cameraAudio = [...new Set(audioClips.map(item => item.file.replace(/^\.\//, ''))
    .filter(rel => /\.(mp4|mov|mkv|webm|m4v|avi)$/i.test(rel)))];
  for (const rel of cameraAudio) {
    if ((audioPresence.get(rel) ?? await readVideoAudioPresence(media.get(rel))) !== true) {
      throw failure('invalid_camera_audio', `未找到可单独落轨的现场声音轨：${rel}`, 400);
    }
  }
  const evaPackagingOnly = !videoClips?.length && !audioClips.length && !textOverlays.length && !input.width && !input.height
    && input.replaceOverlays !== true && presets.length > 0
    && presets.every(item => typeof item?.preset === 'string' && (Object.hasOwn(EVA_PRESETS, item.preset) || Object.hasOwn(SHOTCRAFT_PRESETS, item.preset)));
  const existingDuration = Number(root.getAttribute('data-duration'));
  const fps = Number(root.getAttribute('data-fps') || 30);
  const frameClock = fps >= 1 && fps <= 120;
  const hasExplicitStart = value => Number.isFinite(Number(value)) && Number(value) >= 0;
  const onFrame = seconds => Math.abs(seconds * fps - Math.round(seconds * fps)) <= .0001;
  const fromFrame = seconds => Math.round(seconds * fps) / fps;
  const milliseconds = seconds => Math.round(seconds * 1000) / 1000;
  const mediaTime = seconds => frameClock && onFrame(seconds) ? fromFrame(seconds) : milliseconds(seconds);
  // Keep authored frame clocks exact. A list using deliberate subframe timing
  // continues to use the established millisecond assembly behavior throughout.
  const frameAlignedVideo = videoClips?.length > 0 && frameClock && videoClips.every(clip =>
    onFrame(Math.max(0.2, Number(clip.duration) || 3)) && (!hasExplicitStart(clip.start) || onFrame(Number(clip.start))));

  const historyWindow = await owned.history.beginWindow(who, String(input.label || 'AI 多轨成片编排').slice(0, 120));
  try {
    if (Number.isSafeInteger(input.width) && Number.isSafeInteger(input.height) && input.width >= 240 && input.height >= 240 && input.width <= 4096 && input.height <= 4096) {
      root.setAttribute('data-width', String(input.width));
      root.setAttribute('data-height', String(input.height));
    }

    const createdIds = [];
    const effects = [];
    const textLayers = [];
    const pictureLayers = [];
    let maxEnd = 0;
    for (const previous of replacedVideo) previous.remove();
    for (const previous of replacedAudio) previous.remove();

    if (videoClips && videoClips.length > 0) {
      const writesMainTrack = videoClips.some(spec => !Number.isInteger(spec.track) || spec.track <= 0);
      if (input.replaceVideoTrack === true || (input.replaceVideoTrack !== false && writesMainTrack)) {
        for (const old of [...root.querySelectorAll('.clip')]) {
          const track = Number(old.getAttribute('data-track-index') || 0);
          if ((old.tagName === 'VIDEO' || old.tagName === 'IMG') && track === 0) old.remove();
        }
      }
      let cursor = 0;
      const occupiedMainRanges = [...root.querySelectorAll('.clip')]
        .filter(n => (n.tagName === 'VIDEO' || n.tagName === 'IMG') && Number(n.getAttribute('data-track-index') || 0) === 0)
        .map(n => {
          const s = Number(n.getAttribute('data-start') || 0);
          return { start: s, end: s + Number(n.getAttribute('data-duration') || 0) };
        });
      for (let i = 0; i < videoClips.length; i++) {
        const spec = videoClips[i];
        const rel = spec.file.replace(/^\.\//, '');
        const isImg = /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(rel);
        const writeTime = frameAlignedVideo ? fromFrame : milliseconds;
        const dur = writeTime(Math.max(0.2, Number(spec.duration) || 3));
        const start = writeTime(hasExplicitStart(spec.start) ? Number(spec.start) : cursor);
        const sourceStart = Math.max(0, Number(spec.sourceStart) || 0);
        const srcStart = frameAlignedVideo && onFrame(sourceStart) ? fromFrame(sourceStart) : milliseconds(sourceStart);
        const rate = Number.isFinite(Number(spec.playbackRate)) && Number(spec.playbackRate) > 0 ? Number(spec.playbackRate) : 1;
        let track = Number.isInteger(spec.track) && spec.track >= 0 ? spec.track : 0;
        // Prevent same-track video-main collision (e.g. a full-screen card colliding with talking-head footage at the same timestamp).
        if (track === 0 && occupiedMainRanges.some(r => r.start < start + dur - 0.04 && r.end > start + 0.04)) {
          track = 1;
        }
        if (track === 0) occupiedMainRanges.push({ start, end: start + dur });
        const prov = provenance.get(rel);
        if (spec.id !== undefined && (typeof spec.id !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(spec.id) || document.getElementById(spec.id))) {
          throw failure('invalid_clip_id', '镜头 id 须唯一，以字母开头并仅含字母、数字、横线或下划线', 400);
        }
        const id = spec.id || `shot_${i + 1}_${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`;
        const node = document.createElement(isImg ? 'img' : 'video');
        const fit = track > 0 ? 'contain' : (spec.fit === 'contain' ? 'contain' : 'cover');
        const customFrameStyle = spec.frameMode && SPEAKER_FRAME_STYLES[spec.frameMode]
          ? SPEAKER_FRAME_STYLES[spec.frameMode](track + 2)
          : (typeof spec.style === 'string' && spec.style.trim() ? spec.style.trim() : null);
        const attrs = {
          id,
          class: 'clip',
          src: rel,
          'data-start': start,
          'data-duration': dur,
          'data-track-index': track,
          'data-label': String(spec.label || prov?.label || path.basename(rel)).slice(0, 120),
          style: customFrameStyle || `position:absolute;inset:0;width:100%;height:100%;object-fit:${fit};background:${track > 0 ? 'transparent' : '#090b10'};z-index:${track > 0 ? 20 + track : 1}`,
          ...timelineFadeAttributes(spec, dur, true),
        };
        if (!isImg) {
          if (start > 0.05) attrs.preload = 'none';
          attrs['data-media-start'] = srcStart;
          attrs['data-playback-rate'] = rate;
          const audioFlag = audioPresence.get(rel);
          if (audioFlag !== undefined) attrs['data-has-audio'] = audioFlag;
          else if (['true', 'false'].includes(prov?.hasAudio)) attrs['data-has-audio'] = prov.hasAudio;
          if (spec.volume !== undefined && Number.isFinite(Number(spec.volume))) attrs['data-volume'] = Math.max(0, Math.min(4, Number(spec.volume)));
        }
        if (prov?.assetId) attrs['data-beeftv-asset-id'] = prov.assetId;
        if (prov?.resourceId) attrs['data-beeftv-resource-id'] = prov.resourceId;
        if (prov?.sha256) attrs['data-beeftv-resource-sha256'] = prov.sha256;
        for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
        const { reframe, grade } = pictureAppearance[i];
        if (reframe) node.style.setProperty('object-position', `${reframe.x}% ${reframe.y}%`);
        if (grade) {
          const filters = Object.entries(PICTURE_GRADE).filter(([key]) => Object.hasOwn(grade, key))
            .map(([key, { filter }]) => `${filter}(${grade[key]})`);
          node.style.setProperty('filter', filters.join(' '));
        }
        root.appendChild(node);
        createdIds.push(id);
        if (reframe || grade) pictureLayers.push({ id, file: rel, start, duration: dur, track,
          ...(isImg ? {} : { sourceStart: srcStart }), ...(reframe && { reframe }), ...(grade && { grade }) });
        const end = start + dur;
        if (track === 0) cursor = Math.max(cursor, end);
        maxEnd = Math.max(maxEnd, end);
      }
    }

    if (input.replaceOverlays === true) {
      for (const old of [...root.querySelectorAll('.clip')]) {
        const kind = old.getAttribute('data-track-kind') || '';
        if (['graphics', 'captions'].includes(kind) || (old.tagName === 'AUDIO' && String(old.getAttribute('src') || '').startsWith('assets/sfx/'))) {
          old.remove();
        }
      }
    }

    if (replaced) replaced.remove();
    const targetEffects = new Map();
    const video = [...root.querySelectorAll('video.clip[src]')].filter(node => Number(node.getAttribute('data-track-index')) === 0);
    const visualRanges = [...root.querySelectorAll('[data-mengyang-eva-target],[data-mengyang-shotcraft-incoming]')].map(node => {
      const start = Number(node.getAttribute('data-start'));
      return { start, end: start + Number(node.getAttribute('data-duration')) };
    });
    for (const item of presets) {
      if (Object.hasOwn(SHOTCRAFT_PRESETS, item?.preset)) {
        if (replaced && (item.targetClipId !== replaced.getAttribute('data-mengyang-shotcraft-incoming') || Math.abs(item.start - Number(replaced.getAttribute('data-start'))) > .001)) {
          throw failure('invalid_shotcraft_target', '更新现有转场须保留其主轨切点', 400);
        }
        targetEffects.set(item, resolveShotcraftTransition(item, video, visualRanges));
        continue;
      }
      if (!item || typeof item.preset !== 'string' || (!Object.hasOwn(PRODUCT_PRESETS, item.preset) && !Object.hasOwn(EVA_PRESETS, item.preset) && !isRenoiseMotionPreset(item.preset))) {
        throw failure('invalid_preset', `未知的内置剪辑资产：${item?.preset || ''}`, 400);
      }
      if (!Object.hasOwn(EVA_PRESETS, item.preset)) continue;
      const preset = EVA_PRESETS[item.preset];
      const duration = item.duration ?? preset.duration;
      const end = item.start + duration;
      if (!Number.isFinite(item.start) || item.start < 0 || (item.duration !== undefined
        && (!Number.isFinite(item.duration) || item.duration < .15 || item.duration > (preset.kind === 'audio' ? 2 : preset.target === 'transition' ? .9 : 20)))) {
        throw failure('invalid_eva_range', 'EVA 动效或音效需要有效的时间范围', 400);
      }
      if (preset.kind === 'fx' && !preset.target && (typeof item.text !== 'string' || !item.text.trim())) {
        throw failure('eva_text_required', 'EVA 花字需要对应的实拍文案', 400);
      }
      if (evaPackagingOnly && (!Number.isFinite(existingDuration) || end > existingDuration + .001)) {
        throw failure('invalid_eva_range', 'EVA 动效或音效超出现有时间线', 400);
      }
      if (!preset.target) continue;
      if (videoClips?.length) throw failure('invalid_eva_target', '请先保存剪辑镜头，再将 EVA 动效和转场绑定到当前时间线');
      const target = video.find(node => node.id === item.targetClipId);
      if (!target) throw failure('invalid_eva_target', 'EVA 动效需要当前时间线上的主视频镜头');
      const start = Number(target.getAttribute('data-start'));
      const stop = start + Number(target.getAttribute('data-duration'));
      if (!Number.isFinite(start) || !Number.isFinite(stop) || item.start < start - .001 || end > stop + .001) {
        throw failure('invalid_eva_range', 'EVA 动效须落在所绑定的镜头内');
      }
      if (visualRanges.some(range => range.start < end - .001 && range.end > item.start + .001)) {
        throw failure('invalid_eva_range', 'EVA 窗口动效与转场时间不能重叠');
      }
      let previous = null;
      if (preset.target === 'transition') {
        previous = video.find(node => node !== target && Math.abs(Number(node.getAttribute('data-start')) + Number(node.getAttribute('data-duration')) - start) < .003);
        if (!previous || Math.abs(item.start - start) > .001) throw failure('invalid_eva_target', 'EVA 转场需要放在两个紧邻的主视频镜头接缝处');
      }
      visualRanges.push({ start: item.start, end });
      targetEffects.set(item, { target, previous });
    }

    // Finish validating the complete in-memory composition before writing any files.
    const frames = new Map();
    for (const [item, context] of targetEffects) {
      const shotcraft = !!context.definition;
      if (!shotcraft && item.preset !== 'eva-transition-wipe') continue;
      const outgoing = await readTransitionFrame(workDir, context.previous, root, { shotcraft });
      const incoming = context.definition?.still ? await readTransitionFrame(workDir, context.target, root, { shotcraft, incoming: true }) : null;
      frames.set(item, { outgoing, incoming });
    }

    const previousTrack = Number(replaced?.getAttribute('data-track-index'));
    let shotcraftTrack = previousTrack > 0 && previousTrack !== 36 ? previousTrack : 1;
    if ((!replaced || previousTrack === 36) && presets.some(item => Object.hasOwn(SHOTCRAFT_PRESETS, item.preset))) {
      // Put transitions in their own nearby lane so the user can select the
      // actual effect even when the project has only a main video track.
      const occupied = new Set([...root.querySelectorAll('.clip:not([data-mengyang-shotcraft-motion])')]
        .map(node => Number(node.getAttribute('data-track-index'))));
      while (occupied.has(shotcraftTrack)) shotcraftTrack++;
    }

    let head = document.querySelector('head');
    if (!head) {
      head = document.createElement('head');
      document.documentElement?.insertBefore(head, document.body || null);
    }

    const RETIRED_LEGACY_BG_PRESETS = /^(?:bg-|intro-title-card$|chapter-divider$|quote-highlight-card$|outro-end-card$|sticker-|mg-)/;
    for (const item of presets) {
      if (RETIRED_LEGACY_BG_PRESETS.test(String(item.preset || ''))) {
        throw failure(
          'retired_legacy_preset',
          `旧版静态背景/贴纸预设「${item.preset}」已退役以避免污染画面，请改用 Remotion 4 动效工具 edit_render_motion_card（hook-pill / key-point / quote-editorial / feature-list / chapter-outro）或 EVA 透明动效（eva-t01-keyword / eva-t13-chapter / eva-t21-quote）。`,
          400,
        );
      }
      const isEva = Object.hasOwn(EVA_PRESETS, item.preset);
      const isShotcraft = Object.hasOwn(SHOTCRAFT_PRESETS, item.preset);
      const isRenoise = isRenoiseMotionPreset(item.preset);
      const preset = isEva ? EVA_PRESETS[item.preset] : isShotcraft ? SHOTCRAFT_PRESETS[item.preset] : isRenoise ? RENOISE_MOTION_PRESETS[item.preset] : PRODUCT_PRESETS[item.preset];
      const start = Math.round(Math.max(0, Number(item.start) || 0) * 1000) / 1000;
      const dur = Math.round(Math.max(0.15, Number(item.duration) || preset.duration) * 1000) / 1000;
      const id = replaced?.id || `${preset.kind}_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
      if (preset.kind === 'audio') {
        let relPath;
        const realRel = await materializeRealCc0Audio(workDir, item.preset);
        if (realRel) {
          relPath = realRel;
        } else if (isEva) {
          relPath = await immutableEvaFile(workDir, 'assets/sfx/eva', item.preset, 'wav', synthesizeWavBuffer(preset.synth, dur));
        } else {
          const relDir = 'assets/sfx';
          relPath = `${relDir}/${item.preset}.wav`;
          await fs.mkdir(path.join(workDir, relDir), { recursive: true });
          await fs.writeFile(path.join(workDir, relPath), synthesizeWavBuffer(preset.synth, dur));
        }
        // Clamp preset audio duration to actual probed file duration so edit_delivery_check NEVER triggers source-duration mismatch!
        let effectiveDur = dur;
        try {
          const probedDur = await probeMediaDurationSec(path.join(workDir, relPath));
          if (Number.isFinite(probedDur) && probedDur > 0.01) {
            effectiveDur = Math.round(Math.min(dur, probedDur) * 1000) / 1000;
            if (!item.preset.startsWith('bgm-') && effectiveDur < 0.02) effectiveDur = Math.round(probedDur * 1000) / 1000;
          }
        } catch { /* keep dur */ }
        if (!document.querySelector(`meta[name="beeftv-asset-name"][content="${relPath}"]`)) {
          const meta = document.createElement('meta');
          meta.setAttribute('name', 'beeftv-asset-name');
          meta.setAttribute('content', relPath);
          meta.setAttribute('data-label', `${preset.label}${path.extname(relPath)}`);
          head.appendChild(meta);
        }
        const node = document.createElement('audio');
        for (const [k, v] of Object.entries({
          id,
          class: 'clip',
          src: relPath,
          'data-start': start,
          'data-duration': effectiveDur,
          'data-track-index': item.preset.startsWith('bgm-') ? 52 : 50,
          'data-track-kind': 'audio',
          'data-volume': isEva ? Math.max(0, Math.min(.28, Number.isFinite(item.volume) ? item.volume : .18))
            : item.volume !== undefined ? Math.min(0.25, Math.max(0, Number(item.volume))) : (item.preset.startsWith('bgm-') ? 0.08 : 0.16),
          'data-label': String(item.label || preset.label).slice(0, 120),
        })) node.setAttribute(k, String(v));
        if (isEva) node.setAttribute('data-mengyang-eva-sound', item.preset);
        root.appendChild(node);
      } else {
        const targetEffect = targetEffects.get(item);
        const safeLabel = isShotcraft ? preset.label : targetEffect || !isEva ? item.text || preset.label : `${preset.label} · ${item.text.trim()}`;
        const style = targetEffect ? (preset.target === 'window'
          ? 'position:absolute;inset:0;z-index:0;pointer-events:none;opacity:0;background:radial-gradient(ellipse at 12% 75%,#122a42 0%,#0b0b0d 78%)'
          : item.preset === 'eva-transition-flash' ? 'position:absolute;inset:0;z-index:36;pointer-events:none;background:#f4f2ec;opacity:0'
            : 'position:absolute;inset:0;z-index:0;pointer-events:none') : isEva ? evaOverlayStyle(item.preset, root) : preset.style;
        const node = document.createElement('div');
        for (const [k, v] of Object.entries({
          id,
          class: 'clip',
          'data-start': start,
          'data-duration': dur,
          'data-track-index': isShotcraft ? shotcraftTrack : preset.trackIndex || 34,
          'data-track-kind': 'graphics',
          'data-label': String(item.label || safeLabel).slice(0, 120),
          style,
        })) node.setAttribute(k, String(v));
        if (isEva) node.setAttribute('data-mengyang-eva-motion', item.preset);
        const customText = typeof item.text === 'string' && item.text.trim() ? item.text.trim() : preset.text;
        if (isRenoise) {
          bindRenoiseMotionNode(node, item.preset, item);
        } else if (isShotcraft) {
          const rawFrames = frames.get(item);
          const outgoing = await immutableEvaFile(workDir, 'assets/shotcraft/wipes', 'outgoing', 'jpg', rawFrames.outgoing);
          const incoming = rawFrames.incoming ? await immutableEvaFile(workDir, 'assets/shotcraft/wipes', 'incoming', 'jpg', rawFrames.incoming) : null;
          if (replaced?.hasAttribute('data-hf-id')) node.setAttribute('data-hf-id', replaced.getAttribute('data-hf-id'));
          bindShotcraftTransition(document, root, node, targetEffect, { outgoing, incoming });
          for (const [side, picture] of [['outgoing', targetEffect.previous], ['incoming', targetEffect.target]]) {
            const filter = picture.style.getPropertyValue('filter');
            if (filter) node.querySelector(`[data-shotcraft-${side}-frame]`)?.style.setProperty('filter', filter);
          }
        } else if (targetEffect) {
          node.setAttribute('data-mengyang-eva-target', targetEffect.target.id);
          if (preset.target === 'window') {
            const halo = document.createElement('span');
            halo.setAttribute('style', 'position:absolute;background:#0b0b0d;outline:solid 2px #22e3ff80;box-shadow:0 1.5em 3em #0008');
            node.appendChild(halo);
          } else if (item.preset === 'eva-transition-wipe') {
            const { previous } = targetEffect;
            node.setAttribute('data-mengyang-eva-outgoing', previous.id);
            for (const [attribute, original] of [['in', 'data-media-start'], ['duration', 'data-duration'], ['rate', 'data-playback-rate'], ['file', 'src']]) {
              if (previous.hasAttribute(original)) node.setAttribute(`data-mengyang-eva-outgoing-${attribute}`, previous.getAttribute(original));
            }
            const poster = document.createElement('img');
            const file = await immutableEvaFile(workDir, 'assets/eva/wipes', 'outgoing', 'jpg', frames.get(item).outgoing);
            poster.setAttribute('src', file);
            poster.setAttribute('alt', '');
            const prevStyle = previous.getAttribute('style') || '';
            const fit = /(?:^|;)\s*object-fit\s*:\s*contain\b/.test(prevStyle) ? 'contain' : 'cover';
            poster.setAttribute('style', `position:absolute;inset:0;width:100%;height:100%;background:#0b0b0d;object-fit:${fit}`);
            for (const property of ['object-position', 'filter']) {
              const value = previous.style.getPropertyValue(property);
              if (value) poster.style.setProperty(property, value);
            }
            node.appendChild(poster);
          }
        } else if (customText) node.textContent = customText;
        root.appendChild(node);
      }
      createdIds.push(id);
      if (isEva || isShotcraft) effects.push({ id, preset: item.preset, ...(item.targetClipId ? { targetClipId: item.targetClipId } : {}), start, duration: dur });
      maxEnd = Math.max(maxEnd, start + dur);
    }

    for (const cue of textOverlays) {
      if (!cue || typeof cue.text !== 'string' || !cue.text.trim()) continue;
      const start = mediaTime(Math.max(0, Number(cue.start) || 0));
      const dur = mediaTime(Math.max(0.2, Number(cue.duration) || 2.5));
      const decoration = styledTimelineText(cue, root, dur, frameClock ? fps : 30);
      const { caption: isCaption, lane, style, fontFamily, attributes } = decoration;
      const id = `text_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
      const node = document.createElement('div');
      for (const [k, v] of Object.entries({
        id,
        class: 'clip',
        'data-start': start,
        'data-duration': dur,
        'data-track-index': lane,
        'data-track-kind': isCaption ? 'captions' : 'graphics',
        ...(isCaption && { 'data-timeline-role': 'subtitle' }),
        'data-beeftv-template-text': 'true',
        'data-label': String(cue.label || cue.text.trim()).slice(0, 80),
        ...attributes,
        style: style || (isCaption
          ? 'position:absolute;left:8%;width:84%;bottom:9%;padding:10px 22px;border-radius:14px;background:rgba(10,11,15,0.78);border-bottom:4px solid #D4FF33;text-align:center;color:#FFFFFF;font-family:system-ui,sans-serif;font-size:38px;font-weight:800;line-height:1.3;white-space:pre-wrap;text-shadow:0 2px 8px rgba(0,0,0,0.65);z-index:40'
          : 'position:absolute;left:7%;top:10%;padding:12px 26px;border-radius:14px;background:#D4FF33;color:#0A0B0E;font-family:system-ui,sans-serif;font-size:36px;font-weight:900;line-height:1.25;box-shadow:0 12px 28px rgba(0,0,0,0.45);z-index:33'),
      })) node.setAttribute(k, String(v));
      node.textContent = cue.text.trim();
      root.appendChild(node);
      createdIds.push(id);
      if (cue.treatment || cue.motion || cue.accentText) {
        textLayers.push({ id, start, duration: dur, track: lane, label: node.getAttribute('data-label'),
          ...(cue.treatment && { treatment: cue.treatment }), ...(fontFamily && { fontFamily }), ...(cue.motion && { motion: cue.motion }) });
      }
      maxEnd = Math.max(maxEnd, start + dur);
    }

    for (const audio of audioClips) {
      const rel = audio.file.replace(/^\.\//, '');
      const start = mediaTime(Math.max(0, Number(audio.start) || 0));
      if (audio.duration !== undefined && (!Number.isFinite(audio.duration) || audio.duration < .001)) {
        throw failure('invalid_audio_duration', '音频片段须至少长 1 毫秒', 400);
      }
      const dur = mediaTime(audio.duration ?? 3);
      const srcStart = mediaTime(Math.max(0, Number(audio.sourceStart) || 0));
      const prov = provenance.get(rel);
      const id = `audio_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
      const node = document.createElement('audio');
      const attrs = {
        id,
        class: 'clip',
        src: rel,
        ...(start > 0.05 ? { preload: 'none' } : {}),
        'data-start': start,
        'data-duration': dur,
        'data-media-start': srcStart,
        'data-track-index': [51, 52, 53, 54].includes(audio.trackIndex) ? audio.trackIndex : 51,
        'data-track-kind': 'audio',
        'data-volume': audio.volume !== undefined ? Number(audio.volume) : 0.85,
        'data-label': String(audio.label || prov?.label || path.basename(rel)).slice(0, 120),
        ...timelineFadeAttributes(audio, dur),
      };
      if (prov?.assetId) attrs['data-beeftv-asset-id'] = prov.assetId;
      if (prov?.resourceId) attrs['data-beeftv-resource-id'] = prov.resourceId;
      if (prov?.sha256) attrs['data-beeftv-resource-sha256'] = prov.sha256;
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      root.appendChild(node);
      createdIds.push(id);
      maxEnd = Math.max(maxEnd, start + dur);
    }

    if (root.querySelector('[data-mengyang-eva-motion]')) {
      const script = document.querySelector('script[data-mengyang-eva-motion]') || document.createElement('script');
      script.setAttribute('data-mengyang-eva-motion', '');
      script.textContent = EVA_MOTION_SCRIPT;
      if (!script.parentElement) (document.body || root.parentElement).appendChild(script);
    }
    installShotcraftMotionScript(document, root);
    installTimelineStyleScript(document, root);
    installRenoiseMotionScript(document, root);

    // Recompute composition duration strictly from actual clips on the timeline so trimmed montages shrink cleanly!
    const allEnds = [...root.querySelectorAll('.clip')].map(node => {
      const s = Number(node.getAttribute('data-start') || 0);
      const d = Number(node.getAttribute('data-duration') || 0);
      return Number.isFinite(s) && Number.isFinite(d) ? s + d : 0;
    });
    const latestEnd = Math.max(maxEnd, ...allEnds);
    const finalDuration = evaPackagingOnly ? existingDuration : Math.max(0.5,
      frameClock && onFrame(latestEnd) ? fromFrame(latestEnd) : milliseconds(latestEnd));
    root.setAttribute('data-duration', String(finalDuration));
    await atomicProjectSource(store, editId, 'index.html', ensureHfIds(document.toString()));
    return { ok: true, clipIds: createdIds, clipCount: root.querySelectorAll('.clip').length, duration: finalDuration,
      ...(replacedVideo.length ? { removedVideoClipIds: replacedVideo.map(node => node.id) } : {}),
      ...(replacedAudio.length ? { removedAudioClipIds: replacedAudio.map(node => node.id) } : {}),
      ...(pictureLayers.length ? { pictureLayers } : {}),
      ...(textLayers.length ? { textLayers } : {}),
      ...(effects.length ? { effects } : {}) };
  } finally {
    await historyWindow.close();
  }
}

export async function deleteProductAsset(store, studio, editId, input) {
  const rel = String(input?.path || '').trim().replace(/^\.\//, '');
  if (!/^assets\/library\/[a-zA-Z0-9._-]+$/.test(rel) || rel.includes('..')) {
    throw failure('invalid_asset_path', '素材路径无效', 400);
  }
  const filePath = sourcePath(store.workDir(editId), rel);
  const entry = sourcePath(store.workDir(editId), 'index.html');
  const rawHtml = await fs.readFile(entry, 'utf8');
  const { document } = parseHTML(rawHtml);
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  const historyWindow = await studio.history.beginWindow({ kind: 'person', name: 'You' }, '删除工程素材');
  let removedClips = 0;
  try {
    for (const meta of [...document.querySelectorAll('meta[name="beeftv-asset-name"]')]) {
      if ((meta.getAttribute('content') || '').replace(/^\.\//, '') === rel) {
        meta.remove();
      }
    }
    if (root) {
      for (const node of [...root.querySelectorAll('video, img, audio')]) {
        const src = (node.getAttribute('src') || '').replace(/^\.\//, '').split(/[?#]/)[0];
        if (src === rel) {
          node.remove();
          removedClips++;
        }
      }
      if (removedClips > 0) {
        const allEnds = [...root.querySelectorAll('.clip')].map(node => {
          const s = Number(node.getAttribute('data-start') || 0);
          const d = Number(node.getAttribute('data-duration') || 0);
          return Number.isFinite(s) && Number.isFinite(d) ? s + d : 0;
        });
        const nextDuration = Math.max(5, Math.round(Math.max(0, ...allEnds) * 1000) / 1000);
        root.setAttribute('data-duration', String(nextDuration));
      }
    }
    const nextHtml = ensureHfIds(document.toString());
    if (nextHtml !== rawHtml) {
      await atomicProjectSource(store, editId, 'index.html', nextHtml);
    }
    await fs.unlink(filePath).catch(err => {
      if (err?.code !== 'ENOENT') throw err;
    });
    return { ok: true, deleted: rel, removedClips };
  } finally {
    await historyWindow.close();
  }
}

// ============================================================================
// 智能口播精剪引擎：1) 口播防呆板微缩构图 & 视线黄金上移  2) 自动去停顿/气口压缩  3) 多变动态背景轮换
// ============================================================================
export const SPEAKER_FRAME_STYLES = {
  // 80% 灵动圆角悬浮画框 + 视线黄金上移 (top:6%, object-position:50% 64%)：解决摄像头在上、眼睛往下看呆板及人物太大的问题
  'card-80': (z = 6) => `position:absolute;left:10%;top:6%;width:80%;height:80%;object-fit:cover;object-position:50% 64%;border-radius:28px;box-shadow:0 24px 64px rgba(0,0,0,0.68),0 0 0 2px rgba(255,255,255,0.18);background:#090b10;z-index:${z}`,
  // 72% 杂志感偏左分屏画框（右侧留出 23% 视觉呼吸区放置重点信息卡）
  'card-72-split': (z = 6) => `position:absolute;left:5%;top:7%;width:72%;height:78%;object-fit:cover;object-position:50% 62%;border-radius:26px;box-shadow:0 24px 64px rgba(0,0,0,0.72),0 0 0 2px rgba(212,255,51,0.34);background:#090b10;z-index:${z}`,
  // 84% 电影微推圆角画框（情绪强调段落，轻微拉近景别但保留呼吸感圆角边框）
  'cinema-84': (z = 6) => `position:absolute;left:8%;top:5.5%;width:84%;height:82%;object-fit:cover;object-position:50% 60%;border-radius:30px;box-shadow:0 28px 72px rgba(0,0,0,0.75),0 0 0 2px rgba(0,245,212,0.28);background:#090b10;z-index:${z}`,
  // 74% 居中精巧景深窗（最大程度缩小大头压迫感，凸显丰富动态背景）
  'compact-74': (z = 6) => `position:absolute;left:13%;top:7.5%;width:74%;height:76%;object-fit:cover;object-position:50% 65%;border-radius:30px;box-shadow:0 26px 68px rgba(0,0,0,0.72),0 0 0 2.5px rgba(255,255,255,0.22);background:#090b10;z-index:${z}`,
};

const SMART_BG_ROTATION = [
  'bg-aurora-grid',
  'bg-warm-cinema',
  'bg-cyber-glass',
  'bg-morandi-studio',
  'bg-emerald-forest',
  'bg-sunset-lounge',
];

const SMART_SIDE_CALLOUTS = [
  '核心观点\n• 精简无效停顿\n• 视觉重心上移\n• 画面灵动呼吸',
  '关键细节\n• 告别满屏大头\n• 黄金三等分线\n• 多变氛围背景',
  '进阶技巧\n• 0.22s 自然气口\n• 景别节奏交替\n• 自动闪避配乐',
];

async function probeMediaDurationSec(filePath) {
  try {
    const out = await runSilenceProcess(process.env.PRODUCER_FFPROBE_PATH || 'ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', filePath,
    ], { timeoutMs: 12_000 });
    const d = Number(String(out || '').trim());
    return Number.isFinite(d) && d > 0 ? d : null;
  } catch {
    return null;
  }
}

async function detectSmartPauses(filePath, clip, naturalPacing) {
  const span = clip.duration * clip.rate;
  const scanMinimum = naturalPacing ? .3 * clip.rate : .26;
  const log = await runSilenceProcess(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', [
    '-hide_banner', '-nostdin', '-nostats', '-v', 'info', '-ss', String(clip.sourceStart),
    '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm',
    '-t', String(span), '-i', filePath, '-map', '0:a:0', '-vn', '-sn', '-dn',
    '-af', `silencedetect=noise=-32dB:d=${scanMinimum}`, '-f', 'null', '-',
  ], { timeoutMs: 40_000 });
  const pad = naturalPacing ? .15 : .11;
  return parseSilenceIntervals(log, span, scanMinimum).flatMap(silence => {
    const atStart = silence.start <= .002;
    const atEnd = silence.end >= span - .002;
    // Above 0.8 s with a small margin for naturally quiet word endings.
    if (naturalPacing && !atStart && !atEnd && silence.duration / clip.rate < .9) return [];
    return [{
      start: clip.start + (atStart ? 0 : silence.start / clip.rate + pad),
      end: clip.start + (atEnd ? clip.duration : silence.end / clip.rate - pad),
    }];
  }).filter(cut => cut.end - cut.start >= .045
    && cut.end - cut.start < clip.duration - .18);
}

const smartTime = value => Math.round(value * 1_000_000) / 1_000_000;
const smartTrack = node => Number(node.getAttribute('data-track-index') || 0);
const smartCaption = node => node.matches('.caption,.subtitle,[data-track-kind="captions"],[data-timeline-role="caption"],[data-timeline-role="subtitle"]');
const smartBed = node => node.matches('[data-smart-bg="true"],div[data-smart-pkg="true"][data-track-index="35"],audio[data-smart-pkg="true"][data-track-index="52"]');
const smartOverlap = (clip, cut) => Math.min(clip.end, cut.end) - Math.max(clip.start, cut.start) > .0005;

function smartClipTiming(node) {
  const start = Number(node.getAttribute('data-start') || 0);
  const duration = Number(node.getAttribute('data-duration'));
  if (!Number.isFinite(start) || start < 0 || !Number.isFinite(duration) || duration <= 0) {
    throw failure('invalid_speech_timeline', '当前时间线存在无法核对时长的片段，已保留工程', 409);
  }
  return { node, start, duration, end: start + duration };
}

function setSmartTiming(node, start, duration) {
  if (!node.hasAttribute('data-start') || Number(node.getAttribute('data-start')) !== smartTime(start)) node.setAttribute('data-start', String(smartTime(start)));
  if (Number(node.getAttribute('data-duration')) !== smartTime(duration)) node.setAttribute('data-duration', String(smartTime(duration)));
  if (node.hasAttribute('data-end')) node.setAttribute('data-end', String(smartTime(start + duration)));
}

// 将过长的连续口播段按 3.6s~4.2s 切分为视觉景别交替子片段（保持源媒体时间戳完全连续，声音零中断，画面与背景多变轮换）
function subdivideForVisualRhythm(segments, targetWindowSec = 3.8) {
  const out = [];
  for (const seg of segments) {
    if (seg.duration <= targetWindowSec * 1.35) {
      out.push(seg);
      continue;
    }
    const parts = Math.max(2, Math.round(seg.duration / targetWindowSec));
    const sliceDur = seg.duration / parts;
    for (let i = 0; i < parts; i++) {
      out.push({ start: seg.start + i * sliceDur, duration: sliceDur });
    }
  }
  return out;
}

export async function smartPolishTalkingHead(store, owned, editId, input = {}) {
  const mode = String(input.mode || 'full');
  const framePreset = String(input.frameMode || 'cycle');
  if (!['full', 'clean-pauses', 'natural-pauses', 'reframe-speaker', 'cycle-backgrounds'].includes(mode)) throw failure('invalid_speech_mode', '未知的口播处理方式');
  const workDir = store.workDir(editId);
  const entry = path.join(workDir, 'index.html');
  const { document } = parseHTML(await fs.readFile(entry, 'utf8'));
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  if (!root) throw failure('composition_missing', '工程中没有找到主画面', 409);

  const clips = [...root.children].filter(node => node.classList.contains('clip'));
  const videos = clips.filter(node => node.tagName === 'VIDEO');
  const packaged = clips.some(node => node.hasAttribute('data-smart-speaker') || smartBed(node));
  const legacyPackaged = clips.some(node => node.matches('[data-smart-bg="true"]'))
    && videos.some(node => smartTrack(node) === 2 && / · 片段\d+$/.test(node.getAttribute('data-label') || ''));
  const primaryTrack = videos.some(node => smartTrack(node) === 2 && node.hasAttribute('data-smart-speaker')) || legacyPackaged ? 2 : 0;
  let videoNodes = videos.filter(node => smartTrack(node) === primaryTrack);
  let addedSource = false;
  if (videoNodes.length === 0) {
    if (clips.length) throw failure('no_main_speech_clip', '当前主轨没有可安全精剪的口播视频，已保留现有轨道和合成', 409);
    const libDir = path.join(workDir, 'assets/library');
    const files = await fs.readdir(libDir).catch(() => []);
    const firstVideo = files.find(f => /\.(mp4|mov|m4v|webm)$/i.test(f));
    if (!firstVideo) {
      throw failure('no_video_clip', '请先在时间线放入一条口播视频，或导入视频素材后再使用一键口播精剪', 400);
    }
    const rel = `assets/library/${firstVideo}`;
    const dur = (await probeMediaDurationSec(path.join(workDir, rel))) || 8;
    const autoNode = document.createElement('video');
    autoNode.setAttribute('id', `shot_auto_${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`);
    autoNode.setAttribute('class', 'clip');
    autoNode.setAttribute('src', rel);
    autoNode.setAttribute('data-start', '0');
    autoNode.setAttribute('data-duration', String(Math.round(dur * 100) / 100));
    autoNode.setAttribute('data-media-start', '0');
    autoNode.setAttribute('data-track-index', '0');
    autoNode.setAttribute('data-label', firstVideo);
    root.appendChild(autoNode);
    videoNodes = [autoNode];
    addedSource = true;
  }

  const naturalPacing = mode === 'natural-pauses';
  const doCleanPauses = mode === 'full' || mode === 'clean-pauses' || naturalPacing;
  const doPackaging = mode === 'full' && !packaged && (addedSource || clips.every(node => videoNodes.includes(node)));
  const doReframe = doPackaging || mode === 'reframe-speaker';
  const doBackgrounds = doReframe || mode === 'cycle-backgrounds';
  const secondary = clips.filter(node => !videoNodes.includes(node)).map(smartClipTiming);
  const primary = videoNodes.map(node => {
    const clip = smartClipTiming(node);
    const rate = Number(node.getAttribute('data-playback-rate') || 1);
    const sourceStart = Number(node.getAttribute('data-media-start') || 0);
    if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(sourceStart) || sourceStart < 0) {
      throw failure('invalid_speech_timeline', '口播片段的速度或入点无法核对，已保留工程', 409);
    }
    return { ...clip, rate, sourceStart, cuts: [] };
  }).sort((a, b) => a.start - b.start);
  if (primary.some((clip, index) => index > 0 && clip.start < primary[index - 1].end - .002)) {
    throw failure('overlapping_speech_clips', '主轨口播片段有重叠，请先确认交接位置', 409);
  }

  const boundIds = new Set(secondary.flatMap(({ node }) => [
    'data-mengyang-eva-target', 'data-mengyang-eva-outgoing',
    'data-mengyang-shotcraft-incoming', 'data-mengyang-shotcraft-outgoing',
  ].map(attr => node.getAttribute(attr)).filter(Boolean)));
  const presence = new Map();
  let protectedPauses = 0;
  if (doCleanPauses) {
    for (const clip of primary) {
      const { node } = clip;
      if (clip.duration < .4 || node.matches('[muted],[data-has-audio="false"],[data-volume="0"]')) continue;
      if (boundIds.has(node.id) || node.matches('[data-automation],[data-keyframes],[data-trim-in],[data-trim-out]')
        || Number(node.getAttribute('data-playback-start') || 0) !== 0 || node.querySelector('[id]')) continue;
      const rel = String(node.getAttribute('src') || '').replace(/^\.\//, '');
      const absFile = sourcePath(workDir, rel);
      if (!presence.has(absFile)) presence.set(absFile, await readVideoAudioPresence(absFile));
      if (!presence.get(absFile)) continue;
      for (const cut of await detectSmartPauses(absFile, clip, naturalPacing)) {
        if (cut.start - (clip.cuts.at(-1)?.end ?? clip.start) < .18 && cut.start > clip.start + .0005
          || clip.end - cut.end < .18 && cut.end < clip.end - .0005
          || secondary.some(other => smartOverlap(other, cut) && !smartBed(other.node) &&
             (!smartCaption(other.node) || other.duration <= Math.min(other.end, cut.end) - Math.max(other.start, cut.start) + .002))) {
          protectedPauses++;
          continue;
        }
        clip.cuts.push(cut);
      }
      // A silent area may have a tiny sound between two pauses. Keep that
      // sound and its source clock instead of deleting it as an alleged filler.
      if (clip.cuts.reduce((duration, cut) => duration - (cut.end - cut.start), clip.duration) < .18) clip.cuts.length = 0;
    }
  }
  const cuts = primary.flatMap(clip => clip.cuts);
  const retime = time => smartTime(time - cuts.reduce((removed, cut) =>
    removed + Math.min(cut.end - cut.start, Math.max(0, time - cut.start)), 0));
  const beforeDuration = addedSource ? primary[0].end : Math.max(Number(root.getAttribute('data-duration')) || 0,
    ...primary.map(clip => clip.end), ...secondary.map(clip => clip.end));
  if (!cuts.length && !doBackgrounds && !addedSource) {
    return { ok: true, mode, segmentCount: primary.length, removedPauseSec: 0, pauseCount: 0,
      duration: beforeDuration, summary: protectedPauses
        ? '这版里有停顿叠着已有轨道，已保留位置和内容，未找到可安全继续剪的气口。'
        : '已检查当前时间线，未发现可安全继续剪的停顿。' };
  }

  const actionLabel = naturalPacing ? '只剪长停顿，保留自然气口' : mode === 'clean-pauses'
    ? '智能剪除停顿与气口'
    : mode === 'reframe-speaker'
      ? '人物微缩防呆板构图'
      : mode === 'cycle-backgrounds'
        ? '多变流光背景铺底'
        : '一键口播精剪（去停顿+微缩防呆板+多变背景）';

  const historyWindow = await owned.history.beginWindow({ kind: 'person', name: 'You' }, actionLabel);
  try {
    const rebuiltShots = [];
    for (const { node, start, end } of secondary) {
      if (doBackgrounds && node.hasAttribute('data-smart-bg')) {
        node.remove();
        continue;
      }
      const nextStart = retime(start);
      const duration = smartTime(retime(end) - nextStart);
      if (duration <= .002 && smartBed(node)) node.remove();
      else if (Math.abs(start - nextStart) > .000001 || Math.abs(end - retime(end)) > .000001) {
        setSmartTiming(node, nextStart, duration);
      }
    }
    for (const clip of primary) {
      const kept = [];
      let cursor = clip.start;
      for (const cut of [...clip.cuts, { start: clip.end, end: clip.end }]) {
        if (cut.start - cursor > .002) kept.push({ start: cursor, duration: cut.start - cursor });
        cursor = cut.end;
      }
      const pieces = doPackaging ? subdivideForVisualRhythm(kept) : kept;
      let previous = clip.node;
      for (const [index, part] of pieces.entries()) {
        const node = index === 0 ? clip.node : clip.node.cloneNode(true);
        if (index > 0) {
          node.id = `shot_${crypto.randomUUID().replaceAll('-', '')}`;
          node.removeAttribute('data-hf-id');
          previous.after(node);
        }
        rebuiltShots.push({ node, start: retime(part.start), duration: smartTime(part.duration),
          sourceStart: smartTime(clip.sourceStart + (part.start - clip.start) * clip.rate), sourceChanged: part.start !== clip.start });
        previous = node;
      }
    }

    let head = document.querySelector('head');
    if (!head) {
      head = document.createElement('head');
      document.documentElement?.insertBefore(head, document.body || null);
    }

    const frameOrder = ['card-80', 'card-72-split', 'cinema-84', 'compact-74'];
    const videoTrackIndex = doPackaging ? 2 : primaryTrack;
    const usedTracks = new Set([videoTrackIndex, ...secondary.filter(({ node }) => !node.hasAttribute('data-smart-bg')).map(({ node }) => smartTrack(node))]);
    let backgroundTrack = 0;
    while (usedTracks.has(backgroundTrack)) backgroundTrack++;

    for (const [i, shot] of rebuiltShots.entries()) {
      const { start, duration: dur, node } = shot;
      const chosenFrameKey = framePreset === 'cycle'
        ? frameOrder[i % frameOrder.length]
        : (SPEAKER_FRAME_STYLES[framePreset] ? framePreset : 'card-80');

      // 1) 在底层轨道 0 铺设多变动态流光背景（每段自动轮换，彻底告别干瘪背景）
      if (doBackgrounds) {
        const bgKey = SMART_BG_ROTATION[i % SMART_BG_ROTATION.length];
        const bgPreset = PRODUCT_PRESETS[bgKey];
        const bgId = `bg_${i + 1}_${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`;
        const bgNode = document.createElement('div');
        for (const [k, v] of Object.entries({
          id: bgId,
          class: 'clip',
          'data-start': start,
          'data-duration': dur,
          'data-track-index': backgroundTrack,
          'data-track-kind': 'graphics',
          'data-smart-bg': 'true',
          'data-label': `${bgPreset.label} #${i + 1}`,
          style: bgPreset.style,
        })) bgNode.setAttribute(k, String(v));
        root.appendChild(bgNode);
      }

      setSmartTiming(node, start, dur);
      if (shot.sourceChanged) node.setAttribute('data-media-start', String(shot.sourceStart));
      if (doPackaging) node.setAttribute('data-track-index', String(videoTrackIndex));
      if (cuts.length || doPackaging || legacyPackaged) node.setAttribute('data-smart-speaker', 'true');
      if (doReframe) node.setAttribute('style', SPEAKER_FRAME_STYLES[chosenFrameKey](videoTrackIndex + 4));

      // 3) 在偏左杂志分屏段（card-72-split）右侧空白区自动加入悬浮结论卡，在景别切换处加入轻柔卡点音效
      if (doPackaging && chosenFrameKey === 'card-72-split' && dur >= 1.6) {
        const mgPreset = PRODUCT_PRESETS['mg-key-takeaway'];
        const mgId = `mg_${i + 1}_${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`;
        const mgNode = document.createElement('div');
        for (const [k, v] of Object.entries({
          id: mgId,
          class: 'clip',
          'data-start': Math.round((start + 0.12) * 1000) / 1000,
          'data-duration': Math.round(Math.max(1.2, dur - 0.24) * 1000) / 1000,
          'data-track-index': 32,
          'data-track-kind': 'graphics',
          'data-smart-pkg': 'true',
          'data-label': `重点信息卡 #${i + 1}`,
          style: mgPreset.style,
        })) mgNode.setAttribute(k, String(v));
        mgNode.textContent = SMART_SIDE_CALLOUTS[Math.floor(i / 2) % SMART_SIDE_CALLOUTS.length];
        root.appendChild(mgNode);
      }

      if (doPackaging && i > 0 && i % 2 === 1) {
        const sfxKey = i % 4 === 1 ? 'sfx-pop' : 'sfx-whoosh';
        const sfxPreset = PRODUCT_PRESETS[sfxKey];
        const relPath = `assets/sfx/${sfxKey}.wav`;
        await fs.mkdir(path.join(workDir, 'assets/sfx'), { recursive: true });
        await fs.writeFile(path.join(workDir, relPath), synthesizeWavBuffer(sfxPreset.synth, sfxPreset.duration));
        if (!document.querySelector(`meta[name="beeftv-asset-name"][content="${relPath}"]`)) {
          const meta = document.createElement('meta');
          meta.setAttribute('name', 'beeftv-asset-name');
          meta.setAttribute('content', relPath);
          meta.setAttribute('data-label', `${sfxPreset.label}.wav`);
          head.appendChild(meta);
        }
        const sfxNode = document.createElement('audio');
        for (const [k, v] of Object.entries({
          id: `sfx_${i}_${crypto.randomUUID().replaceAll('-', '').slice(0, 6)}`,
          class: 'clip',
          src: relPath,
          'data-start': Math.max(0, Math.round((start - 0.06) * 1000) / 1000),
          'data-duration': sfxPreset.duration,
          'data-track-index': 50,
          'data-track-kind': 'audio',
          'data-volume': '0.42',
          'data-smart-pkg': 'true',
          'data-label': sfxPreset.label,
        })) sfxNode.setAttribute(k, String(v));
        root.appendChild(sfxNode);
      }
    }

    // 4) 自动铺设 DG-Clean 净透人像调色层与自动闪避（volume: 0.16）治愈系垫乐 BGM
    const totalDuration = retime(beforeDuration);
    if (doPackaging) {
      const gradePreset = PRODUCT_PRESETS['lut-dg-clean'];
      const gradeNode = document.createElement('div');
      for (const [k, v] of Object.entries({
        id: `lut_${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`,
        class: 'clip',
        'data-start': 0,
        'data-duration': totalDuration,
        'data-track-index': 35,
        'data-track-kind': 'graphics',
        'data-smart-pkg': 'true',
        'data-label': gradePreset.label,
        style: gradePreset.style,
      })) gradeNode.setAttribute(k, String(v));
      root.appendChild(gradeNode);

      const bgmKey = 'bgm-chill';
      const bgmPreset = PRODUCT_PRESETS[bgmKey];
      const bgmRel = `assets/sfx/${bgmKey}.wav`;
      const bgmDur = Math.min(24, Math.max(6, totalDuration));
      await fs.mkdir(path.join(workDir, 'assets/sfx'), { recursive: true });
      await fs.writeFile(path.join(workDir, bgmRel), synthesizeWavBuffer(bgmPreset.synth, bgmDur));
      if (!document.querySelector(`meta[name="beeftv-asset-name"][content="${bgmRel}"]`)) {
        const meta = document.createElement('meta');
        meta.setAttribute('name', 'beeftv-asset-name');
        meta.setAttribute('content', bgmRel);
        meta.setAttribute('data-label', `${bgmPreset.label}.wav`);
        head.appendChild(meta);
      }
      const bgmNode = document.createElement('audio');
      for (const [k, v] of Object.entries({
        id: `bgm_${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`,
        class: 'clip',
        src: bgmRel,
        'data-start': 0,
        'data-duration': totalDuration,
        'data-track-index': 52,
        'data-track-kind': 'audio',
        'data-volume': '0.16',
        'data-smart-pkg': 'true',
        'data-label': `${bgmPreset.label}（自动闪避人声 16%）`,
      })) bgmNode.setAttribute(k, String(v));
      root.appendChild(bgmNode);
    }

    const allEnds = [...root.querySelectorAll('.clip')].map(n => {
      const s = Number(n.getAttribute('data-start') || 0);
      const d = Number(n.getAttribute('data-duration') || 0);
      return Number.isFinite(s) && Number.isFinite(d) ? s + d : 0;
    });
    const finalDuration = smartTime(Math.max(totalDuration, ...allEnds));
    root.setAttribute('data-duration', String(finalDuration));
    await atomicProjectSource(store, editId, 'index.html', ensureHfIds(document.toString()));

    const removedPauseSec = smartTime(beforeDuration - totalDuration);
    const notes = [
      cuts.length ? `已从当前时间线剪除 ${cuts.length} 处停顿，共 ${removedPauseSec.toFixed(2)} 秒` : '已保留原有口播节奏',
      doReframe ? '已调整口播构图' : '',
      doBackgrounds ? '已铺设背景' : '',
      doPackaging ? '已添加口播包装' : '',
      protectedPauses ? '已保留与字幕、叠加镜头或独立音轨重合的停顿' : '',
    ].filter(Boolean);
    return {
      ok: true,
      mode,
      segmentCount: rebuiltShots.length,
      removedPauseSec,
      pauseCount: cuts.length,
      duration: finalDuration,
      summary: `${notes.join('，')}。`,
    };
  } finally {
    await historyWindow.close();
  }
}

// ============================================================================
// 在线素材库与高清动态 B-Roll / 背景视频生成器
// ============================================================================
const offlineSoundEffects = await fs.readFile(new URL('./media/mengyang-assets/cc0-sfx/catalog.json', import.meta.url), 'utf8')
  .then(JSON.parse).catch(error => { if (error.code !== 'ENOENT') throw error; return []; });
const offlineSoundEffectById = new Map(offlineSoundEffects.map(item => [item.id, item]));

export const CURATED_STOCK_CATALOG = [
  { id: 'stock-nasa-moon', title: '月相变化', category: '太空空镜', sourceLabel: 'NASA SVS', kind: 'video', durationSeconds: 6,
    tags: ['月球', '月相', '天文', '科普', 'moon'], editorialFile: 'moon-phase.mp4', posterFile: 'moon-phase.jpg', previewUrl: '/api/beeftv/stock-poster/stock-nasa-moon' },
  { id: 'stock-nps-valley', title: '优胜美地山谷', category: '实景照片', sourceLabel: 'NPS / C. Jacoby', kind: 'image', durationSeconds: 5,
    tags: ['山谷', '自然', '旅行', 'yosemite'], editorialFile: 'valley.jpg', previewUrl: '/api/beeftv/stock-preview/stock-nps-valley' },
  { id: 'stock-nasa-earth', title: '地球夜间灯光', category: '卫星影像', sourceLabel: 'NASA / NOAA', kind: 'image', durationSeconds: 5,
    tags: ['夜景', '灯光', '城市', '地球', 'earth'], editorialFile: 'earth-at-night.jpg', previewUrl: '/api/beeftv/stock-preview/stock-nasa-earth' },
  // 动态背景与空镜视频（Video B-Roll & Dynamic Backdrops）
  {
    id: 'stock-vid-aurora-tech',
    title: '深海极光科技流光背景 (HD MP4)',
    category: '科技 / 动态背景',
    kind: 'video',
    durationSeconds: 5,
    tags: ['科技', '背景', '极光', '深色', '流光', 'tech', 'aurora', 'background'],
    previewUrl: '/__beeftv/mengyang-assets/stock-previews/stock-vid-aurora-tech.jpg',
    ffmpegLavfi: 'gradients=s=1280x720:r=30:d=5:n=3:c0=0x071224:c1=0x008b74:c2=0x111a2e:speed=0.03:seed=71',
  },
  {
    id: 'stock-vid-warm-bokeh',
    title: '暖金胶片散景呼吸底板 (HD MP4)',
    category: '氛围 / 口播底板',
    kind: 'video',
    durationSeconds: 5,
    tags: ['暖调', '胶片', '背景', '口播', '复古', 'warm', 'film', 'bokeh'],
    previewUrl: '/__beeftv/mengyang-assets/stock-previews/stock-vid-warm-bokeh.jpg',
    ffmpegLavfi: 'gradients=s=1280x720:r=30:d=5:n=3:c0=0x1f1209:c1=0x9a4b14:c2=0x0e0906:speed=0.025:seed=71',
  },
  {
    id: 'stock-vid-cyber-matrix',
    title: '赛博霓虹脉冲流体空镜 (HD MP4)',
    category: '数码 / 赛博B-Roll',
    kind: 'video',
    durationSeconds: 5,
    tags: ['赛博', '霓虹', '科技', 'AI', '代码', 'cyber', 'neon', 'broll'],
    previewUrl: '/__beeftv/mengyang-assets/stock-previews/stock-vid-cyber-matrix.jpg',
    ffmpegLavfi: 'gradients=s=1280x720:r=30:d=5:n=3:c0=0x090d24:c1=0x4c1d95:c2=0x0369a1:speed=0.035:seed=71',
  },
  {
    id: 'stock-vid-emerald-nature',
    title: '森系氧气绿柔光空镜 (HD MP4)',
    category: '自然 / 治愈B-Roll',
    kind: 'video',
    durationSeconds: 5,
    tags: ['自然', '森林', '绿色', '宠物', '治愈', 'nature', 'green', 'pet'],
    previewUrl: '/__beeftv/mengyang-assets/stock-previews/stock-vid-emerald-nature.jpg',
    ffmpegLavfi: 'gradients=s=1280x720:r=30:d=5:n=3:c0=0x06241b:c1=0x0d7a58:c2=0x041712:speed=0.025:seed=71',
  },
  {
    id: 'stock-vid-morandi-minimal',
    title: '高级莫兰迪灰调工作室背景 (HD MP4)',
    category: '商务 / 知识口播',
    kind: 'video',
    durationSeconds: 5,
    tags: ['商务', '办公', '极简', '莫兰迪', '高级', 'studio', 'minimal', 'office'],
    previewUrl: '/__beeftv/mengyang-assets/stock-previews/stock-vid-morandi-minimal.jpg',
    ffmpegLavfi: 'gradients=s=1280x720:r=30:d=5:n=3:c0=0x161c24:c1=0x2e3846:c2=0x10141a:speed=0.02:seed=71',
  },
  {
    id: 'stock-vid-sunset-vibe',
    title: '落日琥珀晚霞氛围空镜 (HD MP4)',
    category: 'Vlog / 情绪B-Roll',
    kind: 'video',
    durationSeconds: 5,
    tags: ['落日', '晚霞', '情绪', 'vlog', '温暖', 'sunset', 'mood'],
    previewUrl: '/__beeftv/mengyang-assets/stock-previews/stock-vid-sunset-vibe.jpg',
    ffmpegLavfi: 'gradients=s=1280x720:r=30:d=5:n=3:c0=0x2a0f1d:c1=0x9d342c:c2=0x120a14:speed=0.028:seed=71',
  },
  {
    id: 'stock-vid-fractal-zoom',
    title: '微观几何分形推镜空镜 (HD MP4)',
    category: '深度解析 / 悬念B-Roll',
    kind: 'video',
    durationSeconds: 4,
    tags: ['分形', '思维', '逻辑', '底层', '逆向', 'fractal', 'deep', 'broll'],
    previewUrl: '/__beeftv/mengyang-assets/stock-previews/stock-vid-fractal-zoom.jpg',
    ffmpegLavfi: 'mandelbrot=s=1280x720:r=30,trim=duration=4',
  },
  {
    id: 'stock-vid-cellular-life',
    title: '数字生命演化矩阵空镜 (HD MP4)',
    category: 'AI / 算法可视化',
    kind: 'video',
    durationSeconds: 4,
    tags: ['算法', 'AI', '矩阵', '数据', '演化', 'matrix', 'data'],
    previewUrl: '/__beeftv/mengyang-assets/stock-previews/stock-vid-cellular-life.jpg',
    ffmpegLavfi: 'life=s=640x360:r=30:ratio=0.18:life_color=0xD4FF33:death_color=0x090C14:seed=71,scale=1280:720:flags=neighbor,trim=duration=4',
  },
  // 逆向提取并重命名的 16 款萌样真人级高保真配音导览声线（Real Human Voiceover Samples）
  {
    id: 'mengyang-voice-dayi',
    title: '萌样声线 · 大壹（沉稳解说男声）',
    category: '真人配音 / 深度解说',
    kind: 'audio',
    durationSeconds: 7,
    tags: ['配音', '人声', '男声', '解说', '大壹', 'voice', 'tts'],
    previewUrl: '/__beeftv/mengyang-assets/covers/mengyang-cover-voice.jpg',
    previewGradient: 'linear-gradient(135deg,#38bdf8 0%,#0f172a 100%)',
    bundledFile: 'voices/mengyang-voice-dayi.mp3',
  },
  {
    id: 'mengyang-voice-xiaotian',
    title: '萌样声线 · 小甜（元气甜美女声）',
    category: '真人配音 / 种草Vlog',
    kind: 'audio',
    durationSeconds: 7,
    tags: ['配音', '人声', '女声', '甜美', '种草', '宠物', 'voice'],
    previewUrl: '/__beeftv/mengyang-assets/covers/mengyang-cover-voice.jpg',
    previewGradient: 'linear-gradient(135deg,#ff4d8d 0%,#1e1b4b 100%)',
    bundledFile: 'voices/mengyang-voice-xiaotian.mp3',
  },
  {
    id: 'mengyang-voice-yuanboxiaoshu',
    title: '萌样声线 · 渊博小叔（磁性知识口播）',
    category: '真人配音 / 商业财经',
    kind: 'audio',
    durationSeconds: 10,
    tags: ['配音', '人声', '男声', '知识', '磁性', '财经', 'voice'],
    previewUrl: '/__beeftv/mengyang-assets/covers/mengyang-cover-voice.jpg',
    previewGradient: 'linear-gradient(135deg,#f59e0b 0%,#1c1917 100%)',
    bundledFile: 'voices/mengyang-voice-yuanboxiaoshu.mp3',
  },
  {
    id: 'mengyang-voice-wenroumama',
    title: '萌样声线 · 温柔知性女声',
    category: '真人配音 / 情感治愈',
    kind: 'audio',
    durationSeconds: 5,
    tags: ['配音', '人声', '女声', '温柔', '治愈', '情感', 'voice'],
    previewUrl: '/__beeftv/mengyang-assets/covers/mengyang-cover-voice.jpg',
    previewGradient: 'linear-gradient(135deg,#a855f7 0%,#1e1b4b 100%)',
    bundledFile: 'voices/mengyang-voice-wenroumama.mp3',
  },
  {
    id: 'mengyang-voice-naiqimengwa',
    title: '萌样声线 · 奶气萌娃（萌宠搞笑配音）',
    category: '真人配音 / 萌宠配音',
    kind: 'audio',
    durationSeconds: 8,
    tags: ['配音', '萌宠', '宠物', '萌娃', '可爱', '搞笑', 'voice'],
    previewUrl: '/__beeftv/mengyang-assets/covers/mengyang-cover-voice.jpg',
    previewGradient: 'linear-gradient(135deg,#d4ff33 0%,#064e3b 100%)',
    bundledFile: 'voices/mengyang-voice-naiqimengwa.mp3',
  },
  {
    id: 'mengyang-voice-shuanglangshaonian',
    title: '萌样声线 · 爽朗少年（科技数码测评）',
    category: '真人配音 / 数码干货',
    kind: 'audio',
    durationSeconds: 9,
    tags: ['配音', '少年', '数码', '科技', '测评', '干货', 'voice'],
    previewUrl: '/__beeftv/mengyang-assets/covers/mengyang-cover-voice.jpg',
    previewGradient: 'linear-gradient(135deg,#00f5d4 0%,#0f172a 100%)',
    bundledFile: 'voices/mengyang-voice-shuanglangshaonian.mp3',
  },
  {
    id: 'mengyang-voice-qingcang',
    title: '萌样声线 · 擎苍（大气纪录片旁白）',
    category: '真人配音 / 大片旁白',
    kind: 'audio',
    durationSeconds: 6,
    tags: ['配音', '纪录片', '大气', '浑厚', '电影', 'voice'],
    previewUrl: '/__beeftv/mengyang-assets/covers/mengyang-cover-voice.jpg',
    previewGradient: 'linear-gradient(135deg,#38bdf8 0%,#1e293b 100%)',
    bundledFile: 'voices/mengyang-voice-qingcang.mp3',
  },
  {
    id: 'mengyang-voice-vivi',
    title: '萌样声线 · Vivi（潮流双语时尚女声）',
    category: '真人配音 / 时尚穿搭',
    kind: 'audio',
    durationSeconds: 5,
    tags: ['配音', '女声', '时尚', '潮流', 'vivi', 'voice'],
    previewUrl: '/__beeftv/mengyang-assets/covers/mengyang-cover-voice.jpg',
    previewGradient: 'linear-gradient(135deg,#ff4d8d 0%,#31102f 100%)',
    bundledFile: 'voices/mengyang-voice-vivi.mp3',
  },
  {
    id: 'mengyang-voice-xiaohe',
    title: '萌样声线 · 小禾（清亮自然播报）',
    category: '真人配音 / 资讯播报',
    kind: 'audio',
    durationSeconds: 5,
    tags: ['配音', '女声', '播报', '小禾', '清新', 'voice'],
    previewUrl: '/__beeftv/mengyang-assets/covers/mengyang-cover-voice.jpg',
    previewGradient: 'linear-gradient(135deg,#10b981 0%,#0f172a 100%)',
    bundledFile: 'voices/mengyang-voice-xiaohe.mp3',
  },
  {
    id: 'mengyang-voice-ruyayichen',
    title: '萌样声线 · 儒雅亦辰（温润人文叙事）',
    category: '真人配音 / 读书人文',
    kind: 'audio',
    durationSeconds: 9,
    tags: ['配音', '男声', '儒雅', '人文', '故事', 'voice'],
    previewUrl: '/__beeftv/mengyang-assets/covers/mengyang-cover-voice.jpg',
    previewGradient: 'linear-gradient(135deg,#6366f1 0%,#0f172a 100%)',
    bundledFile: 'voices/mengyang-voice-ruyayichen.mp3',
  },
  {
    id: 'mengyang-voice-baqiqingshu',
    title: '萌样声线 · 霸气青叔（高燃商业大片）',
    category: '真人配音 / 高燃宣传',
    kind: 'audio',
    durationSeconds: 6,
    tags: ['配音', '男声', '霸气', '高燃', '宣传片', 'voice'],
    previewUrl: '/__beeftv/mengyang-assets/covers/mengyang-cover-voice.jpg',
    previewGradient: 'linear-gradient(135deg,#f97316 0%,#18181b 100%)',
    bundledFile: 'voices/mengyang-voice-baqiqingshu.mp3',
  },
  {
    id: 'mengyang-voice-jitangnv',
    title: '萌样声线 · 暖心电台女声（深夜治愈）',
    category: '真人配音 / 情感电台',
    kind: 'audio',
    durationSeconds: 9,
    tags: ['配音', '女声', '电台', '情感', '励志', 'voice'],
    previewUrl: '/__beeftv/mengyang-assets/covers/mengyang-cover-voice.jpg',
    previewGradient: 'linear-gradient(135deg,#ec4899 0%,#1e1b4b 100%)',
    bundledFile: 'voices/mengyang-voice-jitangnv.mp3',
  },
  // 在线音频 / BGM / 音效素材
  {
    id: 'stock-aud-lofi-chill',
    title: '温暖治愈口播垫乐 Lo-Fi',
    category: '口播配乐 / 自动闪避',
    kind: 'audio',
    durationSeconds: 8,
    tags: ['bgm', '配乐', 'lofi', '治愈', '口播', '温暖', 'music'],
    previewGradient: 'linear-gradient(135deg,#10b981 0%,#0f172a 100%)',
    synthKind: 'chill',
  },
  {
    id: 'stock-aud-upbeat-groove',
    title: '潮流轻快律动垫乐 Groove',
    category: '干货节奏 / 测评BGM',
    kind: 'audio',
    durationSeconds: 8,
    tags: ['bgm', '律动', '轻快', '测评', '宠物', 'groove', 'music'],
    previewGradient: 'linear-gradient(135deg,#d4ff33 0%,#1e293b 100%)',
    synthKind: 'groove',
  },
  {
    id: 'stock-aud-cyber-pulse',
    title: '科技数码脉冲配乐 Cyber',
    category: '科技拆解 / AI干货',
    kind: 'audio',
    durationSeconds: 8,
    tags: ['bgm', '科技', '脉冲', '电子', 'tech', 'cyber', 'music'],
    previewGradient: 'linear-gradient(135deg,#00f5d4 0%,#1e1b4b 100%)',
    synthKind: 'tech',
  },
  {
    id: 'stock-aud-cinema-ambient',
    title: '电影叙事深沉氛围配乐',
    category: '深度故事 / 纪录片',
    kind: 'audio',
    durationSeconds: 8,
    tags: ['bgm', '电影', '氛围', '故事', '深沉', 'cinematic', 'music'],
    previewGradient: 'linear-gradient(135deg,#f59e0b 0%,#1c1917 100%)',
    synthKind: 'cinematic',
  },
];

async function searchWikimediaOnline(query, kind, limit = 6) {
  if (!query || !query.trim()) return [];
  try {
    const filetype = kind === 'audio' ? 'audio' : kind === 'image' ? 'bitmap' : 'video';
    const gsQuery = `${query.trim()} filetype:${filetype}`;
    const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(gsQuery)}&gsrnamespace=6&gsrlimit=${limit}&prop=imageinfo&iiprop=url|dimensions|mime&iiurlwidth=480&format=json&origin=*`;
    const res = await fetch(apiUrl, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) return [];
    const data = await res.json();
    const pages = Object.values(data?.query?.pages || {});
    const results = [];
    for (const p of pages) {
      const info = p?.imageinfo?.[0];
      if (!info?.url) continue;
      const mime = String(info.mime || '');
      const cleanTitle = String(p.title || '').replace(/^File:/i, '').replace(/\.[^.]+$/, '');
      if (kind === 'video' && !/(video|webm|mp4|ogv)/i.test(mime)) continue;
      if (kind === 'image' && !/^image\//i.test(mime)) continue;
      if (kind === 'audio' && !/(audio|ogg|wav|mp3|flac)/i.test(mime)) continue;
      results.push({
        id: `wiki_${p.pageid}`,
        title: cleanTitle.slice(0, 60),
        category: 'Wikimedia CC0/CC-BY 在线素材',
        kind: kind === 'audio' ? 'audio' : kind === 'image' ? 'image' : 'video',
        previewUrl: info.thumburl || info.url,
        importUrl: info.url,
        width: info.width,
        height: info.height,
        durationSeconds: 5,
        platform: 'wikimedia',
      });
    }
    return results;
  } catch {
    return [];
  }
}

async function searchOpenverseOnline(query, kind, limit = 8) {
  if (!query || !query.trim() || !['image', 'audio'].includes(kind)) return [];
  try {
    const endpoint = kind === 'audio' ? 'audio' : 'images';
    const apiUrl = `https://api.openverse.org/v1/${endpoint}/?q=${encodeURIComponent(query.trim())}&page_size=${limit}&license_type=commercial,modification`;
    const res = await fetch(apiUrl, {
      headers: { Accept: 'application/json', 'User-Agent': 'MengyangStudio/1.0' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const results = [];
    for (const item of data?.results || []) {
      const importUrl = String(item?.url || '');
      if (!/^https:\/\//i.test(importUrl)) continue;
      const license = [item.license, item.license_version].filter(Boolean).join(' ').toUpperCase();
      results.push({
        id: `ov_${kind}_${String(item.id || results.length).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`,
        title: String(item.title || 'Openverse 素材').trim().slice(0, 60),
        category: `Openverse ${license || 'CC'} 开放素材`,
        sourceLabel: `Openverse · ${item.source || license || 'CC'}`,
        kind,
        previewUrl: /^https:\/\//i.test(String(item.thumbnail || '')) ? item.thumbnail : (kind === 'image' ? importUrl : null),
        importUrl,
        width: item.width,
        height: item.height,
        durationSeconds: kind === 'audio' && Number.isFinite(Number(item.duration)) ? Math.max(1, Math.round(Number(item.duration) / 1000)) : 5,
        platform: 'openverse',
      });
    }
    return results;
  } catch {
    return [];
  }
}

async function searchInternetArchiveOnline(query, kind, limit = 6) {
  if (!query || !query.trim() || !['video', 'audio'].includes(kind)) return [];
  try {
    const mediaType = kind === 'audio' ? 'audio' : 'movies';
    const q = `(${query.trim()}) AND mediatype:${mediaType} AND (licenseurl:*creativecommons* OR licenseurl:*publicdomain*)`;
    const apiUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&fl[]=identifier&fl[]=title&rows=${limit}&page=1&output=json`;
    const res = await fetch(apiUrl, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) return [];
    const data = await res.json();
    const docs = data?.response?.docs || [];
    const picked = await Promise.all(docs.slice(0, 4).map(async doc => {
      const id = String(doc?.identifier || '').trim();
      if (!id) return null;
      try {
        const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(id)}/files`, { signal: AbortSignal.timeout(3500) });
        if (!metaRes.ok) return null;
        const meta = await metaRes.json();
        const files = Array.isArray(meta?.result) ? meta.result : [];
        const match = files.find(file => {
          const name = String(file?.name || '');
          const size = Number(file?.size) || 0;
          if (size <= 0 || size > 48 * 1024 * 1024) return false;
          return kind === 'audio' ? /\.(mp3|ogg|wav)$/i.test(name) : /\.mp4$/i.test(name);
        });
        if (!match) return null;
        return {
          id: `ia_${id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32)}`,
          title: String(doc.title || id).trim().slice(0, 60),
          category: 'Internet Archive 公共领域素材',
          sourceLabel: 'Internet Archive · CC/PD',
          kind,
          previewUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
          importUrl: `https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(match.name)}`,
          durationSeconds: Math.max(2, Math.min(30, Math.round(Number(match.length) || 6))),
          platform: 'archive',
        };
      } catch { return null; }
    }));
    return picked.filter(Boolean);
  } catch {
    return [];
  }
}

export async function searchStockMediaCatalog(input = {}) {
  const q = String(input.query || input.q || '').trim().toLowerCase();
  const kind = String(input.kind || 'all').toLowerCase(); // 'all' | 'video' | 'audio' | 'image'
  if (kind === 'sfx') {
    const results = q ? offlineSoundEffects.filter(item => [item.title, item.category, item.sourceLabel, item.originalName]
      .some(value => value.toLowerCase().includes(q))) : offlineSoundEffects;
    return { ok: true, query: q, kind, results };
  }

  const filteredCurated = CURATED_STOCK_CATALOG.filter(item => {
    if (kind !== 'all' && kind !== 'any' && item.kind !== kind) return false;
    if (!q) return true;
    return item.title.toLowerCase().includes(q)
      || item.category.toLowerCase().includes(q)
      || item.tags.some(t => t.toLowerCase().includes(q) || q.includes(t.toLowerCase()));
  });

  // 若关键词无直接命中内置标签，仍保留前4项精选高清动态底板/空镜作为保底推荐，同时并发检索 Wikimedia Commons、Openverse 与 Internet Archive 开放素材库
  const curatedFallback = filteredCurated.length > 0
    ? filteredCurated
    : CURATED_STOCK_CATALOG.filter(item => kind === 'all' || kind === 'any' || item.kind === kind).slice(0, 6);

  let onlineResults = [];
  if (q) {
    const jobs = kind === 'all' || kind === 'any'
      ? [
        searchWikimediaOnline(q, 'video', 4),
        searchInternetArchiveOnline(q, 'video', 4),
        searchOpenverseOnline(q, 'image', 6),
        searchOpenverseOnline(q, 'audio', 6),
      ]
      : kind === 'video'
        ? [searchWikimediaOnline(q, 'video', 6), searchInternetArchiveOnline(q, 'video', 6)]
        : kind === 'image'
          ? [searchOpenverseOnline(q, 'image', 10), searchWikimediaOnline(q, 'image', 6)]
          : [searchOpenverseOnline(q, 'audio', 10), searchWikimediaOnline(q, 'audio', 6), searchInternetArchiveOnline(q, 'audio', 4)];
    const settled = await Promise.all(jobs);
    onlineResults = settled.flat();
  }

  return {
    ok: true,
    query: q,
    kind,
    results: [...onlineResults, ...curatedFallback],
  };
}

const stockCacheDir = path.join(process.env.TMPDIR || '/tmp', 'mengyang-stock-cache');
const stockVideoFingerprint = filter => crypto.createHash('sha256').update(filter).digest('hex').slice(0, 10);
const stockVideoJobs = new Map();

async function stockVideoFile(item) {
  const cacheFile = path.join(stockCacheDir, `${item.id}-${stockVideoFingerprint(item.ffmpegLavfi)}.mp4`);
  const cached = await fs.stat(cacheFile).catch(() => null);
  if (cached?.isFile() && cached.size >= 1024) return cacheFile;
  const current = stockVideoJobs.get(cacheFile);
  if (current) return current;
  const work = (async () => {
    await fs.mkdir(stockCacheDir, { recursive: true });
    const temporary = path.join(stockCacheDir, `preview-${crypto.randomUUID()}.mp4`);
    try {
      await runSilenceProcess(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', [
        '-y', '-hide_banner', '-nostdin', '-loglevel', 'error',
        '-f', 'lavfi', '-i', item.ffmpegLavfi, '-t', String(item.durationSeconds || 5),
        '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart', temporary,
      ], { timeoutMs: 25_000 });
      await fs.rename(temporary, cacheFile);
      return cacheFile;
    } finally { await fs.unlink(temporary).catch(() => {}); }
  })();
  stockVideoJobs.set(cacheFile, work);
  try { return await work; } finally { stockVideoJobs.delete(cacheFile); }
}

export async function readBuiltInPreview(group, id) {
  if (group === 'preset-audio' && Object.hasOwn(PRODUCT_PRESETS, id)) {
    const preset = PRODUCT_PRESETS[id];
    if (preset.kind === 'audio') return { bytes: synthesizeWavBuffer(preset.synth, preset.duration), mime: 'audio/wav' };
  } else if (group === 'stock-preview' || group === 'stock-poster') {
    const sound = group === 'stock-preview' && offlineSoundEffectById.get(id);
    if (sound) return { file: new URL(`./media/mengyang-assets/${sound.bundledFile}`, import.meta.url), mime: 'audio/ogg' };
    const item = CURATED_STOCK_CATALOG.find(entry => entry.id === id);
    const file = group === 'stock-poster' ? item?.posterFile : item?.editorialFile;
    if (file) return { file: new URL(`./media/playable-templates/${file}`, import.meta.url), mime: item.kind === 'video' && group === 'stock-preview' ? 'video/mp4' : 'image/jpeg' };
    if (group === 'stock-preview' && item?.ffmpegLavfi) return { file: await stockVideoFile(item), mime: 'video/mp4' };
    if (group === 'stock-preview' && item?.synthKind) return { bytes: synthesizeWavBuffer(item.synthKind, item.durationSeconds), mime: 'audio/wav' };
  }
  throw failure('unknown_preview', '没有可用的本地预览', 404);
}

async function ensureStockAssetFile(item, destPath) {
  await fs.mkdir(stockCacheDir, { recursive: true });
  await fs.mkdir(path.dirname(destPath), { recursive: true });

  if (item.bundledFile || item.editorialFile) {
    const srcUrl = item.editorialFile ? new URL(`./media/playable-templates/${item.editorialFile}`, import.meta.url)
      : new URL(`./media/mengyang-assets/${item.bundledFile}`, import.meta.url);
    try {
      await fs.copyFile(srcUrl, destPath, fsConstants.COPYFILE_FICLONE);
    } catch {
      await fs.copyFile(srcUrl, destPath);
    }
    return;
  }

  if (item.synthKind) {
    const buf = synthesizeWavBuffer(item.synthKind, item.durationSeconds || 8);
    await fs.writeFile(destPath, buf);
    return;
  }

  if (item.ffmpegLavfi) {
    const cacheFile = await stockVideoFile(item);
    try {
      await fs.copyFile(cacheFile, destPath, fsConstants.COPYFILE_FICLONE);
    } catch {
      await fs.copyFile(cacheFile, destPath);
    }
    return;
  }

  if (item.importUrl && /^https:\/\//i.test(item.importUrl)) {
    const res = await fetch(item.importUrl, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw failure('stock_download_failed', `在线素材下载失败 (${res.status})`, 502);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > 64 * 1024 * 1024) throw failure('stock_too_large', '在线素材超过 64MB 限制', 413);
    await fs.writeFile(destPath, bytes);
    return;
  }

  throw failure('invalid_stock_item', '未知的在线素材项', 400);
}

export async function importStockMediaAsset(store, owned, editId, input = {}) {
  const stockId = String(input.id || '').trim();
  const offlineSound = offlineSoundEffectById.get(stockId);
  const curated = offlineSound || CURATED_STOCK_CATALOG.find(entry => entry.id === stockId);
  const item = curated || (input.importUrl ? {
    id: stockId || `online_${crypto.randomUUID().slice(0, 8)}`,
    title: String(input.title || '在线素材').slice(0, 80),
    kind: String(input.kind || 'video'),
    importUrl: String(input.importUrl),
    durationSeconds: Number(input.durationSeconds) || 5,
  } : null);
  if (!item) throw failure('stock_not_found', '未找到指定的在线素材', 404);

  const ext = item.editorialFile ? path.extname(item.editorialFile) : item.kind === 'audio'
    ? (item.bundledFile?.match(/\.(mp3|wav|ogg|m4a)$/i)?.[0] || item.importUrl?.match(/\.(mp3|wav|ogg|m4a)$/i)?.[0] || '.wav')
    : item.kind === 'image'
      ? (item.importUrl?.match(/\.(png|jpe?g|webp)$/i)?.[0] || '.jpg')
      : (item.importUrl?.match(/\.(mp4|webm|mov)$/i)?.[0] || '.mp4');
  const safeSlug = String(item.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  const version = item.ffmpegLavfi ? `-${stockVideoFingerprint(item.ffmpegLavfi)}` : '';
  const relPath = `assets/library/${safeSlug}${version}${ext.toLowerCase()}`;
  const workDir = store.workDir(editId);
  const absPath = sourcePath(workDir, relPath);

  await ensureStockAssetFile(item, absPath);

  const entry = path.join(workDir, 'index.html');
  const { document } = parseHTML(await fs.readFile(entry, 'utf8'));
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  if (!root) throw failure('composition_missing', '工程中没有找到主画面', 409);

  const historyWindow = await owned.history.beginWindow({ kind: 'person', name: 'You' },
    offlineSound ? `添加音效：${item.title}` : `导入在线素材：${item.title}`);
  try {
    let head = document.querySelector('head');
    if (!head) {
      head = document.createElement('head');
      document.documentElement?.insertBefore(head, document.body || null);
    }
    if (!document.querySelector(`meta[name="beeftv-asset-name"][content="${relPath}"]`)) {
      const meta = document.createElement('meta');
      meta.setAttribute('name', 'beeftv-asset-name');
      meta.setAttribute('content', relPath);
      meta.setAttribute('data-label', offlineSound ? item.title : `${item.title}${ext}`);
      if (offlineSound) {
        meta.setAttribute('data-source-url', offlineSound.sourceUrl);
        meta.setAttribute('data-source-label', offlineSound.sourceLabel);
        meta.setAttribute('data-license', offlineSound.license);
      }
      head.appendChild(meta);
    }

    let createdClipId = null;
    if (input.addToTimeline !== false) {
      const start = Number.isFinite(Number(input.start)) && Number(input.start) >= 0 ? Math.round(Number(input.start) * 100) / 100 : 0;
      const dur = offlineSound ? offlineSound.durationSeconds : Math.max(0.5, Number(item.durationSeconds) || 5);
      const isBg = Boolean(input.asBackground) || String(item.category || '').includes('背景') || String(item.category || '').includes('底板');
      const tag = item.kind === 'audio' ? 'audio' : item.kind === 'image' ? 'img' : 'video';
      const track = item.kind === 'audio' ? (offlineSound ? 52 : 51) : (isBg ? 0 : 3);
      createdClipId = `stock_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
      const node = document.createElement(tag);
      const attrs = {
        id: createdClipId,
        class: 'clip',
        src: relPath,
        'data-start': start,
        'data-duration': dur,
        'data-track-index': track,
        'data-label': item.title,
      };
      if (tag === 'audio') {
        attrs['data-track-kind'] = 'audio';
        attrs['data-volume'] = offlineSound ? '0.5' : item.bundledFile ? '0.92' : '0.28';
      } else {
        attrs.style = isBg
          ? 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:1'
          : 'position:absolute;right:5%;top:10%;width:42%;height:42%;object-fit:cover;border-radius:22px;box-shadow:0 20px 48px rgba(0,0,0,0.62);border:2px solid rgba(255,255,255,0.22);z-index:12';
        if (tag === 'video') {
          attrs['data-media-start'] = '0';
          attrs['data-playback-rate'] = '1';
          attrs['data-volume'] = '0';
          if (item.ffmpegLavfi || item.editorialFile) attrs['data-has-audio'] = 'false';
        }
      }
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      root.appendChild(node);

      const curDur = Number(root.getAttribute('data-duration')) || 0;
      root.setAttribute('data-duration', String(Math.max(curDur, start + dur)));
    }

    await atomicProjectSource(store, editId, 'index.html', ensureHfIds(document.toString()));
    return { ok: true, path: relPath, title: item.title, kind: item.kind, clipId: createdClipId };
  } finally {
    await historyWindow.close();
  }
}

const VALID_CLIP_MOTIONS = new Set(['none', 'zoom-in', 'zoom-out', 'punch-in', 'pop-in', 'pan-left', 'pan-right', 'handheld']);

function setInlineStyleProp(styleText, prop, value) {
  const parts = String(styleText || '').split(';').map(s => s.trim()).filter(Boolean);
  const filtered = parts.filter(item => item.split(':')[0].trim().toLowerCase() !== prop.toLowerCase());
  if (value !== null && value !== undefined && String(value).trim() !== '') {
    filtered.push(`${prop}:${String(value).trim()}`);
  }
  return filtered.join(';');
}

export async function applyClipVisualStyle(store, owned, editId, input = {}) {
  const clipId = String(input.clipId || '').trim();
  if (!clipId || clipId.length > 180) throw failure('invalid_clip', '请先选择要调整的时间线片段', 400);
  const entry = path.join(store.workDir(editId), 'index.html');
  const { document } = parseHTML(await fs.readFile(entry, 'utf8'));
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  if (!root) throw failure('composition_missing', '工程中没有找到主画面', 409);
  const node = document.getElementById(clipId);
  if (!node || !root.contains(node)) throw failure('clip_not_found', '找不到要修改的时间线片段', 404);

  const historyWindow = await owned.history.beginWindow({ kind: 'person', name: 'You' }, '调整片段缩放、动画或调色');
  try {
    let style = node.getAttribute('style') || '';
    if (input.motion !== undefined) {
      const motion = String(input.motion || 'none');
      if (!VALID_CLIP_MOTIONS.has(motion)) throw failure('invalid_motion', '不支持的片段运镜动画类型', 400);
      if (motion === 'none') node.removeAttribute('data-mengyang-clip-motion');
      else node.setAttribute('data-mengyang-clip-motion', motion);
    }
    if (input.fadeIn !== undefined) {
      const value = Number(input.fadeIn);
      if (!Number.isFinite(value) || value < 0 || value > 10) throw failure('invalid_fade', '淡入时长须在 0 至 10 秒之间', 400);
      if (value > 0) node.setAttribute('data-mengyang-visual-fade-in', String(Number(value.toFixed(2))));
      else node.removeAttribute('data-mengyang-visual-fade-in');
    }
    if (input.fadeOut !== undefined) {
      const value = Number(input.fadeOut);
      if (!Number.isFinite(value) || value < 0 || value > 10) throw failure('invalid_fade', '淡出时长须在 0 至 10 秒之间', 400);
      if (value > 0) node.setAttribute('data-mengyang-visual-fade-out', String(Number(value.toFixed(2))));
      else node.removeAttribute('data-mengyang-visual-fade-out');
    }
    if (input.scalePercent !== undefined) {
      const pct = Number(input.scalePercent);
      if (!Number.isFinite(pct) || pct < 30 || pct > 250) throw failure('invalid_scale', '缩放比例须在 30% 至 250% 之间', 400);
      style = setInlineStyleProp(style, 'transform-origin', '50% 50%');
      style = setInlineStyleProp(style, 'transform', Math.abs(pct - 100) < 0.5 ? null : `scale(${(pct / 100).toFixed(3)})`);
    }
    if (input.filter !== undefined) {
      const filter = String(input.filter || '').trim();
      if (filter.length > 240 || /[;{}]/.test(filter)) throw failure('invalid_filter', '调色滤镜参数格式无效', 400);
      style = setInlineStyleProp(style, 'filter', filter || null);
    }
    if (style) node.setAttribute('style', style);
    else node.removeAttribute('style');
    installTimelineStyleScript(document, root);
    await atomicProjectSource(store, editId, 'index.html', ensureHfIds(document.toString()));
    return {
      ok: true,
      clipId,
      motion: node.getAttribute('data-mengyang-clip-motion') || 'none',
      fadeIn: Number(node.getAttribute('data-mengyang-visual-fade-in') || 0),
      fadeOut: Number(node.getAttribute('data-mengyang-visual-fade-out') || 0),
    };
  } finally {
    await historyWindow.close();
  }
}

