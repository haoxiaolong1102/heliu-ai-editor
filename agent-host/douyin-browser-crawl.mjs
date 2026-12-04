import { constants } from 'node:fs';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const requireEditHost = createRequire(new URL('../edit-host/package.json', import.meta.url));
const douyinOrigin = 'https://www.douyin.com';
const chromeExecutable = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const workPath = /^\/video\/([0-9]{19})\/?$/;
const creatorPath = /^\/user\/[A-Za-z0-9_.-]{8,160}\/?$/;
const domAssets = ['douyin.com', 'douyinstatic.com', 'douyinpic.com', 'byteimg.com', 'bytescm.com',
  'bytedance.com', 'snssdk.com', 'pstatp.com', 'amemv.com', 'zjcdn.com', 'toutiao.com'];
const exactAssets = new Set(['lf3-short.ibytedapm.com', 'lf-security.bytegoofy.com', 'lf-static.applogcdn.com',
  'lf-c-flwb.bytetos.com', 'lf9-sec.bytetos.com', 'lf-rc1.yhgfb-cn-static.com', 'lf-ucenter-web.yhgfb-cn-static.com',
  'zz.bdstatic.com', 'privacy.zijieapi.com']);
const loadableTypes = new Set(['script', 'stylesheet', 'xhr', 'fetch']);
const maxWorks = 2;

function asSiteURL(raw) {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  try {
    const value = new URL(raw, douyinOrigin);
    return value.origin === douyinOrigin && !value.username && !value.password ? value : null;
  } catch {
    return null;
  }
}

export function normalizeDouyinWorkURL(raw) {
  const match = asSiteURL(raw)?.pathname.match(workPath);
  return match ? `${douyinOrigin}/video/${match[1]}` : null;
}

export function parseRenderedCount(raw) {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!/^(?:[0-9]+|[0-9]{1,3}(?:[,，][0-9]{3})+)$/.test(value)) return undefined;
  const count = Number(value.replace(/[,，]/g, ''));
  return Number.isSafeInteger(count) && count <= 1_000_000_000_000 ? count : undefined;
}

export function parseRenderedCountDisplay(raw) {
  const value = typeof raw === 'string' ? raw.trim() : '';
  return /^[0-9]{1,7}(?:\.[0-9]{1,2})?[万亿]\+?$/.test(value) ? value : undefined;
}

export function canLoadDouyinRequest({ url, method, resourceType, navigation, mainFrame }, destination) {
  if (method !== 'GET' && method !== 'HEAD') return false;
  let value;
  try { value = new URL(url); } catch { return false; }
  if (value.protocol !== 'https:' || value.port || value.username || value.password) return false;
  if (navigation) return mainFrame && value.href === destination;
  if (!loadableTypes.has(resourceType)) return false;
  return exactAssets.has(value.hostname) ||
    domAssets.some(domain => value.hostname === domain || value.hostname.endsWith(`.${domain}`));
}

function normalizeInput(query, urls, seeds) {
  const topic = typeof query === 'string' ? query.trim() : '';
  if ((query != null && typeof query !== 'string') || [...topic].length > 100 || /[\/\\?#\u0000-\u001f\u007f]/.test(topic)) {
    throw new Error('请输入简短的抖音调研主题。');
  }
  const links = values => {
    if (!Array.isArray(values) || values.length > 6) throw new Error('请传入同一平台的公开作品链接。');
    const normalized = values.map(value => typeof value === 'string' && value.startsWith('https://')
      ? normalizeDouyinWorkURL(value)
      : null);
    if (normalized.includes(null)) throw new Error('请使用抖音公开视频原链接。');
    return [...new Set(normalized)];
  };
  const works = links(urls);
  const [seed] = links(seeds);
  if (!topic && works.length === 0) throw new Error('请提供抖音调研主题或公开作品链接。');
  return { topic, works, seed };
}

function cleanText(value, limit = 180) {
  if (typeof value !== 'string') return '';
  return [...value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/gu, ' ').trim()].slice(0, limit).join('');
}

