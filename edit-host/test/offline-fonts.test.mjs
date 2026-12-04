import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  injectDeterministicFontFaces,
  _clearGoogleFontCssCacheForTests,
} from '../node_modules/hyperframes/dist/chunk-WPHMNO44.js';

const logger = { info() {}, warn() {}, error() {}, debug() {} };
const document = css => `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>你的想法，现在开剪</body></html>`;

test('offline export embeds bundled Inter without trying supplemental Google faces', async () => {
  process.env.MENGYANG_OFFLINE_RENDER_FONTS = '1';
  let requests = 0;
  const html = await injectDeterministicFontFaces(document('body{font-family:Inter,sans-serif}'), {
    logger,
    fetchImpl: async () => { requests++; throw new Error('Network unavailable'); },
  });
  assert.equal(requests, 0);
  assert.match(html, /data-hyperframes-deterministic-fonts/);
  assert.match(html, /data:font\/woff2;base64,/);
  assert.match(html, /你的想法，现在开剪/);
});

test('offline export retains fallback for an unavailable non-bundled family without network', async () => {
  process.env.MENGYANG_OFFLINE_RENDER_FONTS = '1';
  let requests = 0;
  const input = document('body{font-family:"Mengyang Missing Font 89412",sans-serif}');
  const html = await injectDeterministicFontFaces(input, {
    logger, allowSystemFontCapture: false,
    fetchImpl: async () => { requests++; throw new Error('Network unavailable'); },
  });
  assert.equal(requests, 0);
  assert.equal(html, input);
});

test('offline export preserves authored local font faces', async () => {
  process.env.MENGYANG_OFFLINE_RENDER_FONTS = '1';
  let requests = 0;
  const input = document('@font-face{font-family:"My Chinese";src:url("assets/fonts/own.woff2")}body{font-family:"My Chinese",sans-serif}');
  const html = await injectDeterministicFontFaces(input, {
    logger,
    fetchImpl: async () => { requests++; throw new Error('Network unavailable'); },
  });
  assert.equal(requests, 0);
  assert.equal(html, input);
});

test('without Mengyang worker flag upstream font fetch behavior remains active', async () => {
  delete process.env.MENGYANG_OFFLINE_RENDER_FONTS;
  _clearGoogleFontCssCacheForTests();
  let requests = 0;
  await injectDeterministicFontFaces(document('body{font-family:Inter,sans-serif}'), {
    logger,
    fetchImpl: async () => { requests++; return new Response('', { status: 404 }); },
  });
  assert.ok(requests > 0);
});
