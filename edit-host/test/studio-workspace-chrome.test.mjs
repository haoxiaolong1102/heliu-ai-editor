import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../studio-product-client.js', import.meta.url), 'utf8');
const editId = 'edit-workspace-test';
const origin = 'http://localhost:5173';

function fixture() {
  const packets = [];
  const parent = { postMessage: (packet, target) => packets.push({ packet, target }) };
  const listeners = new Map();
  const attributes = new Map();
  const window = {
    __BEEFTV_EDIT__: { editId, parentOrigin: origin },
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
    },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
    dispatchEvent(event) { for (const listener of listeners.get(event.type) || []) listener(event); },
  };
  const document = { documentElement: { toggleAttribute: (name, enabled) => attributes.set(name, enabled) } };
  vm.runInNewContext(source, { window, document, localStorage: { getItem: () => null, setItem() {} }, parent, Event });
  const api = window.__BeeftvEditor;
  let cursor = 0;
  let values;
  const stateByComponent = new Map();
  const effects = [];
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(initial) {
      const index = cursor++;
      if (!(index in values)) values[index] = typeof initial === 'function' ? initial() : initial;
      return [values[index], next => { values[index] = typeof next === 'function' ? next(values[index]) : next; }];
    },
    useEffect: effect => effects.push(effect),
    useRef: current => ({ current }),
    useCallback: callback => callback,
  };
  const dockState = {
    controller: {}, visiblePanels: new Set(),
    activatePanel(id) { this.visiblePanels.add(id); },
    setZoneVisible(zone, visible) { if (zone === 'right' && !visible) this.visiblePanels.delete('design'); },
  };
  const bridge = {
    React, shell: () => ({ renderQueue: {}, editHistory: {} }), timeline: () => ({}), files: () => ({}),
    player: selector => selector({ elements: [], selectedElementIds: new Set() }), linked: selector => selector({}),
    dock: Object.assign(selector => selector(dockState), { getState: () => dockState }),
  };
  function render(Component) {
    cursor = 0;
    if (!stateByComponent.has(Component)) stateByComponent.set(Component, []);
    values = stateByComponent.get(Component);
    effects.length = 0;
    return Component({ bridge });
  }
  return { api, render, packets, attributes, dockState, flushEffects: () => effects.splice(0).forEach(effect => effect()),
    receive(data, event = {}) { window.dispatchEvent({ type: 'message', source: parent, origin, data: { editId, ...data }, ...event }); },
  };
}

function find(node, predicate) {
  if (!node || typeof node !== 'object') return;
  if (predicate(node)) return node;
  return node.children?.map(child => find(child, predicate)).find(Boolean);
}

test('scoped timeline tabs appear above the timeline tools and dispatch current-project actions', () => {
  const view = fixture();
  const toolbar = view.render(view.api.Toolbar);
  assert.equal(toolbar.children[1].props['aria-label'], '时间线工具');
  const Tabs = toolbar.children[0].type;
  assert.equal(view.render(Tabs), null);
  view.flushEffects();
  assert.equal(view.packets.at(-1).packet.type, 'beeftv:timeline-tabs-ready');
  const state = { type: 'beeftv:timeline-tabs', timelines: [{ id: 'main', title: '主时间线' }, { id: 'rough', title: '粗剪' }],
    activeId: 'rough', busy: false };
  view.receive(state, { origin: 'https://untrusted.example' });
  view.receive({ ...state, editId: 'different-project' });
  view.receive(state, { source: {} });
  assert.equal(view.render(Tabs), null);
  view.receive(state);
  const strip = view.render(Tabs);
  const main = find(strip, node => node.props.role === 'tab' && node.children[0] === '主时间线');
  assert.equal(main.props['aria-selected'], false);
  assert.equal(find(strip, node => node.props.role === 'tab' && node.children[0] === '粗剪').props['aria-selected'], true);
  main.props.onClick();
  const selection = view.packets.at(-1);
  assert.equal(selection.target, origin);
  assert.equal(selection.packet.type, 'beeftv:timeline-tab-action');
  assert.equal(selection.packet.editId, editId);
  assert.equal(selection.packet.action, 'select');
  assert.equal(selection.packet.timelineId, 'main');
  find(strip, node => node.props['aria-label'] === '新建空白时间线').props.onClick();
  assert.equal(view.packets.at(-1).packet.action, 'add');
  find(strip, node => node.props['aria-label'] === '粗剪的时间线操作').props.onClick();
  find(view.render(Tabs), node => node.children[0] === '重命名时间线').props.onClick();
  assert.equal(view.packets.at(-1).packet.action, 'rename');
  assert.equal(view.packets.at(-1).packet.timelineId, 'rough');
  find(view.render(Tabs), node => node.props['aria-label'] === '粗剪的时间线操作').props.onClick();
  find(view.render(Tabs), node => node.children[0] === '移除时间线').props.onClick();
  assert.equal(view.packets.at(-1).packet.action, 'remove');
  view.receive({ ...state, busy: true });
  assert.equal(find(view.render(Tabs), node => node.props['aria-label'] === '新建空白时间线').props.disabled, true);
});

test('only the trusted shell can toggle and move the dock inspector', () => {
  const view = fixture();
  view.render(view.api.Header);
  view.flushEffects();
  assert.equal(view.packets.find(({ packet }) => packet.type === 'beeftv:inspector-state').packet.visible, false);
  view.receive({ type: 'beeftv:toggle-inspector' }, { origin: 'https://untrusted.example' });
  assert.equal(view.dockState.visiblePanels.has('design'), false);
  view.receive({ type: 'beeftv:toggle-inspector' });
  assert.equal(view.dockState.visiblePanels.has('design'), true);
  view.receive({ type: 'beeftv:workspace-chrome', compact: true, shellInspector: true });
  assert.equal(view.attributes.get('data-bf-shell-inspector'), true);
  assert.equal(view.packets.at(-1).packet.type, 'beeftv:inspector-state');
  assert.equal(view.packets.at(-1).packet.visible, true);
  view.receive({ type: 'beeftv:toggle-inspector' });
  assert.equal(view.dockState.visiblePanels.has('design'), false);
});
