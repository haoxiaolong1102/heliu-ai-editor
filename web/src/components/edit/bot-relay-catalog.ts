import type { BotMascotId } from './bot-mascot';

export type BotKey = BotMascotId;

export type BotCategory = 'core' | 'creator' | 'generation';

export type BotDef = {
    key: BotKey;
    name: string;
    role: string;
    badge: string;
    engine: string;
    description: string;
    handoffSpec: string;
    defaultProjectPrefix: string;
    needsMedia: boolean;
    hasReferenceUrl?: boolean;
    hasStoryInput?: boolean;
    category: BotCategory;
    color: string;
    skillId: string;
    skillSource: string;
};

export type BotRelayPreset = {
    id: string;
    title: string;
    subtitle: string;
    steps: BotKey[];
};

const MONO_ACCENT = '#E4E4E7';

export const CORE_BOTS: readonly BotDef[] = [
    {
        key: 'editorial-director',
        name: '剪辑导演 Bot',
        role: '总控审校 · Skill 调教官',
        badge: '看片重排·审校调教',
        engine: 'GitHub · agentic-video-editor + visual-skills',
        description: '最高核心大脑：批量看片 01→N 排序剔废片，执行前审校下游 Bot 的 GitHub Skill 并覆盖冲突规矩，支持一句话持久化调教升级',
        handoffSpec: '先调用 edit_read_bot_skill("editorial-director") 确立总控标准；多素材先 edit_batch_catalog_media + edit_organize_media_pool 重命名排序 01→N 并剔废片，再统筹各专职 Bot 的 Skill 审校、粗剪、降噪与克制包装',
        defaultProjectPrefix: '导演总控精剪',
        needsMedia: true,
        category: 'core',
        color: MONO_ACCENT,
        skillId: 'editorial-director',
        skillSource: 'agentic-video-editor + visual-skills',
    },
    {
        key: 'pro-coder-vfx',
        name: '引擎 Bot',
        role: 'AE · Blender · 代码动效师',
        badge: '像 Coder 一样调引擎',
        engine: 'GitHub · el4cteo/blender-skills + manim-skill',
        description: '像程序员调用工具链一样驱动本机 Blender 3D、After Effects 脚本或内置代码渲染引擎，生成高级片头与动效直进素材池',
        handoffSpec: '先由导演审校 pro-coder-vfx 技能，调用 edit_detect_pro_tools 检测本机 Blender / After Effects / Manim 与内置代码渲染引擎，再编写脚本无头渲染并自动导入媒体池落轨',
        defaultProjectPrefix: '专业引擎动效',
        needsMedia: false,
        hasStoryInput: true,
        category: 'core',
        color: MONO_ACCENT,
        skillId: 'pro-coder-vfx',
        skillSource: 'el4cteo/blender-skills + manim-skill',
    },
    {
        key: 'clean-filler',
        name: '净口 Bot',
        role: '口误气口精剪师',
        badge: '降噪·去停顿',
        engine: 'GitHub · vidmoat/dead-air-cleanup + video-edit',
        description: '拖入视频自动口播降噪修音、去气口、删停顿与多遍重说，按实测呼吸留白法则避免剪成“机关枪”',
        handoffSpec: '先由导演审校 clean-filler-cut 技能，保留自然呼吸留白（150~400ms 差异化停顿），清理长停顿与多遍重说并开启人声降噪修饰',
        defaultProjectPrefix: '净口精剪',
        needsMedia: true,
        category: 'core',
        color: MONO_ACCENT,
        skillId: 'clean-filler-cut',
        skillSource: 'vidmoat/skills (dead-air-cleanup)',
    },
    {
        key: 'viral-clone',
        name: '复刻 Bot',
        role: '爆款拆解复刻师',
        badge: '粘贴链接',
        engine: 'GitHub · Melvynx/video-agent-skills + pacing',
        description: '粘贴参考链接或拖参考片，拆解镜头节奏曲线、钩子与声音卡点并经导演去油腻审核后复刻到你的实拍素材',
        handoffSpec: '先由导演审校 viral-clone-craft 技能，拆解参考视频的镜头切点、节奏曲线与声画卡点，剔除不搭调的廉价特效后映射到用户实拍主轨',
        defaultProjectPrefix: '爆款复刻',
        needsMedia: false,
        hasReferenceUrl: true,
        category: 'core',
        color: MONO_ACCENT,
        skillId: 'viral-clone-craft',
        skillSource: 'Melvynx/video-agent-skills + vidmoat/pacing',
    },
    {
        key: 'long-to-short',
        name: '高光 Bot',
        role: '长转短视觉切片师',
        badge: '选人切片',
        engine: 'GitHub · vidmoat/long-to-shorts + highlight-distill',
        description: '拖入长视频按“单段完整观点+强收尾”自动挑高光金句，锁定主讲人安全区重构图裁成高传播短切片',
        handoffSpec: '先由导演审校 highlight-shorts 技能，提炼完整观点的起承转合高光段落，视觉锁定主讲人面部安全区并裁剪成目标画幅高光切片',
        defaultProjectPrefix: '高光切片',
        needsMedia: true,
        category: 'core',
        color: MONO_ACCENT,
        skillId: 'highlight-shorts',
        skillSource: 'vidmoat/skills (long-to-shorts)',
    },
    {
        key: 'add-captions',
        name: '字幕 Bot',
        role: '离线字幕精校博士',
        badge: '智能断句',
        engine: 'GitHub · vidmoat/caption-styling + 开源字库',
        description: '遵循静音可读性与 CPS ≤ 17 广播标准，离线识别词级字幕、语义断句避让人物并精准匹配 4 套开源美学字体',
        handoffSpec: '先由导演审校 caption-craft 技能，本机离线识别并按 CPS ≤ 17 与自然语义断句，生成避让人物安全区的可编辑开源字体字幕轨',
        defaultProjectPrefix: '精校字幕',
        needsMedia: true,
        category: 'core',
        color: MONO_ACCENT,
        skillId: 'caption-craft',
        skillSource: 'vidmoat/skills (caption-styling)',
    },
    {
        key: 'video-translate',
        name: '译制 Bot',
        role: '多语翻译配音师',
        badge: '双语/配音',
        engine: 'GitHub · Huanshere/VideoLingo 三步反思法',
        description: '采用 VideoLingo 术语表 → 直译 → 语境反思 → 口语意译流程输出 Netflix 级双语字幕，可选译文配音自动压低原声',
        handoffSpec: '先由导演审校 video-translate-lingo 技能，严格执行术语表提取→直译→反思→口语意译，输出双语字幕轨及可选译文配音轨',
        defaultProjectPrefix: '视频译制',
        needsMedia: true,
        category: 'core',
        color: MONO_ACCENT,
        skillId: 'video-translate-lingo',
        skillSource: 'Huanshere/VideoLingo',
    },
    {
        key: 'short-film',
        name: '导演 Bot',
        role: 'AI 短片分镜导演',
        badge: '从零成片',
        engine: 'GitHub · renoise-creative-direction + video-director',
        description: '写下主题或脚本，先过反 6 大廉价 AI 套路的创意审校，再把分镜、旁白、画面与呼吸节奏全编排入轨',
        handoffSpec: '先由导演审校 renoise-creative-direction 技能避开默认套路，产出分镜、旁白、画面与节奏结构',
        defaultProjectPrefix: 'AI短片',
        needsMedia: false,
        hasStoryInput: true,
        category: 'core',
        color: MONO_ACCENT,
        skillId: 'renoise-creative-direction',
        skillSource: 'renoise-ai/renoise-plugins-official',
    },
    {
        key: 'music-bot',
        name: '配乐 Bot',
        role: '柔和音效与配乐师',
        badge: '柔和低噪·-16 LUFS',
        engine: 'GitHub · vidmoat/audio-ducking + 声学体检库',
        description: '严格人声优先避让（低人声 12~18dB、短停顿不抽吸），只用频谱体检柔和 CC0 音效并达标 -16 LUFS',
        handoffSpec: '先由导演审校 audio-sound-craft 技能，严格执行人声优先 Ducking 与声学指纹选音（严禁尖锐刺耳声），输出 -16 LUFS 成片',
        defaultProjectPrefix: '柔和配乐',
        needsMedia: true,
        category: 'core',
        color: MONO_ACCENT,
        skillId: 'audio-sound-craft',
        skillSource: 'vidmoat/skills (audio-ducking)',
    },
];

