import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { loadPrecompiledStudioBundle, precompileStudioBundle } from '../studio-precompile.mjs';

test('precompile uses the staged dependency and verifies SDK, bundle, and compiler identity', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-precompile-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const vendor = path.join(root, 'node_modules/hyperframes');
  const assets = path.join(vendor, 'dist/studio/assets');
  const name = 'index-editor.js';
  const original = 'const onAddAssetToTimeline = true;';
  const localization = path.join(root, 'studio-localization.mjs');
  await fs.mkdir(assets, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(vendor, 'package.json'), JSON.stringify({ version: '0.8.130' })),
    fs.writeFile(path.join(assets, name), original),
    fs.writeFile(localization, 'export const localizeStudioBundle = source => source + "/* local */";'),
    fs.writeFile(path.join(root, 'studio-product.mjs'), 'export const productStudioBundle = source => source + "/* private */";'),
  ]);
  assert.equal(await loadPrecompiledStudioBundle(root), null);
  assert.equal((await precompileStudioBundle(root)).name, name);
  assert.deepEqual(await loadPrecompiledStudioBundle(root), { pathname: `/assets/${name}`, script: original + '/* local *//* private */' });
  await fs.appendFile(path.join(root, 'studio-precompiled', name), '/* changed */');
  assert.equal(await loadPrecompiledStudioBundle(root), null);

  await precompileStudioBundle(root);
  await fs.appendFile(localization, '/* changed */');
  assert.equal(await loadPrecompiledStudioBundle(root), null);

  await precompileStudioBundle(root);
  await fs.appendFile(path.join(assets, name), '/* changed */');
  assert.equal(await loadPrecompiledStudioBundle(root), null);
  await fs.writeFile(path.join(vendor, 'package.json'), JSON.stringify({ version: '0.8.131' }));
  await assert.rejects(precompileStudioBundle(root), /requires HyperFrames 0\.8\.130/);
});
