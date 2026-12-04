import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createReadStream } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { createProjectStore } from '../edit-host/project-store.mjs';
import { createStudioGateway } from '../edit-host/studio-gateway.mjs';
import { createLibraryMedia } from '../edit-host/library-media.mjs';
import { initializeProject } from '../edit-host/starter.mjs';

const { launch } = createRequire(new URL('../edit-host/package.json', import.meta.url))('puppeteer-core');
assert.ok(process.env.HYPERFRAMES_BROWSER_PATH, 'Set HYPERFRAMES_BROWSER_PATH to a local Chrome executable');
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mengyang-media-pool-'));
const store=createProjectStore(path.join(dir,'editor'));
const gateway=createStudioGateway(store);
const run=promisify(execFile);
const ffmpeg=process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
let browser, server;
try{
  const edit=await store.ensure('pool-smoke');
  await initializeProject(store.workDir(edit.editId));
  const media = createLibraryMedia(store,gateway);
  const known=[
    {title:'Clip2.mp4',seconds:2,color:'steelblue'},
    {title:'Clip12.mp4',seconds:4,color:'seagreen'},
    {title:'Voice2.wav',seconds:3},
  ];
  const importedFiles = [];
  let revision=0;
  for (const [index,asset] of known.entries()){
    const file=path.join(dir,asset.title);
    const audio = !asset.color;
    await run(ffmpeg,['-v','error','-f','lavfi','-i',audio ? 'sine=frequency=440:duration=3' : `color=${asset.color}:s=320x180:r=30:d=${asset.seconds}`,
      ...(audio? ['-c:a','pcm_s16le']: ['-c:v','libx264','-pix_fmt','yuv420p']),file]);
    const result=await media.importMedia(edit.editId,{assetId:'pool-asset-'+index,resourceId:'pool-resource-'+index,
      title:asset.title,sourceFileName:asset.title,kind:audio?'audio':'video',mimeType:audio?'audio/wav':'video/mp4',
      ...(audio ? {} : {width:320,height:180}),size:(await fs.stat(file)).size,durationMs:asset.seconds*1000,
      expectedRevision:revision,operationId:'pool_import_'+index,addToTimeline:false},createReadStream(file));
    revision=result.revision;
    assert.equal(result.result.clipId,null);
    importedFiles.push(result.result.file);
  }
  const owned=await gateway.open(edit.editId);
  assert.equal((await fetch(owned.origin + '/api/beeftv/media-pool-folders')).status, 403);
  server=http.createServer((_request,response)=>{
    const win=owned.ticket('http://127.0.0.1:'+server.address().port);
    response.setHeader('Content-Type','text/html');
    response.end(`<html><body style="margin:0"><form action="${win.studioUrl}/__session" method="post" target="studio"><input name="ticket" value="${win.ticket}"></form><iframe name="studio" style="width:100vw;height:100vh;border:0"></iframe><script>document.querySelector("form").submit();document.querySelector("form").hidden=true;</script></body></html>`);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  browser=await launch({headless:true,executablePath:process.env.HYPERFRAMES_BROWSER_PATH});
  const page=await browser.newPage();
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.setViewport({width:1440,height:900});
  if (process.env.POOL_SMOKE_NATIVE_SESSION === '1') {
    const ticket = owned.ticket('wails://wails');
    const launched = await fetch(ticket.studioUrl + '/__session', { method: 'POST', redirect: 'manual',
      headers: { Origin: 'null' }, body: new URLSearchParams({ ticket: ticket.ticket }) });
    assert.equal(launched.status, 303);
    await page.goto(new URL(launched.headers.get('location'), owned.origin).href);
  } else {
    await page.goto('http://127.0.0.1:' + server.address().port);
  }
  let frame;
  for(let attempt=0;attempt<90;attempt++){
    frame=page.frames().find(item=>item.url().startsWith(owned.origin));
    if(frame && await frame.$('.bf-pool-view'))break;
    await delay(250);
  }
  assert.ok(frame && await frame.$('.bf-pool-view'),errors.join('; '));
  const click = async (selector, text) => {
    const item=(await frame.evaluateHandle((selector,text)=>[...document.querySelectorAll(selector)].find(el=>el.textContent===text),selector,text)).asElement();
    assert.ok(item,text);
    await item.click();
  };
  const order=()=>frame.$$eval('.bf-pool-pictures .bf-media-name',items=>items.map(el=>el.textContent));
  await frame.waitForFunction(()=>document.querySelector('.bf-pool-pictures .bf-media-name')?.textContent==='Clip2.mp4');
  assert.deepEqual(await order(),['Clip2.mp4','Clip12.mp4']);
  await frame.waitForFunction(()=>document.querySelectorAll('.bf-pool-pictures [data-source-duration]').length===2);
  assert.deepEqual(await frame.$$eval('.bf-pool-pictures [data-source-duration]',items=>items.map(el=>Number(el.dataset.sourceDuration))),[2,4]);
  await frame.waitForFunction(()=>[...document.querySelectorAll('.bf-media-cover img')].every(image=>image.complete && image.naturalWidth>0));
  await frame.waitForFunction(()=>document.querySelectorAll('.bf-pool-wave i').length===24);
  assert.equal(await frame.$eval('.bf-pool-audio [data-source-duration]',node=>Number(node.dataset.sourceDuration)),3);
  assert.ok(await frame.$eval('.bf-pool-wave',node=>[...node.children].some(child=>parseInt(child.style.height)>0)));
  const pictures = '.bf-pool-pictures';
  const columns=()=>frame.$eval(pictures,box=>getComputedStyle(box).gridTemplateColumns.split(' ').length);
  assert.equal(await columns(),2);
  await click('.bf-pool-view button','列表');
  await frame.waitForSelector(pictures+'[data-view="list"]');
  assert.equal(await columns(),1);
  await frame.select('select[aria-label="素材排序"]','name-desc');
  assert.deepEqual(await order(),['Clip12.mp4','Clip2.mp4']);
  await frame.select('select[aria-label="素材排序"]','recent');
  assert.deepEqual(await order(),['Clip12.mp4','Clip2.mp4']);
  await frame.type('input[aria-label="搜索素材名称"]','clip2');
  await frame.waitForFunction(()=>document.querySelectorAll('.bf-pool-pictures .bf-media-item').length===1);
  assert.deepEqual(await order(),['Clip2.mp4']);
  const input=await frame.$('input[aria-label="搜索素材名称"]');
  await input.focus();
  for(let i=0;i<5;i++)await page.keyboard.press('Backspace');
  await click('.bf-pool-types button','音频');
  assert.equal(await frame.$(pictures),null);
  await frame.waitForSelector('.bf-pool-audio[data-view="list"]');
  await click('.bf-pool-types button','全部');
  await click('.bf-pool-view button','网格');
  await frame.waitForSelector(pictures+'[data-view="grid"]');
  assert.equal(await columns(),2);
  const dialog = '.bf-pool-folder-dialog[open]';
  const folderButtons = '.bf-pool-folders .bf-bin-actions button';
  const folderNav = '.bf-pool-folder-nav button';
  await frame.waitForFunction(() => [...document.querySelectorAll('.bf-pool-folders .bf-bin-actions button')]
    .some(button => button.textContent === '新建文件夹' && !button.disabled));
  await click(folderButtons, '新建文件夹');
  await frame.waitForSelector(dialog);
  await frame.type(dialog + ' input', '实拍素材');
  await click(dialog + ' button', '创建');
  await frame.waitForFunction(() => document.querySelector('.bf-pool-folder-nav button[aria-pressed="true"]')?.textContent === '实拍素材');
  await click(folderButtons, '重命名');
  await frame.waitForSelector(dialog);
  await frame.click(dialog + ' input');
  await page.keyboard.press('End');
  for (let i = 0; i < '实拍素材'.length; i++) await page.keyboard.press('Backspace');
  await frame.type(dialog + ' input', '外景素材');
  await click(dialog + ' button', '保存');
  await frame.waitForFunction(() => document.querySelector('.bf-pool-folder-nav button[aria-pressed="true"]')?.textContent === '外景素材');
  await click(folderNav, '根目录');
  await frame.click('button[aria-label="移动素材 Clip12.mp4"]');
  await frame.waitForSelector(dialog);
  const draftFolderId = await frame.$eval(dialog + ' select', select => [...select.options].find(option => option.text === '外景素材').value);
  await frame.select(dialog + ' select', draftFolderId);
  await click(dialog + ' button', '移动');
  await frame.waitForFunction(() => !document.querySelector('button[aria-label="移动素材 Clip12.mp4"]'));
  assert.deepEqual(await order(), ['Clip2.mp4']);
  await click(folderNav, '外景素材');
  await frame.waitForSelector('button[aria-label="移动素材 Clip12.mp4"]');
  assert.deepEqual(await order(), ['Clip12.mp4']);

  await Promise.all([frame.waitForNavigation({ waitUntil: 'domcontentloaded' }), frame.evaluate(() => location.reload())]);
  await frame.waitForFunction(() => document.querySelector('.bf-pool-folder-nav button[aria-pressed="true"]')?.textContent === '根目录');
  await click(folderNav, '外景素材');
  await frame.waitForSelector('button[aria-label="移动素材 Clip12.mp4"]');
  assert.deepEqual(await order(), ['Clip12.mp4']);
  await click(folderButtons, '删除文件夹');
  await frame.waitForSelector(dialog);
  await click(dialog + ' button', '删除');
  await frame.waitForFunction(() => !document.querySelector('.bf-pool-folder-nav') && document.querySelectorAll('.bf-pool-pictures .bf-media-item').length === 2);
  assert.deepEqual((await order()).sort(), ['Clip12.mp4', 'Clip2.mp4']);
  const maintained = await Promise.all(importedFiles.map((file, index) => Promise.all([
    fs.readFile(path.join(store.workDir(edit.editId), file)), fs.readFile(path.join(dir, known[index].title)),
  ])));
  for (const [actual, original] of maintained) assert.deepEqual(actual, original);
  assert.equal((await store.state(edit.editId)).revision,revision);
  assert.deepEqual(errors,[]);
  if(process.env.POOL_SMOKE_SCREENSHOT)await page.screenshot({path:process.env.POOL_SMOKE_SCREENSHOT});
  console.log(JSON.stringify({pass:true,checks:['original filenames','decoded source durations','real posters','real waveform','grid/list','name order','registered import order','search','type filter','folder create/rename/move/reopen/delete','original media bytes','no timeline write']}));
}finally{
  await browser?.close();
  if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  await gateway.close();
  await fs.rm(dir,{recursive:true,force:true});
}
