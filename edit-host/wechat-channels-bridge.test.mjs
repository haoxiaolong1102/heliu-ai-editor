import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  getWechatChannelsStatus,
  searchWechatChannelsVideos,
} from './wechat-channels-bridge.mjs';

test('wechat-channels bridge reports status cleanly and blocks search gracefully when TikHub key missing', async () => {
  const origTikhub = process.env.TIKHUB_API_KEY;
  const origDash = process.env.DASHSCOPE_API_KEY;
  const origCredFile = process.env.WECHAT_SINGLE_VIDEO_CREDENTIALS_FILE;
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'heliu-wx-test-'));
  try {
    delete process.env.TIKHUB_API_KEY;
    delete process.env.DASHSCOPE_API_KEY;
    process.env.WECHAT_SINGLE_VIDEO_CREDENTIALS_FILE = path.join(tmpDir, 'nonexistent.json');

    const st = await getWechatChannelsStatus();
    assert.equal(st.skillName, 'jiamu-wechat-channels-downloader-skill');
    assert.equal(st.skillVersion, '2.10.1');
    assert.equal(typeof st.tikhubConfigured, 'boolean');
    assert.equal(typeof st.dashscopeConfigured, 'boolean');

    if (!st.tikhubConfigured) {
      await assert.rejects(
        searchWechatChannelsVideos('AI剪辑'),
        /TikHub API Key/,
      );
    }
  } finally {
    if (origTikhub !== undefined) process.env.TIKHUB_API_KEY = origTikhub;
    if (origDash !== undefined) process.env.DASHSCOPE_API_KEY = origDash;
    if (origCredFile !== undefined) process.env.WECHAT_SINGLE_VIDEO_CREDENTIALS_FILE = origCredFile;
    else delete process.env.WECHAT_SINGLE_VIDEO_CREDENTIALS_FILE;
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
