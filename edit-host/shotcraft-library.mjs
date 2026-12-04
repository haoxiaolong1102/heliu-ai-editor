import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import { failure } from './project-store.mjs';
import { assembleProductTimeline } from './studio-product-source.mjs';
import { SHOTCRAFT_PRESETS } from './shotcraft-transition.mjs';

const gallery = await fs.readFile(new URL('../agent-host/skills/video-shotcraft/gallery/api/transitions.json', import.meta.url), 'utf8')
  .then(JSON.parse).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
const knownStyles = gallery?.cards.flatMap(card => card.styles.map(style => ({ key: style.key, card: card.name, description: style.description }))) || [];

export function shotcraftCatalog() {
  if (!knownStyles.length) return { items: [] };
  return { items: knownStyles.flatMap(style => {
    const config = SHOTCRAFT_PRESETS[`shotcraft-${style.key}`];
    return config ? [{
      ...style, ...config, label: config.label.replace(/^Shotcraft · /, ''), previewUrl: `/api/beeftv/shotcraft-preview/${style.key}`,
    }] : [];
  }) };
}

export async function readShotcraftPreview(key) {
  if (!knownStyles.some(style => style.key === key) || !Object.hasOwn(SHOTCRAFT_PRESETS, `shotcraft-${key}`)) {
    throw failure('shotcraft_preview_not_found', '找不到这款 Shotcraft 样片', 404);
  }
  const file = fileURLToPath(new URL(`./media/shotcraft-previews/${key}.mp4`, import.meta.url));
  if (!(await fs.stat(file).catch(() => null))?.isFile()) {
    throw failure('shotcraft_preview_not_found', '本机样片文件缺失', 404);
  }
  return { file, mime: 'video/mp4' };
}

export async function applyShotcraftFromStudio(store, owned, editId, input) {
  if (typeof input.preset !== 'string' || !Object.hasOwn(SHOTCRAFT_PRESETS, input.preset)) {
    throw failure('shotcraft_preset_not_found', '请选择内置 Shotcraft 转场', 400);
  }
  const { document } = parseHTML(await fs.readFile(path.join(store.workDir(editId), 'index.html'), 'utf8'));
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  if (!root) throw failure('composition_missing', '工程中没有找到主画面', 409);
  const replaceId = input.replacePresetClipId;
  const existing = typeof replaceId === 'string' ? document.getElementById(replaceId) : null;
  if (replaceId !== undefined && (!existing || !root.contains(existing) || !existing.hasAttribute('data-mengyang-shotcraft-motion'))) {
    throw failure('shotcraft_transition_missing', '这条转场已变化，请重新选择', 409);
  }
  const clips = [...root.querySelectorAll('video.clip')].filter(node => Number(node.getAttribute('data-track-index') || 0) === 0)
    .map(node => ({ id: node.id, start: Number(node.getAttribute('data-start')), duration: Number(node.getAttribute('data-duration')) }))
    .filter(item => item.id && Number.isFinite(item.start) && Number.isFinite(item.duration)).sort((a, b) => a.start - b.start);
  const cutPoints = clips.filter(clip => clips.filter(prev => prev !== clip && Math.abs(prev.start + prev.duration - clip.start) < .003).length === 1);
  const targetId = existing?.getAttribute('data-mengyang-shotcraft-incoming') || input.targetClipId;
  const cursor = Number(input.playhead);
  const cut = typeof targetId === 'string' && targetId
    ? cutPoints.find(clip => clip.id === targetId)
    : Number.isFinite(cursor) && cutPoints.filter(clip => Math.abs(clip.start - cursor) <= .5)
      .sort((a, b) => Math.abs(a.start - cursor) - Math.abs(b.start - cursor))[0];
  if (!cut) throw failure('shotcraft_cut_required', '选中切点后面的视频片段，或把播放头移到两个相邻镜头的交界', 400);
  const config = SHOTCRAFT_PRESETS[input.preset];
  const item = {
    preset: input.preset,
    start: cut.start,
    targetClipId: cut.id,
    duration: input.duration ?? Math.min(config.duration, cut.duration),
    ...(input.anchorX !== undefined ? { anchorX: input.anchorX } : {}),
    ...(input.anchorY !== undefined ? { anchorY: input.anchorY } : {}),
    ...(input.text !== undefined ? { text: input.text } : {}),
    ...(input.accent !== undefined ? { accent: input.accent } : {}),
  };
  const result = await assembleProductTimeline(store, owned, editId, {
    label: `${existing ? '编辑' : '添加'} Shotcraft · ${config.label}`,
    presets: [item],
    ...(existing ? { replacePresetClipId: existing.id } : {}),
  }, { who: { kind: 'person', name: 'You' } });
  return { ...result, cutTime: cut.start };
}
