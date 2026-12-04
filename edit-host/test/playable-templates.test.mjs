import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import { createProjectStore } from '../project-store.mjs';
import { initializeProject } from '../starter.mjs';
import { createStudioGateway } from '../studio-gateway.mjs';

test('applying templates uses the current revision and inserts editable tracks without overwriting existing clips', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-template-test-'));
  const store = createProjectStore(root);
  const { editId } = await store.ensure('template_test');
  const work = store.workDir(editId);
  await initializeProject(work);
  const gateway = createStudioGateway(store);
  t.after(async () => {
    await gateway.close();
    await fs.rm(root, { recursive: true, force: true });
  });
  const owned = await gateway.open(editId);
  const origin = 'wails://wails';
  const launch = await fetch(`${owned.origin}/__session`, {
    method: 'POST', headers: { Origin: origin },
    body: new URLSearchParams({ ticket: owned.ticket(origin).ticket }), redirect: 'manual',
  });
  assert.equal(launch.status, 303);
  const base = owned.origin + launch.headers.get('location').split('/#')[0];
  const post = (route, revision, operation, input) => fetch(base + route, {
    method: 'POST',
    headers: { Origin: owned.origin, 'Content-Type': 'application/json', 'X-Beeftv-Edit-Revision': String(revision), 'X-Beeftv-Operation': operation },
    body: JSON.stringify(input),
  });
  const indexFile = path.join(work, 'index.html');
  const templateRoute = '/api/beeftv/apply-template';
  const read = async () => parseHTML(await fs.readFile(indexFile, 'utf8')).document;
  const first = { templateId: 'lunar-notes', start: 0 };
  const applied = await post(templateRoute, 0, 'first', first);
  assert.equal(applied.status, 200, await applied.clone().text());
  assert.equal(applied.headers.get('X-Beeftv-Edit-Revision'), '1');
  const receipt = await applied.json();
  assert.equal(receipt.start, 0);
  assert.equal(receipt.duration, 6);
  assert.equal(receipt.clipIds.length, 8);
  assert.deepEqual(await (await post(templateRoute, 0, 'first', first)).json(), receipt);

  const initial = await read();
  const original = initial.getElementById('main');
  const firstClipSource = receipt.clipIds.map(id => initial.getElementById(id).outerHTML);
  assert.equal(original.querySelectorAll('.clip').length, 8);
  assert.equal(original.getAttribute('data-width'), '1280');
  assert.equal(original.querySelector('video').getAttribute('data-has-audio'), 'false');
  assert.ok(original.querySelector('audio').getAttribute('data-hf-id'));
  assert.equal(original.querySelector('[data-label="问题标题"]').textContent, '月亮为何\n阴晴圆缺？');
  for (const media of original.querySelectorAll('[src]')) {
    assert.ok((await fs.stat(path.join(work, media.getAttribute('src')))).size > 0);
  }

  const second = { templateId: 'field-diary', start: 1 };
  assert.equal((await post(templateRoute, 0, 'stale', second)).status, 409);
  assert.equal((await post(templateRoute, 1, 'unknown', { ...second, templateId: 'unknown' })).status, 404);
  const appended = await post(templateRoute, 1, 'second', second);
  assert.equal(appended.status, 200, await appended.clone().text());
  assert.equal(appended.headers.get('X-Beeftv-Edit-Revision'), '2');
  assert.equal((await appended.json()).start, 6);
  const joined = await read();
  assert.deepEqual(receipt.clipIds.map(id => joined.getElementById(id).outerHTML), firstClipSource);
  assert.equal(joined.getElementById('main').getAttribute('data-duration'), '12');
  assert.equal(joined.querySelectorAll('[data-beeftv-template-id="field-diary"]').length, 7);

  await owned.history.flush();
  assert.equal(owned.history.list().length, 2);
  const undo = await post(`/api/projects/${editId}/history/step`, 2, 'undo', { direction: 'back' });
  assert.equal(undo.status, 200, await undo.clone().text());
  assert.equal((await undo.json()).ok, true);
  const restored = await read();
  assert.equal(restored.querySelectorAll('.clip').length, 8);
  assert.deepEqual(receipt.clipIds.map(id => restored.getElementById(id).outerHTML), firstClipSource);
});

