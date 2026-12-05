import { failure } from './project-store.mjs';

const sans = '"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",system-ui,sans-serif';
const serif = '"Songti SC","Noto Serif CJK SC","SimSun",serif';
const font = { sans, serif };

const treatments = {
  'documentary-caption': { lane: 40, face: 'sans', fraction: .044, weight: 650,
    layout: 'bottom:8%;left:50%;translate:-50% 0;width:max-content;max-width:86%;text-align:center;background:transparent;padding:.06em .16em;line-height:1.28;letter-spacing:.02em;-webkit-text-stroke:1.4px rgba(10,12,18,0.85);paint-order:stroke fill;text-shadow:0 3px 14px rgba(0,0,0,0.88),0 1px 3px rgba(0,0,0,0.95)' },
  'documentary-title': { lane: 33, face: 'sans', fraction: .046, weight: 750,
    layout: 'left:50%;translate:-50% 0;top:7%;max-width:84%;text-align:center;background:rgba(13,16,24,0.82);border:1.5px solid rgba(255,255,255,0.16);padding:.28em .72em;border-radius:999px;line-height:1.22;box-shadow:0 12px 32px rgba(0,0,0,0.38)' },
  'documentary-chapter': { lane: 34, face: 'serif', fraction: .042, weight: 700,
    layout: 'left:50%;translate:-50% 0;top:7.5%;max-width:80%;text-align:center;background:rgba(13,16,24,0.80);border:1.5px solid rgba(167,139,250,0.35);padding:.24em .66em;border-radius:999px;line-height:1.2;box-shadow:0 10px 28px rgba(0,0,0,0.35)' },
  'documentary-lower-third': { lane: 35, face: 'sans', fraction: .036, weight: 650,
    layout: 'left:5%;bottom:24%;max-width:62%;background:rgba(13,16,24,0.78);border-left:.1em solid #a78bfa;padding:.24em .52em;border-radius:0 .22em .22em 0;line-height:1.25;box-shadow:0 8px 24px rgba(0,0,0,0.34)' },
  'documentary-emphasis': { lane: 36, face: 'sans', fraction: .044, weight: 750,
    layout: 'left:50%;translate:-50% 0;top:8%;max-width:82%;text-align:center;background:rgba(13,16,24,0.84);border:1.5px solid rgba(212,240,117,0.42);padding:.26em .68em;border-radius:999px;line-height:1.22;box-shadow:0 12px 30px rgba(0,0,0,0.38)' },
  'documentary-source-label': { lane: 37, face: 'sans', fraction: .024, weight: 600,
    layout: 'right:5%;top:5.5%;max-width:38%;background:rgba(13,16,24,0.76);border:1px solid rgba(255,255,255,0.14);padding:.2em .48em;border-radius:999px;line-height:1.18' },
};

const textMotion = ['fade', 'rise', 'soft-pop'];

export function styledTimelineText(cue, root, duration, fps) {
  const placement = Object.hasOwn(treatments, cue.treatment) ? treatments[cue.treatment] : null;
  if (cue.treatment !== undefined && !placement) {
    throw failure('invalid_text_treatment', '未知的时间线文字样式');
  }
  const caption = cue.caption ?? (!placement || placement.lane === 40);
  if (placement && caption !== (placement.lane === 40)) {
    throw failure('invalid_text_treatment', '字幕和花字样式须放在各自的轨道');
  }
  if (cue.accentText !== undefined && (typeof cue.accentText !== 'string' || !cue.accentText.trim()
    || Array.from(cue.accentText).length > 24 || !cue.text.includes(cue.accentText))) {
    throw failure('invalid_text_accent', '强调文字必须是正文中的一段，并且最多 24 个字');
  }
  const motion = cue.motion;
  if (motion !== undefined && (!motion || !textMotion.includes(motion.preset) || !Number.isInteger(motion.frames)
    || motion.frames < 1 || motion.frames > 60 || motion.frames / fps > duration + 1e-6)) {
    throw failure('invalid_text_motion', '文字入场动效须为 1–60 帧，并在文字片段内完成');
  }
  const lane = placement?.lane ?? (caption ? 40 : 33);
  let style = cue.style;
  let fontFamily;
  if (placement) {
    const shortSide = Math.min(Number(root.getAttribute('data-width')) || 1080, Number(root.getAttribute('data-height')) || 1920);
    const size = Math.max(12, Math.round(shortSide * placement.fraction));
    const defaults = `position:absolute;box-sizing:border-box;color:#f6f8fc;z-index:${lane};font-family:${font[placement.face]};font-size:${size}px;font-weight:${placement.weight};white-space:pre-wrap;overflow-wrap:anywhere;transform-origin:left center;${placement.layout}`;
    fontFamily = typeof style === 'string' ? /(?:^|;)\s*font-family\s*:\s*([^;]+)/i.exec(style)?.[1].trim() : undefined;
    fontFamily ||= font[placement.face];
    style = style ? `${defaults};${style}` : defaults;
  }
  return {
    caption, lane, style, fontFamily,
    attributes: {
      ...(placement && { 'data-mengyang-text-treatment': cue.treatment }),
      ...(cue.accentText && { 'data-mengyang-text-accent': cue.accentText }),
      ...(motion && { 'data-mengyang-text-motion': motion.preset, 'data-mengyang-text-motion-frames': motion.frames }),
    },
  };
}

export function timelineFadeAttributes(clip, duration, visual = false) {
  const { fadeIn = 0, fadeOut = 0 } = clip;
  if (![fadeIn, fadeOut].every(value => Number.isFinite(value) && value >= 0) || fadeIn + fadeOut > duration + 1e-6) {
    throw failure('invalid_clip_fade', '淡入和淡出须为非负秒数，合计不能超过片段长度');
  }
  const prefix = visual ? 'data-mengyang-visual-fade-' : 'data-fade-';
  return { ...(fadeIn && { [`${prefix}in`]: fadeIn }), ...(fadeOut && { [`${prefix}out`]: fadeOut }) };
}

