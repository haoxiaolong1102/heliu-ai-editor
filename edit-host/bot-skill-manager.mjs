import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * 11 位机器人与 GitHub 轻量化开源 Skill 的官方映射表。
 * 原始 GitHub Skill 只读存放在 agent-host/skills/<skillId>/SKILL.md（永不破坏 .app 签名）；
 * 剪辑导演的持久化调教规则存放在 <dataDir>/bot-skills/<skillId>/overrides.json，支持随时一键还原原版。
 */
export const BOT_SKILL_REGISTRY = Object.freeze([
  { botKey: 'editorial-director', botName: '剪辑导演 Bot', skillId: 'editorial-director' },
  { botKey: 'pro-coder-vfx', botName: '引擎 Bot', skillId: 'pro-coder-vfx' },
  { botKey: 'clean-filler', botName: '净口 Bot', skillId: 'clean-filler-cut' },
  { botKey: 'viral-clone', botName: '复刻 Bot', skillId: 'viral-clone-craft' },
  { botKey: 'long-to-short', botName: '高光 Bot', skillId: 'highlight-shorts' },
  { botKey: 'add-captions', botName: '字幕 Bot', skillId: 'caption-craft' },
  { botKey: 'video-translate', botName: '译制 Bot', skillId: 'video-translate-lingo' },
  { botKey: 'short-film', botName: '导演 Bot', skillId: 'renoise-creative-direction' },
  { botKey: 'music-bot', botName: '配乐 Bot', skillId: 'audio-sound-craft' },
  { botKey: 'fredtalk-bot', botName: '小圆画布 · 讲台小窗', skillId: 'xycut-canvas-craft' },
  { botKey: 'renoise-bot', botName: 'Renoise 动效 Bot', skillId: 'renoise-motion-kit' },
  { botKey: 'seedance-video', botName: 'Seedance 2.0 · AI 生视频', skillId: 'seedance-director' },
  { botKey: 'ai-image-gen', botName: 'AI 生图 · 分镜参考图', skillId: 'ai-image-gen' },
  { botKey: 'wechat-channels', botName: '视频号抓取 Bot', skillId: 'wechat-channels-downloader' },
]);

const SAFE_SKILL_ID = /^[a-z0-9][a-z0-9-]{1,62}$/;

function resolveBundledSkillsRoot() {
  if (process.env.HELIU_AGENT_SKILLS_DIR) return process.env.HELIU_AGENT_SKILLS_DIR;
  return path.resolve(__dirname, '../agent-host/skills');
}

function resolveUserTuningRoot(dataRoot) {
  const base = dataRoot || process.env.HELIU_DATA_DIR || path.resolve(__dirname, '..');
  return path.join(base, 'bot-skills');
}

function parseFrontmatter(markdown) {
  const normalized = String(markdown || '').replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) return { meta: {}, body: normalized };
  const end = normalized.indexOf('\n---\n', 4);
  if (end < 0) return { meta: {}, body: normalized };
  const header = normalized.slice(4, end);
  const body = normalized.slice(end + 5);
  const meta = {};
  let inMetadata = false;
  for (const rawLine of header.split('\n')) {
    const line = rawLine.trimEnd();
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (/^metadata:\s*$/.test(line)) {
      inMetadata = true;
      continue;
    }
    const indented = /^\s+/.test(line);
    if (!indented) inMetadata = false;
    const match = line.trim().match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!match) continue;
    const key = match[1];
    const value = match[2].replace(/^['"]|['"]$/g, '').trim();
    if (inMetadata && indented) {
      meta[key] = value;
    } else if (!indented) {
      meta[key] = value;
    }
  }
  return { meta, body };
}

function resolveRegistryEntry(skillIdOrBotKey) {
  const clean = String(skillIdOrBotKey || '').trim().toLowerCase();
  if (!clean) return null;
  return BOT_SKILL_REGISTRY.find(e => e.skillId === clean || e.botKey === clean) || null;
}

