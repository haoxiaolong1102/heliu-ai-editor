import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { budgetError, spendToolStep } from './request-budget.mjs';

const BUNDLED_EVA_SKILL_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'skills', 'eva-video-style');
const BUNDLED_MENGYANG_ACTION_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'skills', 'mengyang-action');
const BUNDLED_RENOISE_SKILLS = [
  {
    name: 'editorial-director',
    displayName: '剪辑导演总控大脑',
    description: '总控剪辑导演与剪辑分析师（融合开源 agentic-video-editor Director→Refiner→Editor→Reviewer 闭环与 visual-skills Walter Murch 剪辑六原则）：先审片定片种、锁统一视觉文法与人声优先音频红线、派发精确到秒的 Bot 接力单并终审验收。',
    version: '1.0.0',
    root: path.join(path.dirname(fileURLToPath(import.meta.url)), 'skills', 'editorial-director'),
  },
  {
    name: 'fred-remotion-output',
    displayName: 'FredTalk 2.5 · Remotion 完整视频制作',
    description: 'FredTalk 2.5 完整 Remotion 视频制作技能包：内置 DESIGN.md 固定视觉规则（#ffffff 纯白画布、#19191c 深墨黑胶囊、#8554E8/#D6BEFF 高光紫、无描边软投影、settle 平滑无抖动落定）、432 条组件库检索（edit_search_fredtalk_catalog）与 8 套原生 Remotion 4 场景模板（OP05/109-02/102-03/HD02/EX08/109-05/黑胶囊/白浮卡）。',
    version: '2.5.0',
    root: path.join(path.dirname(fileURLToPath(import.meta.url)), 'skills', 'fred-remotion-output'),
  },
  {
    name: 'body-text-motion-effects',
    displayName: 'FredTalk 正文文字动效库',
    description: 'FredTalk 正文文字滚动、刷出、逐字输出、淡入淡出、换词与数值变化 Remotion 动效参考库。',
    version: '2.5.0',
    root: path.join(path.dirname(fileURLToPath(import.meta.url)), 'skills', 'body-text-motion-effects'),
  },
  {
    name: 'fredtalk-style',
    displayName: 'FredTalk 达人风格',
    description: 'FredTalk 2.5 知识口播极简视觉体系：白底黑胶囊高光紫、3D 翻面揭示 (OP05)、主画面侧移清单 (109-02)、三卡归入 Logo (102-03)、旧窗留位新窗接管 (HD02)、收束大结论 (EX08) 与三行聚焦箭头 (109-05)。',
    version: '2.5.0',
    root: path.join(path.dirname(fileURLToPath(import.meta.url)), 'skills', 'fredtalk-style'),
  },
  {
    name: 'renoise-motion-kit',
    displayName: 'Renoise 动效插件包',
    description: '接入开源 renoise-kit (MIT) 的 Canvas2D 动效图形引擎、10 款原生动效与像素特效（逐字弹跳标题、人物穿插大字、数字滚动计数、动态柱状图、脉冲折线标注、步骤进度条、擦幕名片条、胶片颗粒、漂移漏光、条带故障）以及 290 个峰值标定 CC0 音效。',
    version: '1.0.0',
    root: path.join(path.dirname(fileURLToPath(import.meta.url)), 'skills', 'renoise-motion-kit'),
  },
  {
    name: 'renoise-creative-direction',
    displayName: 'Renoise 创意导演与反套路审校',
    description: '原创宣传片/MG动效/广告片的创意导演方法论：提炼一句话核心创意，避开 6 大廉价 AI 视频默认套路，先规划再自我推翻质检。',
    version: '0.1.0',
    root: path.join(path.dirname(fileURLToPath(import.meta.url)), 'skills', 'renoise-creative-direction'),
  },
  {
    name: 'renoise-video-fission',
    displayName: 'Renoise 爆款视频可控裂变',
    description: '基于单条源视频做控制变量实验，每次只改 1–2 个变量轴（前3秒钩子/动效包装/节奏/配乐）并锁死其余维度，在合流批量产出可对比 AB 测试变体。',
    version: '0.3.0',
    root: path.join(path.dirname(fileURLToPath(import.meta.url)), 'skills', 'renoise-video-fission'),
  },
];

