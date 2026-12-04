import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

import { createProjectStore } from '../edit-host/project-store.mjs';
import { initializeProject } from '../edit-host/starter.mjs';
import { createStudioGateway } from '../edit-host/studio-gateway.mjs';
import { assembleProductTimeline } from '../edit-host/studio-product-source.mjs';
import { savedExport } from '../edit-host/saved-exports.mjs';

const require = createRequire(new URL('../edit-host/package.json', import.meta.url));
const puppeteer = require('puppeteer-core');
const { parseHTML } = require('linkedom');
const run = promisify(execFile);
const ffmpeg = process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
assert.ok(process.env.HYPERFRAMES_BROWSER_PATH, 'Set HYPERFRAMES_BROWSER_PATH to a local Chrome executable');
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-yue2-ui-'));
const store = createProjectStore(path.join(dir, 'edits'));
const gateway = createStudioGateway(store);
let browser, parent;
const errorEvents = [];
const requests = [];
const log = (stage, data = {}) => console.log(JSON.stringify({ stage, ...data }));
const prompt = '烟雨街巷，暖钢琴，少量刷鼓，无人声（界面验收）';
try {
  const fixture = path.join(dir, 'known-source.wav');
  await run(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=3', '-c:a', 'pcm_s16le', fixture]);
  const runner = path.join(dir, 'copy-known-wav');
  await fs.writeFile(runner, '#!'+process.execPath+'\n'+
    'const fs = require("node:fs"); const path = require("node:path");\n'+
    'const p = JSON.parse(fs.readFileSync(process.argv[3]));\n'+
    'if (p.style !== '+JSON.stringify(prompt)+' || p.seconds !== 20 || p.lyrics !== "") process.exit(35);\n'+
    'setTimeout(() => fs.copyFileSync('+JSON.stringify(fixture)+',path.join(process.argv[5],"audio.wav")),3300);\n',
    { mode: 0o700 });
  const edit = await store.ensure('yue2_ui_black_box');
  const work = store.workDir(edit.editId);
  await initializeProject(work);
  const owned = await gateway.open(edit.editId);
  const first = await store.transaction(edit.editId, { operationId: 'initial-picture', requestKey: 'initial-picture',
    expectedRevision: (await store.state(edit.editId)).revision },
    () => assembleProductTimeline(store, owned, edit.editId, { width: 320, height: 320,
      textOverlays: [{ text: '隔离验收画面', start: 0, duration: 4 }] }));
  assert.equal((await fetch(owned.origin + '/api/beeftv/yue2/status')).status, 403);
  parent = http.createServer((req, res) => {
    res.setHeader('Content-Type','text/html');
    const launch = owned.ticket('http://127.0.0.1:' + parent.address().port);
    res.end(`<html><body style="margin:0"><form method="post" action="${launch.studioUrl}/__session" target="studio"><input name="ticket" value="${launch.ticket}"></form><iframe name="studio" style="width:100vw;height:100vh;border:0"></iframe><script>document.querySelector('form').submit();document.querySelector('form').hidden=true;</script></body></html>`);
  });
  await new Promise(resolve => parent.listen(0, '127.0.0.1', resolve));
  browser = await puppeteer.launch({ executablePath: process.env.HYPERFRAMES_BROWSER_PATH, headless: true });
  const page = await browser.newPage();
  page.on('pageerror', error => errorEvents.push(error.message));
  page.on('response', response => {
    const u = new URL(response.url());
    if (u.pathname.includes('/yue2') || u.pathname.endsWith('.wav') || u.pathname.includes('patch-element')) requests.push([response.request().method(), u.pathname, response.status()]);
  });
  await page.evaluateOnNewDocument(() => {
    const original = HTMLMediaElement.prototype.play;
    window.yue2TestAuditions = [];
    HTMLMediaElement.prototype.play = function(...args) {
      if (this instanceof HTMLAudioElement && this.src.includes('/assets/library/')) {
        this.addEventListener('playing', () => window.yue2TestAuditions.push(this.src), { once:true });
      }
      return original.apply(this, args);
    };
  });
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto('http://127.0.0.1:' + parent.address().port);
  let frame;
  for (let attempt = 0; attempt < 80; attempt++) {
    frame = page.frames().find(item => item.url().startsWith(owned.origin));
    if (frame && await frame.$('.bf-library')) break;
    await delay(250);
  }
  assert.ok(frame && await frame.$('.bf-library'), errorEvents.join('; '));
  const clickButton = async (within, label) => {
    await frame.waitForFunction((selector, content) => [...document.querySelectorAll(selector)].some(button =>
      button.textContent.trim() === content && !button.disabled), { timeout:12000 }, within, label);
    const handle = (await frame.evaluateHandle((selector, content) => [...document.querySelectorAll(selector)].find(button =>
      button.textContent.trim() === content && !button.disabled), within, label)).asElement();
    assert.ok(handle, label);
    await handle.click();
  };
  await clickButton('.bf-library-tabs button', '素材库');
  await clickButton('.bf-library-categories button', '音频');
  await clickButton('.bf-sub-pills button', '配乐');
  const panel = '.bf-yue-music';
  await frame.waitForFunction(() => document.querySelector('.bf-yue-music')?.textContent.includes('尚未就绪'), { timeout:12000 });
  assert.ok(await frame.$(panel + ' textarea') === null);
  log('notReadyPanel', { unauthenticatedStatus: 403, UI: '未就绪、只显示重新检查' });
  await fs.writeFile(path.join(dir, 'yue2-runtime.json'), JSON.stringify({ runner, model:'m-a-p/YuE2-3B' }), { mode: 0o600 });
  await clickButton(panel+' button', '重新检查');
  await frame.waitForSelector(panel + ' textarea', { timeout:12000 });
  await frame.type(panel+' textarea', prompt);
  await frame.select(panel+' select', '20');
  const startResponse = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/yue2/jobs') && response.request().method() === 'POST', { timeout:12000 });
  await clickButton(panel+' button', '生成纯配乐');
  const response = await startResponse;
  assert.equal(response.status(), 202);
  const started = await response.json();
  await frame.waitForFunction(() => document.querySelector('.bf-yue-music [role="status"]')?.textContent.includes('正在'), { timeout:12000 });
  const progress = await frame.$eval(panel+' [role="status"]', node => node.textContent);
  assert.equal(await frame.$eval(panel+' textarea', node => node.disabled), true);
  log('running', { status:started.job.status, progress, expectedSeconds:20, fixtureOnly:true });
  await frame.waitForFunction(() => document.querySelector('.bf-yue-music')?.textContent.includes('3.0 秒'), { timeout:18000 });
  const job = await gateway.music.find(edit.editId, started.job.id);
  assert.equal(job.status, 'complete');
  assert.equal(job.duration, 3);
  assert.deepEqual(await fs.readFile(path.join(work,job.file)), await fs.readFile(fixture));
  assert.equal((await store.state(edit.editId)).revision, first.revision+1);
  const before = parseHTML(await fs.readFile(path.join(work,'index.html'),'utf8')).document;
  assert.equal(before.querySelectorAll('audio.clip').length, 0);
  log('completeAsset', { status:job.status, duration:job.duration, exactWav:true, autoPlaced:false });
  await clickButton(panel+' button', '试听');
  await frame.waitForFunction(name => window.yue2TestAuditions?.some(url => url.endsWith(name)), { timeout:10000 }, job.file);
  assert.equal(await frame.$eval(panel+' button[aria-label="停止试听 YuE2 配乐"]', button => button.getAttribute('aria-pressed')), 'true');
  await clickButton(panel+' button', '停止');
  assert.equal(await frame.$eval(panel+' button[aria-label="试听 YuE2 配乐"]', button => button.getAttribute('aria-pressed')), 'false');
  log('audition', { mediaPlayingEvent:true, canStop:true, previewFetch: requests.filter(([,uri,status])=>uri.endsWith('.wav') && [200,206].includes(status)).length });
  await clickButton(panel+' button', '加入时间线');
  let audio;
  for (let attempt = 0; attempt < 50; attempt++) {
    const doc = parseHTML(await fs.readFile(path.join(work,'index.html'),'utf8')).document;
    audio = [...doc.querySelectorAll('audio.clip')].find(clip => clip.getAttribute('src') === job.file);
    if (audio) break;
    await delay(200);
  }
  assert.ok(audio, 'Generated WAV did not become timeline audio');
  assert.equal(audio.getAttribute('data-label'), job.label);
  const clipId = audio.id || audio.getAttribute('data-hf-id');
  const track = Number(audio.getAttribute('data-track-index'));
  assert.ok(Number.isInteger(track) && track > 0, String(track));
  log('timelineAudio', { track, clipId, source:job.file });
  await clickButton('.bf-header-actions button', '属性');
  await frame.waitForFunction(() => document.querySelector('.bf-header-actions button[title="显示或收起片段属性"]')?.getAttribute('aria-pressed') === 'true');
  await frame.waitForFunction(() => document.querySelectorAll('[data-clip]').length >= 2, { timeout:12000 });
  const clipElements = await frame.$$('[data-clip]');
  for (const el of clipElements) {
    const label = await el.evaluate(node => node.textContent + ' ' + (node.getAttribute('title') ?? '') + ' ' + (node.getAttribute('aria-label') ?? ''));
    if (/YuE2|\.wav/i.test(label)) { await el.click(); break; }
  }
  const selected = await frame.evaluate(() => {
    const state = window.__BeeftvEditor.player.getState();
    return state.elements.find(clip => clip.key === state.selectedElementId)?.label;
  });
  assert.equal(selected, job.label);
  await clickButton('.bf-inspector-tabs button', '声音');
  const volumeSel = 'input[aria-label="片段音量（百分比）"]';
  await frame.waitForSelector(volumeSel);
  const oldVolume = await frame.$eval(volumeSel, node => Number(node.value));
  assert.equal(oldVolume, 100);
  await frame.click(volumeSel);
  await page.keyboard.press('End');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace');
  await page.keyboard.type('25');
  const entered = await frame.$eval(volumeSel, node => ({ value: node.value, focused: node === document.activeElement }));
  assert.deepEqual(entered, { value: '25', focused: true });
  await page.keyboard.press('Enter');
  await frame.waitForFunction(() => document.querySelector('.bf-inspector [role="status"]')?.textContent === '已保存', { timeout: 12000 });
  let committedVolume;
  for (let attempt=0;attempt<60;attempt++) {
    const d=parseHTML(await fs.readFile(path.join(work,'index.html'),'utf8')).document;
    committedVolume = [...d.querySelectorAll('audio.clip')].find(n=>n.getAttribute('src')===job.file)?.getAttribute('data-volume');
    if (committedVolume === '0.25') break;
    await delay(150);
  }
  assert.equal(committedVolume, '0.25');
  log('editableVolume', { percentage:25, savedGain:committedVolume });
  if (process.env.YUE2_FIXTURE_EXPORT === '1') {
    const req = await owned.render({ operationId: 'yue2-ui-export', expectedRevision:(await store.state(edit.editId)).revision,
      fps:30,quality:'draft' });
    let output;
    for (let i=0;i<160;i++) {
      output = await savedExport(store,edit.editId,req.result.exportId);
      if (['complete','failed','cancelled'].includes(output.summary.status)) break;
      await delay(250);
    }
    assert.equal(output.summary.status,'complete',output.summary.error);
    const level = async file => {
      const { stderr } = await run(ffmpeg, ['-nostdin','-hide_banner','-v','info','-ss','0.3','-i',file,'-t','1','-vn','-af','volumedetect','-f','null','-']);
      return Number(/mean_volume: ([-\d.]+) dB/.exec(stderr)?.[1]);
    };
    const [input, result] = await Promise.all([fixture, output.file].map(level));
    assert.ok(Math.abs((result-input)-20*Math.log10(.25)) < 1.0, JSON.stringify({input,result}));
    log('renderedVolume', { inputDbFS:input, exportedDbFS:result, deltaDb:Number((result-input).toFixed(1)) });
  }
  assert.deepEqual(errorEvents,[]);
  log('PASS', { timelineRevision:(await store.state(edit.editId)).revision });
} catch (error) {
  log('FAILED', { error: error.stack, errorEvents, requests });
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (parent) { parent.closeAllConnections(); await new Promise(resolve=>parent.close(resolve)); }
  await gateway.close();
  await fs.rm(dir,{ recursive:true, force:true });
}
