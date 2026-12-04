import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import http from 'node:http';
import { test } from 'node:test';
import { validateToolArguments } from '@earendil-works/pi-ai';
import { createCreatorBridge } from './creator-bridge.mjs';
import { creativeBriefHandoff, creativePlanningAllows, creativePlanningPrompt, decodeCreativeBriefArguments, prepareCreativeBriefDraft, savedCreativePlanningReply, startCreativePlanning, trackCreativeEvidence } from './creative-planning.mjs';
import { streamGeminiAccount } from './gemini-account-provider.mjs';

const empty = { revision: 0, brief: null, confirmedRevision: 0, confirmedBrief: null };
const plan = { title: '等开饭', audience: '养狗的人', platform: '抖音', hook: '开饭了吗？', script: '你们看，我坐得可端正了。',
  shots: [{ id: 'waiting', description: '门口等饭', shooting: '贴近地面拍', duration: 3, fallback: '在厨房边等' }], references: [] };
const scope = (state = empty, message = '') => startCreativePlanning({ creativePlanning: true, message, workspaceContext: { mode: 'edit', creativeBrief: state } }, false);

test('planning uses saved context and limits tools; later editing receives only the confirmed script', () => {
  assert.equal(startCreativePlanning({}, false), null);
  assert.throws(() => startCreativePlanning({ creativePlanning: true }, false), { reason: 'invalid_creative_planning' });
  const state = { revision: 2, brief: { ...plan, script: '新版，待确认' }, confirmedRevision: 1, confirmedBrief: plan };
  const planning = scope(state);
  assert.equal(creativePlanningAllows('edit_assemble_timeline', planning), false);
  assert.equal(creativePlanningAllows('web_download', planning), false);
  assert.equal(creativePlanningAllows('web_search', planning), true);
  assert.equal(creativePlanningAllows('public_video_search', planning), true);
  assert.equal(creativePlanningAllows('public_video_search', null), false);
  assert.equal(creativePlanningAllows('public_video_crawl', planning), true);
  assert.equal(creativePlanningAllows('public_video_crawl', null), false);
  const crawlOnly = scope(state, '用开源爬虫采集几条 B 站宠物案例。');
  assert.equal(creativePlanningAllows('public_video_crawl', crawlOnly), true);
  assert.equal(creativePlanningAllows('public_video_search', crawlOnly), false);
  assert.equal(creativePlanningAllows('web_search', crawlOnly), false);
  assert.equal(creativePlanningAllows('web_read', crawlOnly), false);
  assert.equal(creativePlanningAllows('web_search', scope(state, '不要用爬虫，做普通搜索。')), true);
  assert.match(creativePlanningPrompt(planning, '找中文宠物案例'), /找中文宠物案例.*优先调用 public_video_crawl/);
  const douyinOnly = scope(state, '查抖音宠物作品，别走搜索索引。');
  assert.equal(douyinOnly.crawlPlatform, 'douyin');
  assert.equal(creativePlanningAllows('public_video_search', douyinOnly), false);
  assert.equal(creativePlanningAllows('creative_brief_save', planning), true);
  assert.equal(creativePlanningAllows('creative_brief_save', null), false);
  assert.match(creativePlanningPrompt(planning, '第一镜拍不到'), /新版，待确认/);
  assert.match(creativePlanningPrompt(planning, '第一镜拍不到'), /第一镜拍不到/);
  assert.match(creativeBriefHandoff(state), /v1.*你们看，我坐得可端正了。/s);
  assert.doesNotMatch(creativeBriefHandoff(state), /新版，待确认/);
  assert.equal(creativeBriefHandoff(empty), '');
});

test('Gemini concludes from a committed planning receipt without another provider request', async () => {
  const planning = scope({ ...empty, revision: 1, brief: plan });
  planning.savedBrief = { ...plan, shots: [{ ...plan.shots[0], description: '在厨房等饭' }] };
  const model = { api: 'gemini-account', provider: 'local', id: 'test' };
  let providerCalls = 0;
  const messages = [{ role: 'toolResult', toolName: 'creative_brief_save', content: [{ type: 'text', text: '{"saved":true,"revision":2}' }] }];
  const replies = [];
  for await (const event of streamGeminiAccount(model, { messages }, {}, async () => {
    providerCalls++;
    return '{"reply":"不应发起请求"}';
  }, undefined, { planningSavedReply: () => savedCreativePlanningReply(planning) })) {
    if (event.type === 'text_delta') replies.push(event.delta);
  }
  assert.equal(providerCalls, 0);
  assert.match(replies.join(''), /已更新第 1 个镜头.*在厨房等饭/);
});

