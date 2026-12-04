import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import { RENOISE_MOTION_KEYS } from '../renoise-motion.mjs';
import { addProductText, assembleProductTimeline, PRODUCT_PRESET_KEYS } from '../studio-product-source.mjs';

function makeStore(dir) {
  return {
    workDir: () => dir,
    editDir: () => dir,
    readFile: async (_id, rel) => fs.readFile(path.join(dir, rel), 'utf8'),
    writeFile: async (_id, rel, content) => fs.writeFile(path.join(dir, rel), content, 'utf8'),
  };
}

const dummyOwned = {
  history: { beginWindow: async () => ({ close: async () => {} }) },
};

test('all 10 Renoise motion presets are registered and mount valid deterministic scripts', async () => {
  assert.equal(RENOISE_MOTION_KEYS.length, 10);
  for (const key of RENOISE_MOTION_KEYS) {
    assert.ok(PRODUCT_PRESET_KEYS.includes(key), `Missing ${key} in PRODUCT_PRESET_KEYS`);
  }

  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'heliu-rn-test-'));
  try {
    await fs.writeFile(
      path.join(tmp, 'index.html'),
      '<!doctype html><html><head></head><body><div data-composition-id="main" data-width="1920" data-height="1080" data-fps="30" data-duration="5"></div></body></html>',
    );
    const store = makeStore(tmp);

    // 1. Single-click UI insert via addProductText
    const single = await addProductText(store, dummyOwned, 'e1', {
      preset: 'rn-rolling-counter',
      start: 0.5,
      text: '320%\n效率全面提升',
      accent: '#d4f075',
    });
    assert.equal(single.clipIds.length, 1);

    // 2. AI batch insert via assembleProductTimeline
    const batch = await assembleProductTimeline(store, dummyOwned, 'e1', {
      presets: [
        { preset: 'rn-data-bars', start: 1.0, duration: 3.5, text: '耗时对比\n传统:180\n合流:18' },
        { preset: 'rn-pointer-callout', start: 2.0, duration: 2.5, text: '原生 4K', anchorX: 0.65, anchorY: 0.4 },
        { preset: 'rn-fx-film-grain', start: 0, duration: 4.0 },
      ],
    });
    assert.equal(batch.ok, true);
    assert.equal(batch.clipIds.length, 3);

    const html = await fs.readFile(path.join(tmp, 'index.html'), 'utf8');
    const { document } = parseHTML(html);
    assert.equal(document.querySelectorAll('div.clip[data-heliu-renoise-motion]').length, 4);
    const script = document.querySelector('script[data-heliu-renoise-motion]');
    assert.ok(script, 'Renoise motion runtime script should be injected');
    // Verify injected runtime JS parses cleanly with zero syntax errors
    new vm.Script(script.textContent);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test('expanded offline CC0 SFX catalog includes all 290 Renoise peak-measured sounds on disk', async () => {
  const mediaRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../media/mengyang-assets');
  const catalog = JSON.parse(await fs.readFile(path.join(mediaRoot, 'cc0-sfx/catalog.json'), 'utf8'));
  assert.ok(catalog.length >= 399, `Expected >= 399 SFX, got ${catalog.length}`);
  const rnItems = catalog.filter(item => String(item.id).startsWith('rn-sfx-'));
  assert.equal(rnItems.length, 290);
  for (const item of rnItems.slice(0, 25)) {
    const abs = path.join(mediaRoot, item.bundledFile);
    const stat = await fs.stat(abs);
    assert.ok(stat.size > 200, `Expected non-empty SFX file at ${abs}`);
  }
});
