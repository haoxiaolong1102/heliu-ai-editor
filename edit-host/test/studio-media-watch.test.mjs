import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { openStudio, patchStudioAssetWatcher } from '../hyperframes.mjs';
import { initializeProject } from '../starter.mjs';

test('the media watcher leaves unrecognized Studio source unchanged', () => {
  const unmatched = 'version = fileContentVersion(readFileSync2(absPath));';
  assert.equal(patchStudioAssetWatcher(unmatched), unmatched);
});

test('the pinned Studio reports media availability and deletion without buffering the source', { timeout: 15_000 }, async t => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-studio-watch-'));
  const project = path.join(temporary, 'project');
  await fs.mkdir(project);
  await initializeProject(project);
  await fs.mkdir(path.join(project, 'assets/library'));
  const studio = openStudio(project, 'studio_watch', path.join(temporary, 'history'));
  const source = await fs.readFile(new URL('../media/playable-templates/moon-phase.mp4', import.meta.url));
  const sha256 = createHash('sha256').update(source).digest('hex');
  const relative = 'assets/library/' + sha256 + '.mp4';
  const media = path.join(project, relative);
  const originalRead = fsSync.readFileSync;
  let mediaReads = 0;
  fsSync.readFileSync = (file, ...args) => {
    if (file === media) mediaReads++;
    return originalRead(file, ...args);
  };
  syncBuiltinESMExports();
  const controller = new AbortController();
  t.after(async () => {
    controller.abort();
    fsSync.readFileSync = originalRead;
    syncBuiltinESMExports();
    studio.watcher.close();
    await studio.shutdown();
    await fs.rm(temporary, { recursive: true, force: true });
  });
  const timer = setTimeout(() => controller.abort(), 10_000);
  t.after(() => clearTimeout(timer));
  const events = await studio.app.request('/api/events', { signal: controller.signal });
  assert.equal(events.status, 200);
  const reader = events.body.getReader();
  t.after(() => reader.cancel().catch(() => {}));
  const decoder = new TextDecoder();
  let buffer = '';
  const nextEvent = async predicate => {
    for (;;) {
      const split = buffer.indexOf('\n\n');
      if (split !== -1) {
        const block = buffer.slice(0, split);
        buffer = buffer.slice(split + 2);
        const line = block.split('\n').find(part => part.startsWith('data:'));
        if (line) {
          const event = JSON.parse(line.slice(5));
          if (predicate(event)) return event;
        }
      } else {
        const { done, value } = await reader.read();
        if (done) throw new Error('Studio ended its event stream before the file change arrived.');
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      }
    }
  };

  await fs.writeFile(media, source);
  const added = await nextEvent(event => event.path === relative && event.version !== null);
  assert.match(added.version, /^"media:/);
  assert.equal(mediaReads, 0, 'the file-change event must not read the media bytes');
  const served = await studio.app.request('/api/projects/studio_watch/preview/' + relative, { headers: { Range: 'bytes=0-15' } });
  assert.equal(served.status, 206);
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), source.subarray(0, 16));
  await fs.unlink(media);
  await nextEvent(event => event.path === relative && event.version === null);

  await fs.appendFile(path.join(project, 'index.html'), '\n<!-- edited -->');
  const changed = await nextEvent(event => event.path === 'index.html');
  assert.match(changed.version, /^"sha256:[a-f0-9]{64}"$/);
});
