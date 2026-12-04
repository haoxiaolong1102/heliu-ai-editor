import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import { createProjectStore } from '../project-store.mjs';
import { createPublicVideoImport, normalizePublicVideo, resolvePublicVideoHost } from '../public-video-import.mjs';
import { initializeProject } from '../starter.mjs';

const sourceURL = 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4';

test('normalize one public work without retaining share parameters or admitting credentials or addresses', () => {
  assert.deepEqual(normalizePublicVideo('https://youtu.be/aqz-KE-bpKQ?si=share#t=30'),
    { provider: 'youtube', sourceURL: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' });
  assert.deepEqual(normalizePublicVideo('https://v.douyin.com/LItdBudZGHA/?utm_source=internal'),
    { provider: 'douyin', sourceURL: 'https://v.douyin.com/LItdBudZGHA/' });
  assert.deepEqual(normalizePublicVideo(`${sourceURL}?utm=tracking`), { provider: 'mdn', sourceURL });
  for (const url of ['http://media.w3.org/2010/05/bunny/trailer.mp4', 'https://127.0.0.1/video',
    'https://www.youtube.com@127.0.0.1/watch?v=aqz-KE-bpKQ', 'https://media.w3.org:444/2010/05/bunny/trailer.mp4',
    'https://www.youtube.com/playlist?list=whatever', 'https://www.youtube.com.evil.invalid/watch?v=aqz-KE-bpKQ']) {
    assert.throws(() => normalizePublicVideo(url), { reason: 'public_video_link_invalid' });
  }
});

test('public extraction route resolves allow-listed hosts only and rejects mixed or private DNS answers', async () => {
  const result = answer => async () => answer.map(address => ({ address, family: 4 }));
  assert.equal(await resolvePublicVideoHost('youtube', 'media.googlevideo.com', result(['8.8.8.8'])), '8.8.8.8');
  for (const addresses of [['127.0.0.1'], ['8.8.8.8','169.254.169.254'], ['100.64.1.1'], ['192.168.7.4'], ['224.0.0.22'], []]) {
    await assert.rejects(resolvePublicVideoHost('youtube', 'media.googlevideo.com', result(addresses)), { reason: 'public_video_destination_denied' });
  }
  await assert.rejects(resolvePublicVideoHost('youtube', 'media.googlevideo.com.evil.invalid', result(['8.8.8.8'])),
    { reason: 'public_video_destination_denied' });
});

test('project import promotes the actual media bytes beside canonical attribution, leaves the timeline unchanged, and replays without redownloading', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-public-video-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = createProjectStore(root);
  const { editId } = await store.ensure('public_video_fixture');
  await initializeProject(store.workDir(editId));
  const media = new URL('../media/playable-templates/moon-phase.mp4', import.meta.url);
  let requested = 0;
  let closed = 0;
  const importer = createPublicVideoImport(store, { open: async () => ({ history: { beginWindow: async () => ({ close: async () => { closed++; } }) } }) }, {
    extractPublicFormat: async ({ sourceURL }) => {
      requested++;
      return { url: sourceURL + '?media-signed-url', title: 'CC 影片', webpage_url: sourceURL };
    },
    downloadMP4: async (_source, _provider, file) => { await fs.copyFile(media, file); return (await fs.stat(file)).size; },
    probePublicMP4: async () => ({ width: 640, height: 360, hasAudio: false, duration: 2.2 }),
  });
  await assert.rejects(importer.import(editId, { url: sourceURL, operationId: 'old_revision', expectedRevision: 1 }), { reason: 'revision_conflict' });
  assert.equal(requested, 0);
  const operation = { url: sourceURL, operationId: 'import_authorized', expectedRevision: 0 };
  const receipt = await importer.import(editId, operation);
  assert.equal(receipt.revision, 1);
  assert.equal(receipt.result.sourceURL, sourceURL);
  assert.equal(receipt.result.duration, 2.2);
  assert.match(receipt.result.file, /^assets\/library\/[a-f0-9]{64}\.mp4$/);
  assert.deepEqual(await fs.readFile(path.join(store.workDir(editId), receipt.result.file)), await fs.readFile(media));
  const { document } = parseHTML(await fs.readFile(path.join(store.workDir(editId), 'index.html'), 'utf8'));
  assert.equal(document.querySelector('meta[name="beeftv-asset-name"]').getAttribute('data-beeftv-source-url'), sourceURL);
  assert.equal(document.querySelectorAll('.clip').length, 0);
  assert.equal((await importer.import(editId, operation)).replayed, true);
  assert.equal(requested, 1);
  assert.equal(closed, 1);
  await assert.rejects(importer.import(editId, { ...operation, url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' }), { reason: 'operation_reused' });
  assert.deepEqual(await fs.readdir(path.join(store.editDir(editId), 'incoming')), []);
});

test('authenticated local Studio imports and serves a real public MDN video using installed yt-dlp',
  { skip: process.env.BEEFTV_TEST_PUBLIC_VIDEO_IMPORT !== '1', timeout: 120000 }, async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-public-video-route-'));
    const token = 'scope-public-video-fixture-token';
    const child = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
      env: { ...process.env, BEEFTV_EDIT_HOST_TOKEN: token, BEEFTV_EDIT_DATA_DIR: directory, BEEFTV_EDIT_LIFETIME_STDIN: '1' },
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    const exited = once(child, 'exit');
    t.after(async () => { child.stdin.end(); await exited; await fs.rm(directory, { recursive: true, force: true }); });
    const [line] = await once(createInterface({ input: child.stdout }), 'line', { signal: AbortSignal.timeout(12000) });
    const { endpoint } = JSON.parse(line);
    const parentOrigin = 'http://127.0.0.1:33113';
    const request = (route, body, authorized = true) => fetch(endpoint + route, { method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(authorized && { 'X-Beeftv-Edit-Host': token }) }, body: JSON.stringify(body) });
    const launch = await request('/open', { projectId: 'public_video_fixture', parentOrigin, theme: 'dark' });
    assert.equal(launch.status, 200);
    const { data: { editId, studioUrl, ticket, revision } } = await launch.json();
    const route = `/edits/${editId}/import-public-video?projectId=public_video_fixture`;
    const input = { url: sourceURL, operationId: 'open_link_native', expectedRevision: revision };
    assert.equal((await request(route, input, false)).status, 403);
    assert.equal((await request(route.replace('public_video_fixture', 'other_project'), input)).status, 403);
    const accepted = await request(route, input);
    assert.equal(accepted.status, 200, await accepted.clone().text());
    const { data } = await accepted.json();
    assert.equal(data.result.sourceURL, sourceURL);
    assert.equal(data.revision, revision + 1);
    assert.ok(data.result.duration > 2 && data.result.width > 100 && data.result.size > 100_000);
    const session = await fetch(`${studioUrl}/__session`, { method: 'POST', headers: { Origin: parentOrigin },
      body: new URLSearchParams({ ticket }), redirect: 'manual' });
    assert.equal(session.status, 303);
    const cookie = session.headers.get('set-cookie').split(';', 1)[0];
    const video = await fetch(`${studioUrl}/api/projects/${editId}/preview/${data.result.file}`, { headers: { Cookie: cookie, Range: 'bytes=0-95' } });
    assert.equal(video.status, 206);
    assert.ok(Buffer.from(await video.arrayBuffer()).includes(Buffer.from('ftyp')));
    t.diagnostic(JSON.stringify({ bytes: data.result.size, width: data.result.width, height: data.result.height, duration: data.result.duration, sha256: data.result.sha256 }));
  });