test('planning retries a provider-native tool attempt by requesting the scoped editor tool', async () => {
  const model = { api: 'gemini-account', provider: 'local', id: 'test' };
  const context = { messages: [{ role: 'system', content: '', toolsAdded: [{ name: 'web_search', description: 'Research public sources', parameters: {} }] },
    { role: 'user', content: '请查一条宠物视频案例。' }] };
  const requestPrompts = [];
  const events = [];
  for await (const event of streamGeminiAccount(model, context, {}, async ({ prompt, interactiveEdit }) => {
    assert.equal(interactiveEdit, true);
    requestPrompts.push(prompt);
    if (requestPrompts.length === 1) throw Object.assign(new Error('blocked at provider'), { reason: 'gemini_tool_blocked' });
    return '{"tool":"web_search","arguments":{"query":"dog meal vlog"}}';
  }, undefined, { planning: true })) events.push(event);
  assert.equal(requestPrompts.length, 2);
  assert.match(requestPrompts[1], /own public_video_crawl, public_video_search, web_search, web_read or creative_brief_save/);
  assert.equal(events.find(event => event.type === 'toolcall_end')?.toolCall.name, 'web_search');
});

test('drafts preserve public video evidence from tool receipts, never from the model arguments', () => {
  const planning = scope();
  const url = 'https://www.youtube.com/watch?v=YEzk1UeGrwY';
  const indexedURL = 'https://www.douyin.com/video/7312345678912345678';
  trackCreativeEvidence(planning, 'public_video_search', { query: 'dog meal vlog' }, { sources: [{
    url, title: 'Dog waits for dinner', creator: 'Example creator', platform: 'youtube', publishedDate: '2025-04-01',
    discovery: 'platform_search', durationSeconds: 28, viewCount: 5428,
  }, {
    url: indexedURL, title: '小狗等开饭', creator: '犬友', platform: 'douyin', discovery: 'public_web_index',
    viewCount: 123, likeCount: 45, durationSeconds: 20,
  }] });
  const { brief } = prepareCreativeBriefDraft(planning, { brief: { ...plan, references: [
    { url, observation: '可以参考等开饭这个题材。', access: 'video', creator: 'Invented', viewCount: 1_000_000, likeCount: 500 },
    { url: indexedURL, observation: '可参考题材。', discovery: 'platform_search', viewCount: 99_999 },
  ] } });
  assert.deepEqual(brief.references[0], { url, title: 'Dog waits for dinner', creator: 'Example creator', platform: 'youtube',
    access: 'metadata', discovery: 'platform_search', publishedAt: '2025-04-01', observedAt: new Date().toISOString().slice(0, 10),
    durationSeconds: 28, viewCount: 5428, observation: '可以参考等开饭这个题材。' });
  assert.deepEqual(brief.references[1], { url: indexedURL, title: '小狗等开饭', creator: '犬友', platform: 'douyin',
    access: 'metadata', discovery: 'public_web_index', observedAt: new Date().toISOString().slice(0, 10), observation: '可参考题材。' });
  const reopened = scope({ ...empty, revision: 1, brief });
  assert.equal(prepareCreativeBriefDraft(reopened, { brief }).brief.references[0].viewCount, 5428);
  assert.equal(prepareCreativeBriefDraft(reopened, { brief }).brief.references[1].discovery, 'public_web_index');
  assert.throws(() => prepareCreativeBriefDraft(planning, { brief: { ...plan, references: [{ url: 'https://example.org/unseen', observation: '新来源' }] } }), /已核实/);
});

