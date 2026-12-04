import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canLoadDouyinRequest, crawlDouyinBrowser, normalizeDouyinWorkURL, parseRenderedCount, parseRenderedCountDisplay,
} from './douyin-browser-crawl.mjs';

const original = 'https://www.douyin.com/video/7672196218181484617';

test('Douyin works canonicalize and discard tracking only on the exact public origin', () => {
  assert.equal(normalizeDouyinWorkURL(`${original}/?from=share#video`), original);
  assert.equal(normalizeDouyinWorkURL('/video/7672196218181484617'), original);
  for (const link of [
    'http://www.douyin.com/video/7672196218181484617',
    'https://www.douyin.com:444/video/7672196218181484617',
    'https://a@www.douyin.com/video/7672196218181484617',
    'https://www.douyin.com.local/video/7672196218181484617',
    'https://127.0.0.1/video/7672196218181484617',
    'https://www.douyin.com/video/12345',
    'https://www.douyin.com/search/7672196218181484617',
  ]) assert.equal(normalizeDouyinWorkURL(link), null, link);
});

test('the guest page can only navigate to the single requested path and load site read resources', () => {
  const document = { url: original, method: 'GET', resourceType: 'document', navigation: true, mainFrame: true };
  const script = { url: 'https://lf3-static.douyinstatic.com/app.js', method: 'GET', resourceType: 'script', navigation: false };
  assert.equal(canLoadDouyinRequest(document, original), true);
  assert.equal(canLoadDouyinRequest(script, original), true);
  for (const request of [
    { ...document, url: 'https://www.douyin.com/login' },
    { ...document, url: 'https://www.douyin.com/video/7676846150762187364' },
    { ...document, mainFrame: false },
    { ...script, url: 'https://lf3-static.douyinstatic.com.local/app.js' },
    { ...script, method: 'POST', resourceType: 'fetch' },
    { ...script, url: 'https://127.0.0.1/app.js' },
    { ...script, resourceType: 'media' },
  ]) assert.equal(canLoadDouyinRequest(request, original), false, request.url);
});

test('counts are present only for unambiguous displayed integers', () => {
  assert.equal(parseRenderedCount(' 14 '), 14);
  assert.equal(parseRenderedCount('1,719'), 1719);
  assert.equal(parseRenderedCount('0'), 0);
  for (const value of ['抢首评', '收藏', '赞', '1.4万', '99+', '1,21', '1e6', '1.2', '0 1', '9007199254740992']) {
    assert.equal(parseRenderedCount(value), undefined, value);
  }
  assert.equal(parseRenderedCountDisplay(' 28.5万 '), '28.5万');
  assert.equal(parseRenderedCountDisplay('1亿+'), '1亿+');
  for (const value of ['赞', '1.5', '99+', '看看 1.5万', '1.234万']) {
    assert.equal(parseRenderedCountDisplay(value), undefined, value);
  }
});

test('invalid and already canceled requests do not launch a browser', async () => {
  await assert.rejects(crawlDouyinBrowser({ query: '宠物 /../' }), /调研主题/);
  await assert.rejects(crawlDouyinBrowser({ urls: ['https://localhost/video/7672196218181484617'] }), /公开视频原链接/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(crawlDouyinBrowser({ urls: [original], signal: controller.signal }), { name: 'AbortError' });
});
