import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicJson, failure, sourcePath } from './project-store.mjs';

const folderIdPattern = /^fld_[a-f0-9]{32}$/;
const mediaExtension = /\.(?:mp4|mov|m4v|webm|mkv|avi|png|jpe?g|webp|gif|avif|svg|mp3|wav|m4a|ogg|aac|flac)$/i;
const maxFolders = 256;
const maxBytes = 2 * 1024 * 1024;
const nameKey = name => name.normalize('NFKC').toLowerCase();

function mediaPath(file) {
  return typeof file === 'string' && file.length <= 1024 && mediaExtension.test(file);
}

function folderName(input) {
  const name = typeof input === 'string' ? input.trim().normalize('NFC') : '';
  if (!name || Array.from(name).length > 60 || /[\/\\\u0000-\u001f\u007f]/u.test(name)) {
    throw failure('media_folder_name_invalid', '文件夹名称须为 1 至 60 个字符，且不能包含斜杠。');
  }
  return name;
}

async function readState(file) {
  let source;
  try { source = await fs.readFile(file, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') return { version: 0, folders: [], assignments: {} };
    throw error;
  }
  try {
    if (Buffer.byteLength(source) > maxBytes) throw new Error();
    const value = JSON.parse(source);
    if (!Number.isSafeInteger(value.version) || value.version < 0 || !Array.isArray(value.folders)
      || value.folders.length > maxFolders || !value.assignments || typeof value.assignments !== 'object'
      || Array.isArray(value.assignments)) throw new Error();
    const ids = new Set(), names = new Set();
    for (const item of value.folders) {
      if (typeof item?.id !== 'string' || !folderIdPattern.test(item.id) || ids.has(item.id)
        || folderName(item.name) !== item.name || names.has(nameKey(item.name))) {
        throw new Error();
      }
      ids.add(item.id);
      names.add(nameKey(item.name));
    }
    for (const [media, folder] of Object.entries(value.assignments)) {
      if (!mediaPath(media) || !ids.has(folder)) throw new Error();
    }
    return value;
  } catch {
    throw failure('media_folder_index_invalid', '工程的媒体池文件夹记录无法读取。', 500);
  }
}

async function verifyMediaInEdit(store, editId, file) {
  if (!mediaPath(file)) throw failure('media_folder_asset_invalid', '请选择当前工程媒体池里的素材。');
  const root = await fs.realpath(store.workDir(editId));
  const target = sourcePath(root, file);
  const resolved = await fs.realpath(target).catch(() => null);
  if (resolved !== target || !(await fs.stat(target).catch(() => null))?.isFile()) {
    throw failure('media_folder_asset_missing', '这份素材已不在当前媒体池。', 404);
  }
}

export function createMediaPoolFolders(store) {
  async function locate(editId) {
    const { projectId } = await store.state(editId);
    const projectEditId = store.primaryEditId(projectId);
    return { projectEditId, file: path.join(store.editDir(projectEditId), 'media-pool-folders.json') };
  }

  async function read(editId) {
    return readState((await locate(editId)).file);
  }

  async function update(editId, input) {
    if (!input || !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0
      || !['create', 'rename', 'move', 'delete'].includes(input.action)) {
      throw failure('media_folder_action_invalid', '请选择有效的文件夹操作。');
    }
    const { projectEditId, file } = await locate(editId);
    return store.locked(projectEditId, async () => {
      const state = await readState(file);
      if (input.expectedVersion !== state.version) {
        throw failure('media_folder_conflict', '文件夹已在其他窗口更新，请核对后重试。', 409);
      }
      const { folders, assignments } = state;
      const folder = input.action === 'create' ? null : folders.find(item => item.id === input.folderId);
      if (input.action !== 'create' && !(input.action === 'move' && input.folderId === null) && !folder) {
        throw failure('media_folder_missing', '这个文件夹已不存在。', 404);
      }
      let folderId = folder?.id ?? null;
      if (input.action === 'create' || input.action === 'rename') {
        const name = folderName(input.name);
        if (folders.some(item => item !== folder && nameKey(item.name) === nameKey(name))) {
          throw failure('media_folder_name_taken', '媒体池已经有同名文件夹。', 409);
        }
        if (input.action === 'rename') {
          if (folder.name === name) return { ...state, folderId };
          folder.name = name;
        } else {
          if (folders.length >= maxFolders) throw failure('media_folder_limit', '当前媒体池的文件夹数量已达上限。');
          folderId = `fld_${crypto.randomUUID().replaceAll('-', '')}`;
          folders.push({ id: folderId, name });
        }
      } else if (input.action === 'move') {
        const media = input.file;
        await verifyMediaInEdit(store, editId, media);
        if ((assignments[media] ?? null) === folderId) return { ...state, folderId };
        if (folderId === null) delete assignments[media];
        else assignments[media] = folderId;
      } else {
        folders.splice(folders.indexOf(folder), 1);
        for (const [media, chosen] of Object.entries(assignments)) {
          if (chosen === folderId) delete assignments[media];
        }
      }
      state.version++;
      if (Buffer.byteLength(JSON.stringify(state)) > maxBytes) throw failure('media_folder_limit', '媒体池文件夹记录已达容量上限。');
      await atomicJson(file, state);
      return { ...state, folderId };
    });
  }

  return { read, update };
}
