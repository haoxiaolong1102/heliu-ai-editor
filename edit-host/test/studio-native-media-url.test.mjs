import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { parse } from 'acorn';
import { productStudioBundle } from '../studio-product.mjs';

const client = fs.readFileSync(new URL('../studio-product-client.js', import.meta.url), 'utf8');
const origin = 'http://127.0.0.1:12345', editId = 'edit_fixture';
const prefix = '/__native/' + 'a'.repeat(64);
const preview = `/api/projects/${editId}/preview/`;
function api(pathname = prefix + '/') {
  const window = { location: { origin, pathname }, __BEEFTV_EDIT__: { editId }, __BEEFTV_EDIT_ICONS__: {} };
  vm.runInNewContext(client, { window, parent: window, URL, localStorage: { getItem: () => null }, Set, Map });
  return window.__BeeftvEditor;
}

test('only current native capability, origin, project, and preview URLs are normalized', () => {
  const normalize = api().normalizeMediaSource;
  const asset = 'assets/library/fixture.mp4?v=2#t=0.1';
  assert.equal(normalize(origin + prefix + preview + asset), origin + preview + asset);
  for (const input of [
    origin + '/__native/' + 'b'.repeat(64) + preview + asset,
    'https://external.invalid' + prefix + preview + asset,
    origin + prefix + '/api/projects/edit_other/preview/' + asset,
    origin + prefix + '/api/private/resource',
    origin + preview + asset, 'assets/library/fixture.mp4', 'blob:local', 'data:image/png;base64,AA==',
    'invalid', undefined,
  ]) assert.equal(normalize(input), input);
  const native = origin + prefix + preview + asset;
  assert.equal(api('/').normalizeMediaSource(native), native, 'web sessions do not unwrap native capabilities');
});

test('pinned Studio adapter derives correct media paths and falls back only after browser decoder failure', async () => {
  const require = createRequire(import.meta.url);
  const assets = path.join(path.dirname(require.resolve('hyperframes/package.json')), 'dist/studio/assets');
  const bundles = fs.readdirSync(assets).filter(name => name.endsWith('.js'))
    .map(name => fs.readFileSync(path.join(assets, name), 'utf8')).filter(text => text.includes('onAddAssetToTimeline'));
  assert.equal(bundles.length, 1);
  const transformed = productStudioBundle(bundles[0]);
  const root = parse(transformed, { ecmaVersion: 'latest', sourceType: 'module' });
  const functions = root.body.filter(node => node.type === 'FunctionDeclaration');
  const media = functions.filter(node => transformed.slice(node.start, node.end).includes('normalizeMediaSource('));
  assert.equal(media.length, 1, 'exactly one pinned media identity boundary is adapted');
  const source = transformed.slice(media[0].start, media[0].end);
  const called = [];
  function visit(node) {
    if (!node?.type) return;
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier') called.push(node);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit); else if (value?.type) visit(value);
    }
  }
  visit(media[0]);
  const projectURL = called.find(node => node.arguments.some(argument => argument.value === '/preview/')).callee.name;
  const context = { window: { __BeeftvEditor: api() }, URL,
    [projectURL]: (id, suffix) => `/api/projects/${id}${suffix}` };
  for (const name of new Set(called.map(node => node.callee.name))) {
    if (name !== projectURL) context[name] = value => value.split('/').map(encodeURIComponent).join('/');
  }
  vm.createContext(context); vm.runInContext(source, context);
  const native = origin + prefix + preview + 'assets/library/fixture.mp4';
  const normalized = context[media[0].id.name](native, editId, origin);
  assert.equal(normalized, origin + preview + 'assets/library/fixture.mp4');
  assert.equal(new URL(normalized).pathname.slice(preview.length), 'assets/library/fixture.mp4',
    'waveform/peaks receive the project-relative file, not a nested capability URL');
  assert.equal(context[media[0].id.name]('assets/library/fixture.mp4', editId, origin), preview + 'assets/library/fixture.mp4');
  const decoder = functions.filter(node => transformed.slice(node.start, node.end).includes('window.__BeeftvEditor.nativeVideoPreview('));
  assert.equal(decoder.length, 1);
  const decoderSource = transformed.slice(decoder[0].start, decoder[0].end);
  const loader = /await ([\w$]+)\(\(\)=>import\(/.exec(decoderSource)?.[1];
  assert.ok(loader, 'pinned decoder dynamically loads its browser media library');
  let calls = 0;
  const unavailable = new Error('browser WebCodecs unavailable');
  context[loader] = async () => { throw unavailable; };
  context.window.__BeeftvEditor.nativeVideoPreview = async input => { calls++; return { frameSource: input.source }; };
  vm.runInContext(decoderSource, context);
  const input = { source: normalized };
  assert.equal((await context[decoder[0].id.name](input, { aborted: false }, {})).frameSource, normalized);
  assert.equal(calls, 1);
  await assert.rejects(context[decoder[0].id.name](input, { aborted: true }, {}), error => error === unavailable);
  assert.equal(calls, 1, 'cancelled SDK jobs do not start fallback decoding');
});
