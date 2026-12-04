import fs from 'node:fs/promises';
import path from 'node:path';
import { parseHTML } from 'linkedom';
import postcss from 'postcss';
import { sourcePath } from './project-store.mjs';

const scenePart = 'section[id], [data-beeftv-scene-part][id]';
const timedClip = '.clip, [data-composition-src][data-start], video[data-start], audio[data-start], img[data-start], div[data-start][id]';
const mediaNodes = 'video[src], audio[src], img[src], image[href], source[src], [style*="url("]';
const supportedMedia = {
  video: /\.(mp4|m4v|mov|webm|mkv|avi)$/i,
  audio: /\.(mp3|wav|m4a|ogg|oga|aac|flac|opus|aiff?)$/i,
  image: /\.(png|jpe?g|webp|gif|bmp|svg|avif)$/i,
};
const mediaKind = name => Object.keys(supportedMedia).find(kind => supportedMedia[kind].test(name));
const startTime = node => {
  const value = node?.getAttribute('data-start');
  const seconds = Number(value);
  return value !== null && value !== '' && Number.isFinite(seconds) ? seconds : null;
};
const cssURLs = source => [...source.matchAll(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^\s)]+))\s*\)/giu)].map(match => match[1] ?? match[2] ?? match[3]);
const displayText = text => String(text || '').trim().replace(/\s+/gu, ' ').slice(0, 140);
const localName = (value, file) => {
  if (typeof value !== 'string' || !value.trim() || /^(?:[a-z][a-z\d+.-]*:|[\\/\s]*\/)/iu.test(value)) return '';
  try {
    const decoded = decodeURIComponent(value.trim().split(/[?#]/u, 1)[0]);
    if (!decoded || decoded.startsWith('/')) return '';
    return path.posix.normalize(path.posix.join(path.posix.dirname(file), decoded));
  } catch { return ''; }
};
const positiveOr = (value, fallback) => Number(value) > 0 ? Number(value) : fallback;
const pickStyleProp = (style, name) => {
  const match = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, 'iu').exec(String(style || ''));
  return match ? match[1].trim().slice(0, 120) : '';
};
const pickColor = value => {
  const match = /(rgba?\([^)]+\)|#[0-9a-f]{3,8})/iu.exec(String(value || ''));
  return match ? match[1] : '';
};
function extractVisualPreview(clip) {
  const style = clip.getAttribute('style') || '';
  const childTexts = [...clip.children]
    .map(child => displayText(child.textContent))
    .filter(Boolean);
  const fullText = displayText(clip.textContent);
  const headline = (childTexts[0] || fullText || displayText(clip.getAttribute('data-label'))).slice(0, 48);
  const subline = childTexts.length > 1 ? childTexts[1].slice(0, 64) : '';
  const accentColor = pickColor(pickStyleProp(style, 'border-left') || pickStyleProp(style, 'border-color')) || '';
  const bg = pickStyleProp(style, 'background') || pickStyleProp(style, 'background-color');
  const textColor = pickColor(pickStyleProp(style, 'color')) || '';
  return {
    headline,
    ...(subline ? { subline } : {}),
    ...(accentColor ? { accentColor } : {}),
    ...(bg && !/url\(/iu.test(bg) ? { background: bg } : {}),
    ...(textColor ? { textColor } : {}),
  };
}

export async function readUsedTimelineMedia(store, editId) {
  const workspace = await fs.realpath(store.workDir(editId));
  const candidates = [];
  const fileReads = new Map();
  const parsedScenes = new Map();
  const graphics = [];
  let htmlBytes = 0;
  async function localFile(name) {
    if (!fileReads.has(name)) fileReads.set(name, (async () => {
      if (!name) return null;
      try {
        const target = sourcePath(workspace, name);
        const stat = await fs.lstat(target);
        if (!stat.isFile() || await fs.realpath(target) !== target) return null;
        return { target, stat };
      } catch { return null; }
    })());
    return fileReads.get(name);
  }
  async function parseScene(file) {
    if (!parsedScenes.has(file)) parsedScenes.set(file, (async () => {
      const local = await localFile(file);
      if (!local || local.stat.size > 2 * 1024 * 1024 || htmlBytes + local.stat.size > 16 * 1024 * 1024) return null;
      htmlBytes += local.stat.size;
      const document = parseHTML(await fs.readFile(local.target, 'utf8')).document;
      const scope = document.querySelector('body > template') || document;
      const root = scope.querySelector('[data-composition-id="main"]') || scope.querySelector('[data-composition-id]');
      return root && { root, scope, document };
    })());
    return parsedScenes.get(file);
  }
  const master = await parseScene('index.html');
  if (!master) return { assets: [], graphics: [] };
  const names = new Map();
  for (const meta of master.document.querySelectorAll('meta[name="beeftv-asset-name"][data-label]')) {
    names.set(meta.getAttribute('content'), displayText(meta.getAttribute('data-label')));
  }
  function asset(ref, file, use, node, imageOnly = false) {
    const name = localName(ref, file);
    const resolvedKind = mediaKind(name);
    if (!resolvedKind || imageOnly && resolvedKind !== 'image' || candidates.length >= 4096) return;
    const label = displayText(node?.getAttribute('data-label') || node?.getAttribute('alt'));
    candidates.push({ name, kind: resolvedKind, label, use });
  }
  function scanMedia(root, file, useFor) {
    const nodes = [...root.querySelectorAll(mediaNodes)];
    if (root.matches(mediaNodes)) nodes.unshift(root);
    for (const node of nodes) {
      const media = node.localName === 'source' ? node.parentElement : node;
      if (node.localName === 'source' && !media?.matches('picture, audio, video')) continue;
      const use = useFor(media);
      if (!use) continue;
      const kind = media.localName;
      if (['audio','video','img','image','picture'].includes(kind)) {
        const ref = node.getAttribute('src') || node.getAttribute('href');
        const audible = kind === 'video' && media.getAttribute('data-has-audio') === 'true'
          && !media.hasAttribute('muted') && media.getAttribute('data-volume') !== '0';
        asset(ref, file, { ...use, embeddedAudio: audible, audioOnly: kind === 'audio' }, media);
      }
      for (const ref of cssURLs(node.getAttribute('style') || '')) asset(ref, file, use, node, true);
    }
  }
  function forNested(root, node, context) {
    if (!node || node.closest('[data-hidden]')) return null;
    const part = node.closest('[data-start]');
    const start = part === root ? null : startTime(part);
    const duration = positiveOr(part?.getAttribute('data-duration'), null);
    if (start !== null && ((duration !== null && start + duration <= context.inPoint) || start >= context.sourceOut)) return null;
    return { clipId: context.clipId, time: context.time + Math.max((start ?? context.inPoint) - context.inPoint, 0) / context.rate,
      insideComposition: true };
  }
  async function inspectNested(file, context, visited) {
    if (visited.has(file) || visited.size > 8 || parsedScenes.size > 64 || !/\.html?$/i.test(file)) return 0;
    const scene = await parseScene(file);
    if (!scene) return 0;
    const { root, scope } = scene;
    const useFor = node => forNested(root, node, context);
    scanMedia(root, file, useFor);
    for (const node of scope.querySelectorAll('style')) {
      if (!node.textContent.includes('url(')) continue;
      try {
        postcss.parse(node.textContent).walkRules(rule => {
          const selector = rule.selector.replace(/::(?:before|after)\b/giu, '');
          let host;
          try { host = root.matches(selector) ? root : root.querySelector(selector); } catch { return; }
          const use = host && useFor(host);
          if (use) rule.walkDecls(declaration => {
            for (const ref of cssURLs(declaration.value)) asset(ref, file, use, host, true);
          });
        });
      } catch { /* Unparsable CSS does not imply a placed image. */ }
    }
    for (const clip of root.querySelectorAll('[data-composition-src]')) {
      const use = useFor(clip);
      if (!use) continue;
      const clipStart = startTime(clip) ?? 0;
      const rate = positiveOr(clip.getAttribute('data-playback-rate'), 1);
      const inPoint = positiveOr(clip.getAttribute('data-playback-start'), 0);
      const visibleStart = Math.max(clipStart, context.inPoint);
      const visibleEnd = Math.min(context.sourceOut, clipStart + positiveOr(clip.getAttribute('data-duration'), Infinity));
      if (visibleEnd <= visibleStart) continue;
      await inspectNested(localName(clip.getAttribute('data-composition-src'), file), {
        ...use, inPoint: inPoint + (visibleStart - clipStart) * rate,
        sourceOut: inPoint + (visibleEnd - clipStart) * rate, rate: context.rate * rate,
      }, new Set([...visited, file]));
    }
    return root.querySelectorAll(scenePart).length;
  }
  const root = master.root;
  for (const clip of root.querySelectorAll(timedClip)) {
    if (!clip.id || clip.closest('[data-hidden]') || clip.parentElement?.closest(timedClip) && clip.parentElement.closest(timedClip) !== root) continue;
    const time = startTime(clip);
    if (time === null) continue;
    const use = { clipId: clip.id, time };
    scanMedia(clip, 'index.html', node => node.closest('[data-hidden]') ? null : use);
    const nested = localName(clip.getAttribute('data-composition-src'), 'index.html');
    const track = clip.getAttribute('data-track-kind');
    const role = clip.getAttribute('data-timeline-role');
    if (nested) {
      if (!await localFile(nested)) continue;
      const inPoint = positiveOr(clip.getAttribute('data-playback-start'), 0);
      const rate = positiveOr(clip.getAttribute('data-playback-rate'), 1);
      const duration = positiveOr(clip.getAttribute('data-duration'), null);
      const parts = await inspectNested(nested, { ...use, inPoint, rate,
        sourceOut: inPoint + positiveOr(clip.getAttribute('data-duration'), Infinity) * rate }, new Set());
      graphics.push({ id: clip.id, label: displayText(clip.getAttribute('data-label')) || '图文合成', start: time,
        ...(duration !== null ? { duration } : {}), kind: 'composition', subKind: 'composition', parts,
        preview: extractVisualPreview(clip) });
      continue;
    }
    if (clip.matches('video, audio, img')) continue;
    const caption = track === 'captions' || role === 'caption' || role === 'subtitle'
      || clip.matches('.caption, .subtitle')
      || /^(?:text_)?caption[_-]/i.test(clip.id);
    const shotcraft = clip.hasAttribute('data-mengyang-shotcraft-motion');
    const evaEffect = clip.hasAttribute('data-mengyang-eva-motion');
    const isTemplateText = clip.getAttribute('data-beeftv-template-text') === 'true';
    const effect = shotcraft || evaEffect;
    if (caption || track === 'graphics' || effect || isTemplateText) {
      const duration = positiveOr(clip.getAttribute('data-duration'), null);
      const editableText = clip.getAttribute('data-beeftv-template-text') === 'true'
        || (/^text_[a-f0-9]{12,32}$/.test(clip.id) && (track === 'captions' || track === 'graphics'));
      const subKind = caption ? 'caption'
        : shotcraft || /^(?:tr-|flash-|dip-|lime-wipe|glitch-cut|film-burn|blur-dissolve|iris-circle|split-shutter|neon-sweep|zoom-vignette)/.test(clip.getAttribute('data-preset') || '') ? 'transition'
        : editableText ? 'title' : 'effect';
      const rawText = displayText(clip.textContent);
      const label = caption
        ? (rawText || displayText(clip.getAttribute('data-label')) || '字幕')
        : (displayText(clip.getAttribute('data-label')) || rawText || '动效');
      graphics.push({ id: clip.id,
        label,
        start: time, ...(duration !== null ? { duration } : {}),
        kind: caption ? 'caption' : 'graphics', subKind,
        ...(editableText ? { editableText: true } : {}),
        preview: extractVisualPreview(clip) });
    }
  }
  const byFile = new Map();
  for (const { name, kind, label, use } of candidates) {
    const local = await localFile(name);
    if (!local) continue;
    const key = local.stat.nlink > 1 ? `${local.stat.dev}:${local.stat.ino}` : name;
    if (!byFile.has(key)) byFile.set(key, { file: name, kind, label: names.get(name) || label || path.posix.basename(name), paths: [], uses: [] });
    const record = byFile.get(key);
    if (!record.paths.includes(name)) record.paths.push(name);
    if (names.has(name) && !names.has(record.file)) { record.file = name; record.label = names.get(name); }
    const existing = record.uses.find(item => item.clipId === use.clipId && item.time === use.time);
    if (existing) {
      if (use.embeddedAudio) existing.embeddedAudio = true;
      if (use.audioOnly) existing.audioOnly = true;
    } else record.uses.push(use);
  }
  for (const record of byFile.values()) record.uses.sort((a, b) => a.time - b.time);
  return { assets: [...byFile.values()], graphics: graphics.sort((a, b) => a.start - b.start) };
}
