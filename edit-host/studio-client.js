(() => {
  const config = window.__BEEFTV_EDIT__;
  try { localStorage.setItem('hyperframes-studio:telemetryDisabled', '1'); } catch { /* Optional telemetry opt-out. */ }
  function postParent(payload) {
    if (!parent || parent === window) return;
    const target = config.parentOrigin === 'wails://wails' && window.location ? '*' : config.parentOrigin;
    try { parent.postMessage(payload, target); }
    catch { if (target !== '*' && config.parentOrigin === 'wails://wails') try { parent.postMessage(payload, '*'); } catch { /* Ignore closed parent frame. */ } }
  }
  document.documentElement.lang = 'zh-CN';
  let savedTheme = null;
  try { savedTheme = localStorage.getItem('beeftv-studio-theme'); } catch { /* ignore */ }
  let productTheme = (savedTheme === 'light' || savedTheme === 'dark') ? savedTheme : (config.theme === 'light' ? 'light' : 'dark');
  let parentTheme = null;
  const THEME_PRESET_PALETTES = {
    dark: {
      background: '#1b1b1e',
      surface: '#222226',
      raised: '#303036',
      foreground: '#eae9ee',
      muted: '#a8a7b2',
      border: '#34343a',
      accent: '#c7b8ef',
      onAccent: '#241d32',
    },
    light: {
      background: '#eeedf1',
      surface: '#FFFFFF',
      raised: '#e7e3ed',
      foreground: '#292631',
      muted: '#5f5a6a',
      border: '#d6d2dc',
      accent: '#624995',
      onAccent: '#FFFFFF',
    },
  };
  const themeColors = { ...THEME_PRESET_PALETTES[productTheme] };
  const themeVariables = {
    background: ['--color-bg-0', '--color-bg-1', '--panel-shell-bg', '--panel-strip-bg', '--timeline-shell-bg', '--timeline-gutter-bg'],
    surface: ['--color-bg-2', '--color-surface', '--color-input', '--color-container', '--panel-card-bg', '--timeline-row-bg'],
    raised: ['--color-surface-alt', '--color-raised', '--color-hover', '--panel-tab-bg-hover'],
    foreground: ['--color-text-0', '--color-text-1', '--color-text-body', '--timeline-text-primary'],
    muted: ['--color-text-2', '--color-text-3', '--color-text-4', '--color-text-5', '--color-text-muted', '--timeline-text-secondary', '--timeline-tick-text'],
    border: ['--color-border', '--color-border-strong', '--color-border-input', '--color-hairline', '--panel-card-border', '--timeline-shell-border', '--timeline-row-border', '--timeline-ruler-border', '--timeline-gutter-border'],
    accent: ['--color-accent', '--color-accent-hover', '--color-playhead', '--timeline-accent', '--color-ring'],
    onAccent: ['--color-on-accent', '--color-accent-ink'],
  };
  function applyProductTheme() {
    const root = document.documentElement;
    if (productTheme === 'light') { if (root.dataset.theme !== 'paper') root.dataset.theme = 'paper'; }
    else if (root.hasAttribute('data-theme')) root.removeAttribute('data-theme');
    root.dataset.bfTheme = productTheme;
    root.style.setProperty('color-scheme', productTheme, 'important');
    for (const [name, value] of Object.entries(themeColors)) for (const variable of themeVariables[name]) {
      if (root.style.getPropertyValue(variable) !== value) root.style.setProperty(variable, value, 'important');
    }
  }
  function useProductTheme(theme) {
    productTheme = theme === 'light' ? 'light' : 'dark';
    Object.assign(themeColors, THEME_PRESET_PALETTES[productTheme]);
    applyProductTheme();
    window.dispatchEvent(new CustomEvent('beeftv:theme-changed', { detail: productTheme }));
  }
  window.__BeeftvGetTheme = () => productTheme;
  window.__BeeftvSetTheme = nextTheme => {
    useProductTheme(nextTheme);
    try { localStorage.setItem('beeftv-studio-theme', productTheme); } catch { /* ignore */ }
    postParent({ type: 'beeftv:theme-switched', editId: config.editId, theme: productTheme });
    return productTheme;
  };
  applyProductTheme();
  new MutationObserver(applyProductTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    // The product navigation owns the theme switch for the entire workspace.
    style.textContent = 'button[aria-label^="Switch to "][aria-label$=" theme"]{display:none}';
    document.head.append(style);
    postParent({ type: 'beeftv:edit-theme-ready', editId: config.editId });
    announceRevision();
  });
  function responseRevision(response) {
    const header = response.headers.get('X-Beeftv-Edit-Revision');
    const value = header === null ? NaN : Number(header);
    return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  }
  let compositionRead;
  let notifiedRevision = -1;
  function syncComposition(minimumRevision = revision) {
    if (compositionRead?.minimumRevision >= minimumRevision) return compositionRead.promise;
    const operation = { minimumRevision };
    operation.promise = (async () => {
      const response = await window.fetch(`/api/projects/${encodeURIComponent(config.editId)}/files/index.html`);
      if (!response.ok) return;
      const payload = await response.json();
      const source = payload.content;
      const snapshotRevision = responseRevision(response);
      if (typeof source !== 'string' || snapshotRevision === undefined || snapshotRevision < Math.max(minimumRevision, notifiedRevision, revision)) return;
      const editor = window.__BeeftvEditor;
      if (editor?.notifyFileChange && snapshotRevision > notifiedRevision) {
        editor.notifyFileChange({ projectId: config.editId, path: 'index.html',
          version: payload.version ?? response.headers.get('etag'), content: source, affectsPreview: true });
        notifiedRevision = snapshotRevision;
      }
      return { source, revision: snapshotRevision };
    })().catch(() => undefined).finally(() => {
      if (compositionRead === operation) compositionRead = undefined;
    });
    compositionRead = operation;
    return operation.promise;
  }
  window.__BeeftvSyncFromDisk = () => syncComposition();
  const originalFetch = window.fetch.bind(window);
  const originalAnchorClick = HTMLAnchorElement.prototype.click;
  const renderDownloadPrefix = `/api/projects/${encodeURIComponent(config.editId)}/renders/file/`;
  async function downloadRender(url, filename) {
    const response = await originalFetch(url, { credentials: 'same-origin' });
    if (!response.ok) {
      let message = '视频下载失败，请重新打开剪辑工程后重试';
      try { const error = await response.json(); message = error.msg || error.error || message; } catch { /* Keep the download error readable for non-JSON responses. */ }
      throw new Error(message);
    }
    const objectUrl = URL.createObjectURL(await response.blob());
    try {
      const link = document.createElement('a');
      link.href = objectUrl; link.download = filename;
      document.body.append(link);
      try { originalAnchorClick.call(link); } finally { link.remove(); }
    } finally { window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000); }
  }
  // Native Studio creates a detached download link. Browser downloads lose the
  // iframe's partitioned cookie; fetch inside this frame retains that session.
  HTMLAnchorElement.prototype.click = function () {
    const url = new URL(this.href, location.href);
    if (this.hasAttribute('download') && url.origin === location.origin && url.pathname.startsWith(renderDownloadPrefix)) {
      void downloadRender(url.href, this.download).catch(error => {
        postParent({ type: 'beeftv:export-download-error', editId: config.editId,
          error: error instanceof Error ? error.message : '视频下载失败，请重试' });
      });
      return;
    }
    return originalAnchorClick.call(this);
  };
  let revision = config.revision;
  let announcedRevision;
  let pending = Promise.resolve();
  let writeError = '';
  let refreshedRevision = config.revision;
  let activeRefreshRevision;
  function announceRevision() {
    if (Number.isSafeInteger(revision) && revision !== announcedRevision) {
      announcedRevision = revision;
      window.dispatchEvent?.(new Event('beeftv:project-revision'));
      postParent({ type: 'beeftv:edit-state', editId: config.editId, revision });
    }
  }
  async function refreshImportedTimeline(minimumRevision) {
    if (minimumRevision <= Math.max(refreshedRevision, activeRefreshRevision ?? -1)) return;
    activeRefreshRevision = minimumRevision;
    try {
      await pending;
      if (activeRefreshRevision !== minimumRevision) return;
      const snapshot = await syncComposition(minimumRevision);
      if (!snapshot || activeRefreshRevision !== minimumRevision) return;
      const doc = new DOMParser().parseFromString(snapshot.source, 'text/html');
      const root = doc.querySelector('[data-composition-id="main"]') || doc.querySelector('[data-composition-id]');
      if (!root) return;
      const clips = [...root.children].filter(node => node.classList.contains('clip') && node.id);
      const expectedDuration = Number(root.getAttribute('data-duration'));
      const timelineMatches = () => {
        const player = window.__BeeftvEditor?.player?.getState();
        if (!player || !Array.isArray(player.elements)) return false;
        const current = new Map(player.elements.map(clip => [clip.id, clip]));
        return clips.every(node => {
          const clip = current.get(node.id);
          return clip && Math.abs(Number(clip.start) - Number(node.getAttribute('data-start') || 0)) < 0.05;
        }) && (!Number.isFinite(expectedDuration) || Math.abs(player.duration - expectedDuration) < 0.05);
      };
      // Native Studio can miss the first externally saved clip. Keep the
      // save-safe reload fallback only when hot refresh has not caught up.
      for (let tryCount = 0; tryCount < 10; tryCount++) {
        if (activeRefreshRevision !== minimumRevision) return;
        if (timelineMatches()) { refreshedRevision = snapshot.revision; return; }
        await new Promise(resolve => window.setTimeout(resolve, 120));
      }
      for (;;) { const current = pending; await current; if (pending === current) break; }
      if (activeRefreshRevision !== minimumRevision) return;
      if (timelineMatches()) refreshedRevision = snapshot.revision;
      else if (!writeError) location.reload();
    } finally {
      if (activeRefreshRevision === minimumRevision) activeRefreshRevision = undefined;
    }
  }
  window.fetch = (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url || input, location.href);
    const local = url.origin === location.origin;
    const method = (init.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const writing = local && url.pathname.startsWith('/api/') && method !== 'GET' && method !== 'HEAD'
      && url.pathname !== '/api/beeftv/media-pool-folders'
      && !url.pathname.endsWith('/selection') && !url.pathname.includes('/file-mutations/probe-elements/');
    const perform = async () => {
      const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
      if (writing) {
        headers.set('X-Beeftv-Edit-Revision', String(revision));
        headers.set('X-Beeftv-Operation', crypto.randomUUID());
      }
      const response = await originalFetch(input, { ...init, headers, ...(local ? { credentials: 'same-origin' } : {}) });
      if (writing) writeError = response.ok ? '' : '剪辑操作尚未成功保存，请处理错误后再更新';
      const next = local ? responseRevision(response) : undefined;
      if (next !== undefined && next > revision) {
        revision = next;
        announceRevision();
      }
      return response;
    };
    if (!writing) return perform();
    const result = pending.then(perform, perform);
    pending = result.then(() => undefined, () => { writeError = '剪辑保存请求失败，请重试保存后再更新'; });
    return result;
  };
  window.addEventListener('message', async event => {
    const allowedParentOrigin = event.origin === config.parentOrigin
      || (config.parentOrigin === 'wails://wails' && (!event.origin || event.origin === 'null' || event.origin === 'wails://' || event.origin === 'wails://wails' || event.origin === 'wails://wails.localhost'));
    if (!allowedParentOrigin || event.source !== parent) return;
    if (event.data?.type === 'beeftv:workspace-chrome' && event.data.editId === config.editId) {
      if (event.data.compact === true && parentTheme) useProductTheme(parentTheme);
      return;
    }
    if (event.data?.type === 'beeftv:visual-context' && event.data.editId === config.editId) {
      try {
        for (;;) { const current = pending; await current; if (current === pending) break; }
        if (writeError) throw new Error(writeError);
        const player = window.__BeeftvEditor?.player?.getState();
        if (!player) throw new Error('剪辑编辑器尚未就绪');
        const elements = Array.isArray(player.elements) ? player.elements : [];
        const clipIds = elements.filter(clip => clip?.id && (player.selectedElementIds?.has?.(clip.key || clip.id) || player.selectedElementId === (clip.key || clip.id))).map(clip => clip.id);
        postParent({ type: 'beeftv:visual-context-result', editId: config.editId, requestId: event.data.requestId,
          selection: { playheadTime: Number(player.currentTime) || 0, clipIds } });
      } catch (error) {
        postParent({ type: 'beeftv:visual-context-result', editId: config.editId, requestId: event.data.requestId, error: error.message });
      }
      return;
    }
    if (event.data?.type === 'beeftv:prepare-update' && event.data.editId === config.editId) {
      // Wait through the queue, including writes added while an earlier write finishes.
      for (;;) { const current = pending; await current; if (current === pending) break; }
      postParent({ type: 'beeftv:update-prepared', editId: config.editId,
        requestId: event.data.requestId, error: writeError });
      return;
    }
    if (event.data?.type === 'beeftv:edit-theme' && event.data.editId === config.editId) {
      parentTheme = event.data.theme === 'light' ? 'light' : 'dark';
      let userOverride = null;
      try { userOverride = localStorage.getItem('beeftv-studio-theme'); } catch { /* ignore */ }
      const compact = document.documentElement.hasAttribute('data-bf-compact-chrome');
      useProductTheme(!compact && (userOverride === 'light' || userOverride === 'dark') ? userOverride : parentTheme);
      return;
    }
    if (event.data?.type === 'beeftv:set-composition-size' && event.data.editId === config.editId
      && Number.isSafeInteger(event.data.width) && Number.isSafeInteger(event.data.height)) {
      try {
        const response = await window.fetch('/api/beeftv/composition-size', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ width: event.data.width, height: event.data.height }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || '画面比例保存失败');
        await syncComposition();
        postParent({ type: 'beeftv:composition-size-saved', editId: config.editId,
          requestId: event.data.requestId, width: result.width, height: result.height });
      } catch (error) {
        postParent({ type: 'beeftv:composition-size-error', editId: config.editId,
          requestId: event.data.requestId, error: error instanceof Error ? error.message : '画面比例保存失败' });
      }
      return;
    }
    if (event.data?.type !== 'beeftv:edit-context') return;
    if (event.data.editId === config.editId && Number.isSafeInteger(event.data.minimumRevision)) {
      await refreshImportedTimeline(event.data.minimumRevision);
      return;
    }
    await pending;
    await syncComposition();
    const response = await window.fetch(`/api/projects/${encodeURIComponent(config.editId)}/selection`);
    const selection = response.ok ? await response.json() : { selection: null };
    postParent({ type: 'beeftv:edit-context', editId: config.editId, revision, selection });
  });
})();