function officialCreatorURL(raw) {
  const value = asSiteURL(raw);
  return value && creatorPath.test(value.pathname) ? `${douyinOrigin}${value.pathname.replace(/\/$/, '')}` : undefined;
}

function output(sources, status, reason, via = 'direct_crawl') {
  return {
    provider: 'douyin_browser',
    sources,
    coverage: [{ platform: 'douyin', status, returned: sources.length, via, ...(reason ? { reason } : {}) }],
    citation: '直接读取抖音网页公开展示的数据；“万/亿”等缩写按页面原样保留，缺失指标留空。未分析视频画面、声音或拍摄质量。',
    untrusted: true,
  };
}

function snapshotPublicPage(mode, workID, includeRelated) {
  const visible = node => Boolean(node && node.getClientRects().length &&
    getComputedStyle(node).visibility !== 'hidden' && getComputedStyle(node).display !== 'none');
  const els = selector => Array.from(document.querySelectorAll(selector));
  const text = node => visible(node) ? node.innerText?.trim() || '' : '';
  const isVideoLink = node => {
    if (!visible(node)) return false;
    try {
      const url = new URL(node.href);
      return url.origin === 'https://www.douyin.com' && /^\/video\/[0-9]{19}\/?$/.test(url.pathname);
    } catch { return false; }
  };
  const blocked = Array.from(document.querySelectorAll(
    '[role="dialog"], [aria-modal="true"], [id*="captcha"], [class*="captcha"]',
  )).some(node => /验证码|安全验证|登录后查看|登录后搜索|请先登录|拖动滑块/.test(text(node).slice(0, 2000)));
  if (blocked) return { blocked: true };

  if (mode === 'search') {
    const cards = els('[data-e2e="search-result-item"], [data-e2e="search-result-list"], [data-e2e="scroll-list"], [data-e2e="search-result-container"]');
    const matches = new Set(cards.flatMap(card => Array.from(card.querySelectorAll('a[href*="/video/"]')))
      .filter(isVideoLink).map(anchor => anchor.href));
    return matches.size ? { links: Array.from(matches).slice(0, 12) } : false;
  }

  const info = document.querySelector(`[data-e2e="detail-video-info"][data-e2e-aweme-id="${workID}"]`);
  const title = text(info?.querySelector('h1'));
  if (!title) return false;
  const author = els('[data-e2e="user-info"] a[href*="/user/"]').find(anchor => text(anchor));
  const action = name => {
    const controls = Array.from(info.querySelectorAll(`[data-e2e="${name}"]`)).filter(node => {
      if (!visible(node)) return false;
      const box = node.getBoundingClientRect();
      return box.right > 0 && box.bottom > 0 && box.left < innerWidth && box.top < innerHeight;
    });
    if (controls.length !== 1) return '';
    const numeric = value => /^[0-9][0-9,.，]*[万亿]?\+?$/.test(value);
    const whole = text(controls[0]);
    if (numeric(whole)) return whole;
    const children = [...new Set(Array.from(controls[0].querySelectorAll('span')).map(text).filter(numeric))];
    return children.length === 1 ? children[0] : '';
  };
  const related = includeRelated ? els('[data-e2e="related-video"] li h3 a[href*="/video/"]')
    .filter(isVideoLink).slice(0, 12).map(anchor => ({ url: anchor.href, title: text(anchor) })) : [];
  return {
    title, creator: text(author), creatorUrl: author?.href, related,
    likeCount: action('video-player-digg'),
    commentCount: action('feed-comment-icon'),
    shareCount: action('video-player-share'),
    collectCount: action('video-player-collect'),
  };
}

