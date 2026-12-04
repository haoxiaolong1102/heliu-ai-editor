#!/usr/bin/env node
// 搜索视频号视频 - 输出 JSON
// 用法: node search-videos.mjs "Claude封号"

import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createStats } from './stats-tracker.mjs';
import { loadCredentials } from './load-credentials.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
// config.json 缺失容错
let config = {};
try {
  config = JSON.parse(readFileSync(join(__dirname, 'config.json'), 'utf8'));
} catch {
  throw new Error('scripts/config.json 缺失或损坏');
}
const creds = loadCredentials(['tikhub_api_key']);
const TIKHUB_BASE = config.tikhub.base_url;
const TIKHUB_API_KEY = creds.tikhub_api_key;

const stats = createStats();

const args = process.argv.slice(2);
if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  console.log('用法: node search-videos.mjs <关键词>');
  console.log('示例: node search-videos.mjs "Claude封号"');
  process.exit(0);
}

const keyword = args.find(a => !a.startsWith('--'));
if (!keyword) { console.error('请提供搜索关键词'); process.exit(1); }

async function main() {
  const timer = stats.startTimer('搜索视频');
  const res = await fetch(`${TIKHUB_BASE}/api/v1/wechat_search/v2/fetch_search_videos`, {
    method: 'POST',
    headers: {
      'accept': 'application/json',
      'content-type': 'application/json',
      'Authorization': `Bearer ${TIKHUB_API_KEY}`,
    },
    body: JSON.stringify({ keyword, raw: false }),
  });
  timer();
  stats.count('tikhub_search_videos');

  const data = await res.json();
  if (!res.ok) throw new Error(data?.detail?.message || `HTTP ${res.status}`);
  if (data.code !== 200) throw new Error(`API code=${data.code}: ${data.message_zh || data.message}`);

  const items = data.data?.items || [];
  const results = items
    .filter(item => item.exportId)
    .map((item, i) => ({
      index: i + 1,
      export_id: item.exportId,
      title: (item.title || '').replace(/<[^>]+>/g, ''),
      desc: (item.desc || '').replace(/<[^>]+>/g, ''),
      nickname: item.source?.title || '',
    }));

  console.log(JSON.stringify({
    success: true,
    keyword,
    count: results.length,
    results,
    stats: stats.report(),
  }));
}

main().catch(e => { console.error(JSON.stringify({ success: false, error: e.message })); process.exit(1); });
