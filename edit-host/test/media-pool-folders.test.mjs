import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMediaPoolFolders } from '../media-pool-folders.mjs';
import { createProjectStore } from '../project-store.mjs';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-pool-folders-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = createProjectStore(root);
  const main = await store.ensure('project_with_folders');
  const sibling = await store.ensure('project_with_folders', 'vertical');
  const other = await store.ensure('project_without_folders');
  async function add(edit, file, bytes) {
    const target = path.join(store.workDir(edit.editId), file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, bytes);
    return target;
  }
  return { root, store, main, sibling, other, add, folders: createMediaPoolFolders(store) };
}

test('folders survive reopening and keep media assignments across timelines of exactly one project', async t => {
  const { root, store, main, sibling, other, add, folders } = await fixture(t);
  const file = 'assets/library/original.mp4';
  const siblingFile = 'assets/library/alternate.wav';
  const originals = await Promise.all([
    add(main, file, 'main source'), add(sibling, file, 'main source'), add(sibling, siblingFile, 'sibling only'),
  ]);
  const originalTimeline = await add(main, 'index.html', '<video src="assets/library/original.mp4"></video>');
  assert.deepEqual(await folders.read(main.editId), { version: 0, folders: [], assignments: {} });
  const created = await folders.update(main.editId, { action: 'create', name: ' 外景 ', expectedVersion: 0 });
  const folderId = created.folderId;
  await folders.update(main.editId, { action: 'move', file, folderId, expectedVersion: 1 });
  await folders.update(sibling.editId, { action: 'move', file: siblingFile, folderId, expectedVersion: 2 });
  await folders.update(main.editId, { action: 'rename', folderId, name: '外景原片', expectedVersion: 3 });

  const reopened = createMediaPoolFolders(createProjectStore(root));
  const state = await reopened.read(sibling.editId);
  assert.deepEqual(state, { version: 4, folders: [{ id: folderId, name: '外景原片' }],
    assignments: { [file]: folderId, [siblingFile]: folderId } });
  assert.deepEqual(await reopened.read(main.editId), state);
  assert.deepEqual(await reopened.read(other.editId), { version: 0, folders: [], assignments: {} });
  await reopened.update(main.editId, { action: 'move', file, folderId: null, expectedVersion: 4 });
  assert.deepEqual((await reopened.read(main.editId)).assignments, { [siblingFile]: folderId });
  await reopened.update(main.editId, { action: 'delete', folderId, expectedVersion: 5 });
  assert.deepEqual(await reopened.read(sibling.editId), { version: 6, folders: [], assignments: {} });
  assert.deepEqual(await Promise.all(originals.map(name => fs.readFile(name, 'utf8'))), ['main source', 'main source', 'sibling only']);
  assert.equal(await fs.readFile(originalTimeline, 'utf8'), '<video src="assets/library/original.mp4"></video>');
  assert.equal((await store.state(main.editId)).revision, 0);
  assert.equal((await store.state(sibling.editId)).revision, 0);
});

test('invalid folder writes leave persistent state unchanged and concurrent stale writes are rejected', async t => {
  const { store, main, sibling, other, add, folders } = await fixture(t);
  const first = await folders.update(main.editId, { action: 'create', name: 'Media', expectedVersion: 0 });
  const folderId = first.folderId;
  const exclusive = await Promise.allSettled([main, sibling].map((target, index) => folders.update(target.editId, {
    action: 'create', name: `Folder ${index}`, expectedVersion: 1,
  })));
  assert.equal(exclusive.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(exclusive.find(item => item.status === 'rejected').reason.reason, 'media_folder_conflict');
  const check = (input, reason) => assert.rejects(folders.update(main.editId, { ...input, expectedVersion: 2 }), { reason });
  await check({ action: 'create', folderId, name: 'ｍｅｄｉａ' }, 'media_folder_name_taken');
  await check({ action: 'rename', folderId, name: '/素材' }, 'media_folder_name_invalid');
  await check({ action: 'move', file: '../outside.mp4', folderId }, 'unsafe_path');
  const otherPath = await add(other, 'assets/library/cross-project.mp4', 'not current media');
  await check({ action: 'move', file: 'assets/library/cross-project.mp4', folderId }, 'media_folder_asset_missing');
  await check({ action: 'delete', folderId: 'fld_does_not_exist' }, 'media_folder_missing');
  assert.equal((await folders.read(main.editId)).version, 2);
  assert.deepEqual((await folders.read(main.editId)).assignments, {});
  assert.equal(await fs.readFile(otherPath, 'utf8'), 'not current media');
  assert.equal((await store.state(main.editId)).revision, 0);
});
