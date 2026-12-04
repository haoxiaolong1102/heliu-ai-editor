import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { DOMParser } from 'linkedom';

const source = fs.readFileSync(new URL('../studio-product-client.js', import.meta.url), 'utf8');

function fixture({ assets = [], html = '<html><head></head><body></body></html>', timelineDrop, playerState, location,
  folders = { version: 0, folders: [], assignments: {} }, usedMedia = { assets: [], graphics: [] } } = {}) {
  const sent = [];
  const config = { editId: 'edit-file-test', parentOrigin: 'wails://wails' };
  const document = {};
  const window = { __BEEFTV_EDIT__: config, __BEEFTV_EDIT_ICONS__: { info: [] }, location, addEventListener() {},
    async fetch(route) { return { ok: true, async json() { return route === '/api/beeftv/used-media' ? usedMedia : folders; } }; } };
  vm.runInNewContext(source, { window, document, localStorage: { getItem: () => null },
    parent: { postMessage: (data, origin) => sent.push({ data, origin }) }, Set, Map, File, DOMParser, URL, AbortController, console });
  if (timelineDrop) window.__BeeftvEditor.timelineDrop = { drop: timelineDrop };
  const states = [], effects = [];
  let cursor = 0;
  const React = {
    Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: value => { const index = cursor++; if (!(index in states)) states[index] = value;
      return [states[index], next => { states[index] = typeof next === 'function' ? next(states[index]) : next; }]; },
    useReducer: (reduce, value) => { const index = cursor++; if (!(index in states)) states[index] = value;
      return [states[index], action => { states[index] = reduce(states[index], action); }]; },
    useEffect: effect => effects.push(effect), useRef: value => ({ current: value }), useMemo: compute => compute(),
  };
  let all = [];
  function visit(node) { if (!node || typeof node !== 'object') return; all.push(node); node.children?.forEach(visit); }
  const render = () => {
    cursor = 0; all = [];
    const player = selector => selector(player.getState());
    player.getState = () => playerState || { elements: [], currentTime: 0 };
    visit(window.__BeeftvEditor.Library({ bridge: { React,
      files: () => ({ assets, readProjectFile: async () => html }), player,
      shell: () => ({ projectId: config.editId }) } }));
  };
  render();
  return { sent, render, nodes: () => all, async loadNames() {
    effects.splice(0).forEach(effect => effect()); await new Promise(resolve => setImmediate(resolve)); render();
  }, search(value) {
    all.find(node => node.props['aria-label'] === '搜索素材名称').props.onChange({ target: { value } }); render();
  }, click(label) {
    const button = all.find(node => node.type === 'button' && (node.children.includes(label) || node.props['aria-label'] === label));
    assert.ok(button, `button ${label} exists`);
    button.props.onClick();
  } };
}

test('the library and empty state send only a scoped import intent to the top-level editor', () => {
  const library = fixture({ assets: ['assets/clip.mp4'] });
  const empty = fixture();
  library.click('导入');
  empty.click('从文件导入');
  assert.equal(library.sent.length, 1);
  assert.equal(empty.sent.length, 1);
  for (const message of [...library.sent, ...empty.sent]) {
    assert.equal(message.origin, 'wails://wails');
    assert.equal(message.data.type, 'beeftv:editor-action');
    assert.equal(message.data.action, 'import-file');
    assert.equal(message.data.editId, 'edit-file-test');
    assert.equal('files' in message.data, false);
  }
});