test('public video search checks planner scope and shares the bounded research budget', async () => {
  const turn = { turnId: 'active-research', creativePlanning: scope() };
  const bridge = createCreatorBridge({ turnBudgetContext: new AsyncLocalStorage() });
  const search = bridge.buildTools('cut_project', [], {}, turn, 'identity').find(tool => tool.name === 'public_video_search');
  assert.deepEqual(search.parameters.properties.platforms.items.enum, ['douyin', 'bilibili', 'youtube']);
  const execute = () => search.execute('test-video-search', { query: 'https://example.org' });
  await assert.rejects(execute(), { reason: 'invalid_public_video_search' });
  await assert.rejects(execute(), { reason: 'invalid_public_video_search' });
  await assert.rejects(execute(), /已达上限/);
  turn.creativePlanning = null;
  await assert.rejects(execute(), /creative_planning_tool_out_of_scope/);
});

test('official Douyin link checks only become title evidence', () => {
  const planning = scope();
  const url = 'https://www.douyin.com/video/7672196218181484617';
  trackCreativeEvidence(planning, 'public_video_crawl', { urls: [url] }, { sources: [
    { url, title: '作品原题', platform: 'douyin', discovery: 'official_embed', likeCount: 145, creator: '不可引用' },
  ] });
  const refs = prepareCreativeBriefDraft(planning, { brief: { ...plan, references: [{ url, observation: '可以借鉴日常选题' }] } }).brief.references;
  assert.equal(refs[0].discovery, 'official_embed');
  assert.equal(refs[0].likeCount, undefined);
  assert.equal(refs[0].creator, undefined);
});

test('public video crawl calls only the owned planner endpoint and keeps direct evidence over an index', async t => {
  const calls = [];
  const url = 'https://www.bilibili.com/video/BV1yUDWBvEz1/';
  const direct = { url, title: '宠物的开饭日常', creator: '原页所列作者', platform: 'bilibili',
    discovery: 'direct_crawl', durationSeconds: 45, viewCount: 16, likeCount: 1 };
  const indexed = { ...direct, title: '索引标题', creator: '索引所列作者', discovery: 'public_web_index', publishedDate: '2025-04-01' };
  const receipt = { provider: 'colly', sources: [direct], coverage: [{ platform: 'bilibili', status: 'ok', returned: 1 }] };
  const server = http.createServer(async (req, res) => {
    let text = '';
    for await (const bytes of req) text += bytes;
    calls.push({ path: req.url, body: JSON.parse(text), turn: req.headers['x-beeftv-agent-turn'] });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ code: 0, data: receipt }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const planning = scope();
  const turn = { turnId: 'direct-crawl', creativePlanning: planning };
  const bridge = createCreatorBridge({ opsUrl: `http://127.0.0.1:${server.address().port}/api`, hostToken: 'fixture',
    desktopToken: 'fixture', turnBudgetContext: new AsyncLocalStorage() });
  const crawl = bridge.buildTools('owned', [], {}, turn, 'identity').find(tool => tool.name === 'public_video_crawl');
  assert.equal(crawl.parameters.properties.query.maxLength, 100);
  assert.equal(crawl.parameters.properties.urls.maxItems, 6);
  trackCreativeEvidence(planning, 'public_video_search', {}, { sources: [indexed] });
  const body = { urls: [url], query: '小狗开饭' };
  const result = await crawl.execute('call-1', body);
  assert.deepEqual(JSON.parse(result.content[0].text), receipt);
  assert.deepEqual(calls, [{ path: '/api/assistant/projects/owned/web/crawl', body, turn: 'direct-crawl' }]);

  trackCreativeEvidence(planning, 'public_video_search', {}, { sources: [indexed] });
  trackCreativeEvidence(planning, 'web_read', { url }, { source: indexed });
  const { brief } = prepareCreativeBriefDraft(planning, { brief: { ...plan, references: [{ url, observation: '参考开饭主题。' }] } });
  assert.deepEqual(brief.references[0], { ...direct, access: 'metadata', observedAt: new Date().toISOString().slice(0, 10),
    observation: '参考开饭主题。' });
  await assert.rejects(crawl.execute('call-2', {}), /需要公开题材词或作品原链接/);
  await assert.rejects(crawl.execute('call-3', body), /已达上限/);
  turn.creativePlanning = null;
  await assert.rejects(crawl.execute('call-4', body), /creative_planning_tool_out_of_scope/);
  assert.equal(calls.length, 1);
});

test('Douyin direct mode uses the original site candidates and discloses official title-only fallback', async t => {
  const url = 'https://www.douyin.com/video/7672196218181484617';
  const calls = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const bytes of req) raw += bytes;
    const body = JSON.parse(raw);
    calls.push([req.url, body]);
    const candidate = body.query !== undefined;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ code: 0, data: {
      sources: [{ url, title: '小狗的真实日常', platform: 'douyin',
        discovery: candidate ? 'official_recent_listing' : 'official_embed' }],
      coverage: [{ platform: 'douyin', status: 'ok' }],
    } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const planning = scope(empty, '用爬虫找抖音狗狗日常，别走搜索索引。');
  const bridge = createCreatorBridge({ opsUrl: `http://127.0.0.1:${server.address().port}/api`, hostToken: 'fixture',
    turnBudgetContext: new AsyncLocalStorage(),
    crawlDouyin: async options => {
      assert.deepEqual(options.urls, [url]);
      return { sources: [], coverage: [{ status: 'unavailable', reason: '原页暂未加载。' }] };
    },
  });
  const tool = bridge.buildTools('owned', [], {}, { turnId: 'direct-crawl', creativePlanning: planning }, 'identity')
    .find(item => item.name === 'public_video_crawl');
  const result = JSON.parse((await tool.execute('call-1', { query: '狗狗日常' })).content[0].text);
  assert.equal(result.sources[0].discovery, 'official_embed');
  assert.match(result.coverage[0].reason, /原页暂未加载/);
  assert.deepEqual(calls, [
    ['/api/assistant/projects/owned/web/crawl', { platform: 'douyin', query: '狗狗日常' }],
    ['/api/assistant/projects/owned/web/crawl', { platform: 'douyin', urls: [url] }],
  ]);
});

