import { failure } from './project-store.mjs';
import { playShotcraftTransitions } from './shotcraft-motion.mjs';

export const SHOTCRAFT_PUSH_PRESET = 'shotcraft-bottom-push-stack-wipe';
export const SHOTCRAFT_PUSH_LABEL = 'Shotcraft · 底边上推换章';
export const SHOTCRAFT_PUSH_DURATION = .867;

export const SHOTCRAFT_PRESETS = Object.freeze(Object.fromEntries([
  ['bottom-push-stack-wipe', '底边上推换章', SHOTCRAFT_PUSH_DURATION, 1.2, ''],
  ['card-flip-reveal', '功能卡 3D 翻面', 1.15, 2.6, 'still accent'],
  ['card-flock-tumble', '三卡翻飞聚合', 2.85, 4.5, 'still text accent'],
  ['circle-match-iris', '圆心匹配光圈切', 1.03, 2.5, 'anchor accent'],
  ['gradient-transition', '三态渐变切换', 1.7, 4, ''],
  ['line-carry-transition', '线条接力横移', 1.33, 3.6, 'accent'],
  ['mosaic-reframe', '十二瓦片重排', 1.85, 4, 'still'],
  ['barn-door-split', '对开门裂幕', .97, 2.4, 'accent'],
  ['ink-bleed-reveal', '墨渗揭示', 1.3, 3.4, 'anchor accent'],
  ['flash-cut', '推进流白', .333, 1.2, ''],
  ['whip-pan', '急刹甩镜', .8, 2.2, ''],
  ['mask-wipe', '纵深穿窗', 1.333, 3.2, 'anchor accent'],
  ['glitch-displace', '噪声条带撕裂', .533, 1.8, 'still'],
  ['invisible-cut', '前景遮挡藏切', .467, 1.2, 'accent'],
  ['versus-slam', '对撞开屏', .89, 2.4, 'still text accent'],
  ['light-leak-burn', '暖色漏光藏切', 1.33, 3.4, ''],
  ['letterform-zoom', '字腔穿越', 1.73, 4, 'anchor text accent'],
  ['white-flash-logo-simplify-cut', '词标流光转扁平', 1.42, 3.4, 'anchor text accent'],
  ['blinds-slice', '三维百叶窗', 1.65, 3.6, 'still'],
].map(([key, title, duration, maxDuration, features]) => {
  const preset = `shotcraft-${key}`;
  const flags = Object.fromEntries(features.split(' ').filter(Boolean).map(feature => [feature, true]));
  return [preset, Object.freeze({ preset, key, label: `Shotcraft · ${title}`, duration, maxDuration, kind: 'fx', trackIndex: 1, ...flags })];
})));

