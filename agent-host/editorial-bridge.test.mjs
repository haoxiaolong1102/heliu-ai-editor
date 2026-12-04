import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createEditBridge } from './edit-bridge.mjs';
import { createHyperframesBridge } from './hyperframes-bridge.mjs';
import { createTurnBudget } from './request-budget.mjs';

async function serverFixture(t, callback) {
  const server = createServer(async (request, response) => {
    let body = ''; for await (const part of request) body += part;
    try { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ code: 0, data: await callback(request, JSON.parse(body || '{}')) })); }
    catch (error) { response.statusCode = 500; response.end(JSON.stringify({ code: 500, msg: error.message })); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return `http://127.0.0.1:${server.address().port}`;
}
const context = () => ({ turnId: 'turn-live', workspaceContext: { mode: 'edit', projectId: 'owned', editId: 'current' }, editRevision: 7, skillSnapshot: { skills: [{ name: 'hyperframes', version: '0.8.130' }] } });

test('actual HTTP read boundary and silences keep current revision, project scope and turn headers', async t => {
  const requests = [];
  const url = await serverFixture(t, (request, body) => {
    requests.push({ path: request.url, body, headers: request.headers });
    if (request.url.endsWith('/read')) return { revision: 7, content: body.file === 'index.html' ? '<main>latest 48 seconds</main>' : '<h1>nested scene</h1>' };
    if (request.url.endsWith('/hyperframes/context')) return { projectId: 'owned', editId: 'current', revision: 7, duration: 48, clips: [{ tag: 'div', source: 'scene.html' }] };
    if (request.url.endsWith('/delivery-check')) return { revision: 7, export: { status: 'checked', exportId: body.exportId } };
    return { revision: 7, file: body.file, timelineIntervals: [{ start: 20, end: 21 }], sourceIntervals: [{ start: 90, end: 91 }] };
  });
  const bridge = createEditBridge({ opsUrl: url, hostToken: 'test-host', desktopToken: 'test-desktop', turnBudgetContext: new AsyncLocalStorage() });
  const turn = context();
  const snapshot = await bridge.readSnapshot('owned', turn);
  assert.equal(snapshot.duration, 48);
  assert.deepEqual(Object.keys(snapshot.fileHashes), ['index.html', 'scene.html']);
  const tools = bridge.buildTools('owned', [], {}, turn, 'official-session');
  const tool = tools.find(tool => tool.name === 'edit_silences');
  const data = JSON.parse((await tool.execute('measure', { file: 'voice.mp4', minDuration: 0.4 })).content[0].text);
  assert.equal(requests.at(-1).body.expectedRevision, 7);
  assert.equal(data.timelineIntervals[0].start, 20);
  const deliveryCheck = tools.find(tool => tool.name === 'edit_delivery_check');
  const qc = JSON.parse((await deliveryCheck.execute('delivery', { exportId: 'export_this' })).content[0].text);
  assert.deepEqual(requests.at(-1).body, { expectedRevision: 7, exportId: 'export_this' });
  assert.equal(qc.export.exportId, 'export_this');
  assert.ok(requests.every(item => item.headers['x-beeftv-agent-turn'] === 'turn-live' && item.headers['x-beeftv-agent-token'] === 'test-host' && item.path.includes('/edit-projects/owned/edits/current/')));
});

test('fresh read refuses mismatched scene/timeline revisions instead of silently taking stale state', async t => {
  const url = await serverFixture(t, request => request.url.endsWith('/read') ? { revision: 7, content: '<main />' } : { revision: 8, clips: [] });
  const bridge = createEditBridge({ opsUrl: url, turnBudgetContext: new AsyncLocalStorage() });
  await assert.rejects(bridge.readSnapshot('owned', context()), /revision_conflict/);
});

test('native export wait checks the exact selected variant amid older completed exports', async t => {
  let reads = 0;
  const url = await serverFixture(t, (_request, body) => {
    assert.equal(body.waitSeconds, undefined);
    reads++;
    return [{ exportId: 'old', inputRevision: 1, status: 'complete' }, { exportId: 'other-layout', inputRevision: 7, status: 'complete' },
      { exportId: 'new', inputRevision: 7, status: reads > 1 ? 'complete' : 'rendering' }];
  });
  const budgets = new AsyncLocalStorage();
  const bridge = createHyperframesBridge({ opsUrl: url, turnBudgetContext: budgets });
  const tool = bridge.buildTools('owned', [], {}, context(), 'session').find(tool => tool.name === 'hyperframes_exports');
  const budget = createTurnBudget({ maxToolSteps: 1 });
  const result = await budgets.run(budget, () => tool.execute('poll', { exportId: 'new', waitSeconds: 1 }));
  assert.equal(reads, 2);
  assert.deepEqual(JSON.parse(result.content[0].text), [{ exportId: 'new', inputRevision: 7, status: 'complete' }]);
  assert.equal(budget.toolSteps, 1);
});

test('native export wait is cancellable', async t => {
  const url = await serverFixture(t, () => [{ inputRevision: 7, status: 'rendering' }]);
  const bridge = createHyperframesBridge({ opsUrl: url, turnBudgetContext: new AsyncLocalStorage() });
  const tool = bridge.buildTools('owned', [], {}, context(), 'session').find(tool => tool.name === 'hyperframes_exports');
  const started = Date.now();
  await assert.rejects(tool.execute('poll', { waitSeconds: 30 }, AbortSignal.timeout(50)));
  assert.ok(Date.now() - started < 1000);
});
