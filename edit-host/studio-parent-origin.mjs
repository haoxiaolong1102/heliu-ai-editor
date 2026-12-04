import { failure } from './project-store.mjs';

// WebKit's native Wails origin is not an HTTP origin. Node serializes this
// otherwise valid custom-scheme origin to "null", which breaks the one-use
// ticket, the Origin check and the editor's postMessage destination.
export function studioParentOrigin(value) {
  if (value === 'wails://wails' || value === 'wails://' || value === 'wails://wails/'
    || value === 'wails:' || value === 'wails://wails.localhost' || value === 'wails://wails.localhost/'
    || value === 'null') return 'wails://wails';
  let parsed;
  try { parsed = new URL(value); } catch { /* Fail through the same boundary. */ }
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol)
    || !['127.0.0.1', 'localhost', '[::1]', 'wails.localhost'].includes(parsed.hostname)
    || parsed.username || parsed.password || parsed.search || parsed.hash
    || (parsed.pathname !== '' && parsed.pathname !== '/')) {
    throw failure('origin_rejected', 'Only the local product can open Studio', 403);
  }
  return parsed.origin;
}