export const CREATOR_BOTS: readonly BotDef[] = [
    {
        key: 'fredtalk-bot',
        name: 'FredTalk 2.5 · Remotion 全片制作',
        role: '白底黑胶囊 · 高光紫 · Remotion 4',
        badge: 'FredTalk 2.5 · 432组件库',
        engine: 'FredTalk 2.5 (fred-remotion-output) + Remotion 4.0',
        description: '已完整安装 FredTalk 2.5 技能包与 432 条组件库：先由导演完成多素材排序与净口粗剪，再按 DESIGN.md 固定视觉规则（纯白底、深墨黑胶囊、高光紫、无描边软投影、无抖动落定）用 Remotion 4 渲染 OP05/109-02/102-03/HD02/EX08/109-05 等动效场景生成完整成片',
        handoffSpec: '先由导演看片转写、自动排序并完成净口粗剪；然后调用 edit_search_fredtalk_catalog 并读取 fred-remotion-output 技能包，按 FredTalk 2.5 DESIGN.md 规范用 Remotion 4（ft-* 场景与自定义 TSX）逐段完成全片视觉包装并自检交付',
        defaultProjectPrefix: 'FredTalk成片',
        needsMedia: true,
        category: 'creator',
        color: MONO_ACCENT,
        skillId: 'fred-remotion-output',
        skillSource: 'FredTalk 2.5 (fred-remotion-output)',
    },
    {
        key: 'renoise-bot',
        name: 'Renoise 动效 Bot',
        role: '本地 Canvas2D 轻量动效',
        badge: '名片条·步骤条·胶片',
        engine: 'GitHub · renoise-ai/renoise-kit (MIT)',
        description: '擦幕人物名片条、联动进度步骤条、数字滚动计数、胶片暖阳漏光与 35mm 颗粒，纯本地轻量零卡顿直出',
        handoffSpec: '先由导演审校 renoise-motion-kit 技能规范，在关键数据与章节转折点克制挂载 rn-* Canvas2D 动效与物理胶片质感',
        defaultProjectPrefix: 'Renoise动效',
        needsMedia: true,
        category: 'creator',
        color: MONO_ACCENT,
        skillId: 'renoise-motion-kit',
        skillSource: 'renoise-ai/renoise-kit (MIT)',
    },
];

