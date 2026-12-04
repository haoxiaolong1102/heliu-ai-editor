// WebKit blocks third-party cookies in the Wails custom-scheme iframe. Keep
// the original session boundary, using an opaque, per-launch capability path
// for that exact native parent. Never put account or desktop credentials here.
export const nativeSessionPrefix = token => `/__native/${token}`;

export function readNativeSessionPath(pathname) {
  const match = /^\/__native\/([a-f0-9]{64})(\/.*)$/.exec(pathname);
  return match ? { token: match[1], pathname: match[2], prefix: nativeSessionPrefix(match[1]) } : null;
}

export function nativeHTMLResources(html, prefix) {
  // Only URL-bearing HTML attributes, not arbitrary JS string fragments such
  // as a '/preview' suffix which the editor joins to a project API path.
  return html.replace(/(\b(?:src|href|poster|action)\s*=\s*["'])\/(?!\/|__native\/)/gi, `$1${prefix}/`)
    .replace(/url\(\s*(["']?)\/(?!\/|__native\/)/gi, `url($1${prefix}/`);
}

export function nativeCSSResources(css, prefix) {
  return css.replace(/url\(\s*(["']?)\/(?!\/|__native\/)/gi, `url($1${prefix}/`)
    .replace(/(@import\s+["'])\/(?!\/|__native\/)/gi, `$1${prefix}/`);
}

export function nativeSessionBootstrap(prefix, origin) {
  // Function source is serialized to keep syntax and quoting testable. The
  // capability remains bound to the editor's loopback origin and is never
  // attached to external URLs, telemetry, or a different origin.
  return `(${installNativeSession.toString()})(${JSON.stringify(prefix)},${JSON.stringify(origin)});`;
}

function installNativeSession(prefix, origin) {
  if (window.__sealNativeTransport) return;
  Object.defineProperty(window, '__sealNativeTransport', { value: true });
  const route = value => {
    if (typeof value !== 'string' && !(value instanceof URL)) return value;
    const text = String(value);
    if (!text || text.startsWith('#') || /^(?:data:|blob:|javascript:|mailto:)/i.test(text)) return value;
    let url;
    try { url = new URL(text, document.baseURI); } catch { return value; }
    if (url.origin !== origin || url.pathname === prefix || url.pathname.startsWith(`${prefix}/`)) return value;
    url.pathname = prefix + url.pathname;
    return url.href;
  };
  const htmlURLs = value => typeof value === 'string' ? value.replace(/(\b(?:src|href|poster|action)\s*=\s*["'])\/(?!\/|__native\/)/gi, `$1${prefix}/`) : value;
  const cssURLs = value => typeof value === 'string' ? value.replace(/url\(\s*(["']?)\/(?!\/|__native\/)/gi, `url($1${prefix}/`) : value;
  const actualFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    if (input instanceof Request) {
      const changed = route(input.url);
      return actualFetch(changed === input.url ? input : new Request(changed, input), init);
    }
    return actualFetch(route(input), init);
  };
  const xhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url, ...args) { return xhrOpen.call(this, method, route(url), ...args); };
  for (const name of ['EventSource', 'Worker', 'SharedWorker']) {
    const Original = window[name];
    if (!Original) continue;
    window[name] = new Proxy(Original, { construct(Target, args, NewTarget) {
      return Reflect.construct(Target, [route(args[0]), ...args.slice(1)], NewTarget);
    } });
  }
  const setAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function(name, value) {
    const lower = String(name).toLowerCase();
    return setAttribute.call(this, name, ['src', 'href', 'poster', 'action'].includes(lower) ? route(value)
      : lower === 'style' ? cssURLs(value) : value);
  };
  for (const [name, props] of [
    ['HTMLImageElement', ['src']], ['HTMLMediaElement', ['src', 'poster']],
    ['HTMLVideoElement', ['poster']], ['HTMLSourceElement', ['src']],
    ['HTMLScriptElement', ['src']], ['HTMLLinkElement', ['href']],
    ['HTMLIFrameElement', ['src']], ['HTMLAnchorElement', ['href']],
    ['HTMLFormElement', ['action']],
  ]) {
    const prototype = window[name]?.prototype;
    if (!prototype) continue;
    for (const prop of props) {
      const descriptor = Object.getOwnPropertyDescriptor(prototype, prop);
      if (!descriptor?.set || !descriptor.configurable) continue;
      Object.defineProperty(prototype, prop, { ...descriptor, set(value) { descriptor.set.call(this, route(value)); } });
    }
  }
  const innerHTML = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
  if (innerHTML?.set && innerHTML.configurable) Object.defineProperty(Element.prototype, 'innerHTML', {
    ...innerHTML, set(value) { innerHTML.set.call(this, htmlURLs(value)); },
  });
  const insertHTML = Element.prototype.insertAdjacentHTML;
  Element.prototype.insertAdjacentHTML = function(position, html) { return insertHTML.call(this, position, htmlURLs(html)); };
  const setProperty = CSSStyleDeclaration.prototype.setProperty;
  CSSStyleDeclaration.prototype.setProperty = function(name, value, priority) { return setProperty.call(this, name, cssURLs(value), priority); };
}