test('brief save accepts compact model input and legacy arguments through strict typed validation', () => {
  const turn = { turnId: 'active-planning', creativePlanning: scope() };
  const bridge = createCreatorBridge({ turnBudgetContext: new AsyncLocalStorage() });
  const tool = bridge.buildTools('cut_project', [], {}, turn, 'identity').find(tool => tool.name === 'creative_brief_save');
  const validate = args => decodeCreativeBriefArguments(validateToolArguments(tool, { name: tool.name, arguments: tool.prepareArguments(args) }));
  const canonical = { brief: plan };
  const { shots, references, ...fields } = plan;
  const compact = { ...fields, shotLines: 'waiting | 3 | 门口等饭 | 贴近地面拍 | 在厨房边等', referenceLines: '' };
  assert.equal(tool.parameters.properties.brief, undefined);
  assert.equal(tool.prepareArguments(compact), compact);
  assert.deepEqual(validate(compact), canonical);
  assert.deepEqual(validate(canonical), canonical);
  assert.deepEqual(validate(plan), canonical);
  assert.deepEqual(validate({ ...plan, shots: JSON.stringify(shots), references: JSON.stringify(references) }), canonical);
  assert.deepEqual(validate({ brief: { ...plan, shots: JSON.stringify(shots) } }), canonical);
  const multiline = { brief: { ...plan, shots: [{ ...shots[0], description: '门口等饭 | 厨房等饭\n都可拍' }] } };
  assert.deepEqual(validate(multiline), multiline);
  assert.throws(() => validate({ ...plan, shots: '[{"description":"他说"马上"。"}]' }), { reason: 'invalid_creative_planning' });
  assert.throws(() => validate({ ...plan, references: '{}' }), { reason: 'invalid_creative_planning' });
  assert.throws(() => validate({ ...plan, shots: '[]' }), /Validation failed/);
  assert.throws(() => validate({ ...plan, unexpected: true }), /Validation failed/);
  assert.throws(() => validate({ ...compact, shotLines: 'waiting | 3 | 只有三列' }), /第 1 行字段数不对/);
  assert.throws(() => validate({ ...compact, shotLines: compact.shotLines.replace('3', '三秒') }), /秒数要用数字/);
  assert.throws(() => validate({ ...compact, referenceLines: 'http://example.org | 参考' }), /公开 HTTPS 地址/);
  assert.throws(() => validate({ ...compact, unexpected: true }), /Validation failed/);
});

