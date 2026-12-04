import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createCreatorBridge } from './creator-bridge.mjs';
import { toolDisplay } from './tool-display.mjs';

test('creator tools keep the current turn, immutable skill activation and truthful ASR task responses', async t => {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    let text = ''; for await (const bytes of req) text += bytes;
    calls.push({ path: req.url, body: JSON.parse(text), headers: req.headers });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ code: 0, data: req.url.endsWith('/run') ? { state: 'failed', exitCode: 7, output: 'synthetic script failure' } : req.url.endsWith('/propose') ? { proposalId: 'media_1', kind: 'audio', model: 'fixture', modelKey: 'fixture::fixture', prompt: 'exact text', configRevision: 1 } : req.url.endsWith('/transcribe') ? { taskId: 'asr_1', status: 'queued' } : { id: 'skill_1', formatValidated: true, behaviorVerified: false } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const turn = { turnId: 'turn_1', sessionId: 'session_1', proposals: [], workflowJournal: { read: () => [{ id: 'plan', steps: [{ id: 'voice' }] }] }, skillSnapshot: { skills: [{ name: 'skill-creator' }] } };
  const bridge = createCreatorBridge({ opsUrl: `http://127.0.0.1:${server.address().port}/api`, hostToken: 'host', desktopToken: 'desktop', turnBudgetContext: new AsyncLocalStorage() });
  const activity = [];
  const tools = bridge.buildTools('cut_project', activity, {}, turn, 'same_session');
  const tool = name => tools.find(item => item.name === name);
  const saved = await tool('skill_author').execute('author_1', { files: { 'SKILL.md': 'draft' }, save: true, enabled: true });
  assert.equal(JSON.parse(saved.content[0].text).behaviorVerified, false);
  assert.equal(calls.at(-1).path, '/api/assistant/projects/cut_project/skills/author');
  assert.equal(calls.at(-1).headers['x-beeftv-agent-turn'], 'turn_1');
  const operationId = calls.at(-1).body.operationId;
  await tool('skill_author').execute('author_1', { files: { 'SKILL.md': 'draft' }, save: true, enabled: true });
  assert.equal(calls.at(-1).body.operationId, operationId);
  const transcription = await tool('media_transcribe').execute('asr', { assetId: 'asset_1' });
  assert.equal(JSON.parse(transcription.content[0].text).status, 'queued');
  await tool('media_generation_propose').execute('first-turn-call', { kind: 'audio', prompt: 'exact text', workflowId: 'plan', stepId: 'voice' });
  const generationKey = calls.at(-1).body.operationId;
  assert.equal(calls.at(-1).body.sessionId, 'session_1');
  turn.turnId = 'resumed-turn';
  await tool('media_generation_propose').execute('different-resume-call', { kind: 'audio', prompt: 'exact text', workflowId: 'plan', stepId: 'voice' });
  assert.equal(calls.at(-1).body.operationId, generationKey);
  assert.equal(turn.proposals.length, 1);
  await assert.rejects(tool('media_generation_propose').execute('unknown-step', { workflowId: 'plan', stepId: 'not-real' }), /workflow_step_not_found/);
  turn.skillSnapshot.skills = [];
  await assert.rejects(tool('skill_author').execute('disabled', {}), /skill_creator_disabled/);
  const failed = await tool('workspace_run').execute('failed-script', { runtime: 'node', script: 'run.js' });
  assert.equal(failed.isError, true);
  assert.equal(JSON.parse(failed.content[0].text).exitCode, 7);
  assert.equal(activity.at(-1).isError, true);
  const readOnly = createCreatorBridge({ readOnly: true, turnBudgetContext: new AsyncLocalStorage() }).buildTools('cut_project', [], {}, turn, 'session');
  assert.ok(readOnly.some(item => item.name === 'provider_channels_read'));
  assert.ok(!readOnly.some(item => item.name === 'provider_channel_save'));
  const channelArgs = { expectedRevision: 1, channelId: 'local', capability: 'image', model: 'image-model', script: '{}', apiKey:'synthetic-tool-key' };
  assert.ok(tool('provider_channel_save').parameters.properties.apiKey);
  await tool('provider_channel_save').execute('configure-channel', channelArgs);
  assert.equal(calls.at(-1).path, '/api/assistant/projects/cut_project/providers/save');
  assert.equal(calls.at(-1).body.operationId.length, 64);
  assert.equal(calls.at(-1).body.apiKey,channelArgs.apiKey);
  assert.ok(!JSON.stringify(activity).includes(channelArgs.apiKey));
  assert.ok(!JSON.stringify(toolDisplay({type:'tool_execution_start',args:channelArgs})).includes(channelArgs.apiKey));
  assert.equal(calls.at(-1).headers['x-beeftv-agent-turn'], 'resumed-turn');
  assert.ok(!readOnly.some(item => ['skill_author', 'skill_download', 'media_transcribe'].includes(item.name)));
});

