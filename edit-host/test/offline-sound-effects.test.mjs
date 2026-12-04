import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';
import { createProjectStore } from '../project-store.mjs';
import { initializeProject } from '../starter.mjs';
import { createStudioGateway } from '../studio-gateway.mjs';

test('the native audio library previews and adds authentic offline CC0 sounds', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-sfx-test-'));
  const store = createProjectStore(root);
  const gateway = createStudioGateway(store);
  t.after(async () => {
    await gateway.close();
    await fs.rm(root, { recursive: true, force: true });
  });
  const { editId } = await store.ensure('offline_sfx');
  const work = store.workDir(editId);
  await initializeProject(work);
  const owned = await gateway.open(editId);
  const origin = 'wails://wails';
  const launch = await fetch(`${owned.origin}/__session`, {
    method: 'POST', headers: { Origin: origin },
    body: new URLSearchParams({ ticket: owned.ticket(origin).ticket }), redirect: 'manual',
  });
  assert.equal(launch.status, 303);
  const base = owned.origin + launch.headers.get('location').split('/#')[0];
  const list = await (await fetch(`${base}/api/beeftv/stock-media?kind=sfx`)).json();
  assert.equal(list.results.length, 109);
  assert.equal(new Set(list.results.map(item => item.sha256)).size, list.results.length);
  assert.ok(list.results.every(item => item.license === 'CC0 1.0' && item.sourceUrl.startsWith('https://')));
  const search = await (await fetch(`${base}/api/beeftv/stock-media?kind=sfx&q=${encodeURIComponent('点击')}`)).json();
  assert.ok(search.results.length > 0 && search.results.every(item => item.category === '点击'));

  const sound = search.results.find(item => item.durationSeconds < .5);
  assert.ok(sound);
  const preview = await fetch(`${base}/api/beeftv/stock-preview/${sound.id}`, { headers: { Range: 'bytes=0-3' } });
  assert.equal(preview.status, 206);
  assert.equal(preview.headers.get('content-type'), 'audio/ogg');
  assert.equal(await preview.text(), 'OggS');

  const add = await fetch(`${base}/api/beeftv/import-stock-media`, { method: 'POST',
    headers: { Origin: owned.origin, 'Content-Type': 'application/json', 'X-Beeftv-Edit-Revision': '0', 'X-Beeftv-Operation': 'test-sound' },
    body: JSON.stringify({ id: sound.id, start: 1.25, title: 'untrusted client title', durationSeconds: 20 }),
  });
  assert.equal(add.status, 200, await add.clone().text());
  const receipt = await add.json();
  assert.equal(receipt.title, sound.title);
  const audio = await fs.readFile(path.join(work, receipt.path));
  assert.equal(crypto.createHash('sha256').update(audio).digest('hex'), sound.sha256);
  const { document } = parseHTML(await fs.readFile(path.join(work, 'index.html'), 'utf8'));
  const clip = document.getElementById(receipt.clipId);
  assert.equal(clip.localName, 'audio');
  assert.equal(clip.getAttribute('data-start'), '1.25');
  assert.equal(Number(clip.getAttribute('data-duration')), sound.durationSeconds);
  assert.equal(clip.getAttribute('data-track-index'), '52');
  assert.equal(clip.getAttribute('data-volume'), '0.5');
  const provenance = document.querySelector(`meta[content="${receipt.path}"]`);
  assert.equal(provenance.getAttribute('data-source-url'), sound.sourceUrl);
  assert.equal(provenance.getAttribute('data-license'), 'CC0 1.0');
});