test('a host-compiled matching receipt proceeds directly to editorial verification', async () => {
  const model = { api: 'gemini-account', provider: 'local', id: 'test' };
  const messages = [{ role: 'toolResult', toolName: 'editorial_plan', content: [{ type: 'text', text: '{"saved":true,"verificationPending":true}' }] }];
  let providerCalls = 0;
  const replies = [];
  for await (const event of streamGeminiAccount(model, { messages }, {}, async () => {
    providerCalls++;
    return '{"reply":"不应发起请求"}';
  })) if (event.type === 'text_delta') replies.push(event.delta);
  assert.equal(providerCalls, 0);
  assert.match(replies.join(''), /核对实际结果/);
});

test('scoped planner can read an explicit source, save a structured draft, then revise the same shot without another lookup', async t => {
  const calls = [];
  const userUrl = 'https://video.example.org/short';
  const canonicalUrl = 'https://www.douyin.com/video/1234';
  let current = empty;
  const server = http.createServer(async (req, res) => {
    let text = '';
    for await (const bytes of req) text += bytes;
    const body = JSON.parse(text);
    calls.push({ path: req.url, body, turn: req.headers['x-beeftv-agent-turn'] });
    res.setHeader('Content-Type', 'application/json');
    if (req.url.endsWith('/web/read')) {
      res.end(JSON.stringify({ code: 0, data: { source: { url: canonicalUrl, title: '一只小狗等晚饭' }, text: '可见说明'.repeat(60) } }));
      return;
    }
    if (!req.url.endsWith('/creative-brief/draft') || !Object.hasOwn(body, 'expectedRevision') || body.expectedRevision !== current.revision) {
      res.writeHead(409).end(JSON.stringify({ code: 409, reason: 'creative_brief_conflict', msg: '已有新版本' }));
      return;
    }
    current = { ...current, revision: current.revision + 1, brief: body.brief };
    res.end(JSON.stringify({ code: 0, data: current }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const turn = { turnId: 'one', creativePlanning: scope() };
  const bridge = createCreatorBridge({ opsUrl: `http://127.0.0.1:${server.address().port}/api`, hostToken: 'fixture', desktopToken: 'fixture', turnBudgetContext: new AsyncLocalStorage() });
  const tools = bridge.buildTools('owned', [], {}, turn, 'identity');
  const execute = (name, args) => tools.find(tool => tool.name === name).execute(`call-${name}`, args);
  const withReference = (url, draft = plan) => ({ brief: { ...draft, references: [{ url, observation: '借鉴等饭场景' }] } });

  await assert.rejects(execute('workspace_run', {}), /creative_planning_tool_out_of_scope/);
  await assert.rejects(execute('creative_brief_save', withReference('https://invented.example')), /已核实/);
  assert.equal(calls.length, 0);
  await execute('web_read', { url: userUrl });
  const { title, audience, platform, hook, script } = plan;
  const compact = { title, audience, platform, hook, script,
    shotLines: 'waiting | 3 | 门口等饭 | 贴近地面拍 | 在厨房边等', referenceLines: `${userUrl} | 借鉴等饭场景` };
  const saved = await execute('creative_brief_save', compact);
  assert.equal(JSON.parse(saved.content[0].text).revision, 1);
  assert.equal(current.brief.references[0].url, canonicalUrl);
  assert.equal(current.brief.references[0].access, 'metadata');
  assert.equal(current.brief.references[0].title, '一只小狗等晚饭');
  assert.deepEqual(Object.keys(calls[1].body), ['expectedRevision', 'brief']);
  await assert.rejects(execute('creative_brief_save', withReference(userUrl)), /每轮最多/);

  // A separate turn receives the persisted brief after reopen. No lookup is required for unchanged references.
  turn.turnId = 'two';
  turn.creativePlanning = scope(current);
  const revised = { ...plan, shots: [{ ...plan.shots[0], description: '在厨房等饭' }] };
  const next = await execute('creative_brief_save', withReference(canonicalUrl, revised));
  assert.equal(JSON.parse(next.content[0].text).revision, 2);
  assert.deepEqual(current.brief.shots[0], revised.shots[0]);
  assert.deepEqual(calls.map(call => [call.path, call.turn]), [
    ['/api/assistant/projects/owned/web/read', 'one'], ['/api/assistant/projects/owned/creative-brief/draft', 'one'], ['/api/assistant/projects/owned/creative-brief/draft', 'two'],
  ]);
  turn.creativePlanning = null;
  await assert.rejects(execute('creative_brief_save', withReference(canonicalUrl)), /creative_planning_tool_out_of_scope/);
});
