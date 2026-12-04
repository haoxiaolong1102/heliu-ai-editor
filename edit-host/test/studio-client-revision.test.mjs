import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseHTML, DOMParser } from 'linkedom';

const script = readFileSync(new URL('../studio-client.js', import.meta.url), 'utf8');
const origin = 'http://127.0.0.1:5542';
const index = '/api/projects/edit_fixture/files/index.html';
const source = '<main id="main" data-composition-id="main" data-width="1920" data-height="1080" data-duration="2"><div class="clip" id="shot" data-start="0"></div></main>';

function fixture() {
  const { document, Event } = parseHTML('<!doctype html><html><head></head><body></body></html>');
  const messages = [], requests = [], notifications = [];
  const replies = new Map();
  const listeners = new Map();
  const parent = { postMessage(message) { messages.push(message); } };
  const location = { href: origin, origin, reload() { assert.fail('already synchronized timeline reloaded'); } };
  const window = {
    __BEEFTV_EDIT__: { revision: 4, editId: 'edit_fixture', parentOrigin: origin },
    __BeeftvEditor: {
      notifyFileChange: change => notifications.push(change),
      player: { getState: () => ({ duration: 2, elements: [{ id: 'shot', start: 0 }] }) },
    },
    async fetch(input) {
      const url = new URL(input, origin);
      requests.push(url.pathname);
      return replies.get(url.pathname)?.(url) ?? new Response(JSON.stringify({ content: source, version: 'fixture' }),
        { headers: { 'X-Beeftv-Edit-Revision': '4' } });
    },
    addEventListener(type, listener) { listeners.set(type, listener); },
    setTimeout,
  };
  vm.runInNewContext(script, { window, document, localStorage: {}, parent, location,
    HTMLAnchorElement: class { click() {} }, MutationObserver: class { observe() {} }, DOMParser, URL, Request, Headers, crypto });
  return {
    window, requests, messages, notifications, replies,
    ready: () => document.dispatchEvent(new Event('DOMContentLoaded')),
    refresh: minimumRevision => listeners.get('message')({ origin, source: parent,
      data: { type: 'beeftv:edit-context', editId: 'edit_fixture', minimumRevision } }),
  };
}

test('startup and repeated native media reads report only distinct committed revisions', async () => {
  const state = fixture();
  state.ready();
  await Promise.all(Array.from({ length: 120 }, () => state.window.fetch('/api/projects/edit_fixture/waveform/movie.mp4')));
  assert.equal(state.requests.filter(path => path === index).length, 0);
  assert.deepEqual(state.messages.filter(event => event.type === 'beeftv:edit-state').map(event => event.revision), [4]);
  state.replies.set('/api/remote', () => new Response('', { headers: { 'X-Beeftv-Edit-Revision': '99' } }));
  await state.window.fetch('https://test.example/api/remote');
  state.replies.set(index, () => new Response('', { headers: { 'X-Beeftv-Edit-Revision': '5' } }));
  await state.window.fetch(index);
  assert.deepEqual(state.messages.filter(event => event.type === 'beeftv:edit-state').map(event => event.revision), [4, 5]);
});

test('overlapping file synchronization shares the current version and discards old source', async () => {
  const state = fixture();
  let finishOld;
  let hits = 0;
  state.replies.set(index, () => ++hits === 1 ? new Promise(resolve => { finishOld = resolve; })
    : new Response(JSON.stringify({ content: source, version: 'fresh' }), { headers: { 'X-Beeftv-Edit-Revision': '5' } }));
  const old = state.window.__BeeftvSyncFromDisk();
  const sameVersion = state.window.__BeeftvSyncFromDisk();
  assert.equal(old, sameVersion);
  await state.refresh(5);
  finishOld(new Response(JSON.stringify({ content: source, version: 'old' }), { headers: { 'X-Beeftv-Edit-Revision': '4' } }));
  await old;
  assert.equal(hits, 2);
  assert.deepEqual(state.notifications.map(event => event.version), ['fresh']);
});