test('timeline scope locates used media and lists generated nested files without including a reference video', async () => {
  const seeks = [], selections = [];
  const capture = 'assets/used.mp4', nested = 'scenes/card/voice.wav';
  const view = fixture({
    assets: [capture, 'assets/reference.mp4'],
    usedMedia: {
      assets: [
        { file: capture, paths: [capture], kind: 'video', label: '原片.mp4', uses: [{ clipId: 'shot', time: 1, embeddedAudio: true }] },
        { file: nested, paths: [nested], kind: 'audio', label: '生成旁白', uses: [{ clipId: 'scene', time: 7 }] },
      ],
      graphics: [{ id: 'scene', label: '图文合成', start: 6, kind: 'composition', parts: 22 }],
    },
    playerState: { currentTime: 0, elements: [{ id: 'shot', start: 1 }, { id: 'scene', start: 6 }],
      requestSeek: time => seeks.push(time), setSelectedElementId: id => selections.push(id) },
  });
  await view.loadNames();
  view.click('时间线已用');
  view.render();
  assert.ok(view.nodes().some(node => node.children.includes('生成旁白')));
  assert.ok(view.nodes().some(node => node.children.includes('22 段')));
  assert.ok(!view.nodes().some(node => node.children.includes('reference.mp4')));
  view.click('定位已用素材 生成旁白，1 处');
  assert.deepEqual(seeks, [7]);
  assert.deepEqual(selections, ['scene']);
  assert.deepEqual(view.sent, []);
});

test('compact media controls preserve sort, display, filtering, folder navigation, and asset dialogs', async () => {
  const assets = ['assets/first.mp4', 'assets/last.mp4', 'assets/take.wav', 'assets/poster.png'];
  const folder = { id: 'footage', name: '拍摄' };
  const f = fixture({ assets, folders: { version: 1, folders: [folder], assignments: { 'assets/poster.png': folder.id } } });
  await f.loadNames();
  const control = id => f.nodes().find(node => node.props.id === id);
  const pictures = () => f.nodes().find(node => node.props.className === 'bf-media-grid bf-pool-pictures');
  const imageNames = () => f.nodes().filter(node => node.props.className === 'bf-media-name').map(node => node.children[0]);
  const toggle = label => { f.click(label); f.render(); };
  const toolbar = f.nodes().find(node => node.props['aria-label'] === '媒体池工具');
  assert.deepEqual(Array.from(toolbar.children, node => node.type === 'button' ? (node.props['aria-label'] || node.children.at(-1)) : node.type),
    ['导入', 'label', '媒体池文件夹', '素材显示与筛选']);
  assert.ok(control('bf-pool-options').props.hidden);
  assert.ok(control('bf-pool-folders').props.hidden);

  toggle('素材显示与筛选');
  assert.equal(control('bf-pool-options').props.hidden, false);
  toggle('列表');
  assert.equal(pictures().props['data-view'], 'list');
  f.nodes().find(node => node.props['aria-label'] === '素材排序').props.onChange({ target: { value: 'name-desc' } });
  f.render();
  assert.deepEqual(imageNames(), ['last.mp4', 'first.mp4', 'take.wav']);
  toggle('音频');
  assert.deepEqual(imageNames(), ['take.wav']);
  f.click('全局资产');
  assert.equal(f.sent.at(-1).data.action, 'asset-library');

  toggle('媒体池文件夹');
  assert.equal(control('bf-pool-folders').props.hidden, false);
  assert.ok(control('bf-pool-options').props.hidden);
  toggle('拍摄');
  assert.deepEqual(imageNames(), ['poster.png']);
  toggle('媒体池文件夹');
  toggle('移动素材 poster.png');
  const dialog = f.nodes().find(node => node.type === 'dialog');
  assert.ok(dialog);
  assert.ok(!control('bf-pool-folders').children.includes(dialog), 'asset dialogs must render even with the folder control collapsed');
});