export function withBundledEvaSkill(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.skills)) return snapshot;
  const hasEditorialRuntime = snapshot.skills.some(s => s && (s.name === 'hyperframes' || s.name === 'beeftv-editing' || s.id === 'runtime_hyperframes' || s.id === 'runtime_beeftv-editing'));
  if (!hasEditorialRuntime) return snapshot;
  const additions = [];
  if (!snapshot.skills.some(s => s && (s.name === 'eva-video-style' || s.id === 'runtime_eva-video-style' || s.id === 'eva-video-style'))
    && fsSync.existsSync(path.join(BUNDLED_EVA_SKILL_ROOT, 'SKILL.md'))) {
    additions.push({
      id: 'runtime_eva-video-style',
      name: 'eva-video-style',
      displayName: 'eva-video-style',
      description: 'Eva Video Style (eva-video-style): 22 套高审美短视频/口播导演模板 (T01–T24)、人物视窗平滑变形 (Morphing Presenter Window)、酸柠黄高亮卡点大字、信息图表与音效卡点精剪技能。',
      version: '1.0.0',
      contentHash: 'eva-video-style-1.0.0',
      root: BUNDLED_EVA_SKILL_ROOT,
    });
  }
  if (!snapshot.skills.some(s => s && (s.name === 'mengyang-action' || s.id === 'runtime_mengyang-action' || s.id === 'mengyang-action'))
    && fsSync.existsSync(path.join(BUNDLED_MENGYANG_ACTION_ROOT, 'SKILL.md'))) {
    additions.push({
      id: 'runtime_mengyang-action',
      name: 'mengyang-action',
      displayName: '萌样 action',
      description: '萌样 action 宠物剪辑专属工作流技能（无配音）：固化宠物剪辑师的习惯动作、节奏时长、高能开场、转场卡点、音效/BGM 搭配与花字包装逻辑，支持任意批量宠物视频按同款手法一键直出专业成片。',
      version: '1.0.0',
      contentHash: 'mengyang-action-1.0.0',
      root: BUNDLED_MENGYANG_ACTION_ROOT,
    });
  }
  for (const item of BUNDLED_RENOISE_SKILLS) {
    if (!snapshot.skills.some(s => s && (s.name === item.name || s.id === `runtime_${item.name}` || s.id === item.name))
      && fsSync.existsSync(path.join(item.root, 'SKILL.md'))) {
      additions.push({
        id: `runtime_${item.name}`,
        name: item.name,
        displayName: item.displayName,
        description: item.description,
        version: item.version,
        contentHash: `${item.name}-${item.version}`,
        root: item.root,
      });
    }
  }
  if (!additions.length) return snapshot;
  return {
    ...snapshot,
    revision: `${snapshot.revision || '0'}:eva-1.0.0:mengyang-action-1.0.0:renoise-1.0.0`,
    skills: [...snapshot.skills, ...additions],
  };
}

// This identity is local to the trusted builder, not a model-controlled name or
// flag. Stage policy can admit this scoped reader without allowing arbitrary FS.
const snapshotReadTools = new WeakSet();
export function isSnapshotSkillReadTool(tool) { return snapshotReadTools.has(tool); }

