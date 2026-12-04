import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import puppeteer from 'puppeteer-core';
import { createProjectStore } from '../project-store.mjs';
import { createHyperframesScenes } from '../hyperframes-scenes.mjs';
import { bundleToSingleHtml } from '../hyperframes.mjs';

test('official nested candidate check/snapshot renders literal Chinese through a UTF-8 inspection root',
  { skip: !process.env.HYPERFRAMES_BROWSER_PATH, timeout: 150000 }, async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-inspection-utf8-'));
    const store = createProjectStore(root), edit = await store.ensure('inspection_utf8');
    const author = createHyperframesScenes(store);
    let browser, server;
    t.after(async () => {
      await browser?.close();
      if (server) await new Promise(resolve => server.close(resolve));
      await author.close();
      await fs.rm(root, { recursive: true, force: true });
    });
    const candidate = await author.create(edit.editId, {
      baseRevision: 0, width: 640, height: 360, duration: 2,
      // This text is authored directly in HTML, not repaired by JS escapes.
      html: '<h1 id="headline">AI 的三条路</h1><p id="subline">先理解，再选择，最后动手</p>',
      css: '@font-face{font-family:"PingFang SC";src:local("PingFang SC")}:root{background:#102338;color:white;font-family:"PingFang SC",sans-serif}h1{position:absolute;left:48px;top:96px;margin:0;font-size:52px}p{position:absolute;left:48px;top:182px;font-size:24px}',
      script: 'const tl=gsap.timeline({paused:true});tl.fromTo("#headline",{y:18,opacity:0},{y:0,opacity:1,duration:.4},0);tl.to("#headline",{opacity:1,duration:1.6},.4);',
    });
    const checked = await author.inspect(edit.editId, { candidateId: candidate.candidateId, command: 'check' });
    assert.equal(checked.ok, true, JSON.stringify({ report: checked.report, log: checked.log, stderr: checked.stderr }));
    assert.equal(checked.report.browserSkipped, false);
    assert.ok(checked.report.lint.filesScanned >= 2, 'Official check must include the actual nested scene');
    assert.ok(checked.images.length > 0);
    const snapshot = await author.inspect(edit.editId, { candidateId: candidate.candidateId, command: 'snapshot' });
    assert.equal(snapshot.ok, true, snapshot.log + snapshot.stderr);
    assert.ok(snapshot.images.length >= 2, 'Official CLI must return real rendered frames');
    const directory = path.join(store.editDir(edit.editId), 'candidates', candidate.candidateId);
    const inspection = path.join(directory, 'checks', snapshot.inspectionId);
    const bundled = await bundleToSingleHtml(inspection);
    // Use the same pinned bundler as official check/render. As in the pinned
    // preview server, HTTP deliberately supplies no charset; the root must do it.
    server = createServer(async (request, response) => {
      const route = new URL(request.url, 'http://localhost').pathname;
      if (route === '/fixed' || route === '/without-root-charset') {
        response.writeHead(200, { 'Content-Type': 'text/html' });
        response.end(route === '/without-root-charset' ? bundled.replace(/<meta\s+charset=["']utf-8["']\s*\/?\s*>/i, '') : bundled);
        return;
      }
      // Keep the actual local GSAP scripts available, like the CLI's preview
      // server; returning HTML for these requests would hide render failures.
      const file = path.resolve(inspection, '.' + decodeURIComponent(route));
      if (!file.startsWith(inspection + path.sep)) { response.writeHead(403); response.end(); return; }
      try {
        const bytes = await fs.readFile(file);
        response.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'application/javascript' : 'application/octet-stream' });
        response.end(bytes);
      } catch { response.writeHead(404); response.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    browser = await puppeteer.launch({ executablePath: process.env.HYPERFRAMES_BROWSER_PATH, headless: true });
    const page = await browser.newPage();
    await page.setViewport({ width: 640, height: 360, deviceScaleFactor: 1 });
    const read = async route => {
      await page.goto(`http://127.0.0.1:${server.address().port}${route}`, { waitUntil: 'networkidle0' });
      await page.waitForFunction(() => window.__player?.renderSeek && document.getElementById('headline'));
      return page.evaluate(() => {
        window.__player.renderSeek(1);
        const headline = document.getElementById('headline'), rect = headline.getBoundingClientRect();
        return { encoding: document.characterSet, headline: headline.textContent, subline: document.getElementById('subline').textContent,
          width: rect.width, height: rect.height, opacity: getComputedStyle(headline).opacity };
      });
    };
    const broken = await read('/without-root-charset');
    assert.equal(broken.encoding, 'windows-1252');
    assert.notEqual(broken.headline, 'AI 的三条路', 'The regression control must reproduce the old mojibake');
    const fixed = await read('/fixed');
    assert.equal(fixed.encoding, 'UTF-8');
    assert.equal(fixed.headline, 'AI 的三条路');
    assert.equal(fixed.subline, '先理解，再选择，最后动手');
    assert.ok(fixed.width > 100 && fixed.height > 20, 'The browser must lay out the decoded nested text');
    assert.equal((await store.state(edit.editId)).revision, 0, 'Inspection must not promote or alter the actual timeline');
    if (process.env.SEAL_INSPECTION_UTF8_PROOF_DIR) {
      const proof = path.resolve(process.env.SEAL_INSPECTION_UTF8_PROOF_DIR);
      await fs.mkdir(proof, { recursive: true });
      await fs.writeFile(path.join(proof, 'official-snapshot.png'), Buffer.from(snapshot.images[Math.floor(snapshot.images.length / 2)].data, 'base64'));
      await fs.writeFile(path.join(proof, 'inspection-proof.json'), JSON.stringify({ cliVersion: snapshot.cliVersion,
        check: { ok: checked.ok, browserSkipped: checked.report.browserSkipped, filesScanned: checked.report.lint.filesScanned, frames: checked.images.length },
        snapshot: { ok: snapshot.ok, frames: snapshot.images.length, files: snapshot.imageFiles }, broken, fixed, editRevision: 0 }, null, 2));
    }
  });
