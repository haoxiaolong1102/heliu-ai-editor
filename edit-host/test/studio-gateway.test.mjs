import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createProjectStore } from '../project-store.mjs';
import { initializeProject } from '../starter.mjs';
import { createStudioGateway, deferPreviewMediaTags } from '../studio-gateway.mjs';

test('official Studio is served only after a one-use origin-bound ticket; all writes require CAS', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'beeftv-studio-test-'));
  const store = createProjectStore(root);
  const edit = await store.ensure('canvas_test');
  await initializeProject(store.workDir(edit.editId));
  const gateway = createStudioGateway(store);
  t.after(async () => { await gateway.close(); await fs.rm(root, { recursive: true, force: true }); });
  const owned = await gateway.open(edit.editId);
  assert.equal((await fetch(owned.origin)).status, 403);
  const { ticket } = owned.ticket('http://127.0.0.1:5173');
  const launch = await fetch(`${owned.origin}/__session`, { method: 'POST', headers: { Origin: 'http://127.0.0.1:5173' }, body: new URLSearchParams({ ticket }), redirect: 'manual' });
  assert.equal(launch.status, 303);
  const cookie = launch.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(`${owned.origin}/__session`, { method: 'POST', headers: { Origin: 'http://127.0.0.1:5173' }, body: new URLSearchParams({ ticket }), redirect: 'manual' })).status, 403);
  const html = await (await fetch(owned.origin, { headers: { Cookie: cookie } })).text();
  assert.match(html, /HyperFrames Studio/);
  assert.match(html, /X-Beeftv-Edit-Revision/);
  assert.equal((await fetch(`${owned.origin}/api/projects`, { headers: { Cookie: cookie, Origin: 'https://evil.example' } })).status, 403);
  const target = `${owned.origin}/api/projects/${edit.editId}/files/notes.txt`;
  const headers = { Cookie: cookie, Origin: owned.origin, 'X-Beeftv-Edit-Revision': '0', 'X-Beeftv-Operation': 'human_save' };
  assert.equal((await fetch(target, { method: 'POST', headers, body: 'human edit' })).status, 201);
  assert.equal((await fetch(target, { method: 'POST', headers, body: 'human edit' })).status, 201);
  assert.equal((await store.state(edit.editId)).revision, 1);
  assert.equal((await fetch(target, { method: 'PUT', headers: { ...headers, 'X-Beeftv-Operation': 'stale_agent' }, body: 'overwrite' })).status, 409);
  assert.equal(await fs.readFile(path.join(store.workDir(edit.editId), 'notes.txt'), 'utf8'), 'human edit');

  // Verify macOS Wails custom-scheme origin ('wails://wails') opens Studio via native session path
  const nativeTicket = owned.ticket('wails://wails');
  assert.ok(nativeTicket.ticket);
  const nativeLaunch = await fetch(`${owned.origin}/__session`, {
    method: 'POST',
    headers: { Origin: 'wails://wails' },
    body: new URLSearchParams({ ticket: nativeTicket.ticket }),
    redirect: 'manual',
  });
  assert.equal(nativeLaunch.status, 303);
  const location = nativeLaunch.headers.get('location');
  assert.match(location, /^\/__native\/[a-f0-9]{64}\/#project\//);
  const nativePrefix = location.split('/#')[0];
  const nativeHtmlRes = await fetch(`${owned.origin}${nativePrefix}/`);
  assert.equal(nativeHtmlRes.status, 200);
  const nativeHtml = await nativeHtmlRes.text();
  assert.match(nativeHtml, /HyperFrames Studio/);
  assert.match(nativeHtml, /"parentOrigin":"wails:\/\/wails"/);
  const runtime = await fetch(`${owned.origin}${nativePrefix}/api/runtime.js`);
  assert.equal(runtime.status, 200);
  assert.match(await runtime.text(), /function warmPreviewInpoint\(clip\)/);
  const catalog = await (await fetch(`${owned.origin}${nativePrefix}/api/beeftv/shotcraft`)).json();
  assert.equal(catalog.items.length, 19);
  assert.equal(new Set(catalog.items.map(item => item.key)).size, 19);
  for (const { previewUrl } of catalog.items) {
    const preview = await fetch(`${owned.origin}${nativePrefix}${previewUrl}`, { headers: { Range: 'bytes=0-31' } });
    assert.equal(preview.status, 206);
    assert.equal(preview.headers.get('content-type'), 'video/mp4');
    assert.match(Buffer.from(await preview.arrayBuffer()).toString('ascii'), /ftyp/);
  }
});

test('deferPreviewMediaTags adds preload="none" only to off-playhead media and upgrades Renoise motion script', () => {
  const sample = [
    '<video id="v0" data-start="0" src="assets/library/a.mp4"></video>',
    '<video id="v1" data-start="6.5" src="assets/library/a.mp4"></video>',
    '<audio id="a1" data-start="12.2" src="assets/library/a.mp4"></audio>',
    '<script data-heliu-renoise-motion="">legacy();</script>',
  ].join('');
  const out = deferPreviewMediaTags(sample);
  assert.match(out, /<video id="v0" data-start="0"/);
  assert.doesNotMatch(out, /<video preload="none" id="v0"/);
  assert.match(out, /<video preload="none" id="v1" data-start="6\.5"/);
  assert.match(out, /<audio preload="none" id="a1" data-start="12\.2"/);
  assert.match(out, /previewScale/);
});