export const GENERATION_BOTS: readonly BotDef[] = [
    {
        key: 'seedance-video',
        name: 'Seedance 2.0 · AI 生视频',
        role: 'AI 摄影指导 · 即梦 2.0 生视频',
        badge: 'AI 生视频·摄影指导',
        engine: 'GitHub · MapleShaw/seedance2.0-prompt-skill',
        description: '拆镜头、排四维运镜与 @图片1/@视频1 锚点语法；未配 Key 输出即梦可直接复制的 Seedance 2.0 提示词，连接 Seedance 后直接生视频入素材池',
        handoffSpec: '先由导演审校 seedance-director 技能，结合当前工程画面与画幅拆解镜头与 @图片1/@视频1 提示词；若已连接 Seedance 2.0 视频通道则直接发起生成并回流素材池',
        defaultProjectPrefix: 'Seedance生视频',
        needsMedia: false,
        hasStoryInput: true,
        category: 'generation',
        color: MONO_ACCENT,
        skillId: 'seedance-director',
        skillSource: 'MapleShaw/seedance2.0-prompt-skill',
    },
    {
        key: 'ai-image-gen',
        name: 'AI 生图 · 分镜参考图',
        role: '首尾帧锚点 · 角色卡 · 封面图',
        badge: 'AI 生图·首尾帧/封面',
        engine: 'Seedream / 自定义生图模型 · @图片1 锚点',
        description: '按导演定调生成视觉统一的角色定妆照、Seedance 2.0 首尾帧锚点图、B-roll 插图与高点击封面，直入当前工程素材池',
        handoffSpec: '先由导演审校 ai-image-gen 技能，锁定画幅与无文字/无水印构图红线；若已连接生图通道则直接调用生成入池，否则输出影视级中文生图提示词',
        defaultProjectPrefix: 'AI生图分镜',
        needsMedia: false,
        hasStoryInput: true,
        category: 'generation',
        color: MONO_ACCENT,
        skillId: 'ai-image-gen',
        skillSource: 'Seedance Image Spec + Heliu Cinema',
    },
    {
        key: 'wechat-channels',
        name: '视频号抓取 Bot',
        role: '视频号搜索 · 解密 · 文案提取',
        badge: '视频号下载·文案提取',
        engine: 'GitHub · jiamu-wechat-channels-downloader-skill (MIT)',
        description: '按关键词搜索微信视频号公开视频，选定后自动下载解密可播放 MP4 直入当前工程素材池，并把完整口播文案提取到对话框方便拆解二创',
        handoffSpec: '先由导演审校 wechat-channels-downloader 技能，调用 edit_wechat_channels_search 返回候选列表供选片，选定后调用 edit_wechat_channels_download 解密入池并输出完整文案正文',
        defaultProjectPrefix: '视频号抓取',
        needsMedia: false,
        hasStoryInput: true,
        category: 'generation',
        color: MONO_ACCENT,
        skillId: 'wechat-channels-downloader',
        skillSource: 'jiamuAi/jiamu-wechat-channels-downloader-skill (MIT)',
    },
];