test('asset cards display and search original filenames while drag/drop retains the content-addressed path', async () => {
  const path = `assets/library/${'f'.repeat(64)}.mp4`;
  const f = fixture({ assets: [path], html: `<html><head><meta name="beeftv-asset-name" content="${path}" data-label="VID_1759.mp4"></head><body></body></html>` });
  await f.loadNames();
  const name = f.nodes().find(node => node.props.className === 'bf-media-name');
  assert.equal(name.children[0], 'VID_1759.mp4');
  assert.equal(name.props.title, 'VID_1759.mp4');
  f.search('vid_1759');
  const cards = f.nodes().filter(node => node.props.className === 'bf-media-item');
  assert.equal(cards.length, 1);
  let prevented = false;
  f.nodes().find(node => node.props.className === 'bf-library').props.onDragStart({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true, 'native HTML5 dragstart is suppressed so pointer drag owns Wails timeline drops');
  f.search('missing');
  assert.equal(f.nodes().filter(node => node.props.className === 'bf-media-item').length, 0);
});

test('the transcript tab maps a source sentence through the current trim and speed when seeking', async () => {
  const file = `assets/library/${'d'.repeat(64)}.mp4`;
  const position = [], selection = [];
  const origin = 'http://127.0.0.1:11111';
  const scope = `/__native/${'b'.repeat(64)}`;
  const playerState = { currentTime: 10, requestSeek: time => position.push(time), setSelectedElementId: id => selection.push(id), elements: [
    { id: 'first-use', src: file, playbackStart: 9, playbackRate: 2, start: 1, duration: 2 },
    { id: 'second-use', src: `${origin}${scope}/api/projects/edit-file-test/preview/${file}`, playbackStart: 9, playbackRate: 2, start: 10, duration: 2 },
    { id: 'wrong-project', src: `${origin}${scope}/api/projects/other/preview/${file}`, playbackStart: 10, playbackRate: 1, start: 10, duration: 2 },
  ] };
  const f = fixture({ assets: [file], playerState, location: { origin, pathname: `${scope}/` } });
  for (const label of ['媒体池', '素材库', '文字稿']) assert.ok(f.nodes().find(node => node.type === 'button' && node.children.includes(label)));
  f.click('文字稿');
  await f.loadNames();
  const panel = f.nodes().find(node => typeof node.type === 'function' && node.type.name === 'SourceTranscript');
  assert.ok(panel);
  assert.equal(panel.props.seekTimeline(file, 10, 11), true);
  assert.deepEqual(position, [10.5]);
  assert.deepEqual(selection, ['second-use']);
  assert.equal(panel.props.seekTimeline(file, 3, 4), false, 'discarded speech needs source preview, not an unrelated timeline position');
});

test('existing projects recover saved clip labels without renaming media or writing project source', async () => {
  const path = `assets/library/${'a'.repeat(64)}.mp4`;
  const f = fixture({ assets: [path], html: `<html><body><video class="clip" src="./${path}" data-label="VID_1759"></video></body></html>` });
  await f.loadNames();
  assert.equal(f.nodes().find(node => node.props.className === 'bf-media-name').children[0], 'VID_1759.mp4');
  assert.equal(f.sent.length, 0);
});

test('only dropping files over the timeline opts into placement', () => {
  const timeline = {};
  const listeners = new Map();
  const sent = [];
  const window = { __BEEFTV_EDIT__: { editId: 'edit-drop', parentOrigin: 'wails://wails' },
    addEventListener: (name, callback) => listeners.set(name, callback) };
  const document = { querySelector: selector => selector === '[data-studio-timeline]' ? timeline : null };
  vm.runInNewContext(source, { window, document, localStorage: { getItem: () => null },
    parent: { postMessage: (data, origin) => sent.push({ data, origin }) }, console });
  const file = new File(['media'], 'clip.mp4', { type: 'video/mp4' });
  for (const [path, placement] of [[['pool'], 'library'], [['clip-row', timeline], 'timeline']]) {
    let stopped = false;
    listeners.get('drop')({ dataTransfer: { types: ['Files'], files: [file] },
      preventDefault() {}, stopImmediatePropagation() { stopped = true; }, composedPath: () => path });
    const message = sent.at(-1);
    assert.equal(stopped, true);
    assert.equal(message.origin, 'wails://wails');
    assert.equal(message.data.editId, 'edit-drop');
    assert.equal(message.data.placement, placement);
    assert.equal(message.data.files[0], file);
  }
  listeners.get('drop')({ dataTransfer: { types: ['text/plain'], files: [] } });
  assert.equal(sent.length, 2);
});

test('a media pool cover previews without a write and only its explicit add button places it', async () => {
  const path = `assets/library/${'b'.repeat(64)}.mp4`;
  const placed = [];
  const playback = [];
  let resolve;
  const pending = new Promise(settle => { resolve = settle; });
  const f = fixture({
    assets: [path],
    playerState: { elements: [], currentTime: 0, requestPlayback: value => playback.push(value) },
    timelineDrop: (file, placement) => { placed.push({ file, placement }); return pending; },
  });
  const button = f.nodes().find(node => node.props.className === 'bf-media-cover');
  assert.ok(button);
  button.props.onClick({ detail: 1 });
  button.props.onClick({ detail: 2 });
  f.render();
  assert.equal(placed.length, 0);
  assert.deepEqual(playback, [false]);
  assert.equal(f.nodes().find(node => node.type === 'video').props.src, `/api/projects/edit-file-test/preview/${path}`);
  const add = f.nodes().find(node => node.props.className === 'bf-pool-insert');
  add.props.onClick({ detail: 1 });
  add.props.onClick({ detail: 1 });
  add.props.onClick({ detail: 2 });
  assert.equal(placed.length, 1);
  assert.equal(placed[0].file, path);
  assert.equal(placed[0].placement.start, 0);
  assert.equal(placed[0].placement.track, 0);
  resolve();
  await new Promise(settle => setImmediate(settle));
});

test('named native audio drops escape the title and leave legacy markup alone', () => {
  const window = { __BEEFTV_EDIT__: { editId: 'edit-audio-title' } };
  vm.runInNewContext(source, { window, parent: window, localStorage: { getItem: () => null }, console });
  const markup = '<audio id="clip" src="assets/library/a.wav"></audio>';
  const label = 'YuE2 配乐 "雨天" <take> & 咖啡';
  const result = window.__BeeftvEditor.labelTimelineAudio(markup, label);
  const node = new DOMParser().parseFromString(`<html><body>${result}</body></html>`, 'text/html').querySelector('audio');
  assert.equal(node.getAttribute('data-label'), label);
  assert.equal(node.getAttribute('src'), 'assets/library/a.wav');
  assert.equal(window.__BeeftvEditor.labelTimelineAudio(markup, undefined), markup);
  assert.equal(window.__BeeftvEditor.labelTimelineAudio('<video id="clip"></video>', label), '<video id="clip"></video>');
});

test('clip volume commits a single gain-and-envelope edit and restores fades after mute', async () => {
  const window = { __BEEFTV_EDIT__: { editId: 'edit-volume-test' } };
  vm.runInNewContext(source, { window, parent: window, localStorage: { getItem: () => null }, console });
  const rateLane = { target: 'rate', points: [{ t: 0, v: 1 }, { t: 2, v: 2 }] };
  const points = [{ t: 0, v: 0 }, { t: 1, v: .28 }, { t: 2, v: .14 }, { t: 3, v: 0 }];
  const attributes = new Map([['data-volume', '.18'], ['data-automation', JSON.stringify({ version: 1, lanes: [{ target: 'volume', points }, rateLane] })]]);
  const element = { hasAttribute: name => attributes.has(name), getAttribute: name => attributes.get(name) ?? null };
  const selection = { element, tagName: 'audio' };
  const nodes = [];
  const states = ['sound'];
  const commits = [];
  let cursor;
  const React = {
    createElement: (type, props, ...children) => { const node = { type, props, children }; nodes.push(node); return node; },
    useState: initial => { const key = cursor++; return [states[key] ?? initial, value => { states[key] = value; }]; },
  };
  const input = () => {
    cursor = 0;
    nodes.length = 0;
    window.__BeeftvEditor.Inspector({ element: selection, bridge: { React, player: { getState: () => ({ elements: [] }) } },
      onSetAttributeBatch: async (target, ops) => {
        assert.equal(target, selection);
        commits.push(ops.length);
        for (const { property, value } of ops) {
          if (value === null) attributes.delete(`data-${property}`);
          else attributes.set(`data-${property}`, value);
        }
        return true;
      } });
    return nodes.find(node => node.props?.['aria-label'] === '片段音量（百分比）').props;
  };
  assert.equal(input().defaultValue, 28, 'a stale base gain does not hide the audible gain');
  for (const [value, gains] of [[18, [0, .18, .09, 0]], [0, [0, 0, 0, 0]], [15, [0, .15, .075, 0]]]) {
    input().onBlur({ currentTarget: { value: String(value) } });
    await new Promise(resolve => setImmediate(resolve));
    const [volume, rate] = JSON.parse(attributes.get('data-automation')).lanes;
    assert.deepEqual(volume.points.map(point => point.v), gains);
    assert.deepEqual(volume.points.map(point => point.t), points.map(point => point.t));
    assert.deepEqual(rate, rateLane);
    assert.equal(Number(attributes.get('data-volume')), value / 100);
  }
  assert.deepEqual(commits, [2, 3, 3]);
  assert.equal(attributes.has('data-mengyang-volume-restore'), false);
});

test('all 40 built-in manual editing presets (plates, transitions, filters, stickers, SFX WAVs, BGM WAVs) apply cleanly to timeline', async t => {
  const os = await import('node:os');
  const path = await import('node:path');
  const { addProductText } = await import('../studio-product-source.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mengyang-presets-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html><head></head><body><div data-composition-id="main" data-width="1920" data-height="1080" data-fps="30" data-duration="15"></div></body></html>');
  const store = { workDir: () => dir, editDir: () => dir };
  const owned = { history: { beginWindow: async () => ({ close: async () => {} }) } };
  const presetKeys = [
    // 4 Plates
    'intro-title-card', 'chapter-divider', 'quote-highlight-card', 'outro-end-card',
    // 10 Transitions
    'flash-white', 'dip-black', 'lime-wipe', 'glitch-cut', 'film-burn', 'blur-dissolve', 'iris-circle', 'split-shutter', 'neon-sweep', 'zoom-vignette',
    // 6 Filters / Frames
    'shutter-bars', 'filter-cinema-teal', 'filter-vintage-warm', 'filter-bw-high', 'filter-vignette', 'frame-viewfinder',
    // 8 Stickers
    'sticker-lime-card', 'sticker-chapter', 'sticker-quote', 'sticker-speaker', 'sticker-warning', 'sticker-step', 'sticker-rec', 'sticker-like',
    // 12 Audio (8 SFX + 4 BGM)
    'sfx-whoosh', 'sfx-swoosh-fast', 'sfx-pop', 'sfx-ding', 'sfx-impact', 'sfx-riser', 'sfx-shutter', 'sfx-typing',
    'bgm-groove', 'bgm-chill', 'bgm-tech', 'bgm-cinematic',
  ];
  assert.equal(presetKeys.length, 40);
  let start = 0;
  for (const preset of presetKeys) {
    const res = await addProductText(store, owned, 'edit-preset-test', { preset, start });
    assert.equal(res.clipIds.length, 1, `preset ${preset} should create a clip on timeline`);
    start += 0.25;
  }
  const wavFiles = fs.readdirSync(path.join(dir, 'assets', 'sfx')).filter(f => f.endsWith('.wav'));
  assert.equal(wavFiles.length, 12, '12 synthesized WAV files written for SFX and BGM presets');
  for (const wav of wavFiles) {
    const buf = fs.readFileSync(path.join(dir, 'assets', 'sfx', wav));
    assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
    assert.equal(buf.toString('ascii', 8, 12), 'WAVE');
    assert.ok(buf.length > 10000);
  }
});