function playTimelineStyling() {
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  if (!root) return;
  for (const node of root.querySelectorAll('[data-mengyang-text-accent]')) {
    const phrase = node.dataset.mengyangTextAccent;
    const full = node.textContent;
    const index = full.indexOf(phrase);
    if (index < 0) continue;
    const accent = document.createElement('span');
    accent.setAttribute('data-hf-ignore', '');
    accent.style.cssText = 'color:#e9bd67;font-size:1.32em;font-weight:800';
    accent.textContent = phrase;
    node.replaceChildren(document.createTextNode(full.slice(0, index)), accent,
      document.createTextNode(full.slice(index + phrase.length)));
  }

  if (!window.gsap) return;
  const fps = Number(root.dataset.fps) || 30;
  const timeline = (window.__timelines ||= {})[root.dataset.compositionId] ||= window.gsap.timeline({ paused: true });
  for (const node of root.querySelectorAll('[data-mengyang-text-motion],[data-mengyang-clip-motion],[data-mengyang-visual-fade-in],[data-mengyang-visual-fade-out]')) {
    const { start, duration, mengyangTextMotion, mengyangTextMotionFrames, mengyangClipMotion, mengyangVisualFadeIn, mengyangVisualFadeOut } = node.dataset;
    const clipStart = Number(start);
    const clipDuration = Number(duration);
    if (!Number.isFinite(clipStart) || !Number.isFinite(clipDuration) || clipDuration <= 0) continue;
    if (mengyangTextMotion) {
      const motionDuration = Math.min(clipDuration, Number(mengyangTextMotionFrames) / fps);
      const from = mengyangTextMotion === 'soft-pop' ? { opacity: 0, scale: .89 }
        : mengyangTextMotion === 'rise' ? { opacity: 0, y: (Number(root.dataset.height) || 1080) * .017 } : { opacity: 0 };
      const to = mengyangTextMotion === 'soft-pop' ? { scale: 1 } : mengyangTextMotion === 'rise' ? { y: 0 } : {};
      timeline.fromTo(node, from, { ...to, opacity: 1, duration: motionDuration, ease: 'power2.out', immediateRender: false }, clipStart);
    }
    if (mengyangClipMotion) {
      node.style.transformOrigin = '50% 50%';
      if (mengyangClipMotion === 'zoom-in') {
        timeline.fromTo(node, { scale: 1 }, { scale: 1.14, duration: clipDuration, ease: 'none', immediateRender: false }, clipStart);
      } else if (mengyangClipMotion === 'zoom-out') {
        timeline.fromTo(node, { scale: 1.15 }, { scale: 1, duration: clipDuration, ease: 'none', immediateRender: false }, clipStart);
      } else if (mengyangClipMotion === 'punch-in') {
        const hit = Math.min(.38, clipDuration * .35);
        timeline.fromTo(node, { scale: 1 }, { scale: 1.16, duration: hit, ease: 'power3.out', immediateRender: false }, clipStart);
      } else if (mengyangClipMotion === 'pop-in') {
        const hit = Math.min(.34, clipDuration * .35);
        timeline.fromTo(node, { scale: .86, opacity: 0 }, { scale: 1, opacity: 1, duration: hit, ease: 'back.out(1.4)', immediateRender: false }, clipStart);
      } else if (mengyangClipMotion === 'pan-left') {
        timeline.fromTo(node, { scale: 1.12, xPercent: 3 }, { scale: 1.12, xPercent: -3, duration: clipDuration, ease: 'none', immediateRender: false }, clipStart);
      } else if (mengyangClipMotion === 'pan-right') {
        timeline.fromTo(node, { scale: 1.12, xPercent: -3 }, { scale: 1.12, xPercent: 3, duration: clipDuration, ease: 'none', immediateRender: false }, clipStart);
      } else if (mengyangClipMotion === 'handheld') {
        const half = clipDuration / 2;
        timeline.fromTo(node, { scale: 1.06, xPercent: -.9, yPercent: -.6 }, { scale: 1.09, xPercent: .9, yPercent: .7, duration: half, ease: 'sine.inOut', immediateRender: false }, clipStart);
        timeline.to(node, { scale: 1.06, xPercent: -.5, yPercent: -.4, duration: half, ease: 'sine.inOut' }, clipStart + half);
      }
    }
    const fadeIn = Math.min(clipDuration, Number(mengyangVisualFadeIn) || 0);
    const fadeOut = Math.min(clipDuration - fadeIn, Number(mengyangVisualFadeOut) || 0);
    if (fadeIn > 0) timeline.fromTo(node, { opacity: 0 }, { opacity: 1, duration: fadeIn, ease: 'none', immediateRender: false }, clipStart);
    if (fadeOut > 0) timeline.fromTo(node, { opacity: 1 }, { opacity: 0, duration: fadeOut, ease: 'none', immediateRender: false }, clipStart + clipDuration - fadeOut);
  }
}

export function installTimelineStyleScript(document, root) {
  const selector = '[data-mengyang-text-motion],[data-mengyang-text-accent],[data-mengyang-clip-motion],[data-mengyang-visual-fade-in],[data-mengyang-visual-fade-out]';
  const script = document.querySelector('script[data-mengyang-timeline-style]');
  if (!root.querySelector(selector)) {
    script?.remove();
    return;
  }
  const node = script || document.createElement('script');
  node.setAttribute('data-mengyang-timeline-style', '');
  node.textContent = `(${playTimelineStyling.toString()})();`;
  if (!script) (document.body || root.parentElement).appendChild(node);
}