test('all templates reuse trimmed local video and its original sound, without copying the media', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-template-own-test-'));
  const store = createProjectStore(root);
  const { editId } = await store.ensure('own_template_test');
  const work = store.workDir(editId);
  await initializeProject(work);
  const gateway = createStudioGateway(store);
  t.after(async () => {
    await gateway.close();
    await fs.rm(root, { recursive: true, force: true });
  });

  const sourceFile = 'assets/my-fixture.mp4';
  const stock = fileURLToPath(new URL('../media/playable-templates/moon-phase.mp4', import.meta.url));
  execFileSync('ffmpeg', ['-v', 'error', '-i', stock, '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6',
    '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-shortest', path.join(work, sourceFile)]);
  const indexFile = path.join(work, 'index.html');
  const read = async () => parseHTML(await fs.readFile(indexFile, 'utf8')).document;
  const project = await read();
  const composition = project.getElementById('main');
  composition.setAttribute('data-duration', '6');
  composition.insertAdjacentHTML('beforeend', `<video class="clip" id="own" data-hf-id="own-hf" src="${sourceFile}"
    data-start="2" data-duration="4" data-playback-start="1.5" data-media-start="1" data-playback-rate="2" data-volume="0.75"
    data-beeftv-asset-id="asset-original" data-beeftv-resource-id="resource-original" data-beeftv-resource-sha256="original-hash"></video>
    <video class="clip" id="short" src="${sourceFile}" data-start="0" data-duration="0.5"></video>
    <video class="clip" id="foreign" src="https://example.invalid/forbidden.mp4" data-start="0.5" data-duration="0.25"></video>`);
  const original = project.getElementById('own').outerHTML;
  await fs.writeFile(indexFile, project.toString());

  const owned = await gateway.open(editId);
  const origin = 'wails://wails';
  const launch = await fetch(`${owned.origin}/__session`, {
    method: 'POST', headers: { Origin: origin },
    body: new URLSearchParams({ ticket: owned.ticket(origin).ticket }), redirect: 'manual',
  });
  assert.equal(launch.status, 303);
  const base = owned.origin + launch.headers.get('location').split('/#')[0];
  const apply = (revision, operation, input) => fetch(`${base}/api/beeftv/apply-template`, {
    method: 'POST',
    headers: { Origin: owned.origin, 'Content-Type': 'application/json', 'X-Beeftv-Edit-Revision': String(revision), 'X-Beeftv-Operation': operation },
    body: JSON.stringify({ templateId: 'night-film', start: 1, ...input }),
  });

  for (const [sourceClipId, status, reason] of [
    ['other-project-clip', 404, 'template_source_missing'],
    ['short', 422, 'template_source_too_short'],
    ['foreign', 400, 'unsafe_path'],
  ]) {
    const rejected = await apply(0, `reject-${sourceClipId}`, { sourceClipId });
    assert.equal(rejected.status, status, await rejected.clone().text());
    assert.equal((await rejected.json()).reason, reason);
    assert.equal((await store.state(editId)).revision, 0);
  }

  const mountedTemplates = ['lunar-notes', 'field-diary', 'night-film'];
  for (const [revision, templateId] of mountedTemplates.entries()) {
    const applied = await apply(revision, templateId, { templateId, sourceClipId: 'own' });
    assert.equal(applied.status, 200, await applied.clone().text());
    const receipt = await applied.json();
    assert.equal(receipt.duration, 2.25);
    assert.equal(receipt.start, 6 + 2.25 * revision);
    const joined = await read();
    const newElements = receipt.clipIds.map(id => joined.getElementById(id));
    const inserted = newElements.find(node => node.tagName === 'VIDEO');
    const score = newElements.find(node => node.tagName === 'AUDIO');
    assert.equal(joined.getElementById('own').outerHTML, original);
    for (const [attribute, expected] of Object.entries({ src: sourceFile, 'data-media-start': '1.5', 'data-duration': '2.25',
      'data-playback-rate': '2', 'data-volume': '0.75', 'data-has-audio': 'true', 'data-beeftv-asset-id': 'asset-original',
      'data-beeftv-resource-id': 'resource-original', 'data-beeftv-resource-sha256': 'original-hash' })) {
      assert.equal(inserted.getAttribute(attribute), expected);
    }
    assert.equal(inserted.hasAttribute('muted'), false);
    assert.equal(score.getAttribute('data-volume'), '0.12');
    assert.equal(score.getAttribute('data-duration'), '2.25');
    assert.equal(score.getAttribute('data-start'), String(receipt.start));
    assert.ok(newElements.some(node => node.hasAttribute('data-beeftv-template-text') && node.textContent));
    assert.ok(newElements.every(node => node.getAttribute('data-hf-id')));
    assert.equal(newElements.some(node => node.tagName === 'IMG'), false);
  }
  assert.equal((await fs.readdir(path.join(work, 'assets/templates'))).length, mountedTemplates.length);
});

