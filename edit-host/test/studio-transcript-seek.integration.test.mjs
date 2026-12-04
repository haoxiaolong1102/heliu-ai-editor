import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import puppeteer from 'puppeteer-core';
import { createProjectStore } from '../project-store.mjs';
import { createStudioGateway } from '../studio-gateway.mjs';
import { createSourceTranscripts } from '../source-transcripts.mjs';
import { savedExport } from '../saved-exports.mjs';

const browserPath = process.env.HYPERFRAMES_BROWSER_PATH;
const fixture = process.env.BEEFTV_TRANSCRIPT_FIXTURE;
const asrPath = process.env.BEEFTV_TRANSCRIPT_ASR_JSON;
const render = process.env.BEEFTV_TEST_RENDER === '1';
const runFile = promisify(execFile);

test('native Studio opens a saved transcript, seeks its words, edits the real timeline and can undo',
  { skip: !browserPath || !fixture, timeout: render ? 240000 : 50000 }, async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang transcript browser '));
    let gateway, browser, parent;
    t.after(async () => {
      await browser?.close();
      if (parent?.listening) { parent.closeAllConnections(); await new Promise(resolve => parent.close(resolve)); }
      await gateway?.close(); await fs.rm(root, { recursive: true, force: true });
    });
    const store = createProjectStore(root);
    const { editId } = await store.ensure('transcript_browser_check');
    const transcriptDir = path.join(fixture, 'source-transcripts');
    const [record] = (await fs.readdir(transcriptDir)).filter(file => /^[a-f0-9]{64}\.json$/.test(file));
    const transcript = JSON.parse(await fs.readFile(path.join(transcriptDir, record), 'utf8'));
    const index = transcript.segments.findIndex(segment => segment.startMs >= 5500 && segment.startMs < 6000);
    assert.ok(index >= 0, 'test copy has its verified 5.6 s sentence');
    const source = path.join(fixture, 'project');
    await fs.cp(source, store.workDir(editId), { recursive: true });
    let retained = { ...transcript, segments: [transcript.segments[index]] };
    if (asrPath) {
      const projectTranscriptDir = path.join(store.editDir(editId), 'source-transcripts');
      await fs.mkdir(projectTranscriptDir, { recursive: true });
      await fs.copyFile(path.join(transcriptDir, record), path.join(projectTranscriptDir, record));
      const recognition = JSON.parse(await fs.readFile(asrPath, 'utf8'));
      const settle = await createSourceTranscripts(store)(editId, 'settle', { file: transcript.file, taskId: transcript.taskId,
        status: 'succeeded', timingLevel: recognition.timingLevel, segments: recognition.segments });
      retained = settle.transcript;
      assert.ok(retained.segments[0].words?.length, 'offline recognizer provided usable word timestamps');
      assert.equal(retained.segments[index].text, transcript.segments[index].text, 'the deliberate wording correction remains visible');
    }
    gateway = createStudioGateway(store);
    const owned = await gateway.open(editId);
    const entry = await fetch(`${owned.origin}/__session`, { method: 'POST', headers: { Origin: 'null' }, redirect: 'manual',
      body: new URLSearchParams({ ticket: owned.ticket('wails://wails').ticket }) });
    assert.equal(entry.status, 303);
    const studioURL = new URL(entry.headers.get('location'), owned.origin);
    const serialized = value => JSON.stringify(value).replaceAll('<', '\\u003c');
    parent = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<!DOCTYPE html><html><body style="margin:0"><iframe title="Native Studio under test" src=${serialized(studioURL.href)} style="width:100vw;height:100vh;border:none"></iframe><script>
        const studio = document.querySelector('iframe');
        addEventListener('message', event => {
          const request = event.data;
          if (event.source !== studio.contentWindow || event.origin !== ${serialized(owned.origin)} || request?.type !== 'beeftv:source-transcript-request'
            || request.editId !== ${serialized(editId)} || request.file !== ${serialized(transcript.file)}) return;
          studio.contentWindow.postMessage({ type:'beeftv:source-transcript-result', editId: request.editId, requestId:request.requestId,
            result:{ transcript:${serialized(retained)} } }, event.origin);
        });
      </script></body></html>`);
    });
    await new Promise(resolve => parent.listen(0, '127.0.0.1', resolve));
    browser = await puppeteer.launch({ executablePath: browserPath, headless: true });
    const page = await browser.newPage();
    await page.setViewport({ width: 1500, height: 980 });
    const parentOrigin = `http://127.0.0.1:${parent.address().port}`;
    await page.goto(parentOrigin, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('iframe')?.contentWindow);
    const frame = await (await page.$('iframe')).contentFrame();
    await frame.waitForFunction(() => window.__BeeftvEditor?.player?.getState().elements.some(item => item.tag?.toLowerCase() === 'video')
      && document.querySelector('[data-timeline-playhead-layer] > div'), { timeout: 22000 });
    // Chromium's test parent is loopback HTTP. Preserve the real native
    // session URLs while using its actual origin for the parent IPC exchange.
    await frame.evaluate(parentOrigin => { window.__BEEFTV_EDIT__.parentOrigin = parentOrigin; }, parentOrigin);
    const measure = () => frame.evaluate(() => {
      const playing = window.__BeeftvEditor.player.getState();
      const clip = playing.elements.find(item => item.tag?.toLowerCase() === 'video');
      const playhead = document.querySelector('[data-timeline-playhead-layer] > div');
      return { source: clip.src?.replace(/^https?:\/\/[^/]+/i, '').replace(/\/__native\/[a-f0-9]{64}(?=\/)/g, '/__native/<scope>'),
        start: clip.start, playbackStart: clip.playbackStart ?? 0, rate: clip.playbackRate ?? 1,
        store: playing.currentTime, x: playhead.getBoundingClientRect().x,
        transform: playhead.style.transform, sourcePreview: Boolean(document.querySelector('.bf-transcript-preview')) };
    });
    const findComposition = async () => {
      const children = frame.childFrames();
      for (const child of children) {
        children.push(...child.childFrames());
        if (await child.evaluate(() => typeof window.__player?.getTime === 'function' && Boolean(document.querySelector('video'))).catch(() => false)) return child;
      }
      return null;
    };
    let composition;
    for (let attempt = 0; attempt < 30 && !composition; attempt++) {
      composition = await findComposition();
      if (!composition) await new Promise(resolve => setTimeout(resolve, 150));
    }
    assert.ok(composition, 'Chromium mounted the real composition runtime with its video element');
    const before = await measure();
    await frame.evaluate(() => Array.from(document.querySelectorAll('.bf-library-tabs button')).find(button => button.textContent === '文字稿').click());
    await frame.waitForSelector('.bf-transcript select');
    await frame.select('.bf-transcript select', transcript.file);
    await frame.waitForSelector('.bf-transcript-line');
    const lines = await frame.$$('.bf-transcript-line');
    await lines[asrPath ? index : 0].click();
    const seconds = transcript.segments[index].startMs / 1000;
    await frame.waitForFunction(({ seconds, sample }) => {
      const state = window.__BeeftvEditor.player.getState();
      const node = document.querySelector('[data-timeline-playhead-layer] > div');
      return Boolean(document.querySelector('.bf-transcript-preview')) || Math.abs(state.currentTime - seconds) < .1 && node.style.transform !== sample.transform;
    }, { timeout: 8000 }, { seconds, sample: before });
    const after = await measure();
    t.diagnostic(JSON.stringify({ before, after, expected: seconds }));
    assert.equal(after.sourcePreview, false, 'a preserved sentence should seek the timeline, not launch a source preview');
    assert.ok(Math.abs(after.store - seconds) < .1, 'timeline paused at the transcript timestamp');
    assert.ok(Math.abs(after.x - before.x) > 10, 'the graphical playhead moved');
    await composition.waitForFunction(seconds => Math.abs(window.__player.getTime() - seconds) < .1
      && Math.abs(document.querySelector('video').currentTime - seconds) < .17, { timeout: 5000 }, seconds);
    t.diagnostic(JSON.stringify(await composition.evaluate(() => ({ preview: window.__player.getTime(), media: document.querySelector('video').currentTime }))));
    if (!asrPath) return;
    const asset = path.join(store.workDir(editId), transcript.file);
    const sourceBefore = await fs.readFile(asset);
    const originalLength = await frame.evaluate(() => window.__BeeftvEditor.player.getState().duration);
    const [timedLine] = await frame.$$('.bf-transcript-line');
    await timedLine.click();
    await frame.waitForSelector('.bf-transcript-word');
    const words = retained.segments[0].words;
    const startWord = words.findIndex(word => word.startMs > 40 && word.endMs - word.startMs >= 300);
    const first = startWord < 0 ? 1 : startWord;
    const last = startWord < 0 ? words.findIndex(word => word.endMs - words[first].startMs >= 300) : first;
    assert.ok(last >= first, 'fixture has actual internal words covering at least 0.3 s');
    const wordStart = words[first].startMs;
    const wordEnd = words[last].endMs;
    const wordButtons = await frame.$$('.bf-transcript-word');
    await wordButtons[first].click();
    if (last !== first) {
      await page.keyboard.down('Shift');
      try { await wordButtons[last].click(); } finally { await page.keyboard.up('Shift'); }
    }
    const cutButton = await frame.waitForFunction(() => Array.from(document.querySelectorAll('.bf-transcript button'))
      .find(button => button.textContent === '剪掉选中词' && !button.disabled));
    await cutButton.asElement().click();
    const expected = originalLength - (wordEnd - wordStart) / 1000;
    try {
      await frame.waitForFunction(duration => {
        const live = window.__BeeftvEditor.player.getState();
        return Math.abs(live.duration - duration) < .034 && live.elements.filter(item => item.tag?.toLowerCase() === 'video').length === 2;
      }, { timeout: 10000 }, expected);
    } catch (reason) {
      t.diagnostic(JSON.stringify(await frame.evaluate(() => ({ error: document.querySelector('.bf-transcript [role="alert"]')?.textContent,
        samples: window.__BeeftvEditor.player.getState().elements.length, duration: window.__BeeftvEditor.player.getState().duration }))));
      throw reason;
    }
    assert.equal(await (await frame.$$('.bf-transcript-word'))[first].evaluate(button => button.dataset.inTimeline), 'false');
    const sourceAfter = await fs.readFile(asset);
    assert.deepEqual(sourceAfter, sourceBefore);
    const live = await frame.evaluate(() => window.__BeeftvEditor.player.getState().elements.filter(item => item.tag?.toLowerCase() === 'video')
      .map(({ start, duration, playbackStart }) => ({ start, duration, playbackStart: playbackStart ?? 0 })));
    assert.ok(Math.abs(live[1].playbackStart - wordEnd / 1000) < .001);
    if (render) {
      const exportButton = await frame.waitForSelector('.bf-header-actions .bf-export-button:enabled', { visible: true });
      await exportButton.click();
      await frame.waitForSelector('.bf-export-dialog[open]');
      const request = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/render'));
      await frame.click('.bf-export-dialog button[type="submit"]');
      const exporting = await request;
      assert.equal(exporting.ok(), true, await exporting.text());
      const job = await exporting.json();
      let exported;
      for (let attempt = 0; attempt < 300; attempt++) {
        exported = await savedExport(store, editId, job.exportId);
        if (['complete', 'failed', 'cancelled'].includes(exported.summary.status)) break;
        await new Promise(resolve => setTimeout(resolve, 450));
      }
      assert.equal(exported.summary.status, 'complete', exported.summary.error);
      const meta = JSON.parse((await runFile(process.env.PRODUCER_FFPROBE_PATH || 'ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', exported.file])).stdout);
      assert.equal(meta.streams.find(stream => stream.codec_type === 'video')?.codec_name, 'h264');
      assert.equal(meta.streams.find(stream => stream.codec_type === 'audio')?.codec_name, 'aac');
      assert.ok(Math.abs(Number(meta.format.duration) - expected) <= .07, 'physical MP4 duration matches the revised timeline');
      await runFile(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-xerror', '-i', exported.file, '-f', 'null', '-']);
      t.diagnostic(JSON.stringify({ exportedMP4Seconds: Number(meta.format.duration), codecs: ['h264', 'aac'], decoded: true }));
    }
    const undo = await frame.waitForSelector('button[aria-label^="撤销"]:enabled');
    await undo.click();
    await frame.waitForFunction(duration => {
      const live = window.__BeeftvEditor.player.getState();
      return Math.abs(live.duration - duration) < .001 && live.elements.filter(item => item.tag?.toLowerCase() === 'video').length === 1;
    }, { timeout: 10000 }, originalLength);
    assert.equal(await (await frame.$$('.bf-transcript-word'))[first].evaluate(button => button.dataset.inTimeline), 'true');
    t.diagnostic(JSON.stringify({ nativeCut: wordEnd - wordStart, originalLength, revisedLength: expected, timelineUndo: true }));
  });
