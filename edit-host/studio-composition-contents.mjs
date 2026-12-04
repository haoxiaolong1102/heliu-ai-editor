import fs from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'acorn';
import { parseHTML } from 'linkedom';
import { atomicProjectSource, failure, sourcePath } from './project-store.mjs';

const htmlLimit = 2 * 1024 * 1024;
const partSelector = 'section[id], .clip[id], [data-beeftv-scene-part][id]';
const sourceSeconds = value => value !== null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
const attrSeconds = (node, name) => sourceSeconds(node.getAttribute(name));

async function compositionSource(store, editId, clipId) {
  if (typeof clipId !== 'string' || !clipId || clipId.length > 180) throw failure('invalid_clip', '请先选择合成片段', 400);
  const workspace = store.workDir(editId);
  const master = parseHTML(await fs.readFile(sourcePath(workspace, 'index.html'), 'utf8')).document;
  const clip = master.getElementById(clipId);
  const source = clip?.matches('.clip[data-composition-src]') ? clip.getAttribute('data-composition-src').replace(/^\.\//, '') : '';
  if (!source || !source.endsWith('.html') || source === 'index.html') {
    throw failure('composition_missing', '这条合成已移除或没有可读取的内容', 404);
  }
  const target = sourcePath(workspace, source);
  const stat = await fs.lstat(target).catch(error => {
    if (error.code === 'ENOENT') throw failure('composition_missing', '这条合成的源文件已移除', 404);
    throw error;
  });
  if (!stat.isFile() || stat.size > htmlLimit || await fs.realpath(target) !== path.resolve(await fs.realpath(workspace), source)) {
    throw failure('composition_unavailable', '这条合成无法在主时间线中读取', 422);
  }
  const document = parseHTML(await fs.readFile(target, 'utf8')).document;
  const template = document.querySelector('body > template');
  const contents = template || document;
  const root = contents.querySelector('[data-composition-id]');
  if (!root) throw failure('composition_missing', '这条合成没有可读取的场景', 422);
  root.normalize();
  return { source, clip, document, contents, root };
}

// Legacy generated scenes place each section with a literal GSAP position.
// Only take statically known times; never run a project's scripts to list them.
function sectionStarts(document, sections) {
  const starts = new Map();
  const ids = new Set(sections.map(section => '#' + section.id));
  if (!ids.size) return starts;
  for (const script of document.querySelectorAll('script:not([src])')) {
    let tree;
    try { tree = parse(script.textContent, { ecmaVersion: 'latest', sourceType: 'script' }); } catch { continue; }
    const stack = [tree];
    while (stack.length) {
      const node = stack.pop();
      if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && node.callee.property.name === 'fromTo') {
        const [selector, , , position] = node.arguments;
        if (selector?.type === 'Literal' && ids.has(selector.value)
          && position?.type === 'Literal' && typeof position.value === 'number' && position.value >= 0) {
          starts.set(selector.value, Math.min(starts.get(selector.value) ?? Infinity, position.value));
        }
      }
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) stack.push(...value.filter(item => item?.type));
        else if (value?.type) stack.push(value);
      }
    }
  }
  return starts;
}

function editableNodes(group) {
  return [...group.querySelectorAll('[data-hf-id]')].filter(node =>
    !node.closest('script, style, svg, textarea, button, noscript')
    && [...node.childNodes].some(child => child.nodeType === 3 && child.nodeValue?.trim()));
}

function describeGroup(group, start, index, shared = false) {
  const headline = group.querySelector('.headline, h1, h2, h3, [data-beeftv-template-text]');
  const label = (group.getAttribute('data-label') || headline?.textContent || group.textContent || '').trim().replace(/\s+/gu, ' ').slice(0, 65);
  const inGroup = node => !shared || !node.closest(partSelector) || node.closest(partSelector) === group;
  const fields = editableNodes(group).filter(inGroup).flatMap(node => [...node.childNodes].flatMap((child, slot) => {
    if (child.nodeType !== 3 || !child.nodeValue?.trim()) return [];
    return [{ id: node.getAttribute('data-hf-id'), slot, text: child.nodeValue }];
  }));
  const media = [...group.querySelectorAll('img[src], video[src], audio[src]')].filter(inGroup).map(node => ({
    kind: node.localName, label: node.getAttribute('data-label') || node.getAttribute('alt') || node.getAttribute('src').split('/').pop(),
  }));
  return { id: shared ? `fixed:${group.id}` : group.id || `section-${index}`,
    label: shared ? '全片固定元素' : label || `合成片段 ${index + 1}`, start, fields, media };
}

export async function readCompositionContents(store, editId, clipId) {
  const { source, clip, contents, root } = await compositionSource(store, editId, clipId);
  const sections = [...root.querySelectorAll(partSelector)].filter(node => {
    const outer = node.parentElement?.closest(partSelector);
    return !outer || outer === root;
  });
  const starts = sectionStarts(contents, sections);
  const groups = (sections.length ? sections : [root]).map((group, index) => describeGroup(group,
    group === root ? 0 : attrSeconds(group, 'data-start') ?? starts.get('#' + group.id) ?? null, index));
  if (sections.length) {
    const shared = describeGroup(root, null, groups.length, true);
    if (shared.fields.length || shared.media.length) groups.push(shared);
  }
  return { source, start: attrSeconds(clip, 'data-start') ?? 0, duration: attrSeconds(clip, 'data-duration'),
    sourceIn: attrSeconds(clip, 'data-playback-start') ?? 0, groups };
}

export async function updateCompositionText(store, history, editId, input) {
  const { clipId, id, slot, original, text } = input;
  if (typeof id !== 'string' || id.length > 180 || !Number.isSafeInteger(slot) || slot < 0
    || typeof original !== 'string' || typeof text !== 'string' || !text.trim() || text.length > 2000 || text.includes('\0')) {
    throw failure('invalid_composition_text', '请填写 1 至 2000 字的文字', 400);
  }
  const { source, document, root } = await compositionSource(store, editId, clipId);
  const matches = editableNodes(root).filter(node => node.getAttribute('data-hf-id') === id);
  const part = matches.length === 1 ? matches[0].childNodes[slot] : null;
  if (part?.nodeType !== 3 || part.nodeValue !== original) {
    throw failure('composition_text_conflict', '这段文字已被修改，请刷新后再改', 409);
  }
  if (part.nodeValue !== text) {
    const window = await history.beginWindow({ kind: 'person', name: 'You' }, '修改合成文字');
    try {
      part.nodeValue = text;
      await atomicProjectSource(store, editId, source, document.toString());
    } finally {
      await window.close();
    }
  }
  return { source };
}
