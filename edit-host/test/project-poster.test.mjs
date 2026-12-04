import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createProjectPosters } from '../project-poster.mjs';

test('project posters are scoped, shared across concurrent reads, and revalidated after source changes', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-project-poster-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const root = path.join(directory, 'project');
  await fs.mkdir(path.join(root, 'assets'), { recursive: true });
  const video = path.join(root, 'assets', 'one.mp4');
  await fs.writeFile(video, 'source');
  await fs.writeFile(path.join(directory, 'outside.mp4'), 'outside');
  await fs.symlink(path.join(directory, 'outside.mp4'), path.join(root, 'assets', 'linked.mp4'));
  let captures = 0;
  const poster = createProjectPosters({ workDir: () => root }, { capture: async file => {
    captures++;
    assert.equal(await fs.realpath(file), await fs.realpath(video));
    return Buffer.from([255, 216, 255, 217]);
  } });
  const [a, b] = await Promise.all([poster('owned', 'assets/one.mp4'), poster('owned', 'assets/one.mp4')]);
  assert.equal(captures, 1);
  assert.deepEqual(a, b);
  assert.deepEqual(await poster('owned', 'assets/one.mp4', a.etag), { unchanged: true, etag: a.etag });
  await fs.appendFile(video, 'changed');
  assert.notEqual((await poster('owned', 'assets/one.mp4', a.etag)).etag, a.etag);
  assert.equal(captures, 2);
  await assert.rejects(poster('owned', '../outside.mp4'), { reason: 'unsafe_path' });
  await assert.rejects(poster('owned', 'assets/linked.mp4'), { reason: 'poster_source_missing' });
});
