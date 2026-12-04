import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire, registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { parseHTML } from 'linkedom';

const require = createRequire(import.meta.url);

export function patchStudioAssetWatcher(source) {
  const original = 'version = fileContentVersion(readFileSync2(absPath));';
  const offset = source.indexOf(original);
  if (offset === -1 || source.indexOf(original, offset + original.length) !== -1
    || !source.includes('import { lstatSync, readdirSync, watch } from "fs";')) return source;
  return source.replace(original, String.raw`if (/^assets[\\/]library[\\/][a-f0-9]{64}\.(?:png|jpg|webp|gif|mp4|webm|wav|mp3|ogg|m4a)$/.test(path)) {
            const asset = lstatSync(absPath);
            if (asset.isFile()) version = JSON.stringify(["media", asset.dev, asset.ino, asset.size, asset.mtimeMs, asset.ctimeMs].join(":"));
          } else {
            version = fileContentVersion(readFileSync2(absPath));
          }`);
}

export function patchStudioHistoryStorage(source) {
  const original = 'await copyFile(absPath, temp, constants2.COPYFILE_FICLONE);\n      const hash = await hashFile(temp);';
  const i = source.indexOf(original);
  if (!source.includes('async function openBlobStore(dir)') || i < 0 || source.indexOf(original, i + original.length) >= 0) return source;
  const helpers = JSON.stringify(new URL('./project-store.mjs', import.meta.url).href);
  return `import { copyHistoryBlob as copyMengyangHistoryBlob } from ${helpers};\n`
    + source.replace(original, 'const hash = await copyMengyangHistoryBlob(absPath, temp);');
}

function nativeEnsureHfIds(html) {
  if (typeof html !== 'string' || !html.trim()) return html;
  try {
    const { document } = parseHTML(html);
    let changed = false;
    for (const node of document.querySelectorAll('[data-start], .clip')) {
      if (!node.getAttribute('data-hf-id')) {
        node.setAttribute('data-hf-id', `hf_${crypto.randomBytes(6).toString('hex')}`);
        changed = true;
      }
    }
    return changed ? document.toString() : html;
  } catch {
    return html;
  }
}

async function walkRelFiles(rootDir, relPrefix = '') {
  const out = [];
  const entries = await fs.readdir(path.join(rootDir, relPrefix), { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const rel = relPrefix ? `${relPrefix}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (['node_modules', 'renders', 'outputs'].includes(e.name)) continue;
      out.push(...await walkRelFiles(rootDir, rel));
    } else if (e.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createNativeStudioShim(projectDir, editId) {
  const entries = [];
  const historyObj = {
    async beginWindow(who, label) {
      const id = `hist_${crypto.randomBytes(6).toString('hex')}`;
      entries.push({
        id,
        label: String(label || '编辑时间线').slice(0, 160),
        who: who || { kind: 'agent', name: 'Heliu' },
        timestamp: Date.now(),
      });
      if (entries.length > 80) entries.shift();
      return { async close() {} };
    },
    async flush() {},
    list() { return entries; },
  };

  const app = {
    async request(urlOrPath, init = {}) {
      const url = new URL(String(urlOrPath), 'http://127.0.0.1');
      const prefix = `/api/projects/${editId}`;
      const sub = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : url.pathname;
      const method = String(init?.method || 'GET').toUpperCase();

      if (method === 'GET' && (sub === '' || sub === '/')) {
        const files = await walkRelFiles(projectDir);
        return jsonResp({ id: editId, files });
      }
      if (method === 'GET' && sub === '/selection') {
        return jsonResp({ clipIds: [], time: 0 });
      }
      if (method === 'GET' && sub === '/history') {
        return jsonResp({ entries });
      }
      if (method === 'GET' && sub.startsWith('/files/')) {
        const rel = sub.slice('/files/'.length).split('/').map(decodeURIComponent).join('/');
        const target = path.resolve(projectDir, rel);
        const root = path.resolve(projectDir);
        if (target !== root && !target.startsWith(root + path.sep)) {
          return jsonResp({ error: 'forbidden' }, 403);
        }
        const content = await fs.readFile(target, 'utf8').catch(() => null);
        if (content === null) return jsonResp({ error: 'not_found' }, 404);
        return jsonResp({ file: rel, content });
      }
      if (method === 'POST' && sub.startsWith('/file-mutations/')) {
        const rest = sub.slice('/file-mutations/'.length);
        const slash = rest.indexOf('/');
        const op = slash >= 0 ? rest.slice(0, slash) : rest;
        const rel = slash >= 0 ? rest.slice(slash + 1).split('/').map(decodeURIComponent).join('/') : 'index.html';
        const target = path.resolve(projectDir, rel);
        const root = path.resolve(projectDir);
        if (target !== root && !target.startsWith(root + path.sep)) {
          return jsonResp({ error: 'forbidden' }, 403);
        }
        const payload = init?.body ? JSON.parse(String(init.body)) : {};
        const html = await fs.readFile(target, 'utf8').catch(() => '');
        const { document } = parseHTML(html);
        const sel = payload?.target?.id ? `#${payload.target.id}` : (payload?.target?.hfId ? `[data-hf-id="${payload.target.hfId}"]` : '');
        const node = sel ? document.querySelector(sel) : null;
        if (!node) return jsonResp({ error: 'target_not_found' }, 404);
        if (op === 'remove-element') {
          node.remove();
        } else if (op === 'patch-element' && Array.isArray(payload.operations)) {
          for (const change of payload.operations) {
            if (change.type === 'text-content') node.textContent = String(change.value ?? '');
            else if (change.type === 'attribute') node.setAttribute(String(change.property), String(change.value ?? ''));
            else if (change.type === 'inline-style') {
              const style = node.getAttribute('style') || '';
              const re = new RegExp(`(?:^|;)\\s*${String(change.property).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:[^;]*`, 'gi');
              const cleaned = style.replace(re, '').replace(/^;|;$/g, '').trim();
              node.setAttribute('style', cleaned ? `${cleaned}; ${change.property}: ${change.value}` : `${change.property}: ${change.value}`);
            }
          }
        }
        await fs.writeFile(target, nativeEnsureHfIds(document.toString()), 'utf8');
        return jsonResp({ ok: true, file: rel });
      }
      return jsonResp({ ok: true });
    },
  };

  return {
    app,
    watcher: { close() {} },
    adapter: {
      async history() { return historyObj; },
      startRender() { throw new Error('请使用原生硬件导出按钮导出成片'); },
    },
    async shutdown() {},
  };
}