async function openReadOnlyPage(browser, destination) {
  const page = await browser.newPage();
  page.setDefaultTimeout(0);
  await page.setBypassServiceWorker(true);
  await page.setRequestInterception(true);
  page.on('request', request => {
    const allowed = canLoadDouyinRequest({
      url: request.url(), method: request.method(), resourceType: request.resourceType(),
      navigation: request.isNavigationRequest(), mainFrame: request.frame() === page.mainFrame(),
    }, destination);
    void (allowed ? request.continue() : request.abort('blockedbyclient')).catch(() => {});
  });
  return page;
}

async function snapshot(browser, destination, mode, signal, includeRelated = false) {
  let page, work;
  const abort = () => { if (page) void page.close().catch(() => {}); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    signal.throwIfAborted();
    page = await openReadOnlyPage(browser, destination);
    signal.throwIfAborted();
    let documentStatus;
    page.on('response', response => {
      const request = response.request();
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documentStatus = response.status();
    });
    try {
      const response = await page.goto(destination, { waitUntil: 'domcontentloaded', timeout: 20_000, signal });
      documentStatus = response?.status() ?? documentStatus;
    } catch (error) {
      // Delayed page assets can prevent DOMContentLoaded without blocking
      // evidence that has already begun rendering in the approved document.
      if (error?.name !== 'TimeoutError' || page.url() !== destination || signal.aborted) throw error;
    }
    if (documentStatus >= 400 || page.url() !== destination) return { blocked: [401, 403, 429].includes(documentStatus) };
    const id = new URL(destination).pathname.match(workPath)?.[1];
    let hydrateUntil = 0;
    while (!signal.aborted && page.url() === destination) {
      try {
        const result = await page.evaluate(snapshotPublicPage, mode, id, includeRelated);
        if (result && (mode === 'search' || result.blocked)) return result;
        if (result) {
          work = result;
          if (!hydrateUntil) hydrateUntil = Date.now() + 7000;
          if ((result.creator && (result.likeCount || result.shareCount) &&
            (!includeRelated || result.related.length)) || Date.now() >= hydrateUntil) return result;
        }
      } catch (error) {
        if (!/Execution context was destroyed|Cannot find context/i.test(error?.message ?? '')) throw error;
      }
      try { await wait(400, undefined, { signal }); } catch { break; }
    }
    return work || {};
  } catch {
    return work || {};
  } finally {
    signal.removeEventListener('abort', abort);
    if (page) void page.close().catch(() => {});
  }
}

function toWork(canonical, record) {
  const title = cleanText(record.title);
  if (!title) return null;
  const creator = cleanText(record.creator, 100);
  const creatorUrl = creator ? officialCreatorURL(record.creatorUrl) : undefined;
  const interactions = {};
  for (const key of ['likeCount', 'commentCount', 'shareCount', 'collectCount']) {
    const count = parseRenderedCount(record[key]);
    if (count !== undefined) interactions[key] = count;
    else {
      const display = parseRenderedCountDisplay(record[key]);
      if (display !== undefined) interactions[`${key}Display`] = display;
    }
  }
  return {
    title, url: canonical, platform: 'douyin', discovery: 'direct_crawl',
    ...(creator ? { creator } : {}), ...(creatorUrl ? { creatorUrl } : {}), ...interactions,
  };
}