export function resolveShotcraftTransition(item, video, visualRanges) {
  const definition = SHOTCRAFT_PRESETS[item.preset];
  if (!definition) throw failure('invalid_preset', '未知的 Shotcraft 转场', 400);
  const start = item.start;
  const duration = item.duration ?? definition.duration;
  if (!Number.isFinite(start) || start < 0 || !Number.isFinite(duration) || duration < .2 || duration > definition.maxDuration) {
    throw failure('invalid_shotcraft_range', `Shotcraft 转场须使用有效切点及时长，当前样式可用 0.2–${definition.maxDuration} 秒`, 400);
  }
  const target = video.find(node => node.id === item.targetClipId);
  const previous = video.filter(node => node !== target && Math.abs(Number(node.getAttribute('data-start')) + Number(node.getAttribute('data-duration')) - start) < .003);
  if (!target || Math.abs(Number(target.getAttribute('data-start')) - start) > .001 || previous.length !== 1 ||
    !Number.isFinite(Number(target.getAttribute('data-duration'))) || duration > Number(target.getAttribute('data-duration')) + .001) {
    throw failure('invalid_shotcraft_target', 'Shotcraft 转场须绑定两个相邻主轨镜头，转场不能长于后镜头。', 400);
  }
  const end = start + duration;
  if (visualRanges.some(range => range.start < end - .001 && range.end > start + .001)) {
    throw failure('invalid_shotcraft_range', 'Shotcraft 转场不能与绑定同一画面的动效交叠', 400);
  }
  const settings = {};
  for (const key of ['anchorX', 'anchorY']) {
    if (!definition.anchor || item[key] === undefined) continue;
    if (!Number.isFinite(item[key]) || item[key] < 0 || item[key] > 1) {
      throw failure('invalid_shotcraft_settings', '转场锚点须在画面 0–1 范围内', 400);
    }
    settings[key] = item[key];
  }
  if (definition.text && item.text !== undefined) {
    if (typeof item.text !== 'string' || Array.from(item.text).length > 40) throw failure('invalid_shotcraft_settings', '转场文字最多 40 个字符', 400);
    settings.text = item.text.trim();
  }
  if (definition.accent && item.accent !== undefined) {
    if (typeof item.accent !== 'string' || !/^#[0-9A-F]{6}$/i.test(item.accent)) throw failure('invalid_shotcraft_settings', '转场颜色须为 #RRGGBB', 400);
    settings.accent = item.accent;
  }
  visualRanges.push({ start, end });
  return { target, previous: previous[0], definition, settings };
}

export function resolveShotcraftPush(item, video, visualRanges) {
  return resolveShotcraftTransition({ ...item, preset: SHOTCRAFT_PUSH_PRESET }, video, visualRanges);
}

export function bindShotcraftTransition(document, root, node, { target, previous, definition, settings }, { outgoing, incoming }) {
  node.setAttribute('data-mengyang-shotcraft-motion', definition.preset);
  node.setAttribute('data-mengyang-shotcraft-incoming', target.id);
  node.setAttribute('data-mengyang-shotcraft-outgoing', previous.id);
  node.setAttribute('data-mengyang-shotcraft-source', JSON.stringify(['src', 'data-media-start', 'data-duration', 'data-playback-rate'].map(attr => previous.getAttribute(attr))));
  node.setAttribute('data-shotcraft-settings', JSON.stringify(settings));
  node.setAttribute('style', 'position:absolute;inset:0;overflow:hidden;z-index:29;pointer-events:none');
  const image = (src, original) => {
    // HyperFrames turns HTML image elements into standalone timeline clips.
    // A background layer keeps this render helper inside its editable effect.
    const frame = document.createElement('div');
    frame.setAttribute('data-shotcraft-frame', src);
    frame.setAttribute('data-hf-ignore', '');
    const originalStyle = original.getAttribute('style') || '';
    const fit = /(?:^|;)\s*object-fit\s*:\s*contain\b/.test(originalStyle) ? 'contain' : 'cover';
    const position = /(?:^|;)\s*object-position\s*:\s*([^;]+)/.exec(originalStyle)?.[1] || 'center';
    frame.setAttribute('style', `position:absolute;inset:0;width:100%;height:100%;background-color:#090b10;background-image:url("${src}");background-size:${fit};background-position:${position};background-repeat:no-repeat`);
    node.appendChild(frame);
    return frame;
  };
  image(outgoing, previous).setAttribute('data-shotcraft-outgoing-frame', '');
  if (incoming) {
    const still = image(incoming, target);
    still.setAttribute('data-shotcraft-incoming-frame', '');
    still.style.display = 'none';
  }
  if (definition.preset === SHOTCRAFT_PUSH_PRESET) {
    const seam = document.createElement('span');
    const height = Number(root.getAttribute('data-height')) || 1080;
    seam.setAttribute('data-shotcraft-seam', '');
    seam.setAttribute('data-hf-ignore', '');
    seam.setAttribute('style', `position:absolute;top:100%;left:0;right:0;height:${height * 56 / 1080}px;transform:translateY(-100%);border-bottom:${Math.max(1, Math.round(height * 2 / 1080))}px solid #f2f1e373;background:linear-gradient(to top,#14100c6b,#14100c1f 40%,transparent)`);
    node.appendChild(seam);
  }
}

export function installShotcraftMotionScript(document, root) {
  if (!root.querySelector('[data-mengyang-shotcraft-motion]')) return;
  const script = document.querySelector('script[data-mengyang-shotcraft-script]') || document.createElement('script');
  script.setAttribute('data-mengyang-shotcraft-script', '');
  script.textContent = `(${playShotcraftTransitions.toString()})();`;
  if (!script.parentElement) (document.body || root.parentElement).appendChild(script);
}
