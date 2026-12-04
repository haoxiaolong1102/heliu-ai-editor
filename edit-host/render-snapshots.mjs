import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseHTML } from 'linkedom';
import { atomicJson, failure, sourcePath, hashFileStream } from './project-store.mjs';
import { readVideoAudioPresence } from './library-media.mjs';

const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

async function markSilentRenderVideos(projectDir, files) {
  const sources = new Map();
  const pending = [];
  for (const relative of Object.keys(files)) {
    if (!/\.html$/i.test(relative)) continue;
    const htmlFile = sourcePath(projectDir, relative);
    const html = await fs.readFile(htmlFile, 'utf8');
    if (!/<video\s/i.test(html)) continue;
    const { document } = parseHTML(html);
    const videos = [];
    for (const node of document.querySelectorAll('video[src]')) {
      if (node.hasAttribute('data-has-audio') || node.hasAttribute('muted')) continue;
      const src = node.getAttribute('src');
      if (!src || /^(?:\/|[a-z]+:)/i.test(src)) continue;
      const mediaPath = path.relative(projectDir, path.resolve(path.dirname(htmlFile), src)).split(path.sep).join('/');
      if (!Object.hasOwn(files, mediaPath)) continue;
      if (!sources.has(mediaPath)) sources.set(mediaPath, sourcePath(projectDir, mediaPath));
      videos.push([node, mediaPath]);
    }
    if (videos.length) pending.push({ document, htmlFile, relative, videos });
  }
  const entries = [...sources];
  const silent = new Set();
  for (let i = 0; i < entries.length; i += 4) {
    await Promise.all(entries.slice(i, i + 4).map(async ([rel, file]) => {
      if (await readVideoAudioPresence(file) === false) silent.add(rel);
    }));
  }
  const adjusted = {};
  for (const { document, htmlFile, relative, videos } of pending) {
    const silentVideos = videos.filter(([, media]) => silent.has(media));
    if (!silentVideos.length) continue;
    for (const [node] of silentVideos) node.setAttribute('data-has-audio', 'false');
    const html = document.toString();
    await fs.writeFile(htmlFile, html);
    adjusted[relative] = hash(html);
  }
  return adjusted;
}

// Called inside the source transaction. Copy blobs, never hard-link them: the
// renderer may create caches, and must not be able to change the source checkpoint.
export async function prepareRenderSnapshot(store, editId, { state, before }, options) {
  const exportId = `export_${crypto.randomUUID().replaceAll('-', '')}`;
  const directory = path.join(store.editDir(editId), 'exports', exportId);
  const projectDir = path.join(directory, 'project');
  const files = Object.fromEntries(Object.entries(before).sort(([a], [b]) => a.localeCompare(b)));
  if (!files['index.html']) throw failure('master_missing', 'Export requires a master composition');
  const input = { schemaVersion: 1, exportId, editId, projectId: state.projectId,
    revision: state.revision, files, runtime: { hyperframes: '0.8.130', node: process.versions.node }, options };
  for (const [file, digest] of Object.entries(files)) {
    const blobPath = path.join(store.root, 'blobs', digest);
    if ((await hashFileStream(blobPath)) !== digest) throw failure('checkpoint_changed', 'Export checkpoint bytes do not match their hash', 409);
    const target = sourcePath(projectDir, file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(blobPath, target, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
  }
  // Old edits dropped stream metadata. Only adjust the private render copy,
  // keeping the original checkpoint digests and recording the render identity.
  const renderFiles = await markSilentRenderVideos(projectDir, files);
  if (Object.keys(renderFiles).length) input.renderFiles = renderFiles;
  const manifest = { ...input, inputHash: hash(JSON.stringify(input)), createdAt: new Date().toISOString() };
  await atomicJson(path.join(directory, 'input.json'), manifest);
  return { directory, projectDir, manifest };
}