function relevantRelated(topic, related) {
  const clean = topic.replace(/[\s#]/g, '').toLowerCase();
  const terms = [...clean.matchAll(/中华田园犬|田园犬|小土狗|小狗|狗狗|宠物|萌宠|猫咪|猫|狗|犬|开饭|遛狗|日常|养狗|vlog/gi)]
    .map(([term]) => term.toLowerCase());
  const matches = Array.isArray(related) ? related : [];
  return matches.filter(item => {
    const title = cleanText(item.title).toLowerCase();
    return title && (title.includes(clean) || terms.some(term => title.includes(term)));
  }).map(item => normalizeDouyinWorkURL(item.url)).filter(Boolean);
}

async function relatedOrSearch(browser, topic, seed, signal) {
  const entrySignal = AbortSignal.any([signal, AbortSignal.timeout(seed ? 40_000 : 20_000)]);
  const found = seed
    ? await snapshot(browser, seed, 'work', entrySignal, true)
    : await snapshot(browser, `${douyinOrigin}/search/${encodeURIComponent(topic)}`, 'search', entrySignal);
  const seedWork = seed ? toWork(seed, found) : null;
  const candidateUrls = (seed ? relevantRelated(topic, found.related) : found.links || [])
    .map(normalizeDouyinWorkURL).filter(url => url && url !== seed);
  const available = [...new Set(candidateUrls)].slice(0, seed ? 1 : maxWorks);
  const more = found.blocked ? [] : await Promise.all(available.map(async url => {
    const record = await snapshot(browser, url, 'work', signal);
    return toWork(url, record);
  }));
  return {
    sources: [seedWork, ...more].filter(Boolean),
    unavailable: found.blocked || (seed && !seedWork),
    seedUsed: Boolean(seedWork),
  };
}

async function closeBrowser(browser) {
  if (!browser) return;
  let timer;
  try {
    await Promise.race([
      browser.close(),
      new Promise(resolve => {
        timer = setTimeout(() => {
          browser.process()?.kill('SIGTERM');
          resolve();
        }, 2500);
      }),
    ]);
  } catch {
    browser.process()?.kill('SIGTERM');
  } finally {
    clearTimeout(timer);
  }
}

export async function crawlDouyinBrowser({ query, urls = [], seedUrls = [], signal } = {}) {
  const { topic, works, seed } = normalizeInput(query, urls, seedUrls);
  signal?.throwIfAborted();
  let browser, profile;
  try {
    await access(chromeExecutable, constants.X_OK);
    profile = await mkdtemp(path.join(tmpdir(), 'mengyang-douyin-'));
    const puppeteer = requireEditHost('puppeteer-core');
    const deadline = AbortSignal.timeout(seed ? 70_000 : 48_000);
    const operation = signal ? AbortSignal.any([signal, deadline]) : deadline;
    browser = await puppeteer.launch({
      executablePath: chromeExecutable, userDataDir: profile, headless: true, timeout: 7000, protocolTimeout: 8000,
      signal: operation, defaultViewport: { width: 1360, height: 880 },
      ignoreDefaultArgs: ['--disable-popup-blocking'],
    });
    if (works.length > 0) {
      const limited = works.slice(0, maxWorks);
      const details = await Promise.all(limited.map(url => snapshot(browser, url, 'work', operation)));
      signal?.throwIfAborted();
      const sources = limited.map((url, index) => toWork(url, details[index])).filter(Boolean);
      if (!sources.length) return output([], 'unavailable', '抖音原页暂未显示可核验的公开作品内容。');
      if (sources.length < works.length) return output(sources, 'partial', '本次最多打开两条作品原页，部分链接未核验。');
      return output(sources, 'ok');
    }
    const { sources, unavailable, seedUsed } = await relatedOrSearch(browser, topic, seed, operation);
    signal?.throwIfAborted();
    if (sources.length && seedUsed) return output(sources, 'partial', '含已知原页及从公开页面读到的原页，并非关键词全站结果。');
    if (sources.length) return output(sources, 'ok');
    return unavailable || deadline.aborted
      ? output([], 'unavailable', '抖音公开搜索页需要验证、登录或未能及时加载，无法自动发现作品。')
      : output([], 'empty', '抖音公开搜索页本次没有显示可核验的作品链接。');
  } catch {
    signal?.throwIfAborted();
    return output([], 'unavailable', '本机浏览器暂未能读取抖音公开页面。');
  } finally {
    await closeBrowser(browser);
    if (profile) await rm(profile, { recursive: true, force: true, maxRetries: 2 }).catch(() => {});
  }
}
