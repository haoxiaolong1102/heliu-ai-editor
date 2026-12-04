(() => {
  const config = window.__BEEFTV_EDIT__;
  const prefKey = `beeftv-editor-view:${config.editId}`;
  let preferences;
  try { preferences = JSON.parse(localStorage.getItem(prefKey) || '{}'); } catch { preferences = {}; }
  const locks = new Set(preferences.locks || []);
  const solos = new Set();
  const auditioned = new Map();
  const names = preferences.names || {};
  let runtime, heightSetter;
  const icons = window.__BEEFTV_EDIT_ICONS__ || {};
  function e(type, props, ...children) { return runtime.React.createElement(type, props, ...children); }

  // ============================================================================
  // 萌样高定流光双色图标系统 (Refined Gradient Duotone Icon System)
  // 采用精细矢量路径 + 柔和流光渐变 + 轻透底色，在曜石黑与凝脂白底上均精致耐看
  // ============================================================================
  const ICON_PALETTES = {
    film: ['#A855F7', '#38BDF8', 'rgba(168,85,247,0.16)'],
    sparkles: ['#FFB800', '#FF4D8D', 'rgba(255,184,0,0.16)'],
    wand: ['#D4FF33', '#00F5D4', 'rgba(212,255,51,0.16)'],
    audio: ['#00F5D4', '#38BDF8', 'rgba(0,245,212,0.16)'],
    type: ['#FF4D8D', '#FFB800', 'rgba(255,77,141,0.16)'],
    captions: ['#38BDF8', '#818CF8', 'rgba(56,189,248,0.16)'],
    plus: ['#D4FF33', '#00F5D4'],
    minus: ['#38BDF8', '#818CF8'],
    pointer: ['#00F5D4', '#38BDF8'],
    undo: ['#38BDF8', '#A855F7'],
    redo: ['#38BDF8', '#A855F7'],
    scissors: ['#FF4D8D', '#FFB800'],
    left: ['#FFB800', '#FF4D8D'],
    right: ['#FFB800', '#FF4D8D'],
    trash: ['#FF4D8D', '#F97316'],
    ripple: ['#00F5D4', '#A855F7'],
    speed: ['#38BDF8', '#D4FF33'],
    freeze: ['#38BDF8', '#00F5D4'],
    flag: ['#FF4D8D', '#FFB800'],
    magnet: ['#A855F7', '#FF4D8D'],
    link: ['#00F5D4', '#D4FF33'],
    fit: ['#00F5D4', '#38BDF8'],
    more: ['#94A3B8', '#CBD5E1'],
    upload: ['#00F5D4', '#D4FF33'],
    download: ['#38BDF8', '#00F5D4'],
    folder: ['#FFB800', '#F97316'],
    search: ['#38BDF8', '#00F5D4'],
    wave: ['#00F5D4', '#A855F7'],
    lock: ['#FF4D8D', '#FFB800'],
    unlock: ['#00F5D4', '#D4FF33'],
    eye: ['#38BDF8', '#00F5D4'],
    'eye-off': ['#64748B', '#94A3B8'],
    volume: ['#00F5D4', '#38BDF8'],
    mute: ['#FF4D8D', '#94A3B8'],
    sun: ['#FFB800', '#FF4D8D'],
    moon: ['#A855F7', '#38BDF8'],
    check: ['#00F5D4', '#10B981'],
    info: ['#38BDF8', '#00F5D4'],
    close: ['#94A3B8', '#FF4D8D'],
  };

  const CUSTOM_SVG_SHAPES = {
    film: [
      ['rect', { x: 2.5, y: 4, width: 19, height: 16, rx: 4.5, fill: 'rgba(168,85,247,0.22)', stroke: '#A855F7' }],
      ['path', { d: 'M2.5 8.5h19M7.5 4v4.5M16.5 4v4.5', stroke: '#38BDF8' }],
      ['path', { d: 'M10.2 11.2l4.5 2.8-4.5 2.8v-5.6z', fill: '#D4FF33', stroke: 'none' }],
    ],
    sparkles: [
      ['path', { d: 'M11.5 2.8l2.2 5.2 5.2 2.2-5.2 2.2-2.2 5.2-2.2-5.2-5.2-2.2 5.2-2.2 2.2-5.2z', fill: 'rgba(255,184,0,0.26)', stroke: '#FFB800' }],
      ['path', { d: 'M18.5 14.8l1 2.2 2.2 1-2.2 1-1 2.2-1-2.2-2.2-1 2.2-1 1-2.2z', fill: '#00F5D4', stroke: '#00F5D4' }],
      ['circle', { cx: 5.5, cy: 5.5, r: 1.5, fill: '#FF4D8D', stroke: 'none' }],
    ],
    wand: [
      ['path', { d: 'M4.5 19.5l9.2-9.2', stroke: '#00F5D4', strokeWidth: 2.2 }],
      ['path', { d: 'M15.5 3.2l1.4 3.1 3.1 1.4-3.1 1.4-1.4 3.1-1.4-3.1-3.1-1.4 3.1-1.4 1.4-3.1z', fill: 'rgba(212,255,51,0.32)', stroke: '#D4FF33' }],
      ['circle', { cx: 7, cy: 7, r: 1.5, fill: '#FFB800', stroke: 'none' }],
    ],
    audio: [
      ['rect', { x: 2.5, y: 3.5, width: 19, height: 17, rx: 4.5, fill: 'rgba(0,245,212,0.15)', stroke: 'none' }],
      ['path', { d: 'M5 10v4M19 10v4', stroke: '#A855F7', strokeWidth: 2.2 }],
      ['path', { d: 'M8.5 7v10M15.5 7v10', stroke: '#38BDF8', strokeWidth: 2.2 }],
      ['path', { d: 'M12 4.5v15', stroke: '#00F5D4', strokeWidth: 2.4 }],
    ],
    wave: [
      ['path', { d: 'M3 12h2.5l2.2-5.5 3.2 11 3.2-8.5 2.2 3H21', stroke: '#00F5D4', strokeWidth: 2.1 }],
      ['circle', { cx: 18.5, cy: 7, r: 1.8, fill: '#D4FF33', stroke: 'none' }],
    ],
    type: [
      ['rect', { x: 3, y: 3, width: 18, height: 18, rx: 4.5, fill: 'rgba(255,77,141,0.20)', stroke: '#FF4D8D' }],
      ['path', { d: 'M7.2 8.2V6.8h9.6v1.4M12 6.8v10.4M9.5 17.2h5', stroke: '#FFB800', strokeWidth: 2.1 }],
    ],
    captions: [
      ['rect', { x: 2.5, y: 4.5, width: 19, height: 15, rx: 4, fill: 'rgba(56,189,248,0.20)', stroke: '#38BDF8' }],
      ['path', { d: 'M6.5 10h5M6.5 14h7', stroke: '#D4FF33', strokeWidth: 2.1 }],
      ['path', { d: 'M14.2 10h3.3M15.8 14h1.7', stroke: '#00F5D4', strokeWidth: 2.1 }],
    ],
    search: [
      ['circle', { cx: 11, cy: 11, r: 6.5, fill: 'rgba(56,189,248,0.16)', stroke: '#38BDF8' }],
      ['path', { d: 'M16 16l4.2 4.2', stroke: '#00F5D4', strokeWidth: 2.2 }],
    ],
    scissors: [
      ['circle', { cx: 6.5, cy: 6.5, r: 2.8, fill: 'rgba(255,77,141,0.22)', stroke: '#FF4D8D' }],
      ['circle', { cx: 6.5, cy: 17.5, r: 2.8, fill: 'rgba(255,77,141,0.22)', stroke: '#FF4D8D' }],
      ['path', { d: 'M8.8 8.2L19.5 18M8.8 15.8L19.5 6', stroke: '#FFB800', strokeWidth: 2.1 }],
    ],
    fit: [
      ['rect', { x: 5.5, y: 5.5, width: 13, height: 13, rx: 3, fill: 'rgba(0,245,212,0.18)', stroke: '#00F5D4' }],
      ['path', { d: 'M3 8V4.5A1.5 1.5 0 0 1 4.5 3H8M16 3h3.5A1.5 1.5 0 0 1 21 4.5V8M21 16v3.5a1.5 1.5 0 0 1-1.5 1.5H16M8 21H4.5A1.5 1.5 0 0 1 3 19.5V16', stroke: '#38BDF8', strokeWidth: 2 }],
    ],
    folder: [
      ['path', { d: 'M3 7.5a2 2 0 0 1 2-2h4.2l2 2.2H19a2 2 0 0 1 2 2v8.3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7.5z', fill: 'rgba(255,184,0,0.20)', stroke: '#FFB800' }],
      ['path', { d: 'M3 10.5h18', stroke: '#F97316', strokeWidth: 1.8 }],
    ],
    upload: [
      ['path', { d: 'M12 15V4.5M8 8.5l4-4 4 4', stroke: '#D4FF33', strokeWidth: 2.2 }],
      ['path', { d: 'M4 15.5v2.5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2.5', stroke: '#00F5D4', strokeWidth: 2 }],
    ],
    plus: [
      ['circle', { cx: 12, cy: 12, r: 8.5, fill: 'rgba(212,255,51,0.18)', stroke: '#00F5D4' }],
      ['path', { d: 'M12 8v8M8 12h8', stroke: '#D4FF33', strokeWidth: 2.3 }],
    ],
    check: [
      ['circle', { cx: 12, cy: 12, r: 8.5, fill: 'rgba(0,245,212,0.18)', stroke: '#00F5D4' }],
      ['path', { d: 'M8.2 12.3l2.5 2.5 5.3-5.3', stroke: '#D4FF33', strokeWidth: 2.3 }],
    ],
    sun: [
      ['circle', { cx: 12, cy: 12, r: 4.2, fill: 'rgba(255,184,0,0.32)', stroke: '#FFB800' }],
      ['path', { d: 'M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6', stroke: '#FF4D8D' }],
    ],
    moon: [
      ['path', { d: 'M19 14.2A7.5 7.5 0 0 1 9.8 5a7.5 7.5 0 1 0 9.2 9.2z', fill: 'rgba(168,85,247,0.28)', stroke: '#A855F7' }],
      ['circle', { cx: 16.5, cy: 6.5, r: 1.3, fill: '#38BDF8', stroke: 'none' }],
    ],
  };

  function icon(name) {
    const palette = ICON_PALETTES[name] || ['#38BDF8', '#00F5D4'];
    const shapes = CUSTOM_SVG_SHAPES[name] || icons[name] || icons.info || [];
    return e('svg', {
      width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none',
      stroke: palette[0], strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round',
      style: { color: palette[0] },
      'aria-hidden': true, focusable: false, 'data-icon': name, 'data-dopamine-icon': 'true',
    }, ...shapes.map(([tag, attributes], index) => e(tag, { ...attributes, key: index })));
  }

  function postParent(payload) {
    if (!parent || parent === window) return;
    const target = config.parentOrigin === 'wails://wails' && window.location ? '*' : config.parentOrigin;
    try { parent.postMessage(payload, target); }
    catch { if (target !== '*' && config.parentOrigin === 'wails://wails') try { parent.postMessage(payload, '*'); } catch { /* Ignore closed parent frame. */ } }
  }
  function post(action, prompt) { postParent({ type: 'beeftv:editor-action', editId: config.editId, action, prompt }); }
  const transcriptRequests = new Map();
  function transcriptRequest(action, file, values) {
    const requestId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        transcriptRequests.delete(requestId);
        reject(new Error('逐字稿暂时没有响应，请重新读取。'));
      }, action === 'start' ? 155000 : 34000);
      transcriptRequests.set(requestId, { resolve, reject, timeout });
      postParent({ type: 'beeftv:source-transcript-request', editId: config.editId, requestId, action, file, ...values });
    });
  }
  let requestExport, openLibraryDestination, toggleDockInspector, requestUndo, requestRedo;
  let pendingLibraryDestination;
  let compactChrome = false;
  let inspectorDefaultApplied = false;
  let projectTimelineTabs;
  window.addEventListener?.('message', event => {
    if (!parent || parent === window || event.source !== parent || event.data?.editId !== config.editId) return;
    const isNativeAlias = config.parentOrigin === 'wails://wails'
      && ['', 'null', 'wails://', 'wails://wails.localhost'].includes(event.origin);
    if (event.origin !== config.parentOrigin && !isNativeAlias) return;
    if (event.data.type === 'beeftv:source-transcript-result') {
      const pending = transcriptRequests.get(event.data.requestId);
      if (!pending) return;
      transcriptRequests.delete(event.data.requestId);
      window.clearTimeout(pending.timeout);
      if (event.data.error) pending.reject(new Error(event.data.error));
      else pending.resolve(event.data.result);
    } else if (event.data.type === 'beeftv:workspace-chrome') {
      compactChrome = event.data.compact === true;
      document.documentElement.toggleAttribute('data-bf-compact-chrome', compactChrome);
      document.documentElement.toggleAttribute('data-bf-shell-inspector', event.data.shellInspector === true);
      window.dispatchEvent(new Event('beeftv:workspace-chrome-changed'));
    } else if (event.data.type === 'beeftv:timeline-tabs') {
      const { timelines, activeId, busy } = event.data;
      if (!Array.isArray(timelines) || !timelines.every(item => typeof item?.id === 'string' && typeof item.title === 'string')) return;
      projectTimelineTabs = { timelines, activeId, busy: busy === true };
      window.dispatchEvent(new Event('beeftv:timeline-tabs-changed'));
    } else if (event.data.type === 'beeftv:toggle-inspector') {
      toggleDockInspector?.();
    } else if (event.data.type === 'beeftv:undo') {
      requestUndo?.();
    } else if (event.data.type === 'beeftv:redo') {
      requestRedo?.();
    } else if (event.data.type === 'beeftv:open-export') {
      requestExport?.();
    } else if (event.data.type === 'beeftv:reveal-library' || event.data.type === 'beeftv:reveal-text-presets') {
      const destination = event.data.type === 'beeftv:reveal-library' ? 'builtin' : 'text';
      runtime?.dock?.getState?.().activatePanel?.('assets');
      if (openLibraryDestination) openLibraryDestination(destination);
      else pendingLibraryDestination = destination;
    }
  });
  function chooseImportFiles() {
    post('import-file');
  }
  // Send disk-backed File objects to the same chunked importer as the file picker.
  // Keep library items and timeline-clip gestures on the native editor's own drop path.
  if (parent !== window) {
    window.addEventListener('dragover', event => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }, true);
    window.addEventListener('drop', event => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const files = Array.from(event.dataTransfer.files);
      const timeline = document.querySelector('[data-studio-timeline]');
      const placement = timeline && event.composedPath().includes(timeline) ? 'timeline' : 'library';
      if (files.length) postParent({ type: 'beeftv:import-dropped-files', editId: config.editId, files, placement });
    }, true);
  }
  function saveView() { try { localStorage.setItem(prefKey, JSON.stringify(preferences = { ...preferences, locks: [...locks], names })); } catch { /* View preferences are optional. */ } }
  function emptyTrackNumbers(numbers) {
    const occupied = new Set();
    let last = -1;
    for (const number of numbers) {
      if (!Number.isInteger(number) || number < 0) continue;
      if (number > 4096) return [];
      occupied.add(number);
      last = Math.max(last, number);
    }
    const empty = [];
    for (let number = 0; number < last; number++) if (!occupied.has(number)) empty.push(number);
    return empty;
  }
  function revealEmptyTrackRows(rows) {
    if (preferences.showEmptyTracks !== true) return;
    for (const number of emptyTrackNumbers(rows.keys())) rows.set(number, []);
  }
  window.addEventListener?.('wheel', event => {
    if (event.ctrlKey || event.metaKey) return;
    const previewRoot = event.target?.closest?.('[data-studio-fullscreen-target]')
      || event.target?.closest?.('[data-preview-pan-surface="true"]')?.parentElement;
    if (!previewRoot) return;
    const stage = previewRoot.querySelector('[style*="translate3d"]');
    const match = stage?.style?.transform?.match(/scale\(([\d.]+)\)/);
    const scale = match ? Number(match[1]) : 1;
    if (!Number.isFinite(scale) || scale <= 1.01) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, { passive: false, capture: true });
  window.addEventListener?.('pointerdown', event => {
    if (event.button !== 0 || event.altKey) return;
    const box = event.target?.closest?.('[data-dom-edit-selection-box="true"]');
    if (!box || event.target !== box) return;
    const state = runtime?.player?.getState?.();
    if (!state) return;
    const tdElements = window.__BeeftvEditor?.timelineDrop?.elements?.();
    const all = Array.isArray(tdElements) && tdElements.length ? tdElements : (Array.isArray(state.elements) ? state.elements : []);
    const active = all.find(clip => (clip.key || clip.id) === state.selectedElementId);
    const tag = String(active?.tag || active?.tagName || '').toLowerCase();
    if (active && (Number(active.track) || 0) === 0 && tag === 'video') {
      event.stopPropagation();
    }
  }, true);
  function notice(error) { window.dispatchEvent(new CustomEvent('beeftv:editor-notice', { detail: error instanceof Error ? error.message : String(error) })); }
  function safe(action) { return () => { try { Promise.resolve(action()).catch(notice); } catch (error) { notice(error); } }; }
  function Tool({ label, name, action, disabled, active, options }) {
    const [pending, setPending] = runtime.React.useState(false);
    const blocked = Boolean(disabled) || pending;
    const reason = pending ? '正在保存，请稍候' : typeof disabled === 'string' ? disabled : '';
    const hint = [label, reason || options.hint].filter(Boolean).join('\n');
    return e(runtime.Tooltip, { label: hint, delay: 320, side: options.side || 'top' },
      e('span', { className: 'bf-tool-slot', ...(blocked ? { tabIndex: 0, 'aria-label': hint, 'aria-disabled': true } : {}) },
        e('button', { type: 'button', className: `bf-tool ${pending ? 'bf-tool-pending' : ''}`, 'aria-label': label,
          ...(active !== undefined ? { 'aria-pressed': active } : {}), ...(options.expanded !== undefined ? { 'aria-expanded': options.expanded, 'aria-haspopup': 'dialog' } : {}),
          disabled: blocked, 'aria-busy': pending || undefined, 'data-control': options.control,
          onKeyDown: event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); },
          onClick: async () => {
            if (blocked) return;
            try {
              const result = action();
              if (result?.then) { setPending(true); await result; }
            } catch (error) { notice(error); } finally { setPending(false); }
          } }, pending ? icon('spinner') : options.text || icon(name))));
  }
  function tool(label, name, action, disabled = false, active, key, options = {}) {
    return e(Tool, { key: key || label, label, name, action, disabled, active, options });
  }
  function selected(store) { return store.elements.filter(clip => store.selectedElementIds.has(clip.key || clip.id) || store.selectedElementId === (clip.key || clip.id)); }
  function locked(clip) { return locks.has(String(clip.track)); }
  function ensureEditable(clips) { if (clips.some(locked)) throw new Error('轨道已锁定，请先解锁'); }
  function updateHeight(value) {
    value = Math.max(48, Math.min(120, Number(value) || 72));
    preferences.height = value; saveView(); heightSetter?.(value);
  }
  function applySolo(context) {
    const elements = runtime.player.getState().elements;
    for (const clip of elements) {
      const id = clip.key || clip.id;
      if (clip.tag !== 'audio' && !clip.hasAudio) continue;
      const silence = solos.size > 0 && !solos.has(String(clip.track));
      if (silence) {
        if (!auditioned.has(id)) auditioned.set(id, clip);
        context.onSetElementAttributeLive?.(clip, 'data-volume', '0');
      } else if (!silence && auditioned.has(id)) {
        context.onRevertElementAttributeLive?.(auditioned.get(id), 'data-volume'); auditioned.delete(id);
      }
    }
  }
  function ProjectTimelineTabs() {
    const { React } = runtime;
    const [state, setState] = React.useState(() => projectTimelineTabs);
    const [open, setOpen] = React.useState(false);
    const menu = React.useRef(null);
    const menuButton = React.useRef(null);
    React.useEffect(() => {
      const changed = () => { setState(projectTimelineTabs); setOpen(false); };
      window.addEventListener('beeftv:timeline-tabs-changed', changed);
      if (projectTimelineTabs) setState(projectTimelineTabs);
      postParent({ type: 'beeftv:timeline-tabs-ready', editId: config.editId });
      return () => window.removeEventListener('beeftv:timeline-tabs-changed', changed);
    }, []);
    React.useEffect(() => {
      if (!open) return;
      const close = event => {
        if (!menu.current?.contains(event.target)) setOpen(false);
      };
      document.addEventListener('pointerdown', close);
      return () => document.removeEventListener('pointerdown', close);
    }, [open]);
    if (!state) return null;
    const { timelines, activeId, busy } = state;
    const active = timelines.find(timeline => timeline.id === activeId);
    const act = (action, timelineId) => {
      if (busy) return;
      setOpen(false);
      postParent({ type: 'beeftv:timeline-tab-action', editId: config.editId, action, timelineId });
    };
    return e('div', { className: 'bf-project-timeline-tabs', 'aria-busy': busy },
      e('div', { className: 'bf-project-timeline-list', role: 'tablist', 'aria-label': '工程时间线',
        onKeyDown: event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          const tabs = Array.from(event.currentTarget.querySelectorAll('[role="tab"]:not(:disabled)'));
          if (!tabs.length) return;
          const current = tabs.indexOf(document.activeElement);
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
            : (current + tabs.length + (event.key === 'ArrowLeft' ? -1 : 1)) % tabs.length;
          event.preventDefault();
          event.stopPropagation();
          tabs[next]?.focus();
        },
      }, ...timelines.map((timeline, index) => e('button', { key: timeline.id, type: 'button', role: 'tab',
        'aria-selected': timeline.id === activeId, tabIndex: (active ? timeline.id === active.id : index === 0) ? 0 : -1,
        title: timeline.title, disabled: busy, onClick: () => act('select', timeline.id),
      }, timeline.title))),
      e('button', { type: 'button', className: 'bf-project-timeline-action', disabled: busy,
        'aria-label': '新建空白时间线', title: '新建空白时间线，沿用当前媒体池', onClick: () => act('add') },
      e('span', { 'aria-hidden': true }, '+')),
      active && e('div', { className: 'bf-project-timeline-menu', ref: menu,
        onKeyDown: event => {
          if (event.key !== 'Escape' || !open) return;
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          menuButton.current?.focus();
        },
      },
      e('button', { type: 'button', className: 'bf-project-timeline-action', disabled: busy, ref: menuButton,
        'aria-label': `${active.title}的时间线操作`, 'aria-expanded': open, title: '时间线操作',
        onClick: () => setOpen(value => !value),
      }, e('span', { 'aria-hidden': true }, '⋯')),
      open && !busy && e('div', { className: 'bf-project-timeline-options', 'aria-label': '时间线操作' },
        e('button', { type: 'button', onClick: () => act('rename', active.id) }, '重命名时间线'),
        e('button', { type: 'button', disabled: timelines.length === 1, onClick: () => act('remove', active.id) }, '移除时间线'))));
  }
  function Toolbar(props) {
    runtime = props.bridge;
    const { React, player } = runtime;
    const shell = runtime.shell();
    const context = runtime.timeline();
    const files = runtime.files();
    const clips = player(state => state.elements);
    const selection = player(state => state.selectedElementIds);
    const anchor = player(state => state.selectedElementId);
    const snap = player(state => state.timelineSnapEnabled);
    const ripple = player(state => state.rippleEditEnabled);
    const activeTool = player(state => state.activeTool);
    const zoomMode = player(state => state.zoomMode);
    const zoom = player(state => state.manualZoomPercent);
    const isPlaying = player(state => Boolean(state.isPlaying));
    const playhead = player(state => Number(state.currentTime) || 0);
    const totalDuration = player(state => Number(state.duration) || 0);
    const projectFps = player(state => Number(state.fps) || 30);
    const linked = runtime.linked(state => state.linkedSelection);
    const canUndo = Boolean(shell?.editHistory?.canUndo);
    const canRedo = Boolean(shell?.editHistory?.canRedo);
    const [more, setMore] = React.useState(false);
    const [height, setHeight] = React.useState(preferences.height || 72);
    const [showEmptyTracks, setShowEmptyTracks] = React.useState(preferences.showEmptyTracks === true);
    const [wave, setWave] = React.useState(preferences.wave || 'medium');
    const [speed, setSpeed] = React.useState(false);
    const [busy, setBusy] = React.useState(false);
    React.useEffect(() => {
      requestUndo = () => { if (!busy && shell?.editHistory?.canUndo) shell.handleUndo?.(); };
      requestRedo = () => { if (!busy && shell?.editHistory?.canRedo) shell.handleRedo?.(); };
      postParent({ type: 'beeftv:history-state', editId: config.editId, canUndo, canRedo });
      return () => { requestUndo = undefined; requestRedo = undefined; };
    }, [canUndo, canRedo, busy, shell]);
    const [status, setStatus] = React.useState('');
    const [titleEdit, setTitleEdit] = React.useState(null);
    const [titleError, setTitleError] = React.useState('');
    const titleDialog = React.useRef(null);
    const titleField = React.useRef(null);
    const markersRef = React.useRef((preferences.markers || []).filter(value => Number.isFinite(value) && value >= 0).slice(0, 200));
    const [markers, setMarkers] = React.useState(markersRef.current);
    const chosen = clips.filter(clip => selection.has(clip.key || clip.id) || anchor === (clip.key || clip.id));
    const timelineText = chosen.length === 1 && chosen[0].tag === 'div'
      && /^(?:template_[a-f0-9]+_\d+|text_[a-f0-9]{12,32})$/.test(chosen[0].id) ? chosen[0] : null;
    const editBlocked = busy ? '正在保存，请稍候' : !chosen.length ? '请先选择时间线中的片段' : chosen.some(locked) ? '请先解锁选中片段所在轨道' : false;
    const singleVideoBlocked = editBlocked || (chosen.length !== 1 || chosen[0]?.tag !== 'video' ? '请选择一个视频片段' : false);
    React.useEffect(() => {
      player.getState().setAutoKeyframeEnabled(false);
      const show = event => setStatus(event.detail);
      const clearSolo = () => { solos.clear(); applySolo(context); window.dispatchEvent(new Event('beeftv:solo-changed')); };
      window.addEventListener('beeftv:editor-notice', show);
      window.addEventListener('beeftv:before-export', clearSolo);
      return () => { window.removeEventListener('beeftv:editor-notice', show); window.removeEventListener('beeftv:before-export', clearSolo); };
    }, [player, context]);
    React.useEffect(() => { if (solos.size || auditioned.size) applySolo(context); }, [clips, context]);
    React.useEffect(() => {
      document.documentElement.dataset.bfWave = wave;
      preferences.wave = wave; saveView();
    }, [wave]);
    React.useEffect(() => { preferences.markers = markers; saveView(); }, [markers]);
    React.useEffect(() => {
      const dialog = titleDialog.current;
      if (dialog && !dialog.open) {
        dialog.showModal();
        titleField.current?.focus();
      }
    }, [titleEdit?.id]);
    React.useEffect(() => {
      if (!more) return;
      const close = event => {
        if (event.type === 'keydown' ? event.key === 'Escape' : !event.target.closest('.bf-more-panel,button[aria-label="更多时间线工具"]')) {
          if (event.type === 'keydown') { event.preventDefault(); event.stopPropagation(); }
          setMore(false);
          if (event.type === 'keydown') document.querySelector('button[aria-label="更多时间线工具"]')?.focus();
        }
      };
      document.addEventListener('pointerdown', close); document.addEventListener('keydown', close, true);
      return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close, true); };
    }, [more]);
    const shortcutState = React.useRef({});
    shortcutState.current = { chosen, busy, editBlocked, run, remove, context, atPlayhead, setMarkers };
    React.useEffect(() => {
      if (typeof window === 'undefined' || !window.addEventListener) return;
      const onKeyDown = event => {
        if (event.defaultPrevented || event.isComposing) return;
        const target = event.target;
        if (target && (target.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
        if (typeof document !== 'undefined' && document.querySelector?.('dialog[open]')) return;
        const current = shortcutState.current;
        const key = String(event.key || '').toLowerCase();
        if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && key === 'b') {
          if (current.editBlocked) return;
          event.preventDefault();
          void current.run(async () => {
            ensureEditable(current.chosen);
            const now = current.atPlayhead();
            const targets = current.chosen.filter(clip => now > clip.start && now < clip.start + clip.duration);
            if (!targets.length) throw new Error('请将播放头放在选中片段内部');
            for (const clip of targets) await current.context.onSplitElement?.(clip, now);
          });
          return;
        }
        if (event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey && (event.key === 'Backspace' || event.key === 'Delete')) {
          if (current.editBlocked) return;
          event.preventDefault();
          void current.run(() => current.remove(true));
          return;
        }
        if (!event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && key === 'm') {
          event.preventDefault();
          const time = current.atPlayhead();
          markersRef.current = [...markersRef.current, time];
          current.setMarkers(markersRef.current);
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, []);
    async function run(action) {
      if (busy) return;
      setBusy(true); setStatus('');
      try { await action(); } catch (error) { notice(error); } finally { setBusy(false); }
    }
    async function openTitleEditor(clip) {
      ensureEditable([clip]);
      const source = await files.readProjectFile('index.html');
      const node = new DOMParser().parseFromString(source, 'text/html').getElementById(clip.id);
      const isEditableDiv = node?.tagName === 'DIV' && Boolean(node.textContent?.trim());
      if (node?.getAttribute('data-beeftv-template-text') !== 'true' && !isEditableDiv) throw new Error('未读到该片段的文字');
      setTitleError('');
      setTitleEdit({ id: clip.id, original: node.textContent, text: node.textContent });
    }
    async function saveTitle(event) {
      event.preventDefault();
      if (busy || !titleEdit?.text.trim() || titleEdit.text === titleEdit.original) return;
      setBusy(true); setTitleError('');
      try {
        const clip = player.getState().elements.find(item => item.id === titleEdit.id);
        if (!clip) throw new Error('这个片段已移除，请重新选择');
        ensureEditable([clip]);
        await shell.waitForPendingDomEditSaves();
        const response = await window.fetch(`/api/projects/${encodeURIComponent(shell.projectId)}/file-mutations/patch-element/index.html`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ target: { id: clip.id }, operations: [{ type: 'text-content', property: 'textContent', value: titleEdit.text }] }),
        });
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          throw new Error(payload.error || payload.msg || '文字未保存，请重试');
        }
        await window.__BeeftvSyncFromDisk?.();
        setTitleEdit(null);
        setStatus('已保存文字');
      } catch (reason) { setTitleError(reason.message); }
      finally { setBusy(false); }
    }
    function atPlayhead() { return player.getState().currentTime; }
    function resize(side) {
      const now = atPlayhead();
      const changes = chosen.map(clip => {
        const end = clip.start + clip.duration;
        if (now <= clip.start || now >= end) throw new Error('请将播放头放在选中片段内部');
        return side === 'left' ? { element: clip, start: now, duration: end - now,
          playbackStart: (clip.playbackStart || 0) + (now - clip.start) * (clip.playbackRate || 1) }
          : { element: clip, start: clip.start, duration: now - clip.start, playbackStart: clip.playbackStart };
      });
      return context.onResizeElements?.(changes);
    }
    async function remove(closeGap = false) {
      ensureEditable(chosen);
      const state = player.getState(), old = state.rippleEditEnabled;
      state.setRippleEditEnabled(closeGap);
      try { for (const clip of chosen) await api.actions.handleTimelineElementDelete(clip); }
      finally { state.setRippleEditEnabled(old); }
    }
    function formatTimecode(seconds, fps = 30) {
      const safe = Math.max(0, Number(seconds) || 0);
      const safeFps = Math.max(1, Math.round(Number(fps) || 30));
      const totalFrames = Math.floor(safe * safeFps + 1e-6);
      const frames = totalFrames % safeFps;
      const totalSeconds = Math.floor(totalFrames / safeFps);
      const secs = totalSeconds % 60;
      const mins = Math.floor(totalSeconds / 60) % 60;
      const hrs = Math.floor(totalSeconds / 3600);
      const pad = n => String(n).padStart(2, '0');
      return `${pad(hrs)}:${pad(mins)}:${pad(secs)}:${pad(frames)}`;
    }
    function toggleFullscreenPreview() {
      const target = document.querySelector?.('[data-studio-fullscreen-target]');
      if (!target) return;
      if (document.fullscreenElement) void document.exitFullscreen?.();
      else void target.requestFullscreen?.();
    }
    function changeZoom(value) { const state = player.getState(); state.setZoomMode('manual'); state.setManualZoomPercent(value); }
    const onCommand = action => () => run(action);
    const buttons = [
      tool('导入素材', 'plus', chooseImportFiles),
      e('span', { className: 'bf-divider', key: 'd0' }),
      tool('选择工具（V）', 'pointer', () => player.getState().setActiveTool('select'), false, activeTool === 'select'),
      tool('在播放头处分割选中片段', 'scissors', onCommand(async () => {
        ensureEditable(chosen); const now = atPlayhead();
        const targets = chosen.filter(clip => now > clip.start && now < clip.start + clip.duration);
        if (!targets.length) throw new Error('请将播放头放在选中片段内部');
        for (const clip of targets) await context.onSplitElement?.(clip, now);
      }), editBlocked, undefined, undefined, { hint: '将播放头放在片段内部，在当前位置分成两段（⌘B / Ctrl+B）' }),
      tool('删除播放头左侧', 'left', onCommand(() => resize('left')), editBlocked, undefined, undefined, { hint: '裁掉片段中播放头之前的内容，保留右侧' }),
      tool('删除播放头右侧', 'right', onCommand(() => resize('right')), editBlocked, undefined, undefined, { hint: '裁掉片段中播放头之后的内容，保留左侧' }),
      tool('删除选中片段', 'trash', onCommand(() => remove(false)), editBlocked, undefined, undefined, { hint: '删除片段，保留原有间隙' }),
      tool('波纹删除', 'ripple', onCommand(() => remove(true)), editBlocked, undefined, undefined, { hint: '删除片段，并自动闭合主轨道上的间隙（Shift+Delete）' }),
      e('span', { className: 'bf-divider', key: 'd1' }),
      tool('吸附：对齐片段边缘和播放头', 'magnet', () => player.getState().setTimelineSnapEnabled(!snap), false, snap),
      tool('主轨道磁吸：删除时自动闭合间隙', 'ripple', () => player.getState().setRippleEditEnabled(!ripple), false, ripple),
      tool('关联选择', 'link', () => runtime.linked.getState().setLinkedSelection(!linked), false, linked),
      timelineText && tool('改文字', 'type', () => openTitleEditor(timelineText), editBlocked, undefined, undefined, { text: '改文字', control: 'template-text' }),
    ];
    const additionalTools = [
      tool('撤销（Ctrl+Z）', 'undo', () => shell.handleUndo(), busy ? '正在保存，请稍候' : !canUndo ? '当前没有可撤销的修改' : false, undefined, undefined, { text: '撤销' }),
      tool('重做（Ctrl+Shift+Z）', 'redo', () => shell.handleRedo(), busy ? '正在保存，请稍候' : !canRedo ? '当前没有可重做的修改' : false, undefined, undefined, { text: '重做' }),
      tool('分离音频', 'audio', onCommand(() => context.onLinkEdit?.({ kind: 'detach', element: chosen[0] })),
        singleVideoBlocked || (!chosen[0]?.hasAudio ? '这个片段没有可分离的音轨' : false), undefined, undefined, { text: '分离音频' }),
      tool('变速', 'speed', () => { setSpeed(value => !value); setMore(false); },
        editBlocked || (!chosen.every(clip => ['video', 'audio'].includes(clip.tag)) ? '变速适用于视频或音频片段' : false),
        speed, undefined, { expanded: speed, text: '变速' }),
      tool('在播放头处定格', 'freeze', onCommand(() => context.onFreezeFrame?.(chosen[0], atPlayhead())),
        singleVideoBlocked, undefined, undefined, { text: '定格画面' }),
      tool('添加标记', 'flag', () => {
        const time = atPlayhead(); markersRef.current = [...markersRef.current, time]; setMarkers(markersRef.current);
      }, false, undefined, undefined, { text: '添加标记' }),
      tool('口播精剪与包装', 'wand', onCommand(async () => {
        const res = await window.fetch('/api/beeftv/smart-talking-head', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'full' }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || data.msg || '一键口播精剪失败');
        await files.refreshFileTree?.();
        await window.__BeeftvSyncFromDisk?.();
        setStatus(data.summary || '已完成口播精剪与防呆板多变背景包装');
      }), busy ? '正在处理，请稍候' : false, undefined, 'smart-talking-head',
      { text: '口播精剪与包装', hint: '剪除口播停顿，调整人物取景并加入背景和配乐' }),
      tool('让创作助手处理选中片段', 'sparkles', () => post('assistant', '请根据当前选中的片段帮我剪辑。'),
        editBlocked, undefined, undefined, { text: '把片段交给助手' }),
    ];
    return e('div', { className: 'bf-timeline-tools' },
      e(ProjectTimelineTabs),
      e('div', { className: 'bf-tool-row', role: 'toolbar', 'aria-label': '时间线工具', onKeyDown: event => {
        if (!event.target.closest('button') || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        const items = [...event.currentTarget.querySelectorAll('button:not(:disabled)')];
        const current = items.indexOf(event.target.closest('button'));
        if (current < 0) return;
        event.preventDefault(); event.stopPropagation();
        const index = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length;
        items[index]?.focus();
      } },
        e('div', { className: 'bf-tool-group bf-tools-start' }, ...buttons),
        e('div', { className: 'bf-transport-center', 'aria-label': '播放控制与时间码' },
          e('button', {
            type: 'button',
            className: 'bf-transport-play',
            title: isPlaying ? '暂停（空格）' : '播放（空格）',
            'aria-label': isPlaying ? '暂停时间线' : '播放时间线',
            onClick: () => player.getState().requestPlayback?.(!isPlaying),
          }, isPlaying ? '❚❚' : '▶'),
          e('span', { className: 'bf-timecode', 'aria-label': '当前时间码' },
            e('strong', null, formatTimecode(playhead, projectFps)),
            e('span', { className: 'bf-timecode-sep' }, '/'),
            e('span', { className: 'bf-timecode-total' }, formatTimecode(totalDuration, projectFps)))),
        e('div', { className: 'bf-tool-group bf-tools-end' },
          tool('适配时间线宽度', 'fit', () => player.getState().setZoomMode('fit'), false, zoomMode === 'fit'),
          tool('缩小时间线', 'minus', () => changeZoom((zoomMode === 'fit' ? 100 : zoom) / 1.4)),
          e('input', { type: 'range', min: 50, max: 2000, step: 10, value: zoomMode === 'fit' ? 100 : Math.min(2000, zoom), 'aria-label': '时间线缩放', onChange: event => changeZoom(Number(event.target.value)) }),
          tool('放大时间线', 'plus', () => changeZoom((zoomMode === 'fit' ? 100 : zoom) * 1.4)),
          e('output', { className: 'bf-zoom-readout', 'aria-label': '当前时间线缩放' }, zoomMode === 'fit' ? '适配' : `${Math.round(zoom)}%`),
          e('span', { className: 'bf-divider' }),
          e('span', { className: 'bf-fps-badge', title: '工程帧率' }, `${Math.round(projectFps)}fps`),
          tool('全屏预览', 'fit', toggleFullscreenPreview, false, false),
          tool('更多时间线工具', 'more', () => setMore(value => !value), false, more, undefined, { expanded: more }))),
      more && e('div', { className: 'bf-more-panel', role: 'dialog', 'aria-label': '更多时间线工具' },
        e('div', { className: 'bf-extra-actions', role: 'group', 'aria-label': '更多剪辑操作' }, ...additionalTools),
        e('label', null, '轨道高度', e('input', { type: 'range', min: 48, max: 120, step: 4, value: height, 'aria-label': '轨道高度', onChange: event => { const value = Number(event.target.value); setHeight(value); updateHeight(value); } })),
        e('label', null, '显示空轨', e('input', { type: 'checkbox', 'aria-label': '显示空轨', checked: showEmptyTracks, onChange: event => {
          const show = event.target.checked;
          setShowEmptyTracks(show);
          preferences.showEmptyTracks = show;
          saveView();
          player.setState({ elements: [...player.getState().elements] });
        } })),
        e('div', { className: 'bf-wave-setting' }, '波形占比', ...['small', 'medium', 'large'].map((value, index) => e('button', { key: value, type: 'button', title: `${['小', '中', '大'][index]}波形`, 'aria-label': `${['小', '中', '大'][index]}波形`, 'aria-pressed': wave === value, onClick: () => setWave(value) }, icon(`wave-${value}`)))),
        e('button', { className: 'bf-inline', onClick: () => setMore(false) }, '收起')),
      speed && e('div', { className: 'bf-speed-panel' }, '播放速度', ...[0.5, 1, 1.5, 2, 3].map(rate => e('button', { type: 'button', key: rate, disabled: busy, onClick: safe(() => run(async () => {
        ensureEditable(chosen);
        for (const clip of chosen) {
          await context.onSetElementAttributeQuiet?.(clip, 'data-playback-rate', String(rate), '修改播放速度');
          await context.onResizeElement?.(clip, { start: clip.start, duration: clip.duration * (clip.playbackRate || 1) / rate, playbackStart: clip.playbackStart });
        }
        setSpeed(false);
      })) }, `${rate}×`))),
      titleEdit && e('dialog', { ref: titleDialog, className: 'bf-template-text-editor', 'aria-labelledby': 'bf-template-text-heading',
        onCancel: event => { event.preventDefault(); if (!busy) setTitleEdit(null); }, onKeyDown: event => { if (event.key !== 'Escape') event.stopPropagation(); } },
        e('form', { onSubmit: saveTitle },
          e('h3', { id: 'bf-template-text-heading' }, '改文字'),
          e('textarea', { ref: titleField, value: titleEdit.text, 'aria-label': '模板文字内容', maxLength: 500, disabled: busy,
            onChange: event => setTitleEdit({ ...titleEdit, text: event.target.value }) }),
          titleError && e('p', { role: 'alert', className: 'bf-inline-error' }, titleError),
          e('div', { className: 'bf-template-text-actions' },
            e('button', { type: 'button', disabled: busy, onClick: () => setTitleEdit(null) }, '取消'),
            e('button', { type: 'submit', className: 'bf-asset-action', disabled: busy || !titleEdit.text.trim() || titleEdit.text === titleEdit.original }, busy ? '正在保存…' : '保存文字')))),
      markers.length > 0 && e('div', { className: 'bf-markers' }, ...markers.map((time, index) => e('button', { key: index, title: '点击跳到标记；右键删除', onClick: () => player.getState().requestSeek(time), onContextMenu: event => { event.preventDefault(); markersRef.current = markersRef.current.filter((_, i) => i !== index); setMarkers(markersRef.current); } }, `⚑ ${time.toFixed(2)}s`))),
      status && e('div', { className: 'bf-notice', role: 'alert' }, icon('info'), e('span', null, status), e('button', { onClick: () => setStatus(''), 'aria-label': '关闭提示' }, icon('close'))));
  }
  function TrackHeader(props) {
    runtime = props.bridge;
    const { React } = runtime;
    const context = runtime.timeline();
    const key = String(props.trackNumber);
    const compositions = props.trackElements.filter(clip => clip.compositionSrc);
    const defaultName = compositions.length ? '字卡与动效' : props.trackElements.length ? props.trackLabel : `轨道 ${props.trackDisplayNumber}`;
    const [version, refresh] = React.useReducer(value => value + 1, 0);
    const [renaming, setRenaming] = React.useState(false);
    const [name, setName] = React.useState(names[key] || defaultName);
    const audio = props.isAudioTrack;
    const isTextTrack = !audio && props.trackElements.length > 0 && props.trackElements.every(clip => clip.tag === 'div');
    const trackKind = audio ? 'audio' : isTextTrack ? 'text' : 'video';
    const trackNumber = Number(props.trackNumber);
    let kindRank = props.trackDisplayNumber ?? (Number.isFinite(trackNumber) ? trackNumber + 1 : 1);
    const allClips = runtime.player?.getState?.()?.elements || [];
    if (allClips.length && Number.isFinite(trackNumber)) {
      const byTrack = new Map();
      for (const item of allClips) {
        const t = Number(item.trackIndex ?? item.trackNumber ?? item.track);
        if (!Number.isFinite(t)) continue;
        if (!byTrack.has(t)) byTrack.set(t, []);
        byTrack.get(t).push(item);
      }
      const sameKind = [...byTrack.entries()]
        .filter(([t, list]) => {
          const k = list.every(c => c.tag === 'audio') ? 'audio'
            : list.every(c => c.tag === 'div') ? 'text' : 'video';
          return k === trackKind || t === trackNumber;
        })
        .map(([t]) => t)
        .sort((a, b) => a - b);
      const pos = sameKind.indexOf(trackNumber);
      if (pos >= 0) kindRank = pos + 1;
    }
    const trackBadge = `${audio ? 'A' : isTextTrack ? 'T' : 'V'}${kindRank}`;
    const [hiddenDraft, setHiddenDraft] = React.useState(null);
    const [muteDraft, setMuteDraft] = React.useState(null);
    const hidden = hiddenDraft ?? props.isTrackHidden;
    const soundClips = props.trackElements.filter(clip => clip.hasAudio);
    const muted = muteDraft ?? (soundClips.length > 0 && soundClips.every(clip => clip.muted || (clip.volume ?? 1) === 0));
    React.useEffect(() => {
      window.addEventListener('beeftv:solo-changed', refresh);
      return () => window.removeEventListener('beeftv:solo-changed', refresh);
    }, []);
    function finishName() { const next = name.trim(); if (next) names[key] = next; saveView(); setRenaming(false); }
    return e('div', { role: 'rowheader', 'aria-colindex': 1, 'data-bf-track': key, 'data-track-kind': trackKind,
      className: `bf-track-header ${locks.has(key) ? 'bf-locked' : ''}`,
      style: { width: props.contentOrigin, height: preferences.height || 72, background: props.theme.gutterBackground }, 'data-version': version,
      onPointerDown: event => event.stopPropagation() },
      e('div', { className: 'bf-track-title' },
        e('span', { className: 'bf-track-badge', 'data-track-kind': trackKind }, trackBadge),
        icon(audio ? 'audio' : isTextTrack ? 'type' : 'film'), renaming ? e('input', { autoFocus: true, value: name, 'aria-label': '轨道名称', onChange: event => setName(event.target.value), onBlur: finishName, onKeyDown: event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); finishName(); } if (event.key === 'Escape') { event.preventDefault(); setName(names[key] || defaultName); setRenaming(false); } } })
        : e('button', { title: '重命名轨道', className: 'bf-track-name', onClick: () => { setName(names[key] || defaultName); setRenaming(true); } }, e('span', null, names[key] || defaultName), icon('pencil')),
        compositions.length > 0 && !renaming && e('button', {
          type: 'button', className: 'bf-track-content-button', title: '在主时间线查看和修改合成内容', 'aria-label': '查看合成内容',
          onClick: () => {
            const player = props.bridge.player.getState();
            const clip = compositions.find(item => item.key === player.selectedElementId || item.id === player.selectedElementId)
              || compositions.find(item => item.start <= player.currentTime && player.currentTime < item.start + item.duration) || compositions[0];
            player.setSelectedElementId?.(clip.key || clip.id);
            props.bridge.dock.getState().activatePanel('design');
          },
        }, '查看')),
      e('div', { className: 'bf-track-buttons' },
        tool(locks.has(key) ? '解锁轨道' : '锁定轨道', locks.has(key) ? 'lock' : 'unlock', () => { locks.has(key) ? locks.delete(key) : locks.add(key); saveView(); refresh(); runtime.player.setState({ elements: [...runtime.player.getState().elements] }); }, false, locks.has(key), 'lock', { control: 'lock' }),
        tool(hidden ? (audio ? '取消轨道静音' : '显示轨道') : (audio ? '静音轨道' : '隐藏轨道'), audio ? (hidden ? 'mute' : 'volume') : (hidden ? 'eye-off' : 'eye'), async () => {
          setHiddenDraft(!hidden);
          try { await props.onToggleTrackHidden?.(props.trackNumber, !hidden, props.trackDisplayNumber); }
          finally { setHiddenDraft(null); }
        }, !props.trackElements.length ? '空轨道暂无片段' : locks.has(key) ? '请先解锁轨道' : false, hidden, 'visibility', { control: 'visibility', hint: audio ? '改变整条音频轨道的静音状态' : '改变整条轨道的画面可见状态' }),
        !audio && tool(muted ? '取消轨道声音静音' : '静音轨道声音', muted ? 'mute' : 'volume', async () => {
          const next = !muted;
          setMuteDraft(next);
          preferences.muteVolumes ||= {};
          try {
            for (const clip of soundClips) {
              const identity = clip.key || clip.id;
              if (next && (clip.volume ?? 1) > 0) preferences.muteVolumes[identity] = clip.volume ?? 1;
              const result = await context.onSetElementAttributeQuiet?.(clip, 'data-volume', next ? '0' : String(preferences.muteVolumes[identity] ?? 1), '切换轨道声音');
              if (result?.status && result.status !== 'saved') throw new Error(result.reason || '轨道声音保存失败');
            }
            saveView();
          } finally { setMuteDraft(null); }
        }, !soundClips.length ? '这条轨道没有声音' : locks.has(key) ? '请先解锁轨道' : soundClips.some(clip => clip.muted) ? '素材本身已静音，请先在属性中取消静音' : false, muted, 'mute', { control: 'mute' }),
        tool('独奏轨道', 'volume', () => { solos.has(key) ? solos.delete(key) : solos.add(key); applySolo(context); window.dispatchEvent(new Event('beeftv:solo-changed')); }, !audio && !soundClips.length ? '这条轨道没有声音' : false, solos.has(key), 'solo',
          { control: 'solo', text: 'S', hint: solos.has(key) ? '关闭独奏，恢复其他轨道的声音' : '只试听这条轨道的声音（仅预览）' })));
  }
  function Header(props) {
    runtime = props.bridge;
    const { React } = runtime;
    const shell = runtime.shell();
    const dock = runtime.dock;
    const dockController = dock(state => state.controller);
    const inspectorVisible = dock(state => state.visiblePanels.has('design'));
    React.useEffect(() => {
      if (!dockController || inspectorDefaultApplied) return;
      inspectorDefaultApplied = true;
      if (preferences.inspectorVisible === true) dock.getState().activatePanel('design');
      else dock.getState().setZoneVisible('right', false);
    }, [dockController, dock]);
    const toggleInspector = React.useCallback(() => {
      const state = dock.getState();
      if (!state.controller) return;
      const visible = !state.visiblePanels.has('design');
      inspectorDefaultApplied = true;
      preferences.inspectorVisible = visible;
      saveView();
      if (visible) state.activatePanel('design');
      else state.setZoneVisible('right', false);
    }, [dock]);
    React.useEffect(() => {
      toggleDockInspector = toggleInspector;
      return () => { if (toggleDockInspector === toggleInspector) toggleDockInspector = undefined; };
    }, [toggleInspector]);
    React.useEffect(() => {
      const publish = () => {
        const state = dock.getState();
        postParent({ type: 'beeftv:inspector-state', editId: config.editId,
          ready: Boolean(state.controller), visible: state.visiblePanels.has('design') });
      };
      publish();
      window.addEventListener('beeftv:workspace-chrome-changed', publish);
      return () => window.removeEventListener('beeftv:workspace-chrome-changed', publish);
    }, [dock, dockController, inspectorVisible]);
    const exportInFlight = React.useRef(false);
    const [startingExport, setStartingExport] = React.useState(false);
    const [exportMode, setExportMode] = React.useState('mp4'); // 'mp4' | 'jianying'
    const [exportFps, setExportFps] = React.useState(30);
    const [exportQuality, setExportQuality] = React.useState('standard');
    const [jyStatus, setJyStatus] = React.useState({ detected: false, draftsRoot: null });
    const [jyInstallToDir, setJyInstallToDir] = React.useState(true);
    const [jyDraftName, setJyDraftName] = React.useState('');
    const [jyExporting, setJyExporting] = React.useState(false);
    const [jyResult, setJyResult] = React.useState(null);
    const [jyError, setJyError] = React.useState('');
    const exportDialog = React.useRef(null);
    const renderQueue = shell.renderQueue;
    const exportReady = typeof renderQueue.startRender === 'function' && typeof shell.waitForPendingDomEditSaves === 'function'
      && !startingExport && !renderQueue.isRendering && !renderQueue.ffmpegMissing;
    const startExport = safe(async () => {
      if (!exportReady || exportInFlight.current) return;
      exportInFlight.current = true;
      setStartingExport(true);
      postParent({ type: 'beeftv:export-ready', editId: config.editId, ready: false });
      try {
        window.dispatchEvent(new Event('beeftv:before-export'));
        await shell.waitForPendingDomEditSaves();
        await renderQueue.startRender({ format: 'mp4', fps: exportFps, quality: exportQuality });
      } finally {
        exportInFlight.current = false;
        setStartingExport(false);
      }
    });
    const startJianyingExport = safe(async () => {
      if (jyExporting) return;
      setJyExporting(true); setJyError(''); setJyResult(null);
      try {
        await shell.waitForPendingDomEditSaves?.();
        const response = await window.fetch('/api/beeftv/export-jianying', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: jyDraftName.trim() || undefined, installToJianying: jyInstallToDir }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || data.msg || '导出剪映草稿失败');
        setJyResult(data);
      } catch (reason) { setJyError(reason.message || '导出剪映草稿失败'); }
      finally { setJyExporting(false); }
    });
    const showExport = React.useCallback(() => {
      if (exportDialog.current && !exportDialog.current.open) {
        setJyError(''); setJyResult(null);
        exportDialog.current.showModal();
        void window.fetch('/api/beeftv/jianying-status').then(r => r.ok ? r.json() : null).then(data => {
          if (data) { setJyStatus(data); setJyInstallToDir(Boolean(data.detected)); }
        }).catch(() => {});
      }
    }, []);
    React.useEffect(() => {
      requestExport = showExport;
      return () => { if (requestExport === showExport) requestExport = undefined; };
    }, [showExport]);
    React.useEffect(() => {
      postParent({ type: 'beeftv:export-ready', editId: config.editId, ready: exportReady });
      return () => postParent({ type: 'beeftv:export-ready', editId: config.editId, ready: false });
    }, [exportReady]);
    const [themeMode, setThemeMode] = React.useState(() => window.__BeeftvGetTheme?.() || 'dark');
    React.useEffect(() => {
      const onTheme = ev => setThemeMode(ev.detail || window.__BeeftvGetTheme?.() || 'dark');
      window.addEventListener?.('beeftv:theme-changed', onTheme);
      return () => window.removeEventListener?.('beeftv:theme-changed', onTheme);
    }, []);
    const toggleTheme = () => {
      const next = themeMode === 'light' ? 'dark' : 'light';
      const applied = window.__BeeftvSetTheme ? window.__BeeftvSetTheme(next) : next;
      setThemeMode(applied);
    };
    return e('div', { className: 'bf-studio-header' },
      e('div', { className: 'bf-studio-brand' },
        e('span', { className: 'bf-save-dot' }),
        e('span', { className: 'bf-save-state' }, '自动保存')),
      e('div', { className: 'bf-header-actions' },
        e('button', {
          type: 'button',
          className: 'bf-header-button bf-theme-toggle bf-header-duplicate',
          'data-testid': 'theme-toggle-btn',
          title: '一键切换曜石黑底 / 凝脂白底',
          onClick: toggleTheme,
        }, icon(themeMode === 'light' ? 'sun' : 'moon'), themeMode === 'light' ? '白底' : '黑底'),
        e('button', { type: 'button', className: 'bf-header-button bf-header-inspector-toggle', 'aria-pressed': inspectorVisible,
          disabled: !dockController, title: '显示或收起片段属性', onClick: toggleInspector }, '属性'),
        e('a', { href: props.captureFrameHref, download: props.captureFrameFilename, onClick: props.handleCaptureFrameClick,
          onPointerDown: props.refreshCaptureFrameTime, title: '保存当前画面', className: 'bf-header-button' }, icon('download'), '截帧'),
        e('button', { type: 'button', className: 'bf-header-button bf-header-duplicate', onClick: () => post('aspect-ratio') }, icon('fit'), '比例'),
        e('button', { type: 'button', className: 'bf-export-button bf-header-duplicate', disabled: !exportReady,
          onClick: showExport }, icon('upload'), renderQueue.isRendering || startingExport ? '导出中' : '导出')),
      e('dialog', { ref: exportDialog, className: 'bf-export-dialog', 'aria-labelledby': 'bf-export-title' },
        e('form', { onSubmit: event => {
          event.preventDefault();
          if (exportMode === 'jianying') { void startJianyingExport(); return; }
          exportDialog.current?.close();
          void startExport();
        } },
          e('h2', { id: 'bf-export-title' }, '导出'),
          e('div', { className: 'bf-export-tabs', role: 'tablist', 'aria-label': '导出类型' },
            e('button', { type: 'button', role: 'tab', 'aria-selected': exportMode === 'mp4', onClick: () => setExportMode('mp4') }, '成片视频 (MP4)'),
            e('button', { type: 'button', role: 'tab', 'aria-selected': exportMode === 'jianying', onClick: () => setExportMode('jianying') }, '剪映草稿工程')),
          exportMode === 'mp4' ? e(React.Fragment, null,
            e('div', { className: 'bf-export-format' }, '文件格式', e('span', null, 'MP4')),
            e('label', null, '帧率', e('select', { value: exportFps, onChange: event => setExportFps(Number(event.target.value)) },
              ...[24, 25, 30, 50, 60].map(fps => e('option', { key: fps, value: fps }, `${fps} fps`)))),
            e('label', null, '画质', e('select', { value: exportQuality, onChange: event => setExportQuality(event.target.value) },
              e('option', { value: 'draft' }, '预览'), e('option', { value: 'standard' }, '标准'), e('option', { value: 'high' }, '高画质'))),
            e('div', { className: 'bf-export-dialog-actions' },
              e('button', { type: 'button', className: 'bf-header-button', onClick: () => exportDialog.current?.close() }, '取消'),
              e('button', { type: 'submit', className: 'bf-export-button', disabled: !exportReady }, '开始导出')))
            : e(React.Fragment, null,
              e('p', { className: 'bf-export-hint' }, '将当前多轨视频切片、配乐/音效（含音量）与全部字幕/字卡打包为标准剪映草稿，打开剪映即可换剪映商业字体与贴纸继续精修。'),
              e('label', null, '草稿名称', e('input', {
                type: 'text', maxLength: 60, value: jyDraftName, placeholder: '默认使用当前工程名',
                onKeyDown: event => event.stopPropagation(),
                onChange: event => setJyDraftName(event.target.value),
              })),
              e('label', { className: 'bf-export-check' },
                e('input', { type: 'checkbox', checked: jyInstallToDir, disabled: !jyStatus.detected, onChange: event => setJyInstallToDir(event.target.checked) }),
                e('span', null, jyStatus.detected ? '直接写入本机剪映专业版草稿目录（打开剪映即见）' : '未检测到剪映草稿目录，将导出到「下载/萌样剪映草稿」')),
              jyError && e('p', { role: 'alert', className: 'bf-inline-error' }, jyError),
              jyResult && e('div', { className: 'bf-export-receipt', role: 'status' },
                e('strong', null, jyResult.registeredInJianying ? '已写入剪映草稿库（重启或刷新剪映即可打开）' : '剪映草稿包已导出'),
                e('small', null, `包含 ${jyResult.summary?.videoClips || 0} 段视频、${jyResult.summary?.audioClips || 0} 段音频、${jyResult.summary?.textClips || 0} 条字幕/字卡`),
                e('code', null, jyResult.draftDir)),
              e('div', { className: 'bf-export-dialog-actions' },
                e('button', { type: 'button', className: 'bf-header-button', onClick: () => exportDialog.current?.close() }, jyResult ? '完成' : '取消'),
                e('button', { type: 'submit', className: 'bf-export-button', disabled: jyExporting }, jyExporting ? '正在打包草稿…' : '导出剪映草稿'))))));
  }
  function normalizeMediaSource(value) {
    if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return value;
    const prefix = /^\/__native\/[a-f0-9]{64}(?=\/)/.exec(window.location.pathname)?.[0];
    if (!prefix) return value;
    try {
      const url = new URL(value);
      const preview = `/api/projects/${encodeURIComponent(config.editId)}/preview/`;
      if (url.origin !== window.location.origin || !url.pathname.startsWith(prefix + preview)) return value;
      url.pathname = url.pathname.slice(prefix.length);
      return url.href;
    } catch { return value; }
  }

  function transcriptAssetPath(value) {
    if (typeof value !== 'string' || !value) return null;
    if (!/^(?:https?:\/\/|\/)/i.test(value)) return value.replace(/^\.\//, '');
    try {
      const raw = new URL(value, window.location.origin);
      const url = new URL(normalizeMediaSource(raw.href));
      const prefix = `/api/projects/${encodeURIComponent(config.editId)}/preview/`;
      if (url.origin !== window.location.origin || !url.pathname.startsWith(prefix)) return null;
      return decodeURIComponent(url.pathname.slice(prefix.length));
    } catch { return null; }
  }
  const serverThumbCache = new Map();
  const serverThumbInFlight = new Map();
  async function serverVideoPreview(input, signal) {
    if (typeof window.fetch !== 'function' || !input?.source) return null;
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    let relPath;
    try {
      const url = new URL(normalizeMediaSource(input.source), window.location.origin);
      const previewPrefix = `/api/projects/${encodeURIComponent(config.editId)}/preview/`;
      if (url.origin !== window.location.origin || !url.pathname.startsWith(previewPrefix)) return null;
      relPath = decodeURIComponent(url.pathname.slice(previewPrefix.length));
    } catch { return null; }
    if (!/\.(?:mp4|mov|m4v|mkv|webm)$/i.test(relPath)) return null;
    const start = Math.max(0, Number(input.sourceStart) || 0);
    const span = Number.isFinite(input.sourceRangeDuration) && input.sourceRangeDuration > 0 ? input.sourceRangeDuration : 0;
    const sampleSec = start + span * 0.5;
    const bucket = Math.max(0, Math.round(sampleSec / 2) * 2);
    const key = `${relPath}|${bucket}`;
    const makeResult = entry => {
      const objectUrl = URL.createObjectURL(entry.blob);
      let disposed = false;
      return {
        value: { kind: 'image', url: objectUrl, aspect: entry.aspect },
        weight: entry.width * entry.height * 4,
        dispose() { if (disposed) return; disposed = true; URL.revokeObjectURL(objectUrl); },
      };
    };
    const cached = serverThumbCache.get(key);
    if (cached) return makeResult(cached);
    let pending = serverThumbInFlight.get(key);
    if (!pending) {
      const thumbUrl = `/api/beeftv/video-thumb?path=${encodeURIComponent(relPath)}&t=${bucket}`;
      pending = window.fetch(thumbUrl, { signal })
        .then(async res => {
          if (!res.ok) return null;
          const width = Math.max(1, Number(res.headers.get('X-Thumb-Width')) || 240);
          const height = Math.max(1, Number(res.headers.get('X-Thumb-Height')) || 136);
          const blob = await res.blob();
          if (!blob || blob.size < 64) return null;
          const entry = { blob, width, height, aspect: width / height };
          serverThumbCache.set(key, entry);
          while (serverThumbCache.size > 320) serverThumbCache.delete(serverThumbCache.keys().next().value);
          return entry;
        })
        .catch(() => null)
        .finally(() => serverThumbInFlight.delete(key));
      serverThumbInFlight.set(key, pending);
    }
    const entry = await pending;
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    return entry ? makeResult(entry) : null;
  }

  let videoPreviewActive = 0;
  const videoPreviewQueue = [];
  const videoPreviewBlobCache = new Map();
  function rememberPreviewBlob(key, blob) {
    if (videoPreviewBlobCache.has(key)) videoPreviewBlobCache.delete(key);
    videoPreviewBlobCache.set(key, blob);
    while (videoPreviewBlobCache.size > 160) {
      const oldest = videoPreviewBlobCache.keys().next().value;
      videoPreviewBlobCache.delete(oldest);
    }
  }
  function acquireVideoPreview(signal) {
    return new Promise((resolve, reject) => {
      let queued = true;
      const aborted = () => {
        if (!queued) return;
        queued = false; clearTimeout(timer); signal?.removeEventListener('abort', aborted);
        const index = videoPreviewQueue.indexOf(start); if (index >= 0) videoPreviewQueue.splice(index, 1);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      const timer = setTimeout(aborted, 15_000);
      const start = () => {
        if (!queued) return;
        queued = false; clearTimeout(timer); signal?.removeEventListener('abort', aborted); videoPreviewActive++;
        let released = false;
        resolve(() => {
          if (released) return;
          released = true;
          videoPreviewActive--;
          const drain = () => {
            const limit = videoPreviewQueue.length >= 3 ? 1 : 2;
            while (videoPreviewActive < limit && videoPreviewQueue.length) videoPreviewQueue.shift()?.();
          };
          if (videoPreviewQueue.length >= 3) setTimeout(drain, 35);
          else drain();
        });
      };
      signal?.addEventListener('abort', aborted, { once: true });
      const limit = videoPreviewQueue.length >= 3 ? 1 : 2;
      if (signal?.aborted) aborted(); else if (videoPreviewActive < limit) start(); else videoPreviewQueue.push(start);
    });
  }
  async function nativeVideoPreview(input, signal, settings = {}) {
    const url = new URL(normalizeMediaSource(input.source), window.location.origin);
    if (url.origin !== window.location.origin
      || !url.pathname.startsWith(`/api/projects/${encodeURIComponent(config.editId)}/preview/`)) {
      throw new Error('只能预览当前工程中的视频');
    }
    const release = await acquireVideoPreview(signal);
    const cancelled = () => { if (signal?.aborted) throw new DOMException('Aborted', 'AbortError'); };
    const heavyQueue = videoPreviewQueue.length >= 3;
    const requestedCount = Math.max(1, Math.min(heavyQueue ? 1 : 6, Math.floor(Number(input.frameCount) || 1)));
    const video = document.createElement('video'), canvas = document.createElement('canvas');
    const urls = [];
    const dispose = () => { for (const value of urls.splice(0)) URL.revokeObjectURL(value); canvas.width = 0; canvas.height = 0; };
    const wait = (event, action, ready) => new Promise((resolve, reject) => {
      const finish = error => { clearTimeout(timer); video.removeEventListener(event, done); video.removeEventListener('error', failed);
        signal?.removeEventListener('abort', aborted); error ? reject(error) : resolve(); };
      const done = () => finish(), failed = () => finish(new Error('视频无法解码预览帧'));
      const aborted = () => finish(new DOMException('Aborted', 'AbortError'));
      const timer = setTimeout(() => finish(new Error('视频预览帧读取超时')), 10_000);
      video.addEventListener(event, done, { once: true }); video.addEventListener('error', failed, { once: true });
      signal?.addEventListener('abort', aborted, { once: true });
      if (signal?.aborted) { aborted(); return; }
      try { action?.(); if (ready?.()) done(); } catch (error) { finish(error); }
    });
    try {
      cancelled();
      video.muted = true; video.playsInline = true; video.preload = 'auto';
      video.style.cssText = 'position:fixed;left:-2px;top:-2px;width:1px;height:1px;opacity:0;pointer-events:none';
      document.body.appendChild(video);
      await wait('loadeddata', () => { video.src = url.href; video.load(); }, () => video.readyState >= 2);
      cancelled();
      if (!(video.videoWidth > 0 && video.videoHeight > 0 && Number.isFinite(video.duration) && video.duration > 0)) throw new Error('视频尺寸或时长无效');
      const aspect = video.videoWidth / video.videoHeight;
      const maxWidth = Math.max(1, Math.min(heavyQueue ? 240 : 640, Number(settings.posterMaxPhysicalWidth) || 320));
      const maxHeight = Math.max(1, Math.min(heavyQueue ? 136 : 360, Number(settings.posterMaxPhysicalHeight) || 180));
      canvas.width = Math.max(1, Math.round(Math.min(maxWidth, maxHeight * aspect)));
      canvas.height = Math.max(1, Math.round(canvas.width / aspect));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('无法创建视频预览画布');
      const start = Math.max(0, Math.min(Number(input.sourceStart) || 0, video.duration));
      const span = Math.max(0, Math.min(Number.isFinite(input.sourceRangeDuration) ? input.sourceRangeDuration : video.duration - start, video.duration - start));
      const count = requestedCount;
      for (let index = 0; index < count; index++) {
        cancelled();
        const time = Math.min(Math.max(0, video.duration - 0.001), start + span * (count === 1 ? 0.5 : index / (count - 1)));
        const bucket = Math.round(time * 2) / 2;
        const cacheKey = `${url.href}|${canvas.width}x${canvas.height}|${bucket}`;
        const cachedBlob = heavyQueue ? videoPreviewBlobCache.get(cacheKey) : null;
        if (cachedBlob) {
          urls.push(URL.createObjectURL(cachedBlob));
          continue;
        }
        if (Math.abs(video.currentTime - time) > 0.0001) await wait('seeked', () => { video.currentTime = time; });
        cancelled(); context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve, reject) => {
          const finish = (value, error) => { clearTimeout(timer); signal?.removeEventListener('abort', aborted); error ? reject(error) : resolve(value); };
          const aborted = () => finish(null, new DOMException('Aborted', 'AbortError'));
          const timer = setTimeout(() => finish(null, new Error('视频预览帧编码超时')), 3_000);
          signal?.addEventListener('abort', aborted, { once: true });
          if (signal?.aborted) { aborted(); return; }
          try { canvas.toBlob(value => finish(value, value ? null : new Error('视频预览帧编码失败')), 'image/jpeg', 0.78); }
          catch (error) { finish(null, error); }
        });
        cancelled();
        rememberPreviewBlob(cacheKey, blob);
        urls.push(URL.createObjectURL(blob));
      }
      return { value: urls.length === 1 ? { kind: 'image', url: urls[0], aspect } : { kind: 'filmstrip', urls: [...urls], aspect },
        weight: canvas.width * canvas.height * 4 * urls.length, dispose };
    } catch (error) { dispose(); throw error; }
    finally { try { video.pause(); video.removeAttribute('src'); video.load(); video.remove(); } finally { release(); } }
  }
  function VideoPoster({ src, label, React }) {
    const [failed, setFailed] = React.useState(false);
    return failed ? e('span', { className: 'bf-media-preview-state' }, '预览不可用')
      : e('img', { src, alt: label, loading: 'lazy', decoding: 'async', draggable: false, onError: () => setFailed(true) });
  }

  function PoolAssetDetails({ kind, url, waveformUrl, React }) {
    const e = React.createElement;
    const target = React.useRef(null);
    const [duration, setDuration] = React.useState(null);
    const [waveform, setWaveform] = React.useState([]);
    React.useEffect(() => {
      if (kind === 'image') return;
      const controller = new AbortController();
      let media, observer, fallback, started = false;
      const releaseMedia = () => {
        if (!media) return;
        window.clearTimeout(fallback);
        media.removeAttribute('src');
        media.load();
        media = null;
      };
      function read() {
        if (started) return;
        started = true;
        observer?.disconnect();
        media = document.createElement(kind === 'audio' ? 'audio' : 'video');
        media.preload = 'metadata';
        media.addEventListener('error', releaseMedia, { once: true, signal: controller.signal });
        media.addEventListener('loadedmetadata', () => {
          const seconds = Number(media.duration);
          releaseMedia();
          if (!Number.isFinite(seconds) || seconds <= 0) return;
          setDuration(seconds);
          // The existing renderer decodes the whole waveform. Keep the media pool's initial work limited to short visible audio.
          if (!waveformUrl || seconds > 120) return;
          void window.fetch(waveformUrl, { signal: controller.signal })
            .then(response => response.ok ? response.json() : null)
            .then(value => {
              const peaks = value?.peaks;
              if (!controller.signal.aborted && Array.isArray(peaks) && peaks.length > 24) {
                const bars = Array.from({ length: 24 }, (_, index) => Math.max(0, ...peaks
                  .slice(Math.floor(index * peaks.length / 24), Math.floor((index + 1) * peaks.length / 24))
                  .filter(Number.isFinite)));
                setWaveform(bars.map(value => Math.min(1, value)));
              }
            }).catch(() => { /* Keep the duration and preview available when no waveform can be decoded. */ });
        }, { once: true, signal: controller.signal });
        fallback = window.setTimeout(releaseMedia, 5000);
        media.src = url;
      }
      if (typeof window.IntersectionObserver === 'function' && target.current) {
        observer = new window.IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) read(); });
        observer.observe(target.current);
      } else read();
      return () => { controller.abort(); observer?.disconnect(); releaseMedia(); };
    }, [kind, url, waveformUrl]);
    if (kind === 'image') return null;
    const rounded = Math.round(duration);
    const display = duration !== null && duration < 1 ? `${duration.toFixed(1)} 秒`
      : `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, '0')}`;
    return e('span', { className: 'bf-pool-details', ref: target },
      waveform.length > 0 && e('span', { className: 'bf-pool-wave', role: 'img', 'aria-label': '素材音频波形' },
        ...waveform.map((peak, index) => e('i', { key: index, style: { height: `${Math.round(100 * peak)}%` } }))),
      duration !== null && e('time', { className: 'bf-pool-duration', dateTime: `PT${duration}S`, 'aria-label': '原素材时长',
        title: `${duration.toFixed(2)} 秒`, 'data-source-duration': duration }, display));
  }

  const projectMediaKind = path => /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(path) ? 'audio'
    : /\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(path) ? 'video'
    : /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(path) ? 'image' : null;

  function labelTimelineAudio(markup, label) {
    if (typeof label !== 'string' || !label.trim() || !markup.startsWith('<audio ')) return markup;
    const escaped = label.trim().slice(0, 120).replaceAll('&', '&amp;').replaceAll('"', '&quot;')
      .replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return markup.replace('<audio ', () => `<audio data-label="${escaped}" `);
  }

  async function mediaPoolFolderRequest(input, signal) {
    const response = await window.fetch('/api/beeftv/media-pool-folders', input ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    } : { signal });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(result.error || '暂时无法读取媒体池文件夹。'), { reason: result.reason });
    return result;
  }

  // ============================================================================
  // 极简清爽 5 栏侧边面板（专为 200px~260px 窄栏优化，零折行、零重叠、零堆叠）
  // ============================================================================
  let shotcraftCatalogPromise;
  function loadShotcraftCatalog() {
    if (!shotcraftCatalogPromise) shotcraftCatalogPromise = window.fetch('/api/beeftv/shotcraft')
      .then(response => {
        if (!response.ok) throw new Error('未能读取 Shotcraft 转场');
        return response.json();
      })
      .then(result => result.items)
      .catch(error => { shotcraftCatalogPromise = null; throw error; });
    return shotcraftCatalogPromise;
  }
  async function writeShotcraft(shell, input) {
    await shell.waitForPendingDomEditSaves?.();
    const response = await window.fetch('/api/beeftv/shotcraft', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || result.msg || 'Shotcraft 转场未保存');
    await window.__BeeftvSyncFromDisk?.();
    return result;
  }

  function SourceTranscript({ React, sources, assetName, mediaURL, selected, onSelect, seekTimeline, locateWord, cutTimeline, currentSourceTime, onGenerateCaptions, onPolishWithAI }) {
    const e = React.createElement;
    const file = sources.includes(selected) ? selected : sources.length === 1 ? sources[0] : '';
    const [view, setView] = React.useState(null);
    const [error, setError] = React.useState('');
    const [busy, setBusy] = React.useState(false);
    const [refresh, setRefresh] = React.useState(0);
    const [editing, setEditing] = React.useState(null);
    const [activeLine, setActiveLine] = React.useState(null);
    const [previewTime, setPreviewTime] = React.useState(null);
    const [wordSelection, setWordSelection] = React.useState(null);
    const [cutNotice, setCutNotice] = React.useState('');
    const [searchQuery, setSearchQuery] = React.useState('');
    const preview = React.useRef(null);
    React.useEffect(() => {
      setView(null); setError(''); setEditing(null); setActiveLine(null); setPreviewTime(null); setWordSelection(null); setCutNotice(''); setSearchQuery('');
      if (!file) return;
      let active = true, timer;
      async function load(action) {
        try {
          const value = await transcriptRequest(action, file);
          if (!active) return;
          setView(value);
          if (['queued', 'running'].includes(value.transcript?.status)) timer = window.setTimeout(() => void load('poll'), 1300);
        } catch (reason) { if (active) setError(reason.message); }
      }
      void load('read');
      return () => { active = false; window.clearTimeout(timer); };
    }, [file, refresh]);
    const transcript = view?.transcript?.file === file ? view.transcript : null;
    const running = ['queued', 'running'].includes(transcript?.status);
    const completed = transcript?.status === 'succeeded';
    const failed = ['failed', 'cancelled'].includes(transcript?.status);
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const visibleSegments = completed
      ? transcript.segments
        .map((segment, index) => ({ segment, index }))
        .filter(({ segment }) => !normalizedQuery || segment.text.toLowerCase().includes(normalizedQuery))
      : [];
    const playingIndex = completed && Number.isFinite(currentSourceTime)
      ? transcript.segments.findIndex(segment => currentSourceTime * 1000 >= segment.startMs && currentSourceTime * 1000 <= segment.endMs)
      : -1;
    function formatSrtTime(milliseconds) {
      const clamped = Math.max(0, Math.round(milliseconds));
      const h = Math.floor(clamped / 3_600_000);
      const m = Math.floor((clamped % 3_600_000) / 60_000);
      const s = Math.floor((clamped % 60_000) / 1000);
      const ms = clamped % 1000;
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
    }
    function exportSrt() {
      if (!completed || !transcript.segments.length) return;
      const body = transcript.segments.map((segment, index) =>
        `${index + 1}\n${formatSrtTime(segment.startMs)} --> ${formatSrtTime(segment.endMs)}\n${segment.text.trim()}\n`).join('\n');
      const blob = new Blob([body], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${assetName(file).replace(/\.[^.]+$/, '') || 'transcript'}.srt`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setCutNotice('已导出 SRT 字幕文件。');
    }
    async function generateCaptions() {
      if (busy || !completed || !transcript.segments.length || !onGenerateCaptions) return;
      setBusy(true); setError(''); setCutNotice('');
      try {
        const count = await onGenerateCaptions(file, transcript.segments);
        setCutNotice(`已将 ${count} 条校准字幕写入当前时间线，可撤销。`);
      } catch (reason) { setError(reason.message); }
      finally { setBusy(false); }
    }
    function seekPreview(element, seconds) {
      if (element && Number.isFinite(element.duration)) element.currentTime = Math.min(seconds, element.duration);
    }
    function seek(segment, index) {
      setActiveLine(index);
      setWordSelection(null);
      const seconds = segment.startMs / 1000;
      if (seekTimeline(file, seconds, segment.endMs / 1000)) { setPreviewTime(null); return; }
      setPreviewTime(seconds);
      seekPreview(preview.current, seconds);
    }
    function selectWord(segment, index, wordIndex, extend) {
      setWordSelection({ index, anchor: extend && wordSelection?.index === index ? wordSelection.anchor : wordIndex, focus: wordIndex });
      setCutNotice(''); setError('');
      const word = segment.words[wordIndex];
      if (seekTimeline(file, word.startMs / 1000, word.endMs / 1000)) setPreviewTime(null);
    }
    async function removeWords(index, first, last, from, to) {
      if (busy) return;
      setBusy(true); setError(''); setCutNotice('');
      try {
        const result = await cutTimeline({ file, revision: transcript.revision, index, first, last, from, to });
        setWordSelection(null);
        setCutNotice(`已从时间线剪掉 ${result.removedSeconds.toFixed(2)} 秒，可撤销。`);
      } catch (reason) { setError(reason.message); }
      finally { setBusy(false); }
    }
    function renderWords(segment, index) {
      if (activeLine !== index || !segment.words?.length) return null;
      const range = wordSelection?.index === index ? wordSelection : null;
      const first = range ? Math.min(range.anchor, range.focus) : -1;
      const last = range ? Math.max(range.anchor, range.focus) : -1;
      const from = segment.words[first]?.startMs / 1000;
      const to = segment.words[last]?.endMs / 1000;
      const canCut = range && locateWord(file, from, to);
      return e('div', { className: 'bf-transcript-words' },
        segment.recognizedText !== segment.text && e('span', { className: 'bf-transcript-words-caption' }, '原声识别词'),
        e('div', { className: 'bf-transcript-word-buttons', role: 'group', 'aria-label': '选择要剪掉的原声词' },
          ...segment.words.map((word, wordIndex) => {
            const present = Boolean(locateWord(file, word.startMs / 1000, word.endMs / 1000));
            return e('button', { key: wordIndex, type: 'button', className: 'bf-transcript-word', 'aria-pressed': wordIndex >= first && wordIndex <= last,
              'data-in-timeline': present, title: present ? `定位 ${formatTime(word.startMs)}，按住 Shift 可连续选择` : '这个词目前没有完整保留在时间线',
              onClick: event => selectWord(segment, index, wordIndex, event.shiftKey) }, word.text);
          })),
        range && e('div', { className: 'bf-bin-actions' },
          e('button', { type: 'button', className: 'bf-asset-action', disabled: busy || !canCut,
            onClick: () => void removeWords(index, first, last, from, to) }, busy ? '正在保存…' : '剪掉选中词'),
          !canCut && e('span', { className: 'bf-transcript-words-caption' }, '选词需要完整保留在同一时间线片段内。')));
    }
    async function update(action) {
      if (busy || !file) return;
      setBusy(true); setError('');
      try {
        const value = await transcriptRequest(action, file, action === 'correct'
          ? { revision: transcript.revision, index: editing.index, text: editing.text } : undefined);
        setView(value);
        if (action === 'correct') setEditing(null);
        else setRefresh(value => value + 1);
      } catch (reason) { setError(reason.message); }
      finally { setBusy(false); }
    }
    function formatTime(milliseconds) {
      const seconds = Math.floor(milliseconds / 1000);
      return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}.${String(Math.floor(milliseconds % 1000 / 100))}`;
    }
    if (!sources.length) return e('p', { className: 'bf-bin-status' }, '导入有讲话的音频或视频，就可以在这里转写。');
    return e('section', { className: 'bf-transcript', 'aria-label': '素材逐字稿' },
      e('div', { className: 'bf-transcript-controls' },
        e('label', null, e('span', null, '素材'),
          e('select', { value: file, disabled: busy, onChange: event => { setView(null); setEditing(null); onSelect(event.target.value); } },
            e('option', { value: '', disabled: true }, '选择音频或视频'),
            ...sources.map(source => e('option', { key: source, value: source }, assetName(source))))),
        file && view && !running && !completed && e('button', { type: 'button', className: 'bf-asset-action', disabled: busy,
          onClick: () => void update('start') }, busy ? '提交中' : failed ? '重新转写' : '本机转写')),
      file && !view && !error && e('p', { className: 'bf-bin-status', role: 'status' }, '正在读取逐字稿…'),
      running && e('p', { className: 'bf-bin-status', role: 'status' }, transcript.status === 'queued' ? '等待本机转写…' : '正在识别讲话…'),
      failed && e('p', { className: 'bf-bin-status', role: 'alert' }, transcript.error || '这次转写没有完成。'),
      cutNotice && e('p', { className: 'bf-bin-status', role: 'status' }, cutNotice),
      completed && transcript.segments.some(segment => segment.words?.length) && !cutNotice
        && e('p', { className: 'bf-bin-status' }, '点一句，再选词就能剪掉对应的声音和画面。'),
      error && e('div', { className: 'bf-bin-actions' }, e('p', { role: 'alert' }, error),
        e('button', { type: 'button', className: 'bf-asset-action', onClick: () => setRefresh(value => value + 1) }, '重新读取')),
      previewTime !== null && e('div', { className: 'bf-transcript-preview' },
        e('div', { className: 'bf-bin-actions' }, e('span', null, '原素材预览'),
          e('button', { type: 'button', className: 'bf-asset-action', onClick: () => setPreviewTime(null) }, '关闭')),
        e(projectMediaKind(file) === 'video' ? 'video' : 'audio', { ref: preview, src: mediaURL(file), controls: true,
          preload: 'metadata', playsInline: true, onLoadedMetadata: event => seekPreview(event.currentTarget, previewTime) })),
      completed && !transcript.segments.length && e('p', { className: 'bf-bin-status' }, '未识别到讲话。'),
      completed && transcript.segments.length > 0 && e(React.Fragment, null,
        e('div', { className: 'bf-transcript-actions' },
          onGenerateCaptions && e('button', { type: 'button', className: 'bf-asset-action bf-transcript-primary', disabled: busy,
            onClick: () => void generateCaptions() }, icon('sparkles'), '生成字幕轨'),
          onPolishWithAI && e('button', { type: 'button', className: 'bf-asset-action', disabled: busy,
            onClick: () => onPolishWithAI(file) }, 'AI 精剪'),
          e('button', { type: 'button', className: 'bf-asset-action', disabled: busy, onClick: exportSrt }, icon('download'), 'SRT')),
        e('label', { className: 'bf-search' }, icon('search'),
          e('input', { value: searchQuery, placeholder: '搜索台词关键词…', 'aria-label': '搜索逐字稿台词',
            onChange: event => setSearchQuery(event.target.value) })),
        !visibleSegments.length && e('p', { className: 'bf-bin-status' }, `没有匹配「${searchQuery}」的台词。`),
        visibleSegments.length > 0 && e('ol', { className: 'bf-transcript-lines' }, ...visibleSegments.map(({ segment, index }) =>
        e('li', { key: index }, editing?.index === index ? e('div', { className: 'bf-transcript-edit' },
          e('textarea', { value: editing.text, maxLength: 4000, rows: 3, 'aria-label': `修改 ${formatTime(segment.startMs)} 的文字`,
            onChange: event => setEditing({ index, text: event.target.value }) }),
          e('div', { className: 'bf-bin-actions' },
            e('button', { type: 'button', className: 'bf-asset-action', disabled: busy || !editing.text.trim(), onClick: () => void update('correct') }, '保存文字'),
            e('button', { type: 'button', className: 'bf-asset-action', disabled: busy, onClick: () => setEditing(null) }, '取消')))
          : e(React.Fragment, null, e('div', { className: 'bf-transcript-row' },
            e('button', { type: 'button', className: 'bf-transcript-line', 'aria-current': activeLine === index, 'data-playing': playingIndex === index || undefined, onClick: () => seek(segment, index) },
              e('time', null, formatTime(segment.startMs)), e('span', null, segment.text)),
            e('button', { type: 'button', className: 'bf-asset-action', 'aria-label': `修改 ${formatTime(segment.startMs)} 的文字`,
              onClick: () => { setWordSelection(null); setEditing({ index, text: segment.text }); } }, '修改')), renderWords(segment, index)))))));
  }

  function Library(props) {
    runtime = props.bridge;
    const { React } = runtime;
    const files = runtime.files();
    const shell = runtime.shell();
    const clips = runtime.player(state => state.elements);
    const [assetNames, setAssetNames] = React.useState({});
    const [assetImportOrder, setAssetImportOrder] = React.useState({});
    const [poolView, setPoolView] = React.useState(preferences.poolView === 'list' ? 'list' : 'grid');
    const [poolSort, setPoolSort] = React.useState(['recent', 'name-desc'].includes(preferences.poolSort) ? preferences.poolSort : 'name-asc');
    const [poolToolsOpen, setPoolToolsOpen] = React.useState(null);
    const poolToolTriggers = React.useRef({});
    const [poolFolderState, setPoolFolderState] = React.useState(null);
    const [poolFolderId, setPoolFolderId] = React.useState(null);
    const [poolFolderReload, setPoolFolderReload] = React.useState(0);
    const [poolFolderLoadError, setPoolFolderLoadError] = React.useState('');
    const [poolFolderDialog, setPoolFolderDialog] = React.useState(null);
    const [poolFolderError, setPoolFolderError] = React.useState('');
    const [poolFolderBusy, setPoolFolderBusy] = React.useState(false);
    const poolFolderDialogRef = React.useRef(null);
    const [projectGraphics, setProjectGraphics] = React.useState([]);
    const [captionsExpanded, setCaptionsExpanded] = React.useState(false);
    const [poolScope, setPoolScope] = React.useState('all'); // 'all' | 'used' | 'layers'
    const usedOnly = poolScope === 'used';
    const setUsedOnly = next => setPoolScope(next ? 'used' : 'all');
    const [usedTimeline, setUsedTimeline] = React.useState(null);
    const [usedTimelineError, setUsedTimelineError] = React.useState('');
    const [projectType, setProjectType] = React.useState('all');
    const [projectPreview, setProjectPreview] = React.useState(null);
    const [transcriptFile, setTranscriptFile] = React.useState('');
    const [category, setCategory] = React.useState(pendingLibraryDestination === 'text' ? 'text' : 'media');
    const [sourceMode, setSourceMode] = React.useState(pendingLibraryDestination === 'builtin' ? 'builtin' : 'project');
    const [fxSubTab, setFxSubTab] = React.useState('backdrop'); // 'backdrop' | 'transition' | 'lut' | 'effect'
    const [shotcraft, setShotcraft] = React.useState(null);
    const [shotcraftPreview, setShotcraftPreview] = React.useState(null);
    const [shotcraftError, setShotcraftError] = React.useState('');
    const [placedShotcraft, setPlacedShotcraft] = React.useState([]);
    const [audioSubTab, setAudioSubTab] = React.useState('project');
    const [offlineSounds, setOfflineSounds] = React.useState(null);
    const [offlineSoundError, setOfflineSoundError] = React.useState('');
    const [soundCategory, setSoundCategory] = React.useState('');
    const [textSubTab, setTextSubTab] = React.useState(pendingLibraryDestination === 'text' ? 'plate' : 'sticker');
    const [speakerFrameStyle, setSpeakerFrameStyle] = React.useState('cycle');
    const [styleDnaItems, setStyleDnaItems] = React.useState(null);
    const [styleDnaLoading, setStyleDnaLoading] = React.useState(false);
    const [styleDnaExtracting, setStyleDnaExtracting] = React.useState(false);
    const [styleDnaFile, setStyleDnaFile] = React.useState('');
    const [styleDnaName, setStyleDnaName] = React.useState('');
    const [styleDnaError, setStyleDnaError] = React.useState('');
    const [search, setSearch] = React.useState('');
    const [builtInItems, setBuiltInItems] = React.useState(null);
    const [builtInLoading, setBuiltInLoading] = React.useState(false);
    const [builtInError, setBuiltInError] = React.useState('');
    const [stockQuery, setStockQuery] = React.useState('');
    const [stockKind, setStockKind] = React.useState('all');
    const [stockItems, setStockItems] = React.useState([]);
    const [stockLoading, setStockLoading] = React.useState(false);
    const [stockSearched, setStockSearched] = React.useState(false);
    const [polishNotice, setPolishNotice] = React.useState('');
    const [text, setText] = React.useState('在这里输入文字');
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState('');
    const [audioPreviewKey, setAudioPreviewKey] = React.useState(null);
    const [previewStockId, setPreviewStockId] = React.useState(null);
    const [musicStyle, setMusicStyle] = React.useState('');
    const [musicSeconds, setMusicSeconds] = React.useState(20);
    const [musicStatus, setMusicStatus] = React.useState(null);
    const [musicError, setMusicError] = React.useState('');
    const [musicBusy, setMusicBusy] = React.useState(false);
    const [musicRefresh, refreshMusic] = React.useReducer(value => value + 1, 0);
    const audioPreview = React.useRef(null);
    const assetInsertPending = React.useRef(false);
    const input = React.useRef(null);
    const timelinePlaying = runtime.player(state => state.isPlaying);
    const playheadTime = runtime.player(state => state.currentTime);
    React.useEffect(() => {
      if (!timelinePlaying) return;
      stopAudioPreview();
      setProjectPreview(current => projectMediaKind(current || '') === 'video' ? null : current);
      setPreviewStockId(null);
    }, [timelinePlaying]);
    React.useEffect(() => {
      if (category !== 'audio' || audioSubTab !== 'bgm') return;
      const control = new AbortController();
      let timer;
      async function check() {
        try {
          const value = await musicRequest('/status', { signal: control.signal });
          if (control.signal.aborted) return;
          setMusicStatus(value);
          timer = window.setTimeout(check, value.job?.status === 'running' ? 1300 : 6500);
        } catch (reason) {
          if (!control.signal.aborted) setMusicError(reason.message);
        }
      }
      void check();
      return () => { control.abort(); window.clearTimeout(timer); };
    }, [category, audioSubTab, musicRefresh]);
    React.useEffect(() => {
      if (category !== 'fx' || fxSubTab !== 'transition') {
        setShotcraftPreview(null);
        return;
      }
      let active = true;
      loadShotcraftCatalog().then(items => { if (active) setShotcraft(items); })
        .catch(error => { if (active) setShotcraftError(error.message); });
      return () => { active = false; };
    }, [category, fxSubTab]);
    React.useEffect(() => {
      pendingLibraryDestination = undefined;
      const open = destination => {
        setSearch(''); setError('');
        if (destination === 'text') { setCategory('text'); setTextSubTab('plate'); }
        else { setCategory('media'); setSourceMode('builtin'); }
      };
      openLibraryDestination = open;
      return () => { if (openLibraryDestination === open) openLibraryDestination = undefined; };
    }, []);
    React.useEffect(() => {
      stopAudioPreview();
      setPreviewStockId(null);
      setProjectPreview(null);
      return () => {
        audioPreview.current?.element.pause();
        audioPreview.current = null;
      };
    }, [category, sourceMode, audioSubTab, projectType, poolFolderId]);
    const assetKey = files.assets.join('\n');
    const clipNameKey = clips.map(clip => `${clip.id || clip.key || ''}\t${clip.src || ''}\t${clip.label || ''}`).join('\n');
    const inProjectMedia = category === 'media' && sourceMode === 'project';
    const inTranscript = category === 'transcript';
    React.useEffect(() => {
      if (!inProjectMedia) return;
      let pending;
      function refreshUsed() {
        pending?.abort();
        const request = new AbortController();
        pending = request;
        void window.fetch('/api/beeftv/used-media', { signal: request.signal }).then(async response => {
          const content = await response.json();
          if (!response.ok || !Array.isArray(content.assets) || !Array.isArray(content.graphics)) {
            throw new Error('未能读取已用素材，请切换回媒体池重试。');
          }
          if (!request.signal.aborted) {
            setUsedTimeline(content);
            setUsedTimelineError('');
          }
        }).catch(() => {
          if (!request.signal.aborted) {
            setUsedTimeline(null);
            setUsedTimelineError('未能读取已用素材，请切换回媒体池重试。');
          }
        });
      }
      refreshUsed();
      window.addEventListener('beeftv:project-revision', refreshUsed);
      return () => {
        pending?.abort();
        window.removeEventListener('beeftv:project-revision', refreshUsed);
      };
    }, [inProjectMedia, assetKey, clipNameKey]);
    React.useEffect(() => {
      let active = true;
      void files.readProjectFile('index.html').then(source => {
        const doc = new DOMParser().parseFromString(source, 'text/html');
        const labels = {}, importOrder = {};
        const knownAssets = new Set(files.assets);
        for (const [index, node] of [...doc.querySelectorAll('meta[name="beeftv-asset-name"]')].entries()) {
          const path = node.getAttribute('content'), label = node.getAttribute('data-label');
          if (!path || !knownAssets.has(path)) continue;
          importOrder[path] = index;
          if (label) labels[path] = label;
        }
        for (const node of doc.querySelectorAll('.clip[src][data-label]')) {
          const path = node.getAttribute('src').replace(/^\.\//, ''), label = node.getAttribute('data-label');
          if (!labels[path] && label && knownAssets.has(path)) {
            const extension = path.match(/\.[^.\/]+$/)?.[0] || '';
            labels[path] = extension && !label.toLowerCase().endsWith(extension.toLowerCase()) ? label + extension : label;
          }
        }
        if (active) {
          setAssetNames(labels);
          setAssetImportOrder(importOrder);
          setProjectGraphics([...doc.querySelectorAll('.clip[id][data-track-kind="graphics"], .clip[id][data-composition-src]')]
            .filter(node => node.matches('[data-composition-src]') || !node.matches('img,video,audio'))
            .map(node => ({ id: node.id, label: node.getAttribute('data-label') || node.textContent.trim().slice(0, 80) || '工程合成',
              start: Number(node.getAttribute('data-start')) || 0 }))
            .sort((a, b) => a.start - b.start));
          setPlacedShotcraft([...doc.querySelectorAll('.clip[id][data-mengyang-shotcraft-motion]')].map(node => ({
            id: node.id, label: node.getAttribute('data-label')?.replace(/^Shotcraft · /, '') || 'Shotcraft 转场',
            start: Number(node.getAttribute('data-start')),
          })).filter(item => Number.isFinite(item.start)).sort((a, b) => a.start - b.start));
        }
      }).catch(() => { /* Keep the file list usable if source is temporarily unavailable. */ });
      return () => { active = false; };
    }, [assetKey, clipNameKey, files.readProjectFile]);

    const usedAssets = React.useMemo(() => new Map((usedTimeline?.assets || []).flatMap(item =>
      item.paths.map(path => [path, item]))), [usedTimeline]);
    const assetName = path => assetNames[path] || usedAssets.get(path)?.label || path.split('/').pop();
    const assetKind = path => usedAssets.get(path)?.kind || projectMediaKind(path);
    React.useEffect(() => {
      if (!inProjectMedia) { setPoolToolsOpen(null); return; }
      const controller = new AbortController();
      setPoolFolderLoadError('');
      void mediaPoolFolderRequest(undefined, controller.signal).then(value => {
        if (!controller.signal.aborted) setPoolFolderState(current => current?.version > value.version ? current : value);
      }).catch(reason => { if (!controller.signal.aborted) setPoolFolderLoadError(reason.message); });
      return () => controller.abort();
    }, [inProjectMedia, poolFolderReload]);
    React.useEffect(() => {
      const dialog = poolFolderDialogRef.current;
      if (dialog && !dialog.open) dialog.showModal();
    }, [poolFolderDialog?.action]);
    function openPoolFolderDialog(operation) {
      setPoolFolderError('');
      setPoolFolderDialog(operation);
    }
    async function savePoolFolder(event) {
      event.preventDefault();
      if (poolFolderBusy || !poolFolderState || !poolFolderDialog) return;
      const { action, file, folderId, name } = poolFolderDialog;
      setPoolFolderBusy(true);
      setPoolFolderError('');
      try {
        const result = await mediaPoolFolderRequest({ action, file, folderId, name, expectedVersion: poolFolderState.version });
        setPoolFolderState(result);
        if (action === 'create') setPoolFolderId(result.folderId);
        if (action === 'delete') setPoolFolderId(null);
        setPoolFolderDialog(null);
      } catch (reason) {
        setPoolFolderError(reason.message);
        if (reason.reason === 'media_folder_conflict') setPoolFolderReload(value => value + 1);
      } finally {
        setPoolFolderBusy(false);
      }
    }
    function openMediaSource(mode) {
      setCategory('media');
      setSourceMode(mode);
      setSearch('');
      setError('');
    }

    const backdropPresets = [
      ['bg-aurora-grid', '极光网格底板', '5.0s · 科技流光', 'radial-gradient(circle at 25% 30%,#00f5d4 0%,#0f172a 58%,#D4FF33 100%)'],
      ['bg-warm-cinema', '暖金散景底板', '5.0s · 温暖胶片', 'radial-gradient(circle at 75% 25%,#f59e0b 0%,#451a03 60%,#0c0a09 100%)'],
      ['bg-cyber-glass', '赛博暗纹底板', '5.0s · 霓虹流光', 'linear-gradient(135deg,#0284c7 0%,#1e1b4b 52%,#9333ea 100%)'],
      ['bg-morandi-studio', '莫兰迪灰底板', '5.0s · 杂志高级感', 'linear-gradient(135deg,#1e293b 0%,#475569 52%,#0f172a 100%)'],
      ['bg-emerald-forest', '森系柔光底板', '5.0s · 氧气绿调', 'linear-gradient(135deg,#064e3b 0%,#10b981 55%,#022c22 100%)'],
      ['bg-sunset-lounge', '落日琥珀底板', '5.0s · 晚霞氛围', 'linear-gradient(135deg,#be123c 0%,#f59e0b 55%,#1e1b4b 100%)'],
    ];

    const transitionPresets = [
      ['tr-anticipation-zoom', '预判急推', '0.42s · 呼吸推拉', 'radial-gradient(circle,#D4FF33 10%,#1e293b 55%,#090a0f 95%)'],
      ['tr-whip-pan', '极速甩镜', '0.32s · 动态甩镜', 'linear-gradient(90deg,#090b10 10%,#D4FF33 45%,#00f5d4 60%,#090b10 90%)'],
      ['tr-impact-shake', '重音震屏', '0.35s · 节奏切镜', 'linear-gradient(135deg,#ff3355 0%,#181b24 50%,#D4FF33 100%)'],
      ['tr-luma-blend', '柔光溶叠', '0.55s · 高光叠化', 'radial-gradient(circle,#fef3c7 0%,#f59e0b 55%,#1c1917 100%)'],
      ['tr-rack-focus', '虚焦景深', '0.50s · 焦点切换', 'radial-gradient(circle,#94a3b8 0%,#334155 55%,#0f172a 100%)'],
      ['tr-organic-dissolve', '流体溶解', '0.52s · 柔光色散', 'linear-gradient(135deg,#00f5d4 0%,#a855f7 60%,#090a0f 100%)'],
      ['tr-page-curl', '胶片卷页', '0.48s · 翻页过渡', 'linear-gradient(135deg,#1e293b 30%,#f8fafc 50%,#090a0f 75%)'],
      ['tr-soft-wipe', '柔光擦除', '0.45s · 丝滑划像', 'linear-gradient(90deg,#0f172a 15%,#f8fafc 50%,#0f172a 85%)'],
      ['tr-clean-line-wipe', '流光线划像', '0.38s · 切线扫光', 'linear-gradient(90deg,#090a0f 40%,#D4FF33 50%,#00f5d4 55%,#090a0f 65%)'],
      ['flash-white', '闪白卡点', '0.35s · 画面叠化', 'linear-gradient(135deg,#ffffff 0%,#cbd5e1 100%)'],
      ['dip-black', '黑场映画', '0.60s · 呼吸转场', 'linear-gradient(135deg,#090a0f 0%,#27272a 100%)'],
      ['lime-wipe', '酸柠划像', '0.45s · 潮流扫光', 'linear-gradient(115deg,#181b22 15%,#D4FF33 50%,#181b22 85%)'],
      ['glitch-cut', '故障切屏', '0.30s · 赛博切镜', 'linear-gradient(135deg,#00f5d4 0%,#181b22 50%,#ff3366 100%)'],
      ['film-burn', '胶片漏光', '0.55s · 暖光氛围', 'linear-gradient(135deg,#ff942e 0%,#ff3e20 55%,#181b22 100%)'],
      ['blur-dissolve', '柔焦叠化', '0.50s · 丝滑过渡', 'linear-gradient(135deg,#475569 0%,#cbd5e1 50%,#334155 100%)'],
      ['iris-circle', '聚光开合', '0.50s · 视觉聚焦', 'radial-gradient(circle,#e2e8f0 18%,#090a0f 70%)'],
      ['split-shutter', '快门切屏', '0.40s · 机械切镜', 'linear-gradient(180deg,#050507 32%,#D4FF33 50%,#050507 68%)'],
      ['neon-sweep', '霓虹扫光', '0.45s · 炫彩高能', 'linear-gradient(120deg,#090b10 10%,#00f5d4 45%,#D4FF33 60%,#090b10 90%)'],
      ['zoom-vignette', '暗角聚焦', '0.40s · 镜头重音', 'radial-gradient(circle,#334155 20%,#050507 85%)'],
    ];

    const lutPresets = [
      ['lut-dg-clean', '净透人像 LUT', '5.0s · 清透肤色', 'linear-gradient(135deg,#fde68a 0%,#38bdf8 55%,#1e293b 100%)'],
      ['lut-film-70s', '70s 复古胶片', '5.0s · 经典暖调', 'linear-gradient(135deg,#d97706 0%,#78350f 55%,#1c1917 100%)'],
      ['lut-film-ag200', 'AG200 富士柔暖', '5.0s · 柔和胶片', 'linear-gradient(135deg,#fcd34d 0%,#0f766e 55%,#0f172a 100%)'],
      ['lut-film-tx3200', 'TX3200 银盐黑白', '5.0s · 纪实颗粒', 'linear-gradient(135deg,#f8fafc 0%,#52525b 50%,#09090b 100%)'],
      ['lut-dg-warm', '暖金怀旧 LUT', '5.0s · 琥珀电影感', 'linear-gradient(135deg,#f59e0b 0%,#9a3412 60%,#1c1917 100%)'],
      ['lut-sf-moody', '情绪暗青 LUT', '5.0s · 冷峻叙事', 'linear-gradient(135deg,#0284c7 0%,#0f172a 60%,#020617 100%)'],
      ['lut-sf-greens', '森系氧气绿 LUT', '5.0s · 自然治愈', 'linear-gradient(135deg,#10b981 0%,#064e3b 60%,#022c22 100%)'],
      ['lut-ice-blue', '极地冰蓝 LUT', '5.0s · 清冽冷调', 'linear-gradient(135deg,#38bdf8 0%,#1e3a8a 60%,#090d16 100%)'],
      ['lut-slog3-709', 'S-Log3 还原709', '5.0s · 索尼直出', 'linear-gradient(135deg,#f97316 0%,#0ea5e9 55%,#0f172a 100%)'],
      ['lut-canon-709', 'C-Log3 还原709', '5.0s · 佳能直出', 'linear-gradient(135deg,#fb7185 0%,#fbbf24 55%,#1e1b4b 100%)'],
      ['filter-cinema-teal', '青橙电影调色', '4.0s · 冷暖反差', 'linear-gradient(135deg,#006d77 0%,#1d2432 50%,#e29578 100%)'],
      ['filter-vintage-warm', '复古暖调滤镜', '4.0s · 温暖叙事', 'linear-gradient(135deg,#78350f 0%,#d97706 60%,#451a03 100%)'],
      ['filter-bw-high', '高反差黑白', '4.0s · 人文纪实', 'linear-gradient(135deg,#09090b 0%,#71717a 50%,#f4f4f5 100%)'],
    ];

    const effectPresets = [
      ['rn-fx-film-grain', 'Renoise · 35mm 胶片颗粒', '4.0s · 确定性无闪烁', 'repeating-radial-gradient(circle,#27242e 0px,#15131b 3px,#3a3646 4px)'],
      ['rn-fx-light-leak', 'Renoise · 漂移暖色漏光', '3.5s · 电影胶片光晕', 'radial-gradient(circle at 78% 22%,#ffd88a 0%,#ff8a3d 38%,#191522 86%)'],
      ['rn-fx-glitch-burst', 'Renoise · 条带撕裂故障', '1.8s · 脉冲切镜特效', 'linear-gradient(135deg,#7ff5d6 0%,#191522 48%,#ff3366 100%)'],
      ['fx-dome-magnifier', '球面放大聚焦', '3.5s · 细节放大', 'radial-gradient(circle,#D4FF33 15%,#0f172a 70%)'],
      ['fx-tilt-shift', '移轴景深柔焦', '4.0s · 上下虚化', 'linear-gradient(180deg,#090a0f 15%,#475569 50%,#090a0f 85%)'],
      ['fx-crt', 'CRT 复古扫描线', '4.0s · 胶片显像', 'repeating-linear-gradient(0deg,#0f172a 0px,#0f172a 3px,#00f5d4 4px)'],
      ['fx-ascii-rain', '字符矩阵特效', '3.5s · 极客代码', 'linear-gradient(135deg,#052e16 0%,#D4FF33 50%,#090a0f 100%)'],
      ['fx-shake', '手持呼吸边框', '3.0s · 动感框线', 'linear-gradient(135deg,#ff4d8d 0%,#1e1b4b 70%)'],
      ['fx-luma-key', '高光柔化滤光', '4.0s · 暖金炫光', 'radial-gradient(circle at 70% 25%,#ffb800 0%,#ff4d8d 45%,#090a0f 90%)'],
      ['fx-rect-mask', '画中画圆角框', '4.0s · 黄金圆角', 'linear-gradient(135deg,#D4FF33 0%,#0f172a 70%)'],
      ['fx-circle-mask', '聚光圆形遮罩', '4.0s · 圆形特写', 'radial-gradient(circle,#00f5d4 20%,#090a0f 75%)'],
      ['fx-local-mosaic', '局部柔焦遮罩', '3.5s · 磨砂打码', 'linear-gradient(135deg,#94a3b8 0%,#1e293b 100%)'],
      ['shutter-bars', '电影宽银幕遮幅', '4.0s · 2.35:1 画幅', 'linear-gradient(180deg,#050507 22%,#272a35 23%,#272a35 77%,#050507 78%)'],
      ['filter-vignette', '暗角聚焦氛围', '4.0s · 突出中心', 'radial-gradient(circle,#27272a 30%,#050507 95%)'],
      ['frame-viewfinder', '4K 单反取景框', '4.0s · 准星边框', 'linear-gradient(135deg,#181b24 0%,#0d1017 100%)'],
    ];

    const platePresets = [
      ['rn-kinetic-headline', 'Renoise · 逐字弹跳大标题', '3.2s · 错峰弹性入场', 'linear-gradient(135deg,#191522 0%,#292435 55%,#d4f075 100%)'],
      ['rn-text-behind', 'Renoise · 人物穿插大字', '3.6s · 巨幅背景标题', 'linear-gradient(135deg,#11131a 0%,#383149 62%,#faf6eb 100%)'],
      ['intro-title-card', '酸柠片头大字卡', '2.5s · 震撼开场', 'linear-gradient(135deg,#1d2331 0%,#090b10 70%,#D4FF33 100%)'],
      ['chapter-divider', '黑金章节过场卡', '2.0s · 段落切换', 'linear-gradient(180deg,#D4FF33 0%,#07080c 12%,#07080c 88%,#D4FF33 100%)'],
      ['quote-highlight-card', '全屏金句底板', '3.0s · 观点黑卡', 'linear-gradient(135deg,#0f1219 0%,#262d40 100%)'],
      ['outro-end-card', '片尾关注引导卡', '3.0s · 互动收尾', 'linear-gradient(135deg,#181d29 0%,#08090d 100%)'],
    ];

    const stickerPresets = [
      ['rn-rolling-counter', 'Renoise · 数字滚动计数', '3.4s · 弹性冲刺跳数', 'linear-gradient(135deg,#d4f075 0%,#211c2c 76%)'],
      ['rn-data-bars', 'Renoise · 动态柱状图', '4.0s · 多列数据生长', 'linear-gradient(135deg,#7ff5d6 0%,#211c2c 76%)'],
      ['rn-pointer-callout', 'Renoise · 脉冲折线标注', '3.2s · 光环引线气泡', 'linear-gradient(135deg,#d4f075 0%,#147956 78%)'],
      ['rn-step-progress', 'Renoise · 联动进度步骤', '4.5s · 多步自动推进', 'linear-gradient(90deg,#191522 0%,#d4f075 50%,#191522 100%)'],
      ['rn-lower-third', 'Renoise · 擦幕名片条', '3.6s · 竖条擦出双行', 'linear-gradient(90deg,#7ff5d6 0%,#7ff5d6 12%,#191522 12%,#292435 100%)'],
      ['mg-key-takeaway', '侧边悬浮结论卡', '3.5s · 右侧要点', 'linear-gradient(135deg,#D4FF33 0%,#1e293b 75%)'],
      ['mg-data-stat', '数据增长信息卡', '3.5s · 指标突破', 'linear-gradient(135deg,#00f5d4 0%,#0f172a 80%)'],
      ['mg-pros-cons', '正反对比字卡', '3.6s · 双行对比', 'linear-gradient(135deg,#ef4444 0%,#10b981 100%)'],
      ['mg-timeline-node', '章节进度导航条', '3.5s · 顶部步骤', 'linear-gradient(90deg,#1e293b 0%,#D4FF33 50%,#1e293b 100%)'],
      ['sticker-highlight-box', '荧光高亮重点框', '3.0s · 框选焦点', 'linear-gradient(135deg,#D4FF33 0%,#152010 55%,#D4FF33 100%)'],
      ['sticker-arrow-tip', '动态指向标注签', '2.8s · 核心卖点', 'linear-gradient(135deg,#ff4d4f 0%,#991b1b 100%)'],
      ['sticker-countdown', '3-2-1 倒计时卡', '2.5s · 开场吸睛', 'linear-gradient(135deg,#8a7aff 0%,#0f1117 75%)'],
      ['sticker-lower-minimal', '极简出处字幕条', '3.5s · 采访标注', 'linear-gradient(90deg,#8a7aff 0%,#8a7aff 12%,#161922 12%,#161922 100%)'],
      ['sticker-lime-card', '酸柠重点角标', '2.8s · 核心看点', 'linear-gradient(135deg,#D4FF33 0%,#9be500 100%)'],
      ['sticker-chapter', '右上角章节标', '3.5s · PART 01', 'linear-gradient(135deg,#181b24 0%,#2b3040 100%)'],
      ['sticker-quote', '底部金句横幅', '3.2s · 重点金句', 'linear-gradient(90deg,#D4FF33 0%,#D4FF33 8%,#161821 8%,#161821 100%)'],
      ['sticker-speaker', '主讲人名片条', '3.5s · 人物介绍', 'linear-gradient(90deg,#D4FF33 0%,#D4FF33 10%,#1e2433 10%,#0f1219 100%)'],
      ['sticker-warning', '避坑提醒角标', '2.8s · 关键注意', 'linear-gradient(135deg,#ff3355 0%,#be123c 100%)'],
      ['sticker-step', '步骤编号牌', '3.2s · STEP 01', 'linear-gradient(135deg,#0c0e14 0%,#1e293b 100%)'],
      ['sticker-rec', 'REC 取景标记', '4.0s · 4K 60FPS', 'linear-gradient(135deg,#ff2e4d 0%,#991b2e 100%)'],
      ['sticker-like', '一键三连引导', '3.0s · 点赞收藏', 'linear-gradient(135deg,#181b24 0%,#2d3748 100%)'],
    ];

    const captionTemplatePresets = [
      ['cap-kinetic-focus', '律动重音字幕', '3.0s · 酸柠焦点', 'linear-gradient(135deg,#D9FF53 0%,#1e293b 80%)'],
      ['cap-bold-yellow', '爆款黄字黑描边', '3.0s · 强视觉口播', 'linear-gradient(135deg,#FFE600 0%,#11131a 82%)'],
      ['cap-cinema-bar', '电影黑底白字', '3.2s · 经典大片', 'linear-gradient(180deg,#090b10 0%,#1e2230 50%,#f8fafc 100%)'],
      ['cap-glass-pill', '极简毛玻璃白字', '3.2s · 科技测评', 'linear-gradient(135deg,#94a3b8 0%,#1e293b 65%,#f8fafc 100%)'],
      ['cap-red-impact', '红白高能大字', '2.8s · 反转痛点', 'linear-gradient(135deg,#e11d48 0%,#881337 100%)'],
      ['cap-warm-doc', '暖金纪录片字幕', '3.4s · 故事人文', 'linear-gradient(135deg,#e9bd67 0%,#292524 75%)'],
      ['cap-editorial-reveal', '杂志竖线字幕', '3.2s · 暖橙竖线', 'linear-gradient(90deg,#FF805B 0%,#FF805B 12%,#1e293b 12%,#0f172a 100%)'],
      ['cap-neon-pulse', '霓虹胶囊字幕', '3.0s · 粉紫胶囊', 'linear-gradient(135deg,#FF8FDF 0%,#4c1d95 85%)'],
    ];

    const sfxPresets = [
      ['sfx-whoosh', '呼啸转场 Whoosh', '0.45s · 切镜音效'],
      ['sfx-swoosh-fast', '极速甩镜 Swoosh', '0.25s · 快甩音效'],
      ['sfx-pop', '气泡弹出 Pop', '0.22s · 花字卡点'],
      ['sfx-ding', '高光清脆 Ding', '0.65s · 重点提示'],
      ['sfx-impact', '低频重音 Impact', '0.75s · 震撼悬念'],
      ['sfx-sub-drop', '重低音下潜 Sub Drop', '1.10s · 转场落地'],
      ['sfx-chime-confirm', '清脆确认 Confirm', '0.48s · 要点勾选'],
      ['sfx-alert-beep', '避坑警示 Alert', '0.42s · 提醒强调'],
      ['sfx-tick-countdown', '倒计时滴答 Tick', '1.20s · 悬念节奏'],
      ['sfx-camera-burst', '连拍快门 Burst', '0.65s · 多图快切'],
      ['sfx-glitch-zap', '电流故障 Glitch', '0.34s · 赛博切镜'],
      ['sfx-riser', '情绪蓄力 Riser', '1.20s · 转折铺垫'],
      ['sfx-shutter', '快门定格 Shutter', '0.25s · 截图咔嚓'],
      ['sfx-typing', '键盘打字音', '0.80s · 字幕浮现'],
    ];
    const bgmPresets = [
      ['bgm-groove', '轻快律动 Groove', '6.0s · 潮流口播'],
      ['bgm-chill', '温暖治愈 Lo-Fi', '6.0s · 叙事垫乐'],
      ['bgm-vlog-sunny', '阳光轻快 Vlog', '6.0s · 日常开箱'],
      ['bgm-tech', '科技脉冲 Cyber', '6.0s · 数码干货'],
      ['bgm-suspense-pulse', '悬念推进 Pulse', '6.0s · 拆解反转'],
      ['bgm-cinematic', '深沉电影感 BGM', '6.0s · 深度故事'],
    ];
    const projectAssets = [...new Set([
      ...files.assets.map(path => usedAssets.get(path)?.file || path), ...(usedTimeline?.assets || []).map(item => item.file),
    ])].filter(assetKind);
    const query = search.trim().toLowerCase();
    const assets = projectAssets.filter(path => projectMediaKind(path) === 'audio' && assetName(path).toLowerCase().includes(query));
    const mediaURL = path => `/api/projects/${encodeURIComponent(shell.projectId)}/preview/${path.split('/').map(encodeURIComponent).join('/')}`;
    const waveformURL = path => `/api/projects/${encodeURIComponent(shell.projectId)}/waveform/${path.split('/').map(encodeURIComponent).join('/')}`;
    const posterURL = path => `/api/beeftv/project-poster?path=${encodeURIComponent(path)}`;

    function stopAudioPreview() {
      audioPreview.current?.element.pause();
      audioPreview.current = null;
      setAudioPreviewKey(null);
    }
    function auditionAudio(key, url) {
      const alreadyPlaying = audioPreview.current?.key === key;
      stopAudioPreview();
      if (alreadyPlaying) return;
      setPreviewStockId(null);
      setProjectPreview(null);
      runtime.player.getState().requestPlayback?.(false);
      setError('');
      const element = new Audio();
      element.src = url;
      audioPreview.current = { key, element };
      setAudioPreviewKey(key);
      const finish = (failed = false) => {
        if (audioPreview.current?.element !== element) return;
        stopAudioPreview();
        if (failed) setError('音频无法试听，请检查本地文件。');
      };
      element.addEventListener('ended', () => finish(), { once: true });
      element.addEventListener('error', () => finish(true), { once: true });
      void element.play().catch(() => finish(true));
    }
    function audioPreviewButton(key, url, title) {
      const playing = audioPreviewKey === key;
      return e('button', { type: 'button', className: 'bf-asset-action', 'aria-pressed': playing,
        'aria-label': `${playing ? '停止试听' : '试听'} ${title}`, onClick: () => auditionAudio(key, url) }, playing ? '停止' : '试听');
    }

    async function musicRequest(route, options) {
      const response = await window.fetch(`/api/beeftv/yue2${route}`, options);
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || result.error || '配乐服务暂时不可用。');
      return result;
    }

    async function changeMusicJob(cancelId) {
      if (musicBusy) return;
      setMusicError(''); setMusicBusy(true);
      try {
        const route = cancelId ? `/jobs/${encodeURIComponent(cancelId)}/cancel` : '/jobs';
        const result = await musicRequest(route, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cancelId ? {} : { style: musicStyle.trim(), seconds: musicSeconds }) });
        setMusicStatus(current => ({ ...current, job: result.job }));
        refreshMusic();
      } catch (reason) { setMusicError(reason.message); }
      finally { setMusicBusy(false); }
    }

    function renderLocalMusic() {
      const job = musicStatus?.job;
      if (!musicStatus?.ready && !job) return null;
      const running = job?.status === 'running';
      const phases = { starting: '正在启动 YuE2', generating: '正在本机生成配乐', loading_model: '正在读取本机模型',
        composing: '正在作曲和编排乐器', rendering_music: '正在合成声音', validating: '正在检查声音文件', saving: '正在加入工程素材', cancelling: '正在取消' };
      return e('section', { className: 'bf-yue-music', 'aria-label': 'YuE2 本机生成配乐' },
        e('div', { className: 'bf-yue-heading' }, e('strong', null, '生成配乐'), e('span', null, 'YuE2 · 本机')),
        musicStatus?.ready ? e('form', { onSubmit: event => { event.preventDefault(); if (!running && musicStyle.trim()) void changeMusicJob(); } },
          e('label', null, '配乐要求', e('textarea', { value: musicStyle, maxLength: 600, rows: 3, disabled: running,
            placeholder: '例如：不带人声的轻爵士，刷鼓和暖钢琴，喷泉出现前留一点空白', onChange: event => setMusicStyle(event.target.value) })),
          e('div', { className: 'bf-bin-actions' },
            e('label', null, '目标时长', e('select', { value: musicSeconds, disabled: running, onChange: event => setMusicSeconds(Number(event.target.value)) },
              ...[10, 15, 20, 30, 45].map(value => e('option', { key: value, value }, `${value} 秒`)))),
            running ? e('button', { type: 'button', className: 'bf-asset-action', disabled: musicBusy || job.phase === 'cancelling',
              onClick: () => void changeMusicJob(job.id) }, '取消生成')
              : e('button', { type: 'submit', className: 'bf-asset-action', disabled: musicBusy || !musicStyle.trim() }, '生成纯配乐')))
          : e('div', { className: 'bf-bin-actions' },
            e('span', { role: 'status' }, musicStatus || musicError ? '本机 YuE2 运行时或模型尚未就绪。' : '正在检查本机模型…'),
            e('button', { type: 'button', className: 'bf-asset-action', onClick: refreshMusic }, '重新检查')),
        running && e('p', { className: 'bf-bin-status', role: 'status' }, phases[job.phase] || '配乐正在生成'),
        musicError && e('p', { className: 'bf-bin-status', role: 'alert' }, musicError),
        job?.status === 'failed' && e('p', { className: 'bf-bin-status', role: 'alert' }, job.message || '生成失败，可以重新生成。'),
        job?.status === 'cancelled' && e('p', { className: 'bf-bin-status', role: 'status' }, '已取消本次生成。'),
        job?.status === 'complete' && /^assets\/library\/[\w.-]+\.wav$/i.test(job.file || '')
          && e('div', { className: 'bf-bin-actions' },
            e('span', null, `${job.label || 'YuE2 配乐'} · ${Number(job.duration).toFixed(1)} 秒`),
            audioPreviewButton(job.file, mediaURL(job.file), 'YuE2 配乐'),
            e('button', { type: 'button', className: 'bf-asset-action', disabled: busy,
              onClick: safe(() => smartAddAsset(job.file, undefined, job.label || 'YuE2 配乐')) }, '加入时间线')));
    }

    function formatLayerClock(seconds) {
      const clamped = Math.max(0, Number(seconds) || 0);
      const mins = Math.floor(clamped / 60);
      const secs = (clamped % 60).toFixed(1).padStart(4, '0');
      return `${String(mins).padStart(2, '0')}:${secs}`;
    }

    function openInspectorPanel() {
      const dockState = runtime.dock?.getState?.();
      if (!dockState?.controller) return;
      if (!dockState.visiblePanels.has('design')) {
        inspectorDefaultApplied = true;
        preferences.inspectorVisible = true;
        saveView();
        dockState.activatePanel('design');
      }
    }

    function revealTimelineItem(clipId, time, inspect = true) {
      const player = runtime.player.getState();
      const clip = player.elements.find(value => value.id === clipId || value.key === clipId);
      if (!clip) { setError('素材正在同步，请稍后再定位。'); return; }
      const start = Math.max(0, Number.isFinite(time) ? time : Number(clip.start) || 0);
      if (player.requestSeek) player.requestSeek(start);
      else player.setCurrentTime?.(start);
      player.setSelectedElementId?.(clip.key || clip.id);
      if (inspect) openInspectorPanel();
    }

    async function deleteTimelineItem(clipId, label) {
      if (busy) return;
      const player = runtime.player.getState();
      const clip = (player.elements || []).find(value => value.id === clipId || value.key === clipId);
      if (!clip) { setError('时间线上已找不到该元素。'); return; }
      setBusy(true); setError('');
      try {
        ensureEditable([clip]);
        if (typeof api.actions?.handleTimelineElementDelete !== 'function') throw new Error('当前编辑器尚未准备好删除操作');
        await api.actions.handleTimelineElementDelete(clip);
        setPolishNotice(`已删除「${label}」（按 Ctrl+Z 可撤销）`);
      } catch (reason) { setError(reason.message || '删除片段失败'); }
      finally { setBusy(false); }
    }

    function askAIToReviseItem(label, start, kindLabel) {
      post('assistant', `请帮我修改时间线 ${formatLayerClock(start)} 处的${kindLabel}「${label}」（例如调整样式、文字、位置或时长）：`);
    }

    function locateTranscriptTimeline(file, sourceStart, sourceEnd, whole = false) {
      if (!Number.isFinite(sourceStart) || !Number.isFinite(sourceEnd) || sourceEnd <= sourceStart) return null;
      const player = runtime.player.getState();
      const playhead = Number(player.currentTime) || 0;
      const locations = (player.elements || []).flatMap(clip => {
        if (transcriptAssetPath(clip.src) !== file || clip.hidden || clip.compositionAncestors?.length > 1
          || /"(?:speed|playbackRate|playback-rate)"\s*:/i.test(clip.automation || '')) return [];
        const rate = clip.playbackRate ?? 1;
        const from = clip.playbackStart ?? 0;
        if (![clip.start, clip.duration, rate, from].every(Number.isFinite) || rate <= 0 || clip.duration <= 0) return [];
        if (whole && (sourceStart < from - .002 || sourceEnd > from + clip.duration * rate + .002)) return [];
        const overlap = Math.max(from, sourceStart);
        if (overlap >= Math.min(from + clip.duration * rate, sourceEnd)) return [];
        return [{ time: clip.start + (overlap - from) / rate, id: clip.key || clip.id, clipId: clip.id }];
      });
      return locations.sort((first, next) => Math.abs(first.time - playhead) - Math.abs(next.time - playhead))[0] || null;
    }

    function currentTranscriptSourceTime(file) {
      if (!file || !Number.isFinite(playheadTime)) return undefined;
      const active = (clips || []).find(clip => {
        if (transcriptAssetPath(clip.src) !== file || clip.hidden || clip.compositionAncestors?.length > 1) return false;
        const rate = clip.playbackRate ?? 1;
        return Number.isFinite(clip.start) && Number.isFinite(clip.duration) && rate > 0
          && playheadTime >= clip.start && playheadTime <= clip.start + clip.duration;
      });
      if (!active) return undefined;
      return (active.playbackStart ?? 0) + (playheadTime - active.start) * (active.playbackRate ?? 1);
    }

    async function generateCaptionsFromTranscript(file, segments) {
      const elements = runtime.player.getState().elements || [];
      const onTimeline = elements.some(clip => transcriptAssetPath(clip.src) === file && !clip.hidden);
      const cues = [];
      for (const segment of segments) {
        const textValue = String(segment.text || '').trim();
        if (!textValue) continue;
        const srcStart = segment.startMs / 1000;
        const srcEnd = segment.endMs / 1000;
        if (!Number.isFinite(srcStart) || !Number.isFinite(srcEnd) || srcEnd <= srcStart) continue;
        const placement = locateTranscriptTimeline(file, srcStart, srcEnd);
        if (onTimeline && !placement) continue;
        const start = placement ? placement.time : srcStart;
        const duration = Math.max(0.2, srcEnd - srcStart);
        cues.push({ start: Number(start.toFixed(3)), duration: Number(duration.toFixed(3)), text: textValue });
      }
      if (!cues.length) throw new Error('逐字稿里没有可写入当前时间线的有效字幕');
      await addText(true, cues);
      return cues.length;
    }

    function seekTranscriptTimeline(file, sourceStart, sourceEnd) {
      const player = runtime.player.getState();
      const here = locateTranscriptTimeline(file, sourceStart, sourceEnd);
      if (!here || typeof player.requestSeek !== 'function') return false;
      player.requestSeek(here.time);
      player.setSelectedElementId?.(here.id);
      return true;
    }

    async function cutTranscriptTimeline({ file, revision, index, first, last, from, to }) {
      const location = locateTranscriptTimeline(file, from, to, true);
      if (!location) throw new Error('选中的词没有完整保留在当前时间线。');
      const current = runtime.player.getState();
      current.requestPlayback?.(false);
      await shell.waitForPendingDomEditSaves?.();
      const response = await window.fetch('/api/beeftv/cut-transcript-words', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file, revision, index, first, last, clipId: location.clipId, lockedTracks: [...locks] }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '剪词操作未保存，请重新选择。');
      await window.__BeeftvSyncFromDisk?.();
      runtime.player.getState().requestSeek(result.join);
      return result;
    }

    function bundledAudioURL(item) {
      if (item.kind !== 'audio' || !/^voices\/[a-z0-9_-]+\.mp3$/i.test(item.bundledFile || '')) return null;
      return `/__beeftv/mengyang-assets/${item.bundledFile}`;
    }

    async function addText(caption = false, cues, startOverride) {
      setBusy(true); setError('');
      try {
        const start = Number.isFinite(startOverride) ? Math.max(0, startOverride) : runtime.player.getState().currentTime;
        const response = await window.fetch('/api/beeftv/add-text', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, caption, cues, start, duration: 3 }) });
        const value = await response.json();
        if (!response.ok) throw new Error(value.error || '添加文字失败');
        await window.__BeeftvSyncFromDisk?.();
        setPolishNotice(`已添加${caption ? '字幕' : '文字'}到当前时间线`);
      } catch (reason) { setError(reason.message); } finally { setBusy(false); }
    }
    async function addPreset(presetKey, startOverride) {
      setBusy(true); setError('');
      try {
        const start = Number.isFinite(startOverride) ? Math.max(0, startOverride) : runtime.player.getState().currentTime;
        const response = await window.fetch('/api/beeftv/add-text', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ preset: presetKey, start }) });
        const value = await response.json();
        if (!response.ok) throw new Error(value.error || '添加内置素材失败');
        await window.__BeeftvSyncFromDisk?.();
        setPolishNotice('已加入时间线');
      } catch (reason) { setError(reason.message); } finally { setBusy(false); }
    }
    async function smartAddAsset(path, explicitPlacement, label) {
      if (assetInsertPending.current) return;
      assetInsertPending.current = true;
      setBusy(true);
      try {
        await addProjectAsset(path, explicitPlacement, label);
      } finally {
        assetInsertPending.current = false;
        setBusy(false);
      }
    }
    async function addProjectAsset(path, explicitPlacement, label) {
      const dropFn = window.__BeeftvEditor.timelineDrop?.drop || window.__BeeftvEditor.actions?.handleTimelineAssetDrop;
      const tdElements = window.__BeeftvEditor.timelineDrop?.elements?.();
      const state = runtime.player.getState();
      const elements = Array.isArray(tdElements) && tdElements.length
        ? tdElements
        : (Array.isArray(state.elements) ? state.elements : []);
      const place = async placement => {
        const duplicate = elements.some(item => Number(item.track) === placement.track
          && Math.abs(Number(item.start) - placement.start) < .011
          && (Number(item.playbackStart) || 0) === 0
          && transcriptAssetPath(item.src) === path);
        if (duplicate) {
          setPolishNotice('此位置已有同一素材');
          return false;
        }
        await dropFn(path, placement);
        return true;
      };
      if (explicitPlacement && dropFn) {
        const cleanPlacement = {
          ...explicitPlacement,
          start: Math.max(0, Math.round((Number(explicitPlacement.start) || 0) * 100) / 100),
          track: Number.isInteger(explicitPlacement.track) ? Math.max(0, explicitPlacement.track) : 0,
        };
        await place(cleanPlacement);
        return;
      }
      const playhead = Number(state.currentTime) || 0;
      const isAudio = /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(path);
      if (dropFn) {
        if (isAudio) {
          const audioTrack = Math.max(1, ...elements.map(item => Number.isInteger(item.track) ? item.track + 1 : 1));
          await place({ start: Math.round(playhead * 100) / 100, track: audioTrack, ...(label && { label }) });
          return;
        }
        const track0 = elements.filter(item => (Number(item.track) || 0) === 0 && item.tag !== 'audio' && item.tagName !== 'audio');
        const end = track0.reduce((max, item) => Math.max(max, (Number(item.start) || 0) + (Number(item.duration) || 0)), 0);
        const overlapsExisting = track0.some(item => {
          const s = Number(item.start) || 0;
          const finish = s + (Number(item.duration) || 0);
          return playhead >= s - 0.02 && playhead < finish - 0.05;
        });
        const targetStart = track0.length > 0 && (playhead <= 0.05 || overlapsExisting)
          ? Math.round(end * 100) / 100
          : Math.round(playhead * 100) / 100;
        if (await place({ start: targetStart, track: 0 })) {
          try { runtime.player.getState().setCurrentTime?.(targetStart); } catch { /* Optional seek */ }
        }
        return;
      }
      await props.onAddAssetToTimeline(path);
    }
    async function deleteProjectAsset(assetPath) {
      setBusy(true); setError('');
      try {
        const response = await window.fetch('/api/beeftv/delete-asset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: assetPath }),
        });
        const value = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(value.error || value.msg || '删除工程素材失败');
        await files.refreshFileTree?.();
        await window.__BeeftvSyncFromDisk?.();
      } catch (reason) {
        setError(reason.message || '删除素材失败');
      } finally {
        setBusy(false);
      }
    }
    async function runSmartTalkingHead(mode = 'full', frameMode = speakerFrameStyle) {
      setBusy(true); setError(''); setPolishNotice('');
      try {
        const response = await window.fetch('/api/beeftv/smart-talking-head', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode, frameMode }),
        });
        const value = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(value.error || value.msg || '口播精剪处理失败');
        await files.refreshFileTree?.();
        await window.__BeeftvSyncFromDisk?.();
        setPolishNotice(value.summary || '已完成口播智能精剪');
      } catch (reason) {
        setError(reason.message || '口播精剪失败');
      } finally {
        setBusy(false);
      }
    }
    async function fetchStockMedia(q = stockQuery, kind = stockKind) {
      setStockLoading(true); setError('');
      try {
        const params = new URLSearchParams({ q: String(q || '').trim(), kind: String(kind || 'all') });
        const response = await window.fetch(`/api/beeftv/stock-media?${params.toString()}`);
        const value = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(value.error || '加载在线素材失败');
        setStockItems(Array.isArray(value.results) ? value.results : []);
      } catch (reason) {
        setError(reason.message || '加载在线素材失败');
      } finally {
        setStockLoading(false);
      }
    }
    React.useEffect(() => {
      if (category !== 'style-dna' || styleDnaItems !== null) return;
      let active = true;
      setStyleDnaLoading(true);
      void window.fetch('/api/beeftv/style-dna').then(async res => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || '无法读取风格 DNA 库');
        if (active) setStyleDnaItems(Array.isArray(data.items) ? data.items : []);
      }).catch(reason => {
        if (active) { setStyleDnaError(reason.message); setStyleDnaItems([]); }
      }).finally(() => { if (active) setStyleDnaLoading(false); });
      return () => { active = false; };
    }, [category, styleDnaItems]);

    async function extractStyleDna() {
      const videoAssets = projectAssets.filter(path => projectMediaKind(path) === 'video');
      const targetFile = styleDnaFile || videoAssets[0];
      if (!targetFile || styleDnaExtracting) return;
      setStyleDnaExtracting(true); setStyleDnaError(''); setPolishNotice('');
      try {
        const res = await window.fetch('/api/beeftv/style-dna/extract', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ file: targetFile, name: styleDnaName.trim() || undefined }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || data.msg || '提取风格 DNA 失败');
        setStyleDnaItems(prev => [data.item, ...(prev || []).filter(i => i.id !== data.item.id)]);
        setStyleDnaName('');
        setPolishNotice(`已从「${assetName(targetFile)}」提取并存入个人风格库：${data.item.name}`);
      } catch (reason) { setStyleDnaError(reason.message || '提取风格 DNA 失败'); }
      finally { setStyleDnaExtracting(false); }
    }

    async function applyStyleDnaColor(item) {
      const state = runtime.player.getState();
      const chosen = selected(state);
      const target = chosen.find(c => ['video', 'img'].includes(c.tag)) || (state.elements || []).find(c => c.tag === 'video');
      if (!target) { setStyleDnaError('请先在时间线放入或选中一个视频/图片片段'); return; }
      setBusy(true); setStyleDnaError(''); setPolishNotice('');
      try {
        ensureEditable([target]);
        await shell.waitForPendingDomEditSaves?.();
        const res = await window.fetch('/api/beeftv/clip-style', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clipId: target.id, filter: item.colorFilter, motion: item.recommendedMotion }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || data.msg || '套用风格调色失败');
        await window.__BeeftvSyncFromDisk?.();
        setPolishNotice(`已将「${item.name}」的色彩与运镜套用到画面片段`);
      } catch (reason) { setStyleDnaError(reason.message || '套用风格调色失败'); }
      finally { setBusy(false); }
    }

    async function applyStyleDnaCaptionCard(item) {
      setBusy(true); setStyleDnaError(''); setPolishNotice('');
      try {
        await shell.waitForPendingDomEditSaves?.();
        const start = Math.max(0, Number(runtime.player.getState().currentTime) || 0);
        const res = await window.fetch('/api/beeftv/style-dna/apply-caption', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ styleName: item.name, text: item.name, start, duration: 3.5, captionStyle: item.captionStyle }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || data.msg || '生成风格字卡失败');
        await window.__BeeftvSyncFromDisk?.();
        if (data.id) revealTimelineItem(data.id, start, true);
        setPolishNotice(`已按「${item.name}」在 ${formatLayerClock(start)} 生成同款字卡`);
      } catch (reason) { setStyleDnaError(reason.message || '生成风格字卡失败'); }
      finally { setBusy(false); }
    }

    async function removeStyleDnaItem(id, name) {
      try {
        const res = await window.fetch('/api/beeftv/style-dna/delete', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }),
        });
        if (!res.ok) throw new Error('删除失败');
        setStyleDnaItems(prev => (prev || []).filter(item => item.id !== id));
        setPolishNotice(`已移除风格「${name}」`);
      } catch (reason) { setStyleDnaError(reason.message); }
    }

    React.useEffect(() => {
      const showingBuiltIn = (category === 'media' && sourceMode === 'builtin') || (category === 'audio' && audioSubTab === 'voice');
      if (!showingBuiltIn || builtInItems !== null) return;
      void fetchBuiltInMedia();
    }, [category, sourceMode, audioSubTab, builtInItems]);

    React.useEffect(() => {
      if (category !== 'audio' || audioSubTab !== 'sfx' || offlineSounds !== null) return;
      const controller = new AbortController();
      window.fetch('/api/beeftv/stock-media?kind=sfx', { signal: controller.signal }).then(async response => {
        const value = await response.json();
        if (!response.ok) throw new Error(value.error || '无法读取本机音效。');
        if (!controller.signal.aborted) setOfflineSounds(Array.isArray(value.results) ? value.results : []);
      }).catch(reason => {
        if (!controller.signal.aborted) { setOfflineSoundError(reason.message); setOfflineSounds([]); }
      });
      return () => controller.abort();
    }, [category, audioSubTab, offlineSounds]);

    async function fetchBuiltInMedia() {
      setBuiltInLoading(true); setBuiltInError('');
      try {
        const response = await window.fetch('/api/beeftv/stock-media?q=&kind=all');
        const value = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(value.error || '读取内置素材失败');
        const entries = Array.isArray(value.results) ? value.results : [];
        setBuiltInItems(entries.filter(item => item && !item.importUrl && !item.platform));
      } catch (reason) {
        setBuiltInError(reason.message || '读取内置素材失败');
      } finally { setBuiltInLoading(false); }
    }

    async function importStockItem(item, asBackground = false, startOverride, addToTimeline = true) {
      setBusy(true); setError(''); setPolishNotice('');
      try {
        const start = Math.max(0, Number.isFinite(startOverride) ? startOverride : (Number(runtime.player.getState().currentTime) || 0));
        const response = await window.fetch('/api/beeftv/import-stock-media', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: item.id,
            title: item.title,
            kind: item.kind,
            importUrl: item.importUrl,
            durationSeconds: item.durationSeconds,
            asBackground,
            addToTimeline,
            start,
          }),
        });
        const value = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(value.error || value.msg || '导入素材失败');
        await files.refreshFileTree?.();
        await window.__BeeftvSyncFromDisk?.();
        setPolishNotice(addToTimeline ? `已将「${item.title}」加入时间线` : `已将「${item.title}」存入媒体池`);
      } catch (reason) {
        setError(reason.message || '导入素材失败');
      } finally {
        setBusy(false);
      }
    }

    function searchOnline(query = stockQuery, kind = stockKind) {
      if (!query.trim() || stockLoading) return;
      setStockSearched(true);
      return fetchStockMedia(query, kind);
    }

    const suppressClickRef = React.useRef(0);
    function beginPointerTimelineDrag(startEvent, label, commitDrop, previewDrop) {
      if (startEvent.button !== 0) return;
      if (startEvent.target?.closest?.('.bf-delete-badge')) return;
      const originX = startEvent.clientX, originY = startEvent.clientY;
      let dragging = false, ghost = null, lastPlacement = null;
      const hitRect = el => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? r : null;
      };
      const locateTarget = (x, y) => {
        const td = window.__BeeftvEditor.timelineDrop;
        const scrollEl = td?.scrollRef?.current || document.querySelector('[data-studio-timeline]');
        const timelineEl = document.querySelector('[data-studio-timeline]') || scrollEl;
        const tr = hitRect(timelineEl);
        if (tr && x >= tr.left && x <= tr.right && y >= tr.top && y <= tr.bottom) {
          let placement = null;
          try {
            placement = td?.preview ? td.preview(x, y) : td?.resolve ? td.resolve(x, y, true) : null;
          } catch { placement = null; }
          if (!placement || !Number.isFinite(placement.start)) {
            placement = { start: Math.max(0, Number(runtime.player.getState().currentTime) || 0), track: 0 };
          }
          return { zone: 'timeline', placement, element: timelineEl };
        }
        td?.clear?.();
        const stageEl = document.querySelector('[data-studio-fullscreen-target]');
        const sr = hitRect(stageEl);
        if (sr && x >= sr.left && x <= sr.right && y >= sr.top && y <= sr.bottom) {
          return { zone: 'stage', placement: null, element: stageEl };
        }
        return { zone: null, placement: null, element: null };
      };
      const cleanup = () => {
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', onCancel, true);
        window.removeEventListener('dragstart', onNativeDragStart, true);
        window.removeEventListener('keydown', onKey, true);
        window.__BeeftvEditor.timelineDrop?.clear?.();
        document.querySelectorAll('.bf-drop-active').forEach(node => node.classList.remove('bf-drop-active'));
        if (ghost) { ghost.remove(); ghost = null; }
      };
      const onNativeDragStart = ev => { ev.preventDefault(); };
      const onKey = ev => { if (ev.key === 'Escape') cleanup(); };
      const onMove = ev => {
        const dx = ev.clientX - originX, dy = ev.clientY - originY;
        if (!dragging) {
          if (Math.hypot(dx, dy) < 4) return;
          dragging = true;
          ghost = document.createElement('div');
          ghost.className = 'bf-drag-ghost';
          document.body.appendChild(ghost);
        }
        ev.preventDefault();
        const target = locateTarget(ev.clientX, ev.clientY);
        lastPlacement = target;
        document.querySelectorAll('.bf-drop-active').forEach(node => { if (node !== target.element) node.classList.remove('bf-drop-active'); });
        if (target.element) target.element.classList.add('bf-drop-active');
        if (ghost) {
          const timeText = target.zone === 'timeline' && Number.isFinite(target.placement?.start)
            ? `松手放入 ${target.placement.start.toFixed(1)}s · 轨道 ${(target.placement.track ?? 0) + 1}`
            : target.zone === 'stage' ? (previewDrop ? '松手预览素材' : '松手顺接加入时间线') : '拖动到下方时间线或预览区';
          ghost.textContent = `${label} · ${timeText}`;
          ghost.dataset.ready = target.zone ? 'true' : 'false';
          ghost.style.transform = `translate3d(${Math.round(ev.clientX + 12)}px, ${Math.round(ev.clientY + 12)}px, 0)`;
        }
      };
      const onUp = ev => {
        if (!dragging) { cleanup(); return; }
        suppressClickRef.current = Date.now() + 320;
        const finalTarget = locateTarget(ev.clientX, ev.clientY) || lastPlacement;
        cleanup();
        if (finalTarget?.zone === 'timeline') safe(() => commitDrop(finalTarget.placement))();
        else if (finalTarget?.zone === 'stage') safe(() => previewDrop ? previewDrop() : commitDrop(null))();
      };
      const onCancel = () => cleanup();
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onCancel, true);
      window.addEventListener('dragstart', onNativeDragStart, true);
      window.addEventListener('keydown', onKey, true);
    }

    function renderPresetCards(items, isAudio = false) {
      const q = search.trim().toLowerCase();
      const filtered = q ? items.filter(([, title, sub]) => title.toLowerCase().includes(q) || sub.toLowerCase().includes(q)) : items;
      if (!filtered.length) return null;
      return e('ul', { className: 'bf-library-rows' }, ...filtered.map(([key, title, sub, swatch]) =>
        e('li', { key, className: 'bf-library-row' },
          swatch && e('span', { className: 'bf-preset-swatch', 'aria-hidden': true, style: { background: swatch } }),
          e('div', { className: 'bf-preset-meta' }, e('strong', { title }, title),
            e('small', null, sub)),
          isAudio && audioPreviewButton(key, `/api/beeftv/preset-audio/${encodeURIComponent(key)}`, title),
          e('button', { type: 'button', className: 'bf-asset-action', disabled: busy, title: `加入时间线 ${title}`,
            'aria-label': `加入时间线 ${title}`,
            onPointerDown: event => { if (!busy) beginPointerTimelineDrag(event, title, placement => addPreset(key, placement?.start)); },
            onClick: () => { if (Date.now() < suppressClickRef.current) return; void addPreset(key); } }, icon('plus')))));
    }

    function renderOfflineSounds() {
      if (offlineSounds === null) return e('p', { className: 'bf-bin-status', role: 'status' }, '正在读取本机音效…');
      if (offlineSoundError) return e('div', { className: 'bf-bin-status' },
        e('p', { role: 'alert' }, offlineSoundError),
        e('button', { type: 'button', className: 'bf-asset-action', onClick: () => { setOfflineSoundError(''); setOfflineSounds(null); } }, '重新读取'));
      if (!offlineSounds.length) return null;
      const categories = [...new Set(offlineSounds.map(item => item.category))];
      const visible = offlineSounds.filter(item => (!soundCategory || item.category === soundCategory)
        && [item.title, item.category, item.originalName, item.sourceLabel].some(value => value.toLowerCase().includes(query)));
      return e('section', { 'aria-label': '本机开源音效' },
        e('label', { className: 'bf-search' }, icon('search'),
          e('input', { value: search, placeholder: '搜索音效、类别或作者', 'aria-label': '搜索音效', onChange: event => setSearch(event.target.value) })),
        e('select', { className: 'bf-asset-action', value: soundCategory, 'aria-label': '筛选音效类别', onChange: event => setSoundCategory(event.target.value) },
          e('option', { value: '' }, '全部音效'), ...categories.map(name => e('option', { key: name, value: name }, name))),
        !visible.length ? e('p', { className: 'bf-bin-status' }, '没有匹配的本机音效') :
          e('ul', { className: 'bf-library-rows' }, ...visible.map(item => e('li', { key: item.id, className: 'bf-library-row' },
            e('div', { className: 'bf-preset-meta' },
              e('strong', { title: item.title }, item.title),
              e('small', { title: `${item.sourceLabel} · ${item.license}` }, `${item.category} · ${item.durationSeconds.toFixed(2)} 秒`)),
            audioPreviewButton(item.id, `/api/beeftv/stock-preview/${encodeURIComponent(item.id)}`, item.title),
            e('button', { type: 'button', className: 'bf-asset-action', disabled: busy, title: '加入时间线',
              'aria-label': `加入时间线 ${item.title}`,
              onPointerDown: event => { if (!busy) beginPointerTimelineDrag(event, item.title, placement => importStockItem(item, false, placement?.start)); },
              onClick: () => { if (Date.now() < suppressClickRef.current) return; void importStockItem(item); } }, icon('plus'))))));
    }

    async function addShotcraft(item) {
      const state = runtime.player.getState();
      const chosen = selected(state);
      const target = chosen.length === 1 && chosen[0].tag === 'video' ? chosen[0] : null;
      setShotcraftError(''); setBusy(true);
      try {
        if (target) ensureEditable([target]);
        const { cutTime } = await writeShotcraft(shell, {
          preset: item.preset, playhead: state.currentTime, ...(target ? { targetClipId: target.id } : {}),
        });
        setShotcraftPreview(null);
        setPolishNotice(`已在 ${Number(cutTime).toFixed(2)} 秒加入「${item.label}」`);
      } catch (error) { setShotcraftError(error.message); }
      finally { setBusy(false); }
    }
    function renderShotcraft() {
      const query = search.trim().toLowerCase();
      const items = (shotcraft || []).filter(item => `${item.label} ${item.key} ${item.description}`.toLowerCase().includes(query));
      return e('section', { className: 'bf-shotcraft-library', 'aria-label': 'Video Shotcraft 转场' },
        e('h3', null, 'Video Shotcraft'),
        e('p', { className: 'bf-bin-status' }, '选中后一镜头，或把播放头移到两个镜头的交界。'),
        placedShotcraft.length > 0 && e('div', { className: 'bf-shotcraft-used', 'aria-label': '已用转场' },
          e('small', null, '已用转场'),
          ...placedShotcraft.map(item => e('button', { type: 'button', className: 'bf-asset-action', key: item.id,
            onClick: () => {
              const player = runtime.player.getState();
              const clip = player.elements.find(value => value.id === item.id);
              if (!clip) { setShotcraftError('转场正在刷新，请稍后再定位'); return; }
              player.setCurrentTime?.(Math.max(0, item.start - .15));
              player.setSelectedElementId?.(clip.key || clip.id);
            } }, `${item.start.toFixed(2)} 秒 · ${item.label}`))),
        shotcraftError && e('p', { className: 'bf-inline-error', role: 'alert' }, shotcraftError),
        !shotcraft && !shotcraftError && e('p', { className: 'bf-bin-status', role: 'status' }, '正在读取转场…'),
        e('ul', { className: 'bf-library-rows' }, ...items.map(item => e('li', { key: item.key },
          e('div', { className: 'bf-library-row' },
            e('div', { className: 'bf-preset-meta' }, e('strong', { title: item.description }, item.label), e('small', null, item.key)),
            e('button', { type: 'button', className: 'bf-asset-action', 'aria-pressed': shotcraftPreview === item.key,
              'aria-label': `预览 ${item.label}`, onClick: () => { setShotcraftError(''); setShotcraftPreview(current => current === item.key ? null : item.key); } },
              shotcraftPreview === item.key ? '关闭' : '预览'),
            e('button', { type: 'button', className: 'bf-asset-action', disabled: busy, 'aria-label': `套用 ${item.label}`,
              onClick: () => void addShotcraft(item) }, '套用')),
          shotcraftPreview === item.key && e('div', { className: 'bf-shotcraft-demo' },
            e('video', { src: item.previewUrl, controls: true, autoPlay: true, loop: true, muted: true, playsInline: true, preload: 'metadata',
              'aria-label': `${item.label}原版样片`, onError: () => setShotcraftError('这段原版样片未能播放') }),
            e('small', null, '原版样片'))))));
    }

    function renderStockCards(items, emptyLabel) {
      if (!items.length) return e('p', { className: 'bf-bin-status', role: 'status' }, emptyLabel);
      const pictures = items.filter(item => item.kind !== 'audio');
      const sounds = items.filter(item => item.kind === 'audio');
      return e(React.Fragment, null,
        pictures.length > 0 && e('div', { className: 'bf-stock-grid' }, ...pictures.map(item => {
        const sourceLabel = item.sourceLabel || (item.platform === 'wikimedia' ? 'Wikimedia Commons' : item.ffmpegLavfi ? '动效背景' : item.category);
        const title = item.title.replace(/\s*\(HD MP4\)$/, '');
        const preview = typeof item.previewUrl === 'string' && (/^https:\/\//i.test(item.previewUrl) || item.previewUrl.startsWith('/__beeftv/mengyang-assets/')
          || /^\/api\/beeftv\/(stock-preview|stock-poster)\/[a-z0-9-]+$/.test(item.previewUrl))
          ? item.previewUrl : null;
        const canPlay = item.kind === 'video' && Boolean(item.ffmpegLavfi || item.editorialFile);
        const playing = canPlay && previewStockId === item.id;
        return e('article', { key: item.id, className: 'bf-stock-card' },
          e('div', {
            className: 'bf-stock-swatch',
            role: canPlay ? 'button' : undefined,
            tabIndex: canPlay ? 0 : undefined,
            title: canPlay ? '点击封面预览' : undefined,
            onClick: canPlay && !playing ? () => {
              stopAudioPreview();
              setProjectPreview(null);
              runtime.player.getState().requestPlayback?.(false);
              setPreviewStockId(item.id);
            } : undefined,
          }, playing ? e('video', {
            src: `/api/beeftv/stock-preview/${encodeURIComponent(item.id)}`, poster: preview, autoPlay: true, muted: true,
            controls: true, playsInline: true, loop: true,
            onPlay: () => runtime.player.getState().requestPlayback?.(false),
            onError: () => { setPreviewStockId(null); setError('无法播放这条素材的本地预览。'); },
          }) : preview ? e('img', { src: preview, alt: '', loading: 'lazy', draggable: false }) : icon('film'),
          !playing && canPlay && e('button', { type: 'button', className: 'bf-preview-play',
            'aria-label': `播放预览 ${title}`, onClick: event => {
              event.stopPropagation();
              stopAudioPreview();
              setProjectPreview(null);
              runtime.player.getState().requestPlayback?.(false);
              setPreviewStockId(item.id);
            } }, '▶')),
          e('div', { className: 'bf-stock-details' },
            e('div', { className: 'bf-preset-meta' }, e('strong', { title }, title),
              e('small', null, [sourceLabel, Number.isFinite(item.durationSeconds) ? `${item.durationSeconds} 秒` : ''].filter(Boolean).join(' · '))),
            e('button', { type: 'button', className: 'bf-asset-action', disabled: busy,
              'aria-label': `存入媒体池 ${title}`, title: '仅存入媒体池', onClick: () => void importStockItem(item, false, undefined, false) }, '入池'),
            e('button', { type: 'button', className: 'bf-asset-action', disabled: busy,
              'aria-label': `加入时间线 ${title}`, title: '加入时间线', onClick: () => void importStockItem(item, false) }, icon('plus'))),
          item.kind === 'video' && e('button', { type: 'button', className: 'bf-stock-background', disabled: busy,
            'aria-label': `设为背景 ${title}`, onClick: () => void importStockItem(item, true) }, '设为背景'));
      })),
      sounds.length > 0 && e('ul', { className: 'bf-library-rows' }, ...sounds.map(item => {
        const audioUrl = bundledAudioURL(item) || (/^https:\/\//i.test(item.importUrl || '') ? item.importUrl : null);
        const sourceLabel = item.sourceLabel || (item.platform === 'wikimedia' ? 'Wikimedia Commons'
          : audioUrl ? '内置音色 · 试听样本' : (item.ffmpegLavfi || item.synthKind) ? '本机生成' : '');
        return e('li', { key: item.id, className: 'bf-library-row' },
          e('div', { className: 'bf-preset-meta' },
            e('strong', { title: item.title }, item.title),
            e('small', null, [sourceLabel, Number.isFinite(item.durationSeconds) ? `${item.durationSeconds} 秒` : ''].filter(Boolean).join(' · '))),
          (audioUrl || item.synthKind) && audioPreviewButton(item.id, audioUrl || `/api/beeftv/stock-preview/${encodeURIComponent(item.id)}`, item.title),
          e('button', { type: 'button', className: 'bf-asset-action', disabled: busy, title: '仅存入媒体池',
            'aria-label': `存入媒体池 ${item.title}`, onClick: () => void importStockItem(item, false, undefined, false) }, '入池'),
          e('button', { type: 'button', className: 'bf-asset-action', disabled: busy, title: '加入时间线',
            'aria-label': `加入时间线 ${item.title}`, onClick: () => void importStockItem(item, false) }, icon('plus')));
      })));
    }

    function builtInStatus() {
      if (builtInLoading || (builtInItems === null && !builtInError)) return e('p', { className: 'bf-bin-status', role: 'status' }, '正在读取内置素材…');
      if (builtInError) return e('div', { className: 'bf-bin-status' },
        e('p', { role: 'alert' }, builtInError), e('button', { type: 'button', className: 'bf-asset-action', onClick: fetchBuiltInMedia }, '重新读取'));
      return null;
    }

    const poolFolders = poolFolderState?.folders || [];
    const activePoolFolder = poolFolders.find(folder => folder.id === poolFolderId);
    const poolAssignments = poolFolderState?.assignments || {};
    const folderAssets = inProjectMedia ? projectAssets.filter(path => usedOnly ? usedAssets.has(path)
      : (poolAssignments[path] ?? null) === (activePoolFolder?.id ?? null)) : [];
    const poolGraphics = usedTimeline?.graphics || (usedOnly ? [] : projectGraphics);
    const poolTypes = [['all', '全部'], ['video', '视频'], ['audio', '音频'], ['image', '图片'], ['graphics', '字卡与动效']];
    const availablePoolTypes = new Set(['all', projectType, ...folderAssets.map(assetKind),
      ...(!activePoolFolder && poolGraphics.length ? ['graphics'] : [])]);
    function renderPoolFolders() {
      const folderOperation = poolFolderDialog?.action;
      const naming = ['create', 'rename'].includes(folderOperation);
      const heading = { create: '新建文件夹', rename: '重命名文件夹', move: '移动素材', delete: '删除文件夹' }[folderOperation];
      const close = () => { if (!poolFolderBusy) setPoolFolderDialog(null); };
      function openFolder(id) { setPoolFolderId(id); setUsedOnly(false); setSearch(''); setProjectType('all'); }
      const folderPanel = e('section', { id: 'bf-pool-folders', className: 'bf-pool-disclosure bf-pool-folders',
        hidden: poolToolsOpen !== 'folders', 'aria-label': '工程媒体池文件夹' },
        e('div', { className: 'bf-bin-actions' },
          e('button', { type: 'button', className: 'bf-asset-action', disabled: !poolFolderState || poolFolderBusy,
            onClick: () => openPoolFolderDialog({ action: 'create', name: '' }) }, icon('folder'), '新建文件夹'),
          activePoolFolder && e('button', { type: 'button', className: 'bf-asset-action', disabled: poolFolderBusy,
            onClick: () => openPoolFolderDialog({ action: 'rename', folderId: activePoolFolder.id, name: activePoolFolder.name }) }, '重命名'),
          activePoolFolder && e('button', { type: 'button', className: 'bf-asset-action', disabled: poolFolderBusy,
            onClick: () => openPoolFolderDialog({ action: 'delete', folderId: activePoolFolder.id, name: activePoolFolder.name }) }, '删除文件夹')),
        poolFolders.length > 0 && e('nav', { className: 'bf-pool-folder-nav', 'aria-label': '媒体池目录' },
          e('button', { type: 'button', 'aria-pressed': !activePoolFolder, onClick: () => openFolder(null) }, '根目录'),
          ...poolFolders.map(folder => e('button', { key: folder.id, type: 'button', title: folder.name,
            'aria-pressed': activePoolFolder?.id === folder.id, onClick: () => openFolder(folder.id) }, folder.name))),
        poolFolderLoadError && e('div', { className: 'bf-bin-actions' },
          e('p', { className: 'bf-inline-error', role: 'alert' }, poolFolderLoadError),
          e('button', { type: 'button', className: 'bf-asset-action', onClick: () => setPoolFolderReload(value => value + 1) }, '重新读取')));
      return e(React.Fragment, null, folderPanel,
        poolFolderDialog && e('dialog', { ref: poolFolderDialogRef, className: 'bf-template-text-editor bf-pool-folder-dialog',
          'aria-labelledby': 'bf-folder-dialog-title', onCancel: event => { event.preventDefault(); close(); },
          onKeyDown: event => { if (event.key !== 'Escape') event.stopPropagation(); } },
          e('form', { onSubmit: savePoolFolder },
            e('h3', { id: 'bf-folder-dialog-title' }, heading),
            naming && e('input', { autoFocus: true, value: poolFolderDialog.name, maxLength: 60, required: true,
              disabled: poolFolderBusy, 'aria-label': '文件夹名称',
              onChange: event => setPoolFolderDialog({ ...poolFolderDialog, name: event.target.value }) }),
            folderOperation === 'move' && e('label', null, e('span', { title: assetName(poolFolderDialog.file) }, assetName(poolFolderDialog.file)),
              e('select', { autoFocus: true, value: poolFolderDialog.folderId || '', disabled: poolFolderBusy, 'aria-label': '目标文件夹',
                onChange: event => setPoolFolderDialog({ ...poolFolderDialog, folderId: event.target.value || null }) },
              e('option', { value: '' }, '根目录'),
              ...poolFolders.map(folder => e('option', { key: folder.id, value: folder.id }, folder.name)))),
            folderOperation === 'delete' && e('p', null, `将删除「${poolFolderDialog.name}」，其中的素材会移回媒体池根目录。`),
            poolFolderError && e('p', { className: 'bf-inline-error', role: 'alert' }, poolFolderError),
            e('div', { className: 'bf-template-text-actions' },
              e('button', { type: 'button', disabled: poolFolderBusy, onClick: close }, '取消'),
              e('button', { type: 'submit', className: 'bf-asset-action', disabled: poolFolderBusy || (naming && !poolFolderDialog.name.trim()) },
                poolFolderBusy ? '正在保存…' : ({ create: '创建', rename: '保存', move: '移动', delete: '删除' }[folderOperation]))))));
    }

    function renderPoolToolbar() {
      const trigger = (panel, symbol, label, selectedTitle) => e('button', {
        type: 'button', className: 'bf-asset-action bf-pool-tool-icon', title: selectedTitle || label, 'aria-label': label,
        'aria-expanded': poolToolsOpen === panel, 'aria-controls': `bf-pool-${panel}`,
        'data-configured': Boolean(selectedTitle), ref: button => { poolToolTriggers.current[panel] = button; },
        onClick: () => setPoolToolsOpen(poolToolsOpen === panel ? null : panel),
      }, icon(symbol));
      const currentFilter = poolTypes.find(([key]) => key === projectType)?.[1];
      return e('div', { className: 'bf-pool-chrome', onKeyDown: event => {
        if (event.key !== 'Escape' || !poolToolsOpen || poolFolderDialog) return;
        event.stopPropagation();
        setPoolToolsOpen(null);
        poolToolTriggers.current[poolToolsOpen]?.focus();
      } },
        e('div', { className: 'bf-pool-toolbar', role: 'group', 'aria-label': '媒体池工具' },
          e('button', { type: 'button', className: 'bf-asset-action bf-source-import-btn', onClick: chooseImportFiles }, icon('upload'), '导入'),
          e('label', { className: 'bf-search' }, icon('search'),
            e('input', { value: search, placeholder: '搜索素材…', 'aria-label': '搜索素材名称', onChange: event => setSearch(event.target.value) })),
          trigger('folders', 'folder', '媒体池文件夹', activePoolFolder && `当前文件夹：${activePoolFolder.name}`),
          trigger('options', 'more', '素材显示与筛选', projectType !== 'all' && `素材筛选：${currentFilter}`)),
        e('nav', { className: 'bf-pool-types bf-pool-scope', 'aria-label': '媒体池范围' },
          e('button', { type: 'button', 'aria-pressed': poolScope === 'all', onClick: () => {
            setPoolScope('all'); setProjectType('all');
          } }, '全部素材'),
          e('button', { type: 'button', 'aria-pressed': poolScope === 'used', onClick: () => {
            setPoolScope('used'); setPoolFolderId(null); setProjectType('all');
          } }, '时间线已用', usedTimeline && e('span', null, ` ${usedTimeline.assets.length + usedTimeline.graphics.length}`)),
          e('button', { type: 'button', 'aria-pressed': poolScope === 'layers', onClick: () => {
            setPoolScope('layers'); setPoolFolderId(null); setProjectType('all');
          } }, '时间线图层', clips.length > 0 && e('span', null, ` ${clips.length}`))),
        renderPoolFolders(),
        e('section', { id: 'bf-pool-options', className: 'bf-pool-disclosure bf-pool-options',
          hidden: poolToolsOpen !== 'options', 'aria-label': '素材显示与筛选' },
          e('div', { className: 'bf-pool-option-row' },
            e('select', { className: 'bf-pool-sort', 'aria-label': '素材排序', value: poolSort, onChange: event => {
              const sort = event.target.value;
              setPoolSort(sort); preferences.poolSort = sort; saveView();
            } }, e('option', { value: 'name-asc' }, '名称升序'), e('option', { value: 'name-desc' }, '名称降序'),
            e('option', { value: 'recent', disabled: !Object.keys(assetImportOrder).length }, '最近导入')),
            e('div', { className: 'bf-pool-view', role: 'group', 'aria-label': '素材显示方式' },
              ...[['grid', '网格'], ['list', '列表']].map(([value, label]) => e('button', {
                key: value, type: 'button', 'aria-pressed': poolView === value,
                onClick: () => { setPoolView(value); preferences.poolView = value; saveView(); },
              }, label))),
            e('button', { type: 'button', className: 'bf-asset-action', onClick: () => post('asset-library') }, '全局资产')),
          (projectAssets.length > 0 || poolGraphics.length > 0) && e('nav', { className: 'bf-pool-types', 'aria-label': '工程素材筛选' },
            ...poolTypes.filter(([key]) => availablePoolTypes.has(key)).map(([key, label]) => e('button', {
              key, type: 'button', 'aria-pressed': projectType === key, onClick: () => setProjectType(key),
            }, label)))));
    }

    function renderTimelineLayers() {
      const selectedId = runtime.player.getState().selectedElementId;
      const graphicsMeta = new Map((usedTimeline?.graphics || []).map(item => [item.id, item]));
      const visibleClips = (clips || [])
        .filter(clip => clip && !clip.hidden && !(clip.compositionAncestors?.length > 1))
        .map(clip => {
          const meta = graphicsMeta.get(clip.id);
          const tag = String(clip.tag || '').toLowerCase();
          const isCaption = meta?.subKind === 'caption' || meta?.kind === 'caption' || clip.trackKind === 'captions';
          const isComp = Boolean(clip.compositionSrc) || meta?.kind === 'composition';
          const isAudio = tag === 'audio';
          const isVisual = tag === 'video' || tag === 'img';
          const groupKey = isCaption ? 'captions' : isAudio ? 'audio' : isVisual ? 'visual' : 'graphics';
          const kindLabel = isCaption ? '字幕' : isComp ? '合成' : meta?.subKind === 'transition' ? '转场'
            : isAudio ? '音频' : tag === 'video' ? '视频' : tag === 'img' ? '图片' : '花字/动效';
          const fileLabel = clip.src ? assetName(transcriptAssetPath(clip.src)) : '';
          const label = (meta?.label || clip.label || fileLabel || clip.id || kindLabel).trim();
          return {
            id: clip.id, key: clip.key || clip.id, label, start: Number(clip.start) || 0,
            duration: Number(clip.duration) || 0, groupKey, kindLabel, parts: meta?.parts || 0,
          };
        })
        .filter(item => !query || item.label.toLowerCase().includes(query) || item.kindLabel.includes(query))
        .sort((a, b) => a.start - b.start);

      if (!visibleClips.length) {
        return e('div', { className: 'bf-media-empty' },
          icon('sparkles'),
          e('p', null, query ? `没有匹配「${search}」的时间线图层` : '当前时间线还没有任何素材或 AI 生成图层。导入素材或发消息给左侧 AI 助手即可开始。'));
      }

      const groups = [
        ['captions', '字幕条', 'type'],
        ['graphics', '花字 · 转场 · 包装 · 合成', 'sparkles'],
        ['visual', '画面镜头', 'film'],
        ['audio', '音频 · 旁白 · 配乐 · 音效', 'wave'],
      ];

      return e(React.Fragment, null,
        e('p', { className: 'bf-bin-status' }, '点击任意图层直接跳到该位置并展开右侧「属性」面板修改；也可单条删除或指定 AI 重做。'),
        ...groups.map(([groupKey, heading, glyph]) => {
          const rows = visibleClips.filter(item => item.groupKey === groupKey);
          if (!rows.length) return null;
          return e('section', { key: groupKey, className: 'bf-pool-group', 'aria-label': heading },
            e('h3', { className: 'bf-pool-heading' }, heading, e('span', null, rows.length)),
            e('ul', { className: 'bf-layer-list' }, ...rows.map(item =>
              e('li', { key: item.key, className: 'bf-layer-row', 'data-selected': selectedId === item.key || undefined },
                e('button', { type: 'button', className: 'bf-layer-main', title: `定位并编辑：${item.label}`,
                  onClick: () => revealTimelineItem(item.id, item.start, true) },
                  icon(glyph),
                  e('span', { className: 'bf-layer-copy' },
                    e('strong', null, item.label),
                    e('small', null, `${formatLayerClock(item.start)} · ${item.duration.toFixed(1)}s · ${item.kindLabel}${item.parts > 0 ? `（${item.parts} 段）` : ''}`))),
                e('div', { className: 'bf-layer-actions' },
                  e('button', { type: 'button', className: 'bf-asset-action', title: '让 AI 单独修改这一项',
                    'aria-label': `让 AI 修改 ${item.label}`, onClick: () => askAIToReviseItem(item.label, item.start, item.kindLabel) }, 'AI改'),
                  e('button', { type: 'button', className: 'bf-asset-action bf-layer-delete', disabled: busy, title: '从时间线删除这一项（可撤销）',
                    'aria-label': `删除 ${item.label}`, onClick: () => void deleteTimelineItem(item.id, item.label) }, '×'))))));
        }));
    }

    function renderProjectMedia() {
      if (poolScope === 'layers') return renderTimelineLayers();
      if (usedOnly && !usedTimeline) return e('p', { className: 'bf-bin-status', role: usedTimelineError ? 'alert' : 'status' },
        usedTimelineError || '正在读取时间线已用素材…');
      if (!usedOnly && !projectAssets.length && !poolGraphics.length) return e('div', { className: 'bf-media-empty bf-media-drop' },
        icon('folder'),
        e('button', { type: 'button', className: 'bf-asset-action bf-source-import-btn', onClick: chooseImportFiles },
          icon('upload'), '从文件导入'),
        e('p', null, '也可以把视频、图片或音频拖到这里。'),
        e('button', { type: 'button', className: 'bf-media-empty-library', onClick: () => post('asset-library') }, '全局资产'));
      const matching = folderAssets.filter(path => assetName(path).toLowerCase().includes(query));
      const sortByName = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' });
      const compareAssets = (first, second) => {
        if (poolSort === 'recent') {
          const recent = (assetImportOrder[second] ?? -1) - (assetImportOrder[first] ?? -1);
          if (recent) return recent;
        }
        return (poolSort === 'name-desc' ? -1 : 1) * sortByName.compare(assetName(first), assetName(second));
      };
      const pictures = matching.filter(path => ['video', 'image'].includes(assetKind(path))
        && (projectType === 'all' || projectType === assetKind(path))).sort(compareAssets);
      const sounds = ['all', 'audio'].includes(projectType) ? matching.filter(path => assetKind(path) === 'audio').sort(compareAssets) : [];
      const graphics = !activePoolFolder && ['all', 'graphics'].includes(projectType)
        ? poolGraphics.filter(item => item.label.toLowerCase().includes(query)) : [];
      const makeHeading = (label, count) => e('h3', { className: 'bf-pool-heading' }, label, e('span', null, count));
      const useBadge = (path, label) => {
        const item = usedAssets.get(path);
        const uses = item?.uses;
        if (!uses?.length) return null;
        const sound = uses.some(use => use.embeddedAudio) ? '原声'
          : item.kind === 'video' && uses.some(use => use.audioOnly) ? '作音频' : '';
        return e('button', { type: 'button', className: 'bf-media-use-badge',
          'aria-label': `定位已用素材 ${label}，${uses.length} 处${sound ? `，${sound}` : ''}`,
          onClick: () => {
            const current = Number(runtime.player.getState().currentTime) || 0;
            const use = uses.find(item => item.time >= current - .05) || uses[0];
            revealTimelineItem(use.clipId, use.time);
          },
        }, `已用 ${uses.length} 处${sound ? ` · ${sound}` : ''}`);
      };
      const move = (path, label) => poolFolders.length > 0 && e('button', {
        type: 'button', className: 'bf-asset-action bf-pool-move', disabled: poolFolderBusy, title: '移动到文件夹',
        'aria-label': `移动素材 ${label}`, onClick: () => openPoolFolderDialog({ action: 'move', file: path, folderId: poolAssignments[path] ?? null }),
      }, icon('folder'));
      const remove = (path, label) => /^assets\/library\/[\w.-]+$/.test(path) && e('button', {
        type: 'button', className: 'bf-delete-badge', disabled: busy, title: `移除工程素材「${label}」`, 'aria-label': `移除工程素材 ${label}`,
        onPointerDown: event => event.stopPropagation(),
        onClick: event => { event.stopPropagation(); void deleteProjectAsset(path); },
      }, '×');
      const insert = (path, event) => {
        if (busy || event?.detail > 1 || Date.now() < suppressClickRef.current) return;
        safe(() => smartAddAsset(path))();
      };
      const previewPicture = path => {
        const same = projectPreview === path;
        stopAudioPreview();
        setPreviewStockId(null);
        setError('');
        if (!same && projectMediaKind(path) === 'video') runtime.player.getState().requestPlayback?.(false);
        setProjectPreview(same ? null : path);
      };
      const mgItems = graphics.filter(item => item.kind !== 'caption');
      const captionItems = graphics.filter(item => item.kind === 'caption');
      const duplicateGraphicItem = async (clipId, label) => {
        if (busy || !clipId) return;
        setBusy(true); setError(''); setPolishNotice('');
        try {
          await shell.waitForPendingDomEditSaves?.();
          const start = Math.max(0, Number(runtime.player.getState().currentTime) || 0);
          const response = await window.fetch('/api/beeftv/duplicate-clip', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ clipId, start }),
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.error || data.msg || '复用动效卡片失败');
          await window.__BeeftvSyncFromDisk?.();
          if (data.id) revealTimelineItem(data.id, start, true);
          setPolishNotice(`已将「${label}」复用到 ${formatLayerClock(start)}`);
        } catch (reason) { setError(reason.message || '复用动效卡片失败'); }
        finally { setBusy(false); }
      };
      const mgTypeLabel = item => item.kind === 'composition' ? '合成'
        : item.subKind === 'transition' ? '转场'
        : item.subKind === 'title' ? 'MG 字卡' : 'MG 动效';
      const renderMGVisualPreview = item => {
        const preview = item.preview || {};
        const headline = (preview.headline || item.label || 'MG 动效').replace(/^章节卡\s*[·•]\s*/u, '');
        const subline = preview.subline || '';
        const accent = preview.accentColor || (item.subKind === 'transition' ? '#38bdf8' : item.kind === 'composition' ? '#a855f7' : '#f5c842');
        const cardStyle = {
          borderLeftColor: accent,
          ...(preview.background ? { background: preview.background } : {}),
          ...(preview.textColor ? { color: preview.textColor } : {}),
        };
        return e('div', { className: 'bf-mg-mini-card', style: cardStyle },
          e('strong', { className: 'bf-mg-mini-title' }, headline),
          subline && e('span', { className: 'bf-mg-mini-sub' }, subline));
      };
      const firstCaption = captionItems[0];
      const activePlayhead = Number(runtime.player.getState().currentTime) || 0;
      const focusCaption = captionItems.find(item => activePlayhead >= item.start && activePlayhead <= item.start + (item.duration || 3)) || firstCaption;
      return e(React.Fragment, null,
        projectPreview && e('div', { className: 'bf-project-media-preview' },
          assetKind(projectPreview) === 'video'
            ? e('video', { key: projectPreview, src: mediaURL(projectPreview), controls: true, autoPlay: true, playsInline: true, preload: 'metadata',
              'aria-label': `预览 ${assetName(projectPreview)}`,
              onPlay: () => runtime.player.getState().requestPlayback?.(false),
              onError: () => { setProjectPreview(null); setError('无法播放该工程视频。'); } })
            : e('img', { key: projectPreview, src: mediaURL(projectPreview), alt: assetName(projectPreview), draggable: false }),
          e('button', { type: 'button', className: 'bf-asset-action', onClick: () => setProjectPreview(null) }, '关闭预览')),
        pictures.length > 0 && e('section', { className: 'bf-pool-group', 'aria-label': '工程画面' },
          makeHeading(projectType === 'video' ? '视频' : projectType === 'image' ? '图片' : '画面', pictures.length),
          e('div', { className: 'bf-media-grid bf-pool-pictures', 'data-view': poolView }, ...pictures.map(path => {
            const video = assetKind(path) === 'video';
            const label = assetName(path);
            return e('div', { className: 'bf-media-item', key: path },
              e('div', { className: 'bf-media-stage' },
                e('button', { type: 'button', className: 'bf-media-cover', disabled: busy,
                  title: '点击预览，拖到时间线加入', 'aria-label': `预览素材 ${label}`,
                  'aria-pressed': projectPreview === path,
                  onPointerDown: event => { if (!busy) beginPointerTimelineDrag(event, label, placement => smartAddAsset(path, placement), () => previewPicture(path)); },
                  onClick: event => { if (!(event?.detail > 1) && Date.now() >= suppressClickRef.current) previewPicture(path); } },
                  video ? e(VideoPoster, { key: path, src: posterURL(path), label: '', React })
                    : e('img', { src: mediaURL(path), alt: '', loading: 'lazy', decoding: 'async', draggable: false }),
                  video && e('span', { className: 'bf-pool-video-preview', 'aria-hidden': true }, '▶')),
                remove(path, label),
                e('button', { type: 'button', className: 'bf-pool-insert', disabled: busy,
                  title: '加入时间线', 'aria-label': `加入时间线 ${label}`, onClick: event => insert(path, event) }, '+')),
              e('div', { className: 'bf-pool-picture-info' },
                e('span', { className: 'bf-media-name', title: label }, label),
                move(path, label),
                useBadge(path, label),
                video && e(PoolAssetDetails, { key: path, kind: 'video', url: mediaURL(path), React })));
          }))),
        sounds.length > 0 && e('section', { className: 'bf-pool-group', 'aria-label': '工程音频' },
          makeHeading('音频', sounds.length),
          e('ul', { className: 'bf-local-audio-list bf-pool-audio', 'data-view': poolView }, ...sounds.map(path => {
            const label = assetName(path);
            return e('li', { key: path },
              e('div', { className: 'bf-pool-audio-info' },
                e('div', {
                  className: 'bf-pool-audio-title',
                  role: 'button',
                  tabIndex: 0,
                  title: '点击试听音频',
                  onClick: () => auditionAudio(path, mediaURL(path)),
                  onKeyDown: event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); auditionAudio(path, mediaURL(path)); } },
                }, icon('wave'), e('span', { className: 'bf-media-name', title: label }, label), move(path, label)),
                useBadge(path, label),
                e(PoolAssetDetails, { key: path, kind: 'audio', url: mediaURL(path), waveformUrl: waveformURL(path), React })),
              audioPreviewButton(path, mediaURL(path), label),
              e('button', { type: 'button', className: 'bf-asset-action', disabled: busy, 'aria-label': `加入时间线 ${label}`,
                onPointerDown: event => { if (!busy) beginPointerTimelineDrag(event, label, placement => smartAddAsset(path, placement), () => auditionAudio(path, mediaURL(path))); },
                onClick: event => insert(path, event) }, '+'));
          }))),
        mgItems.length > 0 && e('section', { className: 'bf-pool-group', 'aria-label': 'MG 动效与字卡' },
          makeHeading('MG 动效与字卡', mgItems.length),
          e('div', { className: 'bf-media-grid bf-mg-grid', 'data-view': poolView }, ...mgItems.map(item => {
            const cleanName = item.label.replace(/^章节卡\s*[·•]\s*/u, '');
            const typeText = mgTypeLabel(item);
            return e('div', { key: item.id, className: 'bf-media-item bf-mg-card' },
              e('div', { className: 'bf-media-stage' },
                e('button', { type: 'button', className: 'bf-media-cover bf-mg-cover',
                  title: `点击预览并修改「${cleanName}」`, 'aria-label': `定位 ${item.label}`,
                  onClick: () => revealTimelineItem(item.id, item.start, true) },
                  renderMGVisualPreview(item),
                  e('span', { className: 'bf-mg-type-badge', 'data-subkind': item.subKind || item.kind }, typeText),
                  e('span', { className: 'bf-mg-time-badge' }, formatLayerClock(item.start))),
                e('button', { type: 'button', className: 'bf-delete-badge', disabled: busy,
                  title: `删除「${cleanName}」`, 'aria-label': `删除 ${item.label}`,
                  onPointerDown: event => event.stopPropagation(),
                  onClick: event => { event.stopPropagation(); void deleteTimelineItem(item.id, item.label); } }, '×'),
                e('button', { type: 'button', className: 'bf-pool-insert', disabled: busy,
                  title: '复用此动效卡片到当前播放头', 'aria-label': `复用 ${item.label}`,
                  onPointerDown: event => event.stopPropagation(),
                  onClick: event => { event.stopPropagation(); void duplicateGraphicItem(item.id, cleanName); } }, '+')),
              e('div', { className: 'bf-mg-footer' },
                e('div', { className: 'bf-mg-title-row' },
                  e('span', { className: 'bf-media-name', title: cleanName }, cleanName),
                  item.parts > 0 && e('span', { className: 'bf-pool-graphics-parts' }, `${item.parts} 段`)),
                e('div', { className: 'bf-mg-actions' },
                  e('button', { type: 'button', className: 'bf-asset-action', 'aria-label': `编辑 ${item.label}`,
                    onClick: () => revealTimelineItem(item.id, item.start, true) }, '修改'),
                  e('button', { type: 'button', className: 'bf-asset-action', 'aria-label': `让 AI 修改 ${item.label}`,
                    onClick: () => askAIToReviseItem(item.label, item.start, typeText) }, 'AI改'))));
          }))),
        captionItems.length > 0 && e('section', { className: 'bf-pool-group', 'aria-label': '工程字幕轨' },
          makeHeading('字幕轨', captionItems.length),
          e('div', { className: 'bf-caption-card' },
            e('button', { type: 'button', className: 'bf-caption-stage',
              title: '点击定位到字幕并在右侧修改文字或样式',
              onClick: () => focusCaption && revealTimelineItem(focusCaption.id, focusCaption.start, true) },
              e('span', { className: 'bf-mg-type-badge', 'data-subkind': 'caption' }, 'CC 字幕轨'),
              e('span', { className: 'bf-caption-sample', style: firstCaption?.preview?.textColor ? { color: firstCaption.preview.textColor } : undefined },
                focusCaption?.preview?.headline || focusCaption?.label || '字幕样式预览'),
              e('span', { className: 'bf-mg-time-badge' }, `共 ${captionItems.length} 条`)),
            e('div', { className: 'bf-caption-card-actions' },
              e('button', { type: 'button', className: 'bf-asset-action', 'aria-expanded': captionsExpanded,
                onClick: () => setCaptionsExpanded(value => !value) }, captionsExpanded ? '收起逐句' : `查看逐句 (${captionItems.length})`),
              e('button', { type: 'button', className: 'bf-asset-action',
                onClick: () => focusCaption && revealTimelineItem(focusCaption.id, focusCaption.start, true) }, '修改'),
              e('button', { type: 'button', className: 'bf-asset-action',
                onClick: () => post('assistant', `请帮我调整当前时间线的 ${captionItems.length} 条字幕（例如修改某句文字、字号、配色或位置）：`) }, 'AI改')),
            captionsExpanded && e('ul', { className: 'bf-caption-inline-list' }, ...captionItems.map(item =>
              e('li', { key: item.id, className: 'bf-caption-inline-row' },
                e('button', { type: 'button', className: 'bf-caption-inline-btn', title: item.label,
                  onClick: () => revealTimelineItem(item.id, item.start, true) },
                  e('time', null, formatLayerClock(item.start)),
                  e('span', null, item.label)),
                e('button', { type: 'button', className: 'bf-asset-action bf-layer-delete', disabled: busy,
                  'aria-label': `删除 ${item.label}`, onClick: () => void deleteTimelineItem(item.id, item.label) }, '×')))))),
        !pictures.length && !sounds.length && !graphics.length && e('div', { className: 'bf-media-empty' },
          icon('folder'), e('p', null, !query && usedOnly && projectType === 'all' ? '时间线上还没有已用素材。'
            : !query && !folderAssets.length && activePoolFolder ? '这个文件夹还没有素材' : '没有匹配的素材')));
    }

    return e('div', { className: 'bf-library', onDragStart: event => event.preventDefault() },
      e('nav', { className: 'bf-library-tabs', 'aria-label': '编辑素材类别' },
        e('button', { type: 'button', 'aria-pressed': inProjectMedia, onClick: () => openMediaSource('project') }, '媒体池'),
        e('button', { type: 'button', 'aria-pressed': !inProjectMedia && !inTranscript,
          onClick: () => { if (inProjectMedia || inTranscript) { setSearch(''); setError(''); setCategory('fx'); } } }, '素材库'),
        e('button', { type: 'button', 'aria-pressed': inTranscript, onClick: () => { setCategory('transcript'); setError(''); } }, '文字稿')),
      inProjectMedia && renderPoolToolbar(),
      e('div', { className: 'bf-library-content', 'data-project-media': inProjectMedia || undefined },
        polishNotice && e('div', { className: 'bf-smart-toast', role: 'status' },
          icon('check'),
          e('span', null, polishNotice),
          e('button', { type: 'button', onClick: () => setPolishNotice(''), 'aria-label': '关闭提示' }, '×')),
        inTranscript && e(SourceTranscript, { React, sources: projectAssets.filter(file => ['audio', 'video'].includes(projectMediaKind(file))),
          assetName, mediaURL, selected: transcriptFile, onSelect: setTranscriptFile, seekTimeline: seekTranscriptTimeline,
          locateWord: (file, from, to) => locateTranscriptTimeline(file, from, to, true), cutTimeline: cutTranscriptTimeline,
          currentSourceTime: currentTranscriptSourceTime(transcriptFile || (projectAssets.filter(file => ['audio', 'video'].includes(projectMediaKind(file))).length === 1 ? projectAssets.filter(file => ['audio', 'video'].includes(projectMediaKind(file)))[0] : '')),
          onGenerateCaptions: generateCaptionsFromTranscript,
          onPolishWithAI: file => post('assistant', `请结合「${assetName(file)}」的逐字稿内容，帮我去掉口播中的明显停顿和重复口癖，并给重点内容加上字幕和花字包装。`) }),
        !inProjectMedia && !inTranscript && e('nav', { className: 'bf-library-categories', 'aria-label': '素材库分类' },
          ...[['style-dna', '风格DNA'], ['fx', '转场特效'], ['audio', '音效配乐'], ['captions', '字幕'], ['text', '文字'],
            ['builtin', '内置素材'], ['smart', '口播精剪'], ['stock', '在线开源']].map(([key, label]) => {
              const mediaSource = ['builtin', 'stock', 'smart'].includes(key);
              const selected = mediaSource ? category === 'media' && sourceMode === key : category === key;
              return e('button', { key, type: 'button', 'aria-pressed': selected,
                onClick: () => { if (mediaSource) openMediaSource(key); else { setSearch(''); setError(''); setCategory(key); } } }, label);
            })),

        category === 'media' && e(React.Fragment, null,
          sourceMode === 'smart' ? e('div', { className: 'bf-smart-wizard' },
            e('div', { className: 'bf-smart-hero-card' },
              e('div', { className: 'bf-smart-hero-body' },
                e('strong', null, '一键口播精剪'),
                e('p', null, '自动剪除停顿气口 · 人物微缩防大头 · 6款动态背景轮换'),
                e('button', {
                  type: 'button',
                  className: 'bf-smart-main-btn',
                  disabled: busy,
                  onClick: () => void runSmartTalkingHead('full', speakerFrameStyle),
                }, icon('wand'), busy ? '正在智能精剪…' : '立即一键成片'))),

            e('div', { className: 'bf-smart-frame-picker' },
              e('span', { className: 'bf-smart-picker-label' }, '人物画框构图：'),
              e('div', { className: 'bf-sub-pills bf-cols-2' },
                ...[['cycle', '智能四景别轮换'], ['card-80', '80%灵动圆角'], ['card-72-split', '72%杂志分屏'], ['compact-74', '74%小巧防大头']].map(([k, lbl]) =>
                  e('button', { key: k, type: 'button', 'aria-pressed': speakerFrameStyle === k, onClick: () => setSpeakerFrameStyle(k) }, lbl)))),

            e('div', { className: 'bf-smart-step-cards' },
              e('button', { type: 'button', className: 'bf-smart-step-card', disabled: busy, onClick: () => void runSmartTalkingHead('natural-pauses', speakerFrameStyle) },
                icon('scissors'),
                e('div', null, e('strong', null, '自然口播精剪'), e('small', null, '只剪明显长停顿，句间留约 0.3 秒'))),
              e('button', { type: 'button', className: 'bf-smart-step-card', disabled: busy, onClick: () => void runSmartTalkingHead('clean-pauses', speakerFrameStyle) },
                icon('scissors'),
                e('div', null, e('strong', null, '仅剪停顿与气口'), e('small', null, '压缩 >0.25s 空白与碎音'))),
              e('button', { type: 'button', className: 'bf-smart-step-card', disabled: busy, onClick: () => void runSmartTalkingHead('reframe-speaker', speakerFrameStyle) },
                icon('fit'),
                e('div', null, e('strong', null, '人物微缩防呆板'), e('small', null, '圆角画框 + 视线黄金上移'))),
              e('button', { type: 'button', className: 'bf-smart-step-card', disabled: busy, onClick: () => void runSmartTalkingHead('cycle-backgrounds', speakerFrameStyle) },
                icon('sparkles'),
                e('div', null, e('strong', null, '多变流光背景铺底'), e('small', null, '底层轮换 6 款呼吸感底板')))))

          : sourceMode === 'builtin' ? e('div', { className: 'bf-stock-panel' },
            e('label', { className: 'bf-search' }, icon('search'),
              e('input', { value: search, placeholder: '搜索内置素材', 'aria-label': '搜索内置素材',
                onChange: event => setSearch(event.target.value) })),
            builtInStatus() || renderStockCards((builtInItems || []).filter(item => {
              const q = search.trim().toLowerCase();
              return !q || [item.title, item.category, ...(item.tags || [])].some(value => String(value || '').toLowerCase().includes(q));
            }), '没有匹配的内置素材'))
          : sourceMode === 'stock' ? e('div', { className: 'bf-stock-panel' },
            e('div', { className: 'bf-search' },
              icon('search'),
              e('input', {
                value: stockQuery,
                placeholder: '搜索空镜、声线、配乐…',
                'aria-label': '搜索在线素材',
                onChange: event => setStockQuery(event.target.value),
                onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); void searchOnline(); } },
              }),
              e('button', { type: 'button', className: 'bf-stock-search-btn', disabled: stockLoading || !stockQuery.trim(), onClick: () => void searchOnline() }, stockLoading ? '…' : '搜索')),
            e('div', { className: 'bf-sub-pills bf-cols-4' },
              ...[['all', '全部'], ['video', '视频空镜'], ['image', '图片素材'], ['audio', '配音配乐']].map(([k, label]) =>
                e('button', { key: k, type: 'button', 'aria-pressed': stockKind === k, disabled: stockLoading, onClick: () => {
                  setStockKind(k);
                  if (stockSearched) void searchOnline(stockQuery, k);
                } }, label))),
            stockLoading ? e('p', { className: 'bf-bin-status', role: 'status' }, '正在并发搜索开放素材库…')
              : stockSearched ? renderStockCards(stockItems.filter(item => item.platform || item.importUrl), '没有找到在线素材，试试换一个英文或简洁关键词')
                : e('p', { className: 'bf-bin-status' }, '输入关键词（中英文均可），并发检索 Wikimedia Commons、Openverse 与 Internet Archive 免费开源免版权素材。'))

          : renderProjectMedia()),

        // ==================== TAB 0: 风格 DNA（从过往成品视频扒色板/节奏/字幕风格存入个人素材库） ====================
        category === 'style-dna' && (() => {
          const videoAssets = projectAssets.filter(path => projectMediaKind(path) === 'video');
          const selectedVideo = styleDnaFile && videoAssets.includes(styleDnaFile) ? styleDnaFile : (videoAssets[0] || '');
          return e('div', { className: 'bf-clean-section' },
            e('section', { className: 'bf-dna-extractor', 'aria-label': '提取成品视频风格 DNA' },
              e('strong', null, '从你以前的成品视频扒风格'),
              e('p', null, '自动提取色彩配方、5色色板、切点节奏、字幕配色与混音基准，永久存入本机个人风格库，越用越懂你的剪辑习惯。'),
              videoAssets.length > 0 ? e(React.Fragment, null,
                e('select', { className: 'bf-pool-sort bf-dna-select', value: selectedVideo, 'aria-label': '选择参考成片',
                  onChange: event => setStyleDnaFile(event.target.value) },
                  ...videoAssets.map(file => e('option', { key: file, value: file }, assetName(file)))),
                e('input', { className: 'bf-dna-input', type: 'text', maxLength: 60, value: styleDnaName,
                  placeholder: '给这套风格起个名字（可选）', 'aria-label': '风格名称',
                  onKeyDown: event => event.stopPropagation(),
                  onChange: event => setStyleDnaName(event.target.value) }),
                e('button', { type: 'button', className: 'bf-smart-main-btn', disabled: styleDnaExtracting,
                  onClick: () => void extractStyleDna() }, icon('sparkles'), styleDnaExtracting ? '正在分析提取风格 DNA…' : '提取风格 DNA 存入素材库'))
                : e('button', { type: 'button', className: 'bf-smart-main-btn', onClick: chooseImportFiles }, icon('upload'), '先导入一条你以前剪好的成品视频')),
            styleDnaError && e('p', { role: 'alert', className: 'bf-inline-error' }, styleDnaError),
            styleDnaLoading && e('p', { className: 'bf-bin-status', role: 'status' }, '正在读取个人风格库…'),
            Array.isArray(styleDnaItems) && e('div', { className: 'bf-dna-list' }, ...styleDnaItems.map(item =>
              e('article', { key: item.id, className: 'bf-dna-card' },
                e('div', { className: 'bf-dna-card-head' },
                  item.hasThumb
                    ? e('img', { className: 'bf-dna-thumb', src: `/api/beeftv/style-dna-thumb/${encodeURIComponent(item.id)}`, alt: '', loading: 'lazy' })
                    : e('div', { className: 'bf-dna-thumb bf-dna-thumb-swatch', style: { background: `linear-gradient(135deg, ${item.palette?.[0] || '#181b24'}, ${item.palette?.[1] || '#5b4be0'})` } },
                      e('span', { style: { color: item.captionStyle?.color || '#fff' } }, 'Aa')),
                  e('div', { className: 'bf-dna-meta' },
                    e('strong', { title: item.name }, item.name),
                    e('small', null, `${item.builtin ? '开源审美预设' : '扒片提取'} · ${item.aspect || '16:9'} · ${item.fps || 30}fps`)),
                  !item.builtin && e('button', { type: 'button', className: 'bf-asset-action bf-layer-delete',
                    title: '删除这套风格', 'aria-label': `删除风格 ${item.name}`,
                    onClick: () => void removeStyleDnaItem(item.id, item.name) }, '×')),
                e('div', { className: 'bf-dna-palette', 'aria-label': '提取的主色板' },
                  ...(item.palette || []).slice(0, 5).map((hex, i) => e('span', { key: i, title: hex, style: { background: hex } }))),
                e('div', { className: 'bf-dna-tags' },
                  e('span', null, item.mood),
                  e('span', null, item.pacingLabel),
                  e('span', null, `响度 ${item.audioTargetDb}dB`)),
                e('div', { className: 'bf-dna-actions' },
                  e('button', { type: 'button', className: 'bf-asset-action', disabled: busy,
                    onClick: () => void applyStyleDnaColor(item) }, '套用调色'),
                  e('button', { type: 'button', className: 'bf-asset-action', disabled: busy,
                    onClick: () => void applyStyleDnaCaptionCard(item) }, '套用字卡'),
                  e('button', { type: 'button', className: 'bf-asset-action bf-transcript-primary',
                    onClick: () => post('assistant', item.aiPrompt) }, '按此剪全片'))))));
        })(),

        // ==================== TAB 2: 包装 (背景 | 转场 | 调色 | 特效) ====================
        category === 'fx' && e('div', { className: 'bf-clean-section' },
          e('div', { className: 'bf-sub-pills bf-cols-4' },
            ...[['backdrop', '背景'], ['transition', '转场'], ['lut', '调色'], ['effect', '特效']].map(([k, label]) =>
              e('button', { key: k, type: 'button', 'aria-pressed': fxSubTab === k, onClick: () => setFxSubTab(k) }, label))),
          fxSubTab === 'backdrop' && renderPresetCards(backdropPresets, false),
          fxSubTab === 'transition' && e(React.Fragment, null, renderShotcraft(), renderPresetCards(transitionPresets, false)),
          fxSubTab === 'lut' && renderPresetCards(lutPresets, false),
          fxSubTab === 'effect' && renderPresetCards(effectPresets, false)),

        category === 'audio' && e('div', { className: 'bf-clean-section' },
          e('div', { className: 'bf-sub-pills bf-cols-4' },
            ...[['project', '工程'], ['voice', '试音'], ['bgm', '配乐'], ['sfx', '音效']].map(([k, label]) =>
              e('button', { key: k, type: 'button', 'aria-pressed': audioSubTab === k, onClick: () => setAudioSubTab(k) }, label))),
          audioSubTab === 'project' && e(React.Fragment, null,
            e('div', { className: 'bf-bin-actions' }, e('button', { type: 'button', className: 'bf-asset-action', onClick: chooseImportFiles }, icon('upload'), '导入音频')),
            assets.length ? e('ul', { className: 'bf-local-audio-list' }, ...assets.map(path => e('li', { key: path },
              icon('wave'), e('span', { className: 'bf-media-name', title: assetName(path) }, assetName(path)),
              audioPreviewButton(path, mediaURL(path), assetName(path)),
              e('button', { type: 'button', className: 'bf-asset-action', disabled: busy,
                'aria-label': `加入时间线 ${assetName(path)}`, onClick: safe(() => smartAddAsset(path)) }, '入轨'))))
              : e('p', { className: 'bf-bin-status' }, '尚未导入音频。')),
          audioSubTab === 'voice' && (builtInStatus() || renderStockCards((builtInItems || []).filter(item => bundledAudioURL(item)), '没有试音样本')),
          audioSubTab === 'bgm' && e(React.Fragment, null, renderLocalMusic(), renderPresetCards(bgmPresets, true)),
          audioSubTab === 'sfx' && e(React.Fragment, null, renderOfflineSounds(), !soundCategory && renderPresetCards(sfxPresets, true))),

        // ==================== TAB 4: 花字 (角标 | 片头卡 | 文字) ====================
        category === 'text' && e('div', { className: 'bf-clean-section' },
          e('div', { className: 'bf-sub-pills bf-cols-3' },
            ...[['sticker', '综艺角标'], ['plate', '片头字卡'], ['custom', '自定义字']].map(([k, label]) =>
              e('button', { key: k, type: 'button', 'aria-pressed': textSubTab === k, onClick: () => setTextSubTab(k) }, label))),
          textSubTab === 'sticker' && renderPresetCards(stickerPresets, false),
          textSubTab === 'plate' && renderPresetCards(platePresets, false),
          textSubTab === 'custom' && e('div', { className: 'bf-text-tools' },
            e('textarea', { value: text, onChange: event => setText(event.target.value), 'aria-label': '文字内容', maxLength: 4000 }),
            e('button', { className: 'bf-primary', disabled: busy || !text.trim(), onClick: () => addText(false) }, icon('plus'), busy ? '正在添加…' : '加入时间线'))),

        // ==================== TAB 5: 字幕 (AI识别 + SRT导入 + 动态模板) ====================
        category === 'captions' && e('div', { className: 'bf-text-tools' },
          e('div', { className: 'bf-caption-hero' },
            e('button', { className: 'bf-primary', onClick: () => post('assistant', '请识别当前工程的口播，生成带时间戳的中文字幕并加入字幕轨道。') }, icon('sparkles'), 'AI 识别字幕'),
            e('button', { disabled: busy, onClick: () => input.current?.click() }, icon('upload'), '导入 SRT')),
          e('input', { ref: input, type: 'file', accept: '.srt', hidden: true, onChange: async event => {
            const file = event.target.files?.[0]; event.target.value = '';
            if (!file) return;
            try {
              if (file.size > 1024 * 1024) throw new Error('字幕文件不能超过 1 MB');
              const source = (await file.text()).replace(/\r/g, '');
              const toTime = value => { const [h, m, s] = value.replace(',', '.').split(':').map(Number); return h * 3600 + m * 60 + s; };
              const cues = source.trim().split(/\n\s*\n/).map(block => {
                const lines = block.split('\n'); const timing = lines.findIndex(line => line.includes('-->'));
                if (timing < 0) throw new Error('无法识别 SRT 时间格式');
                const [start, end] = lines[timing].split('-->').map(value => toTime(value.trim()));
                return { start, duration: end - start, text: lines.slice(timing + 1).join('\n') };
              });
              await addText(true, cues);
            } catch (reason) { setError(reason.message); }
          } }),
          e('div', { className: 'bf-preset-section' },
            e('h4', null, '动态花字字幕模板'),
            renderPresetCards(captionTemplatePresets, false)),
          e('div', { className: 'bf-preset-section' },
            e('h4', null, '手动添加单条字幕'),
            e('textarea', { value: text, onChange: event => setText(event.target.value), 'aria-label': '手动字幕内容', maxLength: 4000 }),
            e('button', { disabled: busy || !text.trim(), onClick: () => addText(true) }, icon('plus'), '添加当前字幕'))),

        error && e('p', { role: 'alert', className: 'bf-inline-error' }, error)));
  }

  function ShotcraftInspector({ node, bridge }) {
    const { React } = bridge;
    const shell = bridge.shell();
    const initialPreset = node.getAttribute('data-mengyang-shotcraft-motion');
    const defaultDuration = Number(node.getAttribute('data-duration'));
    let initial = {};
    try { initial = JSON.parse(node.getAttribute('data-shotcraft-settings') || '{}'); } catch { /* Existing preset defaults are safe. */ }
    const [catalog, setCatalog] = React.useState([]);
    const [preset, setPreset] = React.useState(initialPreset);
    const [duration, setDuration] = React.useState(String(defaultDuration));
    const [anchorX, setAnchorX] = React.useState(String(Math.round((initial.anchorX ?? .5) * 100)));
    const [anchorY, setAnchorY] = React.useState(String(Math.round((initial.anchorY ?? .5) * 100)));
    const [text, setText] = React.useState(initial.text || '');
    const [accent, setAccent] = React.useState(initial.accent || '#f6d68a');
    const [saving, setSaving] = React.useState(false);
    const [status, setStatus] = React.useState('');
    const [error, setError] = React.useState('');
    const item = catalog.find(entry => entry.preset === preset);
    const start = Number(node.getAttribute('data-start'));
    React.useEffect(() => {
      let active = true;
      loadShotcraftCatalog().then(items => { if (active) setCatalog(items); })
        .catch(reason => { if (active) setError(reason.message); });
      return () => { active = false; };
    }, []);
    async function save(event) {
      event.preventDefault();
      if (!item || saving) return;
      setSaving(true); setError(''); setStatus('');
      try {
        const effect = bridge.player.getState().elements.find(clip => clip.id === node.id);
        if (effect) ensureEditable([effect]);
        await writeShotcraft(shell, {
          replacePresetClipId: node.id, preset, duration: Number(duration),
          ...(item.anchor ? { anchorX: Number(anchorX) / 100, anchorY: Number(anchorY) / 100 } : {}),
          ...(item.text ? { text } : {}),
          ...(item.accent ? { accent } : {}),
        });
        setStatus('转场已保存');
      } catch (reason) { setError(reason.message); }
      finally { setSaving(false); }
    }
    return e('form', { className: 'bf-inspector-form bf-shotcraft-form', onSubmit: save },
      e('strong', null, 'Shotcraft 转场'),
      e('label', null, '样式', e('select', { value: preset, disabled: saving || !catalog.length, onChange: event => {
        const next = catalog.find(entry => entry.preset === event.target.value);
        setPreset(next.preset); setDuration(String(next.duration)); setError(''); setStatus('');
      } }, ...catalog.map(entry => e('option', { key: entry.preset, value: entry.preset }, entry.label)))),
      e('label', null, '持续时长（秒）', e('input', { type: 'number', min: item?.minDuration ?? .2, max: item?.maxDuration ?? 4.5, step: .001,
        value: duration, required: true, disabled: saving, onChange: event => setDuration(event.target.value) })),
      item?.anchor && e('div', { className: 'bf-shotcraft-anchor' },
        e('label', null, '横向锚点 %', e('input', { type: 'number', min: 0, max: 100, value: anchorX, required: true, disabled: saving, onChange: event => setAnchorX(event.target.value) })),
        e('label', null, '纵向锚点 %', e('input', { type: 'number', min: 0, max: 100, value: anchorY, required: true, disabled: saving, onChange: event => setAnchorY(event.target.value) }))),
      item?.text && e('label', null, '转场文字', e('input', { maxLength: 40, value: text, disabled: saving, onChange: event => setText(event.target.value) })),
      item?.accent && e('label', null, '强调色', e('input', { type: 'color', value: accent, disabled: saving, onChange: event => setAccent(event.target.value) })),
      e('div', { className: 'bf-bin-actions' },
        e('button', { type: 'button', className: 'bf-asset-action', onClick: () => {
          bridge.player.getState().setCurrentTime?.(Math.max(0, start - .15));
        } }, '定位到切点'),
        e('button', { type: 'submit', className: 'bf-asset-action', disabled: !item || saving }, saving ? '保存中…' : '保存转场')),
      error && e('p', { role: 'alert', className: 'bf-inline-error' }, error),
      status && e('p', { role: 'status', className: 'bf-field-status' }, status));
  }

  function volumeCurve(node) {
    const raw = node?.getAttribute('data-automation');
    if (!raw) return null;
    const automation = JSON.parse(raw);
    const lane = automation?.lanes?.find(item => item.target === 'volume');
    if (!lane?.points?.length) return null;
    if (!lane.points.every(point => Number.isFinite(point.t) && Number.isFinite(point.v) && point.v >= 0)) {
      throw new Error('无法读取这段音频的音量关键帧');
    }
    return { automation, lane, peak: Math.max(...lane.points.map(point => point.v)) };
  }

  function volumeChanges(node, value) {
    const curve = volumeCurve(node);
    const attrs = { volume: String(value) };
    if (!curve) return attrs;
    const { automation, lane, peak } = curve;
    const restoreAttr = 'mengyang-volume-restore';
    const saved = node.getAttribute(`data-${restoreAttr}`);
    let reference = lane.points;
    if (value === 0 && peak > 0) {
      attrs[restoreAttr] = JSON.stringify(reference.map(({ t, v }) => ({ t, v })));
    } else if (value > 0 && saved) {
      const previous = JSON.parse(saved);
      if (peak === 0 && Array.isArray(previous) && previous.length === lane.points.length
        && previous.every((point, index) => point.t === lane.points[index].t && Number.isFinite(point.v) && point.v >= 0)) {
        reference = previous;
      }
      attrs[restoreAttr] = null;
    }
    const referencePeak = Math.max(...reference.map(point => point.v));
    // HyperFrames renders these keys as absolute gain. Keep their shape while
    // changing the peak, and preserve the shape across an explicit 0% mute.
    lane.points = lane.points.map((point, index) => ({ ...point,
      v: referencePeak > 0 ? Number((value * (reference[index].v / referencePeak)).toFixed(8)) : value }));
    attrs.automation = JSON.stringify(automation);
    return attrs;
  }

  function CompositionInspector({ bridge, clip }) {
    const { React } = bridge;
    const shell = bridge.shell();
    const [contents, setContents] = React.useState(null);
    const [groupId, setGroupId] = React.useState(null);
    const [editing, setEditing] = React.useState(null);
    const [saving, setSaving] = React.useState(false);
    const [feedback, setFeedback] = React.useState('');
    const [error, setError] = React.useState('');
    const [refresh, reload] = React.useReducer(value => value + 1, 0);
    const clipId = clip.id;
    const endpoint = '/api/beeftv/composition-contents';
    React.useEffect(() => {
      const controller = new AbortController();
      void fetch(`${endpoint}?clipId=${encodeURIComponent(clipId)}`, { signal: controller.signal }).then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.msg || data.error || '无法读取合成内容');
        if (!controller.signal.aborted) setContents(data);
      }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
      return () => controller.abort();
    }, [clipId, refresh]);
    const group = contents?.groups.find(item => item.id === groupId);
    const timelineTime = item => {
      if (!Number.isFinite(item.start)) return null;
      const time = item.start - contents.sourceIn;
      return time >= 0 && (contents.duration == null || time < contents.duration) ? contents.start + time : null;
    };
    const timeLabel = time => `${String(Math.floor(time / 60)).padStart(2, '0')}:${(time % 60).toFixed(2).padStart(5, '0')}`;
    function select(item) {
      setGroupId(item.id); setEditing(null); setError(''); setFeedback('');
      const time = timelineTime(item);
      if (time === null) return;
      const next = contents.groups.map(timelineTime).find(start => start !== null && start > time);
      const offset = Math.min(.5, (next == null ? .5 : (next - time) / 2));
      const player = bridge.player.getState();
      if (player.requestSeek) player.requestSeek(time + offset);
      else player.setCurrentTime?.(time + offset);
    }
    async function save(event) {
      event.preventDefault();
      if (!editing || saving || !editing.text.trim() || editing.text === editing.original) return;
      setSaving(true); setError(''); setFeedback('');
      try {
        ensureEditable([clip]);
        await shell.waitForPendingDomEditSaves();
        const response = await fetch(endpoint, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clipId, ...editing }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.msg || data.error || '未能保存文字');
        setEditing(null);
        reload();
        const sourceURL = `/api/projects/${encodeURIComponent(shell.projectId)}/files/${data.source.split('/').map(encodeURIComponent).join('/')}`;
        const refreshed = await fetch(sourceURL, { cache: 'no-store' }).catch(() => null);
        if (refreshed?.ok) {
          api.notifyFileChange?.({ projectId: shell.projectId, path: data.source, content: await refreshed.text(),
            version: refreshed.headers.get('etag'), affectsPreview: true });
        }
        setFeedback('文字已保存');
      } catch (reason) { setError(reason.message); }
      finally { setSaving(false); }
    }
    return e('section', { className: 'bf-inspector bf-composition-inspector', 'aria-label': '合成内容' },
      e('div', { className: 'bf-composition-heading' },
        e('strong', null, '合成内容'),
        contents && e('span', null, `${contents.groups.length} 段`)),
      e('div', { className: 'bf-inspector-body bf-composition-body' },
        !contents && !error && e('p', { role: 'status' }, '正在读取合成内容…'),
        error && e('p', { role: 'alert', className: 'bf-inline-error' }, error),
        feedback && e('p', { role: 'status', className: 'bf-field-status' }, feedback),
        group ? e(React.Fragment, null,
          e('button', { type: 'button', className: 'bf-asset-action', disabled: saving,
            onClick: () => { setGroupId(null); setEditing(null); setError(''); } }, '返回全部片段'),
          e('h4', null, group.label),
          group.media.length > 0 && e('ul', { className: 'bf-composition-media', 'aria-label': '片段素材' },
            ...group.media.map((item, index) => e('li', { key: index }, item.label))),
          group.fields.length === 0 && e('p', null, '这一段没有独立的文字字段。'),
          editing ? e('form', { className: 'bf-composition-edit', onSubmit: save },
            e('textarea', { value: editing.text, maxLength: 2000, rows: 4, autoFocus: true,
              'aria-label': '修改合成文字', disabled: saving, onChange: event => setEditing({ ...editing, text: event.target.value }) }),
            e('div', { className: 'bf-bin-actions' },
              e('button', { type: 'button', className: 'bf-asset-action', disabled: saving, onClick: () => setEditing(null) }, '取消'),
              e('button', { type: 'submit', className: 'bf-asset-action', disabled: saving || !editing.text.trim() || editing.text === editing.original }, saving ? '保存中…' : '保存文字')))
            : e('ul', { className: 'bf-composition-list', 'aria-label': '可编辑文字' }, ...group.fields.map(field => e('li', { key: `${field.id}:${field.slot}` },
              e('button', { type: 'button', className: 'bf-composition-entry', disabled: locked(clip), title: '点击修改文字',
                onClick: () => { setFeedback(''); setEditing({ id: field.id, slot: field.slot, original: field.text, text: field.text }); } },
              e('span', null, field.text), icon('pencil'))))))
          : contents && e('ul', { className: 'bf-composition-list', 'aria-label': '合成片段' }, ...contents.groups.map(item => {
            const time = timelineTime(item);
            return e('li', { key: item.id },
              e('button', { type: 'button', className: 'bf-composition-entry', onClick: () => select(item) },
                time !== null && e('time', null, timeLabel(time)),
                e('span', null, item.label), icon('right')));
          }))));
  }

  function Inspector(props) {
    runtime = props.bridge;
    const { React } = runtime;
    const [tab, setTab] = React.useState('basic');
    const [error, setError] = React.useState('');
    const [saving, setSaving] = React.useState(false);
    const [saved, setSaved] = React.useState(false);
    const source = props.element.element;
    const selectedClip = props.bridge.player.getState().elements.find(item => (item.key || item.id) === props.selectedElementId);
    if (selectedClip?.compositionSrc) {
      return e(CompositionInspector, { key: selectedClip.key || selectedClip.id, bridge: props.bridge, clip: selectedClip });
    }
    if (source?.hasAttribute('data-mengyang-shotcraft-motion')) {
      return e(ShotcraftInspector, { key: `${source.id}:${source.getAttribute('data-mengyang-shotcraft-motion')}:${source.getAttribute('data-duration')}:${source.getAttribute('data-shotcraft-settings')}`, node: source, bridge: props.bridge });
    }
    const media = ['audio', 'video'].includes(props.element.tagName);
    const visual = ['video', 'img', 'div'].includes(props.element.tagName);
    const isTextGraphic = props.element.tagName === 'div' && Boolean(source?.id) && Boolean(source?.textContent?.trim());
    const initialText = isTextGraphic ? source.textContent : '';
    const initialDuration = Number(source?.getAttribute('data-duration') ?? selectedClip?.duration ?? 0);
    const [textDraft, setTextDraft] = React.useState(initialText);
    const [durationDraft, setDurationDraft] = React.useState(initialDuration ? String(Number(initialDuration.toFixed(2))) : '');
    const baseVolume = Number(source?.getAttribute('data-volume') ?? 1);
    let volume = baseVolume;
    try { volume = volumeCurve(source)?.peak ?? baseVolume; } catch { /* Surface malformed automation if edited. */ }
    const rate = Number(props.element.element?.getAttribute('data-playback-rate') ?? 1);
    const currentMotion = source?.getAttribute('data-mengyang-clip-motion') || 'none';
    const currentFadeIn = Number(source?.getAttribute('data-mengyang-visual-fade-in') || 0);
    const currentFadeOut = Number(source?.getAttribute('data-mengyang-visual-fade-out') || 0);
    const currentStyle = source?.getAttribute('style') || '';
    const scaleMatch = /scale\(\s*([0-9.]+)\s*\)/i.exec(currentStyle);
    const initialScale = scaleMatch ? Math.round(Number(scaleMatch[1]) * 100) : 100;
    const [scaleDraft, setScaleDraft] = React.useState(initialScale);
    const [brightDraft, setBrightDraft] = React.useState(100);
    const [contrastDraft, setContrastDraft] = React.useState(100);
    const [satDraft, setSatDraft] = React.useState(100);
    React.useEffect?.(() => {
      setTextDraft(initialText);
      setDurationDraft(initialDuration ? String(Number(initialDuration.toFixed(2))) : '');
      setScaleDraft(initialScale);
      const b = /brightness\(\s*([0-9.]+)\s*\)/i.exec(currentStyle);
      const c = /contrast\(\s*([0-9.]+)\s*\)/i.exec(currentStyle);
      const s = /saturate\(\s*([0-9.]+)\s*\)/i.exec(currentStyle);
      setBrightDraft(b ? Math.round(Number(b[1]) * 100) : 100);
      setContrastDraft(c ? Math.round(Number(c[1]) * 100) : 100);
      setSatDraft(s ? Math.round(Number(s[1]) * 100) : 100);
    }, [props.selectedElementId, currentStyle, initialScale, initialText, initialDuration]);
    async function saveInlineTextGraphic(event) {
      event.preventDefault();
      if (!selectedClip?.id) return;
      const operations = [];
      if (textDraft.trim() && textDraft !== initialText) {
        operations.push({ type: 'text-content', property: 'textContent', value: textDraft });
        operations.push({ type: 'attribute', property: 'data-label', value: textDraft.trim().slice(0, 80) });
      }
      const nextDuration = Number(durationDraft);
      if (Number.isFinite(nextDuration) && nextDuration >= 0.2 && nextDuration <= 300 && Math.abs(nextDuration - initialDuration) > 0.005) {
        operations.push({ type: 'attribute', property: 'data-duration', value: String(nextDuration) });
      }
      if (!operations.length) return;
      setError(''); setSaving(true); setSaved(false);
      try {
        ensureEditable([selectedClip]);
        await props.bridge.shell().waitForPendingDomEditSaves?.();
        const res = await window.fetch(`/api/projects/${encodeURIComponent(props.bridge.shell().projectId)}/file-mutations/patch-element/index.html`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ target: { id: selectedClip.id }, operations }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || data.msg || '字幕/花字修改保存失败');
        await window.__BeeftvSyncFromDisk?.();
        setSaved(true);
      } catch (reason) { setError(reason.message || '字幕/花字修改保存失败'); }
      finally { setSaving(false); }
    }
    async function saveClipStyle(patch) {
      if (!selectedClip?.id) return;
      setError(''); setSaving(true); setSaved(false);
      try {
        ensureEditable([selectedClip]);
        await props.bridge.shell().waitForPendingDomEditSaves?.();
        const res = await window.fetch('/api/beeftv/clip-style', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clipId: selectedClip.id, ...patch }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.msg || data.error || '片段样式保存失败');
        await window.__BeeftvSyncFromDisk?.();
        setSaved(true);
      } catch (reason) { setError(reason.message || '片段样式保存失败'); }
      finally { setSaving(false); }
    }
    const commit = (attr, value) => safe(async () => {
      setError('');
      setSaving(true); setSaved(false);
      try {
        const clip = runtime.player.getState().elements.find(item => (item.key || item.id) === props.selectedElementId);
        if (clip) ensureEditable([clip]);
        if (attr === 'volume') {
          const ops = Object.entries(volumeChanges(source, value)).map(([property, next]) => ({ type: 'attribute', property, value: next }));
          if (!await props.onSetAttributeBatch(props.element, ops, { label: '修改片段音量' })) throw new Error('片段音量未保存');
        } else {
          await props.onSetAttribute(attr, String(value));
        }
        setSaved(true);
      } catch (reason) { setError(reason.message); }
      finally { setSaving(false); }
    })();
    function commitNumber(input, attribute, minimum, maximum, scale, current) {
      const value = Number(input.value);
      if (!input.value.trim() || !Number.isFinite(value) || value < minimum || value > maximum) { setError(`请输入 ${minimum} 至 ${maximum} 之间的数值`); setSaved(false); return; }
      if (value / scale !== current) commit(attribute, value / scale);
    }
    function numberKeys(event, current) {
      event.stopPropagation();
      if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
      if (event.key === 'Escape') { event.preventDefault(); event.currentTarget.value = String(current); setError(''); event.currentTarget.blur(); }
    }
    const motionChoices = [
      ['none', '无动画'], ['zoom-in', '缓慢推进'], ['zoom-out', '缓慢拉远'], ['punch-in', '节奏急推'],
      ['pop-in', '弹跳入场'], ['pan-left', '向左平摇'], ['pan-right', '向右平摇'], ['handheld', '呼吸手持'],
    ];
    const colorLooks = [
      ['原画复位', ''],
      ['清透人像', 'brightness(1.06) contrast(1.05) saturate(1.08)'],
      ['暖调胶片', 'sepia(0.18) contrast(1.08) saturate(1.16) brightness(1.02)'],
      ['青橙电影', 'contrast(1.15) saturate(1.14) hue-rotate(-8deg)'],
      ['高反差黑白', 'grayscale(1) contrast(1.28) brightness(1.03)'],
      ['森系清新', 'contrast(1.06) saturate(1.14) hue-rotate(8deg) brightness(1.03)'],
    ];
    return e('div', { className: 'bf-inspector', 'data-inline-text-edit': isTextGraphic ? 'true' : undefined },
      e('nav', { className: 'bf-inspector-tabs', 'aria-label': '片段属性' }, ...[['basic', '基础'], ['motion', '动效'], ['color', '调色'], ['sound', '音频'], ['speed', '变速']].map(([key, label]) => e('button', { key, type: 'button', 'aria-pressed': tab === key, onClick: () => { setError(''); setSaved(false); setTab(key); } }, label))),
      e('div', { className: 'bf-inspector-body' },
        tab === 'motion' ? e('div', { className: 'bf-inspector-form' },
          e('strong', null, props.element.label || '选中片段'),
          visual ? e(React.Fragment, null,
            e('span', { className: 'bf-inspector-section-label' }, '一键运镜 / 缩放动画（离线导出同步生效）'),
            e('div', { className: 'bf-inspector-preset-grid' }, ...motionChoices.map(([key, label]) =>
              e('button', { key, type: 'button', className: 'bf-asset-action', disabled: saving, 'aria-pressed': currentMotion === key,
                onClick: () => void saveClipStyle({ motion: key }) }, label))),
            e('label', null,
              e('div', { className: 'bf-slider-row' }, e('span', null, `画面静态缩放 · ${scaleDraft}%`),
                e('button', { type: 'button', className: 'bf-asset-action', disabled: saving, onClick: () => { setScaleDraft(100); void saveClipStyle({ scalePercent: 100 }); } }, '复位')),
              e('input', { type: 'range', min: 50, max: 200, step: 2, value: scaleDraft, disabled: saving, 'aria-label': '画面缩放比例',
                onChange: event => setScaleDraft(Number(event.target.value)),
                onMouseUp: event => void saveClipStyle({ scalePercent: Number(event.currentTarget.value) }),
                onKeyUp: event => void saveClipStyle({ scalePercent: Number(event.currentTarget.value) }) })),
            e('div', { className: 'bf-inspector-pills' },
              e('button', { type: 'button', className: 'bf-asset-action', disabled: saving, 'aria-pressed': currentFadeIn > 0,
                onClick: () => void saveClipStyle({ fadeIn: currentFadeIn > 0 ? 0 : 0.4 }) }, currentFadeIn > 0 ? `已开淡入 ${currentFadeIn}s` : '开启淡入 0.4s'),
              e('button', { type: 'button', className: 'bf-asset-action', disabled: saving, 'aria-pressed': currentFadeOut > 0,
                onClick: () => void saveClipStyle({ fadeOut: currentFadeOut > 0 ? 0 : 0.4 }) }, currentFadeOut > 0 ? `已开淡出 ${currentFadeOut}s` : '开启淡出 0.4s')))
            : e('p', null, '请选择视频、图片或花字片段以设置缩放与动画'),
          error && e('p', { role: 'alert', className: 'bf-inline-error' }, error),
          (saving || saved) && e('p', { role: 'status', className: 'bf-field-status' }, icon(saving ? 'spinner' : 'check'), saving ? '正在保存…' : '已保存'))
        : tab === 'color' ? e('div', { className: 'bf-inspector-form' },
          e('strong', null, props.element.label || '选中片段'),
          visual ? e(React.Fragment, null,
            e('span', { className: 'bf-inspector-section-label' }, '一键离线调色预设'),
            e('div', { className: 'bf-inspector-preset-grid' }, ...colorLooks.map(([label, filter]) =>
              e('button', { key: label, type: 'button', className: 'bf-asset-action', disabled: saving,
                onClick: () => void saveClipStyle({ filter }) }, label))),
            e('label', null, `亮度 · ${brightDraft}%`,
              e('input', { type: 'range', min: 60, max: 140, step: 2, value: brightDraft, disabled: saving, 'aria-label': '亮度',
                onChange: event => setBrightDraft(Number(event.target.value)) })),
            e('label', null, `对比度 · ${contrastDraft}%`,
              e('input', { type: 'range', min: 60, max: 150, step: 2, value: contrastDraft, disabled: saving, 'aria-label': '对比度',
                onChange: event => setContrastDraft(Number(event.target.value)) })),
            e('label', null, `饱和度 · ${satDraft}%`,
              e('input', { type: 'range', min: 0, max: 160, step: 2, value: satDraft, disabled: saving, 'aria-label': '饱和度',
                onChange: event => setSatDraft(Number(event.target.value)) })),
            e('div', { className: 'bf-bin-actions' },
              e('button', { type: 'button', className: 'bf-asset-action bf-transcript-primary', disabled: saving,
                onClick: () => void saveClipStyle({ filter: `brightness(${(brightDraft / 100).toFixed(2)}) contrast(${(contrastDraft / 100).toFixed(2)}) saturate(${(satDraft / 100).toFixed(2)})` }) }, '应用参数'),
              e('button', { type: 'button', className: 'bf-asset-action', disabled: saving,
                onClick: () => { setBrightDraft(100); setContrastDraft(100); setSatDraft(100); void saveClipStyle({ filter: '' }); } }, '恢复原画')))
            : e('p', null, '请选择视频或图片片段进行调色'),
          error && e('p', { role: 'alert', className: 'bf-inline-error' }, error),
          (saving || saved) && e('p', { role: 'status', className: 'bf-field-status' }, icon(saving ? 'spinner' : 'check'), saving ? '正在保存…' : '已保存'))
        : tab === 'sound' || tab === 'speed' ? e('div', { className: 'bf-inspector-form' },
          e('strong', null, props.element.label || '选中片段'),
          media ? tab === 'sound' ? e(React.Fragment, null,
            e('div', { className: 'bf-inspector-pills' }, ...[[0, '静音'], [0.5, '50%'], [1, '100%'], [1.5, '150%'], [2, '200%']].map(([v, label]) =>
              e('button', { key: label, type: 'button', className: 'bf-asset-action', disabled: saving, 'aria-pressed': Math.abs(volume - v) < 0.02,
                onClick: () => commit('volume', v) }, label))),
            e('label', null, `音量 · ${Math.round(volume * 100)}%`, e('input', { type: 'number', min: 0, max: 400, step: 5, disabled: saving, defaultValue: Math.round(volume * 100), key: volume,
              'aria-label': '片段音量（百分比）', 'aria-invalid': Boolean(error), onKeyDown: event => numberKeys(event, Math.round(volume * 100)), onBlur: event => commitNumber(event.currentTarget, 'volume', 0, 400, 100, volume) })))
            : e(React.Fragment, null,
              e('div', { className: 'bf-inspector-pills' }, ...[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map(v =>
                e('button', { key: v, type: 'button', className: 'bf-asset-action', disabled: saving, 'aria-pressed': Math.abs(rate - v) < 0.02,
                  onClick: () => commit('playback-rate', v) }, `${v}×`))),
              e('label', null, '自定义倍率', e('input', { type: 'number', min: .1, max: 8, step: .1, disabled: saving, defaultValue: rate, key: rate,
                'aria-label': '片段播放速度', 'aria-invalid': Boolean(error), onKeyDown: event => numberKeys(event, rate), onBlur: event => commitNumber(event.currentTarget, 'playback-rate', .1, 8, 1, rate) }),
                e('span', { className: 'bf-inline' }, '按 Enter 保存，Esc 取消')))
            : e('p', null, '请选择视频或音频片段'),
          error && e('p', { role: 'alert', className: 'bf-inline-error' }, error),
          (saving || saved) && e('p', { role: 'status', className: 'bf-field-status' }, icon(saving ? 'spinner' : 'check'), saving ? '正在保存…' : '已保存'))
          : e(React.Fragment, null,
            isTextGraphic && e('form', { className: 'bf-inspector-form bf-inline-text-edit', onSubmit: saveInlineTextGraphic },
              e('span', { className: 'bf-inspector-section-label' }, '字幕 / 花字内容（直接修改并实时生效）'),
              e('textarea', {
                rows: 3, maxLength: 500, value: textDraft, disabled: saving, 'aria-label': '字幕或花字文字内容',
                onKeyDown: event => event.stopPropagation(),
                onChange: event => { setTextDraft(event.target.value); setSaved(false); },
              }),
              e('div', { className: 'bf-slider-row' },
                e('label', { style: { flex: 1 } }, '持续时长（秒）',
                  e('input', {
                    type: 'number', min: 0.2, max: 300, step: 0.1, value: durationDraft, disabled: saving, 'aria-label': '字幕或动效时长',
                    onKeyDown: event => event.stopPropagation(),
                    onChange: event => { setDurationDraft(event.target.value); setSaved(false); },
                  })),
                e('button', { type: 'submit', className: 'bf-asset-action bf-transcript-primary', disabled: saving }, saving ? '保存中…' : '保存修改')),
              error && e('p', { role: 'alert', className: 'bf-inline-error' }, error),
              (saving || saved) && e('p', { role: 'status', className: 'bf-field-status' }, icon(saving ? 'spinner' : 'check'), saving ? '正在保存…' : '已保存')),
            e(props.native, { ...props, showEditableSections: true }))),
    );
  }
  function SelectionHeader(props) {
    runtime = props.bridge;
    const clip = runtime.player.getState().elements.find(clip => (clip.key || clip.id) === runtime.player.getState().selectedElementId);
    return e(props.native, { ...props, name: clip?.label || '选中元素', meta: '' });
  }
  function InspectorFooter(props) {
    runtime = props.bridge;
    const state = runtime.player.getState();
    const clip = (state.elements || []).find(item => (item.key || item.id) === state.selectedElementId);
    const label = clip?.label || clip?.id || '当前选中片段';
    const timeText = clip && Number.isFinite(clip.start) ? `${String(Math.floor(clip.start / 60)).padStart(2, '0')}:${(clip.start % 60).toFixed(1).padStart(4, '0')}` : '';
    return e('div', { className: 'bf-inspector-form bf-inspector-footer-actions' },
      e('button', { type: 'button', className: 'bf-header-button', onClick: () => post('assistant',
        timeText ? `请帮我修改时间线 ${timeText} 处的「${label}」（调整样式、文字、位置或时长）：` : `请帮我修改当前选中的「${label}」。`) }, icon('sparkles'), '让 AI 改这一项'),
      clip && e('button', { type: 'button', className: 'bf-header-button bf-inspector-delete-btn', onClick: safe(async () => {
        ensureEditable([clip]);
        if (typeof api.actions?.handleTimelineElementDelete === 'function') {
          await api.actions.handleTimelineElementDelete(clip);
        }
      }) }, icon('trash'), '删除'));
  }
  function EmptySelection(props) {
    runtime = props.bridge;
    return e('div', { className: 'bf-inspector-empty' }, icon('pointer'),
      e('p', null, '选中时间线片段查看属性'));
  }
  const api = window.__BeeftvEditor = { Toolbar, TrackHeader, Header, Library, Inspector, SelectionHeader, InspectorFooter, EmptySelection, actions: {}, isLocked: locked, normalizeMediaSource, serverVideoPreview, nativeVideoPreview, emptyTrackNumbers, revealEmptyTrackRows, labelTimelineAudio,
    connect(bridge, setHeight) {
      runtime = bridge; api.player = bridge.player; heightSetter = setHeight; updateHeight(preferences.height || 72);
      postParent({ type: 'beeftv:library-ready', editId: config.editId, ready: true });
    },
  };
})();
