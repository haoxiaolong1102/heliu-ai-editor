import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import puppeteer from 'puppeteer-core';
import { createProjectStore } from '../project-store.mjs';
import { createHyperframesScenes } from '../hyperframes-scenes.mjs';
import { ensureHfIds } from '../hyperframes.mjs';

async function chineseCandidate(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-utf8-'));
  const store = createProjectStore(root);
  const edit = await store.ensure('unicode_regression');
  const scenes = createHyperframesScenes(store);
  t.after(async () => { await scenes.close(); await fs.rm(root, { recursive: true, force: true }); });
  const candidate = await scenes.create(edit.editId, {
    baseRevision: 0, width: 640, height: 360, duration: 2,
    html: '<h1 id="title">萌样剪辑工作台</h1><p>从一句话，到一段作品</p>',
    css: ':root{font-family:"PingFang SC",sans-serif;color:#fff}',
    script: 'const tl=gsap.timeline({paused:true});tl.to("#title",{opacity:1,duration:2});',
  });
  const file = path.join(store.editDir(edit.editId), 'candidates', candidate.candidateId, 'scene.html');
  return { root, file, html: await fs.readFile(file, 'utf8') };
}

test('Chinese candidate declares UTF-8 before content and preserves text/font', async t => {
  const { html } = await chineseCandidate(t);
  assert.match(html.slice(0, 1024), /<head><meta charset="utf-8"><\/head>/i);
  assert.equal((html.match(/<meta\s+charset=/gi) || []).length, 1);
  assert.ok(html.includes('萌样剪辑工作台'));
  assert.ok(html.includes('从一句话，到一段作品'));
  assert.ok(html.includes('font-family:"PingFang SC",sans-serif'));
});

test('native identity parser preserves an existing charset/head without duplication', () => {
  const original = '<!doctype html><html><head><meta charset="utf-8"><title>中文片头</title><meta name="creator" content="萌样"></head><body><div class="clip">原有文字</div></body></html>';
  const html = ensureHfIds(ensureHfIds(original));
  assert.equal((html.match(/<meta\s+charset=/gi) || []).length, 1);
  assert.ok(html.includes('<title>中文片头</title>'));
  assert.ok(html.includes('content="萌样"'));
  assert.ok(html.includes('原有文字'));
});

test('browser decodes an HTML preview without a charset header as UTF-8',
  { skip: !process.env.HYPERFRAMES_BROWSER_PATH, timeout: 30000 }, async t => {
    const { html } = await chineseCandidate(t);
    // The pinned HyperFrames preview server sends text/html without a charset.
    const server = createServer((request, response) => {
      response.writeHead(200, { 'Content-Type': 'text/html' });
      response.end(request.url === '/before' ? html.replace('<meta charset="utf-8">', '') : html);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const browser = await puppeteer.launch({ executablePath: process.env.HYPERFRAMES_BROWSER_PATH, headless: true });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const read = async route => {
      await page.goto(`http://127.0.0.1:${server.address().port}${route}`);
      return page.evaluate(() => ({ encoding: document.characterSet,
        title: document.querySelector('template').content.querySelector('#title').textContent }));
    };
    const broken = await read('/before');
    assert.equal(broken.encoding, 'windows-1252');
    assert.notEqual(broken.title, '萌样剪辑工作台');
    const fixed = await read('/after');
    assert.equal(fixed.encoding, 'UTF-8');
    assert.equal(fixed.title, '萌样剪辑工作台');
  });
