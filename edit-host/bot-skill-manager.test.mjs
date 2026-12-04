import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createBotSkillManager, BOT_SKILL_REGISTRY } from './bot-skill-manager.mjs';

test('all 14 bot GitHub skills load cleanly with upstream metadata and support Director tuning + reset', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'heliu-bot-skills-test-'));
  try {
    const mgr = createBotSkillManager({ dataDir: tmpDir });
    const listed = await mgr.listBotSkills();
    assert.equal(listed.total, BOT_SKILL_REGISTRY.length);
    assert.equal(listed.total, 14);
    for (const item of listed.skills) {
      assert.ok(item.upstream.length > 3, `missing upstream for ${item.skillId}`);
      assert.equal(item.isTuned, false);
    }

    const wx = await mgr.readBotSkill('wechat-channels');
    assert.equal(wx.skillId, 'wechat-channels-downloader');
    assert.match(wx.content, /jiamu-wechat-channels-downloader-skill/);

    // Read by botKey and by skillId
    const clean = await mgr.readBotSkill('clean-filler');
    assert.equal(clean.skillId, 'clean-filler-cut');
    assert.match(clean.content, /vidmoat\/skills/);

    // Director tunes the Bot skill persistently
    const tuned = await mgr.tuneBotSkill({
      skillId: 'clean-filler-cut',
      action: 'append_override',
      ruleTitle: '深度访谈停顿留白放宽',
      ruleContent: '深度访谈口播句间停顿保留 0.45 秒，绝不剪掉思考气口。',
      reason: '用户偏好保留自然思考节奏',
    });
    assert.equal(tuned.ok, true);
    assert.equal(tuned.isTuned, true);
    assert.equal(tuned.tuneCount, 1);

    // Subsequent read shows Director override at the top above GitHub baseline
    const afterTune = await mgr.readBotSkill('clean-filler-cut');
    assert.equal(afterTune.isTuned, true);
    assert.match(afterTune.content, /最高优先级 · 剪辑导演已持久化调教的个人规则/);
    assert.match(afterTune.content, /深度访谈停顿留白放宽/);

    // Director can reset cleanly back to pristine GitHub baseline
    const reset = await mgr.tuneBotSkill({ skillId: 'clean-filler-cut', action: 'reset_default' });
    assert.equal(reset.ok, true);
    assert.equal(reset.isTuned, false);
    const afterReset = await mgr.readBotSkill('clean-filler-cut');
    assert.equal(afterReset.isTuned, false);
    assert.doesNotMatch(afterReset.content, /深度访谈停顿留白放宽/);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