let createStudioServer = null;
let _ensureHfIds = nativeEnsureHfIds;
let _bundleToSingleHtml = async (html) => html;
let _hyperframesCLI = '';
let _hyperframesSkills = '';

let root = null;
try {
  root = path.dirname(require.resolve('hyperframes/package.json'));
} catch {
  root = null;
}

if (root) {
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  if (manifest.version !== '0.8.130') throw new Error('Unsupported HyperFrames version: integration requires 0.8.130');
  const dist = path.join(root, 'dist');
  const serverFile = (await fs.readdir(dist)).filter(name => /^studioServer-[\w-]+\.js$/.test(name));
  if (serverFile.length !== 1) throw new Error('HyperFrames Studio server bundle is missing or ambiguous');
  const studioURL = pathToFileURL(path.join(dist, serverFile[0])).href;
  const historyURL = pathToFileURL(path.join(dist, 'chunk-S7NPLFWV.js')).href;
  const studioHook = registerHooks({ load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (loaded.format !== 'module' || !loaded.source) return loaded;
    if (url === studioURL) return { ...loaded, source: patchStudioAssetWatcher(Buffer.from(loaded.source).toString('utf8')) };
    if (url === historyURL) return { ...loaded, source: patchStudioHistoryStorage(Buffer.from(loaded.source).toString('utf8')) };
    return loaded;
  } });
  try { ({ createStudioServer } = await import(studioURL)); }
  finally { studioHook.deregister(); }
  const parserFiles = [];
  for (const name of (await fs.readdir(dist)).filter(name => /^chunk-[\w-]+\.js$/.test(name))) {
    if (/^function ensureHfIds\(/m.test(await fs.readFile(path.join(dist, name), 'utf8'))) parserFiles.push(name);
  }
  if (parserFiles.length === 1) {
    const mod = await import(pathToFileURL(path.join(dist, parserFiles[0])).href);
    if (typeof mod.ensureHfIds === 'function') _ensureHfIds = mod.ensureHfIds;
    if (typeof mod.bundleToSingleHtml === 'function') _bundleToSingleHtml = mod.bundleToSingleHtml;
  }
  _hyperframesCLI = path.join(root, 'bin', 'hyperframes.mjs');
  _hyperframesSkills = path.join(dist, 'skills');
}

export const ensureHfIds = _ensureHfIds;
export const bundleToSingleHtml = _bundleToSingleHtml;
export const hyperframesCLI = _hyperframesCLI;
export const hyperframesSkills = _hyperframesSkills;

export function openStudio(projectDir, editId, historyRoot) {
  if (!createStudioServer) {
    return createNativeStudioShim(projectDir, editId);
  }
  const studio = createStudioServer({ projectDir, projectName: editId, historyRoot, autoProxy: false });
  if (!studio.app || !studio.adapter?.history || !studio.shutdown) throw new Error('Studio host contract changed');
  return studio;
}