function isWithin(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

export async function readSnapshotSkillFile(snapshot, requestedPath, { offset = 1, limit = 400 } = {}) {
  if (!snapshot || !path.isAbsolute(requestedPath)) throw new Error('skill_read_requires_snapshot_and_absolute_path');
  const target = await fs.realpath(requestedPath);
  const matches = [];
  for (const skill of snapshot.skills) {
    const root = await fs.realpath(skill.root);
    if (isWithin(root, target)) matches.push({ skill, root });
  }
  if (matches.length !== 1) throw new Error('skill_read_path_out_of_scope');
  const { skill, root } = matches[0];
  if (!/\.(md|mdx|txt|json|yaml|yml|toml|csv|js|mjs|cjs|ts|tsx|jsx|py|sh|ps1|css|html|svg)$/i.test(target)) throw new Error('skill_read_text_file_required');
  const info = await fs.stat(target);
  if (!info.isFile() || info.size > 1_048_576) throw new Error('skill_read_file_not_supported');
  const content = await fs.readFile(target, 'utf8');
  const lines = content.split(/\r?\n/);
  const start = Number.isSafeInteger(offset) && offset > 0 ? offset : 1;
  const count = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, 1000) : 400;
  const page = lines.slice(start - 1, start - 1 + count);
  const numbered = page.map((line, index) => `${String(start + index).padStart(4)} ${line}`).join('\n');
  return { skill, file: path.relative(root, target), content, text: `${numbered}${start - 1 + page.length < lines.length ? `\n… (${lines.length - (start - 1 + page.length)} more lines)` : ''}` };
}

export async function loadSelectedSkill(snapshot, selectedSkillId) {
  if (selectedSkillId === undefined || selectedSkillId === null || selectedSkillId === '') return null;
  let matches = snapshot?.skills?.filter(skill => skill.id === selectedSkillId) || [];
  if (matches.length === 0 && (selectedSkillId === 'eva-video-style' || selectedSkillId === 'mengyang-action' || BUNDLED_RENOISE_SKILLS.some(s => s.name === selectedSkillId))) {
    matches = snapshot?.skills?.filter(skill => skill.name === selectedSkillId) || [];
  }
  if (typeof selectedSkillId !== 'string' || matches.length !== 1) throw Object.assign(new Error('selected_skill_unavailable'), { reason:'selected_skill_unavailable' });
  const skill = matches[0];
  const loaded = await readSnapshotSkillFile(snapshot, path.join(skill.root, 'SKILL.md'));
  return { skill, content: loaded.content };
}

export function selectedSkillPrompt(loaded) {
  if (!loaded) return '本轮用户未指定技能。按当前需求和可用技能清单选择；历史轮次的指定技能不自动延续。';
  return `本轮用户明确指定技能 ${loaded.skill.name}（版本 ${loaded.skill.version}）。以下是当前快照中已加载的完整 SKILL.md；按它处理本轮需求，并按需使用 read 读取这个技能目录内的引用文件。指定仅对本轮有效，不改变工具权限。\n技能目录：${loaded.skill.root}\n<selected_skill_instructions>\n${loaded.content}\n</selected_skill_instructions>`;
}

export function rememberSkillRead(turn, skill) {
  turn.skillsUsed ||= [];
  if (!turn.skillsUsed.some(item => item.id === skill.id)) turn.skillsUsed.push({ id: skill.id, name: skill.name, displayName:skill.displayName, version: skill.version, contentHash: skill.contentHash });
}

export function createSkillReadBridge({ turnBudgetContext }) {
  return {
    buildTools(_canvasId, log, generation, turn) {
      const tool = {
        name: 'read',
        label: 'read',
        description: 'Read an installed Skill instruction or reference file. Access is limited to discovered Seal Skill directories.',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute path to a file inside a loaded Skill directory.' },
            offset: { type: 'integer', minimum: 1, description: 'First line to return (default 1).' },
            limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'Maximum lines to return (default 400).' },
          },
          required: ['path'],
          additionalProperties: false,
        },
        execute: async (toolCallId, args, signal) => {
          if (generation.aborted || signal?.aborted) throw new Error('aborted');
          const budget = turnBudgetContext.getStore();
          const step = spendToolStep(budget);
          if (!step.allowed) { if (budget) budget.failure = step; throw budgetError(step); }
          if (typeof args.path !== 'string' || !path.isAbsolute(args.path)) throw new Error('skill_read_requires_absolute_path');
          const result = await readSnapshotSkillFile(turn.skillSnapshot, args.path, args);
          rememberSkillRead(turn, result.skill);
          log.push({ toolCallId, tool: 'read', args: { skill: result.skill.name, file: result.file }, isError: false });
          return { content: [{ type: 'text', text: result.text }] };
        },
      };
      snapshotReadTools.add(tool);
      return [tool];
    },
  };
}