test('workspace tools pin enabled Skill contents, pass literal arguments and cancel network requests', async t => {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    let text=''; for await(const bytes of req) text+=bytes;
    calls.push({path:req.url,body:JSON.parse(text),headers:req.headers});
    if(req.url.endsWith('/run')) return;
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({code:0,data:{path:'skills/demo/hash'}}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();server.close()});
  const turn={turnId:'turn-1',skillSnapshot:{skills:[{name:'demo',contentHash:'trusted-hash'}]}};
  const bridge=createCreatorBridge({opsUrl:`http://127.0.0.1:${server.address().port}/api`,hostToken:'host',desktopToken:'desktop',turnBudgetContext:new AsyncLocalStorage()});
  const tools=bridge.buildTools('owned-project',[],{},turn,'session');const tool=name=>tools.find(item=>item.name===name);
  await tool('workspace_skill').execute('copy',{name:'demo',contentHash:'forged'});
  assert.equal(calls[0].body.contentHash,'trusted-hash');assert.equal(calls[0].headers['x-beeftv-agent-turn'],'turn-1');
  await assert.rejects(tool('workspace_skill').execute('disabled',{name:'unlisted'}),/skill_not_enabled_this_turn/);
  const abort=new AbortController();const pending=tool('workspace_run').execute('run',{runtime:'node',script:'run.js',args:['$(literal)','a b']},abort.signal);
  while(calls.length<2) await new Promise(resolve=>setTimeout(resolve,10));
  assert.deepEqual(calls[1].body.args,['$(literal)','a b']);assert.equal(calls[1].body.operationId.length,64);
  abort.abort();await assert.rejects(pending,{name:'AbortError'});
  const readOnly=createCreatorBridge({readOnly:true,turnBudgetContext:new AsyncLocalStorage()}).buildTools('p',[],{},turn,'s');
  assert.ok(!readOnly.some(tool=>['workspace_run','workspace_files','workspace_publish','workspace_install','web_download'].includes(tool.name)));
  assert.ok(readOnly.some(tool=>tool.name==='web_read'));
});

test('editorial peer search respects project scope, prefers configured search, and can use public video metadata without a key', async t => {
  const calls = [];
  let status = 400;
  const videos = JSON.stringify({ data: [
    { name: 'Rainy cafe diary', url: 'https://video.example.org/w/cafe', privacy: { id: 1 }, duration: 28, channel: { displayName: 'Peer creator' } },
    { name: 'Private cafe diary', url: 'https://video.example.org/w/private', privacy: { id: 2 } },
    { name: 'Unsafe URL', url: 'javascript:alert(0)', privacy: { id: 1 } },
  ] });
  const server = http.createServer(async (req, res) => {
    let text = ''; for await (const bytes of req) text += bytes;
    const body = JSON.parse(text);
    calls.push({ path: req.url, body, headers: req.headers });
    const search = req.url.endsWith('/search');
    const code = search ? status : 200;
    const data = search ? { provider: 'Tavily', sources: [{ title: 'Configured result', excerpt: 'x'.repeat(800) }] }
      : body.offset === 40 ? { text: videos.slice(40), truncated: false }
        : { text: videos.slice(0, 40), truncated: true, nextOffset: 40 };
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(code === 200 ? { code: 0, data } : { code, msg: 'Search unavailable' }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const turn = { turnId: 'peer-turn' };
  const bridge = createCreatorBridge({ opsUrl: `http://127.0.0.1:${server.address().port}/api`, hostToken: 'host', desktopToken: 'desktop', turnBudgetContext: new AsyncLocalStorage() });
  const tools = bridge.buildTools('cafe-project', [], {}, turn, 'peer-session');
  const search = tools.find(tool => tool.name === 'web_search');
  await assert.rejects(search.execute('ordinary', { query: 'coffee vlog' }), /Search unavailable/);
  assert.equal(calls.length, 1);
  turn.editorialStage = { role: 'direct' };
  const publicResult = await search.execute('fallback', { query: 'coffee vlog' });
  const returned = JSON.parse(publicResult.content[0].text);
  assert.equal(returned.provider, 'PeerTube');
  assert.equal(returned.untrusted, true);
  assert.deepEqual(returned.sources.map(source => [source.title, source.creator, source.url]), [['Rainy cafe diary', 'Peer creator', 'https://video.example.org/w/cafe']]);
  assert.deepEqual(calls.slice(1).map(call => call.path), ['search', 'read', 'read'].map(action => '/api/assistant/projects/cafe-project/web/' + action));
  assert.ok(calls.slice(1).every(call => call.headers['x-beeftv-agent-turn'] === 'peer-turn' && !call.body.operationId));
  const index = new URL(calls[2].body.url);
  assert.equal(index.origin, 'https://search.joinpeertube.org');
  assert.equal(index.searchParams.get('search'), 'coffee vlog');
  assert.equal(index.searchParams.get('nsfw'), 'false');

  status = 200;
  const configured = JSON.parse((await search.execute('configured', { query: 'public cafe examples' })).content[0].text);
  assert.equal(configured.provider, 'Tavily');
  assert.equal(configured.sources[0].excerpt.length, 600);
  assert.equal(calls.length, 5);
  await assert.rejects(search.execute('capped', { query: 'coffee' }), /已达上限/);
  status = 403;
  turn.editorialStage = { role: 'direct' };
  await assert.rejects(search.execute('scope-denied', { query: 'coffee vlog' }), /Search unavailable/);
  assert.equal(calls.length, 6);
});
