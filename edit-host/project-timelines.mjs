import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseHTML } from 'linkedom';
import { atomicJson, atomicProjectSource, copyIsolatedFile, failure, safeId } from './project-store.mjs';
import { initializeProject } from './starter.mjs';

const titles = value => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 100) {
    throw failure('invalid_timeline_title', '请输入 1–100 字的时间线名称');
  }
  return value.trim();
};

export function createProjectTimelines(store) {
  const registryFile = projectId => path.join(store.editDir(store.primaryEditId(projectId)), 'timelines.json');
  const lock = (projectId, task) => store.locked(`timelines_${store.primaryEditId(projectId)}`, task);
  const visible = registry => registry.timelines.filter(timeline => !timeline.archived);
  const result = registry => ({ timelines: visible(registry), activeTimelineId: registry.activeTimelineId });

  async function read(projectId) {
    try { return JSON.parse(await fs.readFile(registryFile(projectId), 'utf8')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return { version: 1, activeTimelineId: 'main',
        timelines: [{ id: 'main', title: '主时间线', editId: store.primaryEditId(projectId) }] };
    }
  }

  async function prepare(projectId, timelineId) {
    const edit = await store.ensure(projectId, timelineId);
    await store.locked(edit.editId, () => initializeProject(store.workDir(edit.editId)));
    return edit;
  }

  // A fresh timeline inherits the media bin, not the active track layout.
  // Copy-on-write clones on APFS keep large imports cheap and isolated.
  async function copyMedia(sourceId, targetId) {
    const source = store.workDir(sourceId), target = store.workDir(targetId);
    const files = await store.locked(sourceId, async () => {
      let html;
      try { html = await fs.readFile(path.join(source, 'index.html'), 'utf8'); }
      catch (error) { if (error.code === 'ENOENT') return []; throw error; }
      const { document } = parseHTML(html);
      const assets = [];
      for (const meta of document.querySelectorAll('meta[name="beeftv-asset-name"]')) {
        const file = meta.getAttribute('content');
        if (!/^assets\/library\/[\w.-]+\.(?:mp4|mov|webm|mp3|wav|ogg|m4a|aac|flac|png|jpe?g|gif|webp)$/i.test(file || '')) continue;
        const from = path.join(source, file), to = path.join(target, file);
        try {
          const stat = await fs.lstat(from);
          if (!stat.isFile()) continue;
          await fs.mkdir(path.dirname(to), { recursive: true });
          await copyIsolatedFile(from, to);
          assets.push(meta.outerHTML);
        } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
      return assets;
    });
    if (!files.length) return;
    await store.locked(targetId, async () => {
      const { document } = parseHTML(await fs.readFile(path.join(target, 'index.html'), 'utf8'));
      for (const meta of document.querySelectorAll('meta[name="beeftv-asset-name"]')) meta.remove();
      for (const html of files) document.head.insertAdjacentHTML('beforeend', html);
      await atomicProjectSource(store, targetId, 'index.html', document.toString());
    });
  }

  async function manage(projectId, { action, timelineId, title, operationId }) {
    return lock(projectId, async () => {
      const registry = await read(projectId);
      if (action === 'list') return result(registry);
      if (action === 'create') {
        const id = `tl_${crypto.createHash('sha256').update(safeId(operationId)).digest('hex').slice(0, 32)}`;
        const existing = registry.timelines.find(timeline => timeline.id === id);
        if (existing?.archived) throw failure('timeline_archived', '这条时间线已移除，请重新新建', 409);
        if (existing) return { ...result(registry), createdTimelineId: id };
        const label = title === undefined || title === '' ? `时间线 ${registry.timelines.length + 1}` : titles(title);
        const previous = visible(registry).find(timeline => timeline.id === registry.activeTimelineId);
        const edit = await prepare(projectId, id);
        if (previous) await copyMedia(previous.editId, edit.editId);
        registry.timelines.push({ id, title: label, editId: edit.editId });
        registry.activeTimelineId = id;
        await atomicJson(registryFile(projectId), registry);
        return { ...result(registry), createdTimelineId: id };
      } else {
        const timeline = visible(registry).find(item => item.id === timelineId);
        if (!timeline) throw failure('timeline_not_found', '找不到这条时间线', 404);
        if (action === 'rename') timeline.title = titles(title);
        else if (action === 'archive') {
          if (visible(registry).length < 2) throw failure('timeline_required', '工程至少需要保留一条时间线', 409);
          timeline.archived = true;
          if (registry.activeTimelineId === timeline.id) registry.activeTimelineId = visible(registry)[0].id;
        } else throw failure('invalid_timeline_action', '未知的时间线操作');
      }
      await atomicJson(registryFile(projectId), registry);
      return result(registry);
    });
  }

  async function open(projectId, { timelineId, editId, activate }, launch) {
    return lock(projectId, async () => {
      const registry = await read(projectId);
      const timeline = visible(registry).find(item => editId ? item.editId === editId : item.id === (timelineId || registry.activeTimelineId));
      if (!timeline) throw failure('timeline_not_found', '找不到这条时间线', 404);
      const edit = await prepare(projectId, timeline.id);
      const response = await launch(edit.editId);
      if (activate && registry.activeTimelineId !== timeline.id) {
        registry.activeTimelineId = timeline.id;
        await atomicJson(registryFile(projectId), registry);
      }
      return { ...response, timelineId: timeline.id, revision: (await store.state(edit.editId)).revision };
    });
  }

  async function requireVisible(state) {
    const registry = await read(state.projectId);
    if (!visible(registry).some(timeline => timeline.editId === state.editId)) {
      throw failure('timeline_not_found', '这条时间线已移除或尚未创建', 404);
    }
  }

  return { manage, open, requireVisible };
}