async function readOverridesFile(tuningRoot, skillId) {
  const file = path.join(tuningRoot, skillId, 'overrides.json');
  try {
    const raw = await fs.readFile(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.overrides)) return parsed;
  } catch { /* no overrides yet */ }
  return { skillId, overrides: [], updatedAt: null };
}

function buildEffectiveMarkdown(baseMarkdown, overrides) {
  if (!overrides || overrides.length === 0) return baseMarkdown;
  const blocks = overrides.map((ov, i) => [
    `### ${i + 1}. ${ov.title}`,
    ov.content,
    ov.reason ? `> 导演调教理由：${ov.reason}（更新于 ${ov.updatedAt}）` : `> 更新于 ${ov.updatedAt}`,
  ].join('\n'));
  const overrideSection = [
    '',
    '## 【最高优先级 · 剪辑导演已持久化调教的个人规则（覆盖下方 GitHub 默认条款）】',
    '',
    ...blocks,
    '',
    '---',
    '',
  ].join('\n');

  const normalized = String(baseMarkdown || '').replace(/\r\n/g, '\n');
  if (normalized.startsWith('---\n')) {
    const end = normalized.indexOf('\n---\n', 4);
    if (end >= 0) {
      return normalized.slice(0, end + 5) + overrideSection + normalized.slice(end + 5);
    }
  }
  return overrideSection + normalized;
}