test('each talking-head package adds distinctly styled editable layers at actual speech and cut points', async t => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-speech-package-'));
  t.after(() => fs.rm(rootDir, { recursive: true, force: true }));
  const { addTalkingHeadPackaging } = await import('../playable-templates.mjs');
  const { talkingHeadStyles } = await import('../talking-head-styles.mjs');
  const styleSignatures = new Set();
  const sample = '<html><head></head><body><div id="main" data-duration="24" data-width="1280" data-height="720"><video id="source" class="clip" src="assets/library/user.mp4" data-start="0" data-duration="24" style="z-index:20" data-track-index="4"></video><div id="other" class="clip" data-start="20" data-duration="4" data-track-index="8">用户手工文字</div></div></body></html>';
  const script = [
    { start: 1, end: 3.2, text: '超出模板范围的前面内容' },
    { start: 4.1, end: 6.9, text: '我们先看看概念，接着进入实操。' },
    { start: 10, end: 13.25, text: '<img src=x>' },
    { start: 13.1, end: 16, text: '对重复镜头保留原始声音。' },
    { start: 22, end: 24, text: '超出模板范围的结尾' },
  ];
  for (const [templateId] of talkingHeadStyles) {
    const { document } = parseHTML(sample);
    const root = document.getElementById('main');
    const rawNodes = [...root.children].map(node => node.outerHTML);
    const result = await addTalkingHeadPackaging({ document, root, dir: rootDir, templateId, script, start: 4, end: 18,
      cutPoints: [1, 6, 6.1, 16.4, 23, null] });
    assert.deepEqual([...root.children].slice(0, rawNodes.length).map(node => node.outerHTML), rawNodes);
    if (templateId === 'talk-speech-cleanup') {
      assert.equal(result.clipIds.length, 0);
      continue;
    }
    const all = result.clipIds.map(id => document.getElementById(id));
    const captions = all.filter(node => node.getAttribute('data-track-kind') === 'captions');
    assert.equal(result.captionCount, 3);
    assert.equal(captions[0].getAttribute('data-start'), '4.1');
    assert.equal(captions[1].getAttribute('data-duration'), '3.1');
    assert.equal(captions[1].textContent, '<img src=x>');
    assert.equal(captions[1].querySelector('img'), null);
    const graphics = all.filter(node => node.getAttribute('data-track-kind') === 'graphics');
    const audio = all.filter(node => node.tagName === 'AUDIO');
    if (templateId === 'talk-add-captions') {
      assert.equal(graphics.length + audio.length, 0);
      continue;
    }
    const accent = graphics.find(node => node.hasAttribute('data-beeftv-template-text'));
    const transitions = graphics.filter(node => !node.hasAttribute('data-beeftv-template-text'));
    assert.ok(accent);
    assert.ok(accent.textContent.startsWith('我们先看看概念'));
    assert.equal(transitions[0].getAttribute('data-start'), '6');
    assert.equal(transitions[1].getAttribute('data-start'), '16.4');
    assert.ok(transitions.every(node => /"opacity":0/.test(node.getAttribute('data-hf-studio-motion'))));
    assert.equal(result.transitionCount, 2);
    assert.equal(result.soundCount, 3);
    assert.equal(new Set(audio.map(node => node.getAttribute('src'))).size, 1);
    for (const node of audio) {
      assert.ok(Number(node.getAttribute('data-volume')) <= .2);
      assert.ok((await fs.stat(path.join(rootDir, node.getAttribute('src')))).size > 44);
    }
    assert.equal(new Set([captions[0], accent, transitions[0], audio[0]].map(node => node.getAttribute('data-track-index'))).size, 4);
    styleSignatures.add([captions[0].getAttribute('style'), accent.getAttribute('style'), accent.getAttribute('data-hf-studio-motion'), transitions[0].getAttribute('style')].join(' '));
    assert.ok(all.every(node => Number(node.getAttribute('data-start')) + Number(node.getAttribute('data-duration')) <= 18.001));
  }
  assert.equal(styleSignatures.size, 10);
  const { document } = parseHTML(sample);
  const root = document.getElementById('main');
  await assert.rejects(addTalkingHeadPackaging({ document, root, dir: rootDir, templateId: 'talk-orange-unfiltered', start: 0, end: 25 }), { reason: 'template_time_invalid' });
  await assert.rejects(addTalkingHeadPackaging({ document, root, dir: rootDir, templateId: 'talk-recreate-a-video', start: 0, end: 4 }), { reason: 'template_not_found' });
});