export const ALL_BOTS: readonly BotDef[] = [...CORE_BOTS, ...CREATOR_BOTS, ...GENERATION_BOTS];

export function getBotByKey(key: BotKey): BotDef {
    return ALL_BOTS.find(item => item.key === key) || CORE_BOTS[0];
}

export const BOT_RELAY_PRESETS: readonly BotRelayPreset[] = [
    {
        id: 'vlog-director-pro',
        title: '导演总控 · 口播 Vlog 精剪链',
        subtitle: '剪辑导演定调 → 净口 → 高光构图 → 精校字幕（人声优先）',
        steps: ['editorial-director', 'clean-filler', 'long-to-short', 'add-captions'],
    },
    {
        id: 'talking-head-pro',
        title: '课程讲解 · 小圆画布包装链',
        subtitle: '剪辑导演 → 净口 → 小圆画布小窗 → 字幕 → 降噪修音',
        steps: ['editorial-director', 'clean-filler', 'fredtalk-bot', 'add-captions'],
    },
];

export function buildRelayPipelinePrompt(steps: BotKey[], extraNote?: string, refUrl?: string): string {
    const normalizedSteps: BotKey[] = steps.includes('editorial-director')
        ? steps
        : ['editorial-director', ...steps];
    const bots = normalizedSteps.map(getBotByKey);
    const chainTitle = bots.map(b => b.name).join(' → ');
    const lines = [
        `帮我按「${chainTitle}」的顺序剪一下这条视频。`,
        '先由剪辑导演审片定调、给出分段剪辑方案（人声优先、风格首尾统一、不要塞不搭调 BGM 或突兀花哨动效），再依次落轨执行并复核。',
    ];
    if (refUrl?.trim()) {
        lines.push(`参考视频链接：${refUrl.trim()}`);
    }
    if (extraNote?.trim()) {
        lines.push(`补充要求：${extraNote.trim()}`);
    }
    return lines.join('\n');
}