export function createBotSkillManager(options = {}) {
  const bundledRoot = options.bundledSkillsDir || resolveBundledSkillsRoot();
  const tuningRoot = options.tuningDir || resolveUserTuningRoot(options.dataDir);

  async function readSingleSkill(entry) {
    const basePath = path.join(bundledRoot, entry.skillId, 'SKILL.md');
    let baseMarkdown = '';
    try {
      baseMarkdown = await fs.readFile(basePath, 'utf8');
    } catch {
      return null;
    }
    const { meta } = parseFrontmatter(baseMarkdown);
    const state = await readOverridesFile(tuningRoot, entry.skillId);
    const overrides = state.overrides || [];
    const last = overrides.length ? overrides[overrides.length - 1] : null;
    return {
      botKey: entry.botKey,
      botName: entry.botName,
      skillId: entry.skillId,
      displayName: meta.displayName || meta.name || entry.skillId,
      description: meta.description || '',
      upstream: meta.upstream || '',
      license: meta.license || 'MIT',
      version: meta.version || '1.0.0',
      isTuned: overrides.length > 0,
      tuneCount: overrides.length,
      lastTunedAt: state.updatedAt || null,
      lastTuneNote: last ? `${last.title}${last.reason ? `（${last.reason}）` : ''}` : '',
      overrides,
      baseMarkdown,
      effectiveMarkdown: buildEffectiveMarkdown(baseMarkdown, overrides),
    };
  }

  async function listBotSkills() {
    const items = [];
    for (const entry of BOT_SKILL_REGISTRY) {
      const loaded = await readSingleSkill(entry);
      if (!loaded) continue;
      items.push({
        botKey: loaded.botKey,
        botName: loaded.botName,
        skillId: loaded.skillId,
        displayName: loaded.displayName,
        description: loaded.description,
        upstream: loaded.upstream,
        license: loaded.license,
        version: loaded.version,
        isTuned: loaded.isTuned,
        tuneCount: loaded.tuneCount,
        lastTunedAt: loaded.lastTunedAt,
        lastTuneNote: loaded.lastTuneNote,
        overrides: loaded.overrides,
      });
    }
    return { skills: items, total: items.length };
  }

  async function readBotSkill(skillIdOrBotKey) {
    const entry = resolveRegistryEntry(skillIdOrBotKey);
    if (!entry) {
      const available = BOT_SKILL_REGISTRY.map(e => `${e.botKey} (${e.skillId})`).join(', ');
      throw Object.assign(new Error(`未找到机器人技能包「${skillIdOrBotKey}」。可用列表：${available}`), { status: 404 });
    }
    const loaded = await readSingleSkill(entry);
    if (!loaded) {
      throw Object.assign(new Error(`技能包文件不存在：${entry.skillId}/SKILL.md`), { status: 404 });
    }
    return {
      botKey: loaded.botKey,
      botName: loaded.botName,
      skillId: loaded.skillId,
      displayName: loaded.displayName,
      upstream: loaded.upstream,
      license: loaded.license,
      version: loaded.version,
      isTuned: loaded.isTuned,
      tuneCount: loaded.tuneCount,
      overrides: loaded.overrides,
      content: loaded.effectiveMarkdown,
      directorGuidance: '请以总控剪辑导演身份审阅上述 GitHub 开源技能包与用户实拍素材是否冲突：若某条默认规范不适合本片，先向用户明示并在本轮覆盖；若用户希望以后长期生效，可调用 edit_tune_bot_skill 持久化写回。',
    };
  }

  async function tuneBotSkill({ skillId, action = 'append_override', ruleTitle = '', ruleContent = '', reason = '' } = {}) {
    const entry = resolveRegistryEntry(skillId);
    if (!entry || !SAFE_SKILL_ID.test(entry.skillId)) {
      throw Object.assign(new Error(`无效的机器人技能标识：${skillId}`), { status: 400 });
    }
    const loaded = await readSingleSkill(entry);
    if (!loaded) {
      throw Object.assign(new Error(`技能包不存在：${entry.skillId}`), { status: 404 });
    }

    const dir = path.join(tuningRoot, entry.skillId);
    const overridesPath = path.join(dir, 'overrides.json');
    const mergedPath = path.join(dir, 'SKILL.md');
    const now = new Date().toISOString();

    if (action === 'reset_default') {
      await fs.rm(dir, { recursive: true, force: true });
      return {
        ok: true,
        action: 'reset_default',
        botKey: entry.botKey,
        botName: entry.botName,
        skillId: entry.skillId,
        isTuned: false,
        tuneCount: 0,
        message: `已将「${entry.botName}」的技能包（${entry.skillId}）还原为 GitHub 原版默认规范。`,
      };
    }

    const state = await readOverridesFile(tuningRoot, entry.skillId);
    let nextOverrides = [...(state.overrides || [])];

    if (action === 'remove_override') {
      const target = String(ruleTitle || '').trim();
      if (!target) throw Object.assign(new Error('删除调教条款时必须提供 ruleTitle'), { status: 400 });
      nextOverrides = nextOverrides.filter(ov => ov.title !== target);
    } else {
      const title = String(ruleTitle || '').trim().slice(0, 80);
      const content = String(ruleContent || '').trim().slice(0, 2000);
      const why = String(reason || '').trim().slice(0, 260);
      if (!title || !content) {
        throw Object.assign(new Error('持久化调教必须提供 ruleTitle（规则标题）和 ruleContent（具体覆盖规则内容）'), { status: 400 });
      }
      const idx = nextOverrides.findIndex(ov => ov.title === title);
      const record = { title, content, reason: why, updatedAt: now };
      if (idx >= 0) nextOverrides[idx] = record;
      else nextOverrides.push(record);
      if (nextOverrides.length > 20) nextOverrides = nextOverrides.slice(-20);
    }

    await fs.mkdir(dir, { recursive: true });
    const nextState = { skillId: entry.skillId, botKey: entry.botKey, updatedAt: now, overrides: nextOverrides };
    await fs.writeFile(overridesPath, JSON.stringify(nextState, null, 2), 'utf8');
    await fs.writeFile(mergedPath, buildEffectiveMarkdown(loaded.baseMarkdown, nextOverrides), 'utf8');

    return {
      ok: true,
      action,
      botKey: entry.botKey,
      botName: entry.botName,
      skillId: entry.skillId,
      isTuned: nextOverrides.length > 0,
      tuneCount: nextOverrides.length,
      overrides: nextOverrides,
      message: action === 'remove_override'
        ? `已从「${entry.botName}」技能包移除调教条款「${ruleTitle}」。`
        : `已将导演调教规则「${ruleTitle}」持久化写入「${entry.botName}」的专属技能包（当前共 ${nextOverrides.length} 条个人调教，原版 GitHub 规范已安全保留可随时一键还原）。`,
    };
  }

  return { listBotSkills, readBotSkill, tuneBotSkill };
}
