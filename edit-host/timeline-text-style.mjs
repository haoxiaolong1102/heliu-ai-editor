import { failure } from './project-store.mjs';

const sans = '"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",system-ui,sans-serif';
const serif = '"Songti SC","Noto Serif CJK SC","SimSun",serif';
const font = { sans, serif };

const treatments = {
  'documentary-caption': { lane: 40, face: 'sans', fraction: .045, weight: 600,
    layout: 'bottom:8%;left:50%;translate:-50% 0;width:max-content;max-width:84%;text-align:center;background:#071a30dc;padding:.16em .36em;border-radius:.11em;line-height:1.18' },
  'documentary-title': { lane: 33, face: 'sans', fraction: .086, weight: 750,
    layout: 'left:5%;top:25%;max-width:54%;border-top:.05em solid #e9bd67;padding-top:.15em;line-height:1.04;text-shadow:0 .06em .28em #071222' },
  'documentary-chapter': { lane: 34, face: 'serif', fraction: .066, weight: 700,
    layout: 'left:5%;top:12%;max-width:40%;border-left:.065em solid #e9bd67;padding-left:.29em;line-height:1.12;text-shadow:0 .04em .24em #071222' },
  'documentary-lower-third': { lane: 35, face: 'sans', fraction: .039, weight: 650,
    layout: 'left:5%;bottom:27%;max-width:54%;border-left:.08em solid #e9bd67;padding-left:.33em;line-height:1.2;text-shadow:0 .06em .24em #071222' },
  'documentary-emphasis': { lane: 36, face: 'sans', fraction: .061, weight: 750,
    layout: 'left:5%;top:24%;max-width:42%;border-bottom:.055em solid #e9bd67;padding-bottom:.16em;line-height:1.16;text-shadow:0 .05em .2em #071222' },
  'documentary-source-label': { lane: 37, face: 'sans', fraction: .025, weight: 600,
    layout: 'right:5%;top:7%;max-width:35%;background:#071a30dc;padding:.22em .48em;border-radius:.08em;line-height:1.18' },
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
