const publicLink = /https:\/\/[^\s<>"'「」『』“”‘’。，、！？；（）［］【】]+/gu;

export function explicitReferenceLink(text, requested) {
  if (typeof text !== 'string' || typeof requested !== 'string') return false;
  const normalize = value => {
    try {
      const result = new URL(value.replace(/[),.!;]+$/, ''));
      if (result.protocol !== 'https:' || result.username || result.password) return '';
      result.hash = '';
      return result.href;
    } catch { return ''; }
  };
  const target = normalize(requested);
  return Boolean(target) && [...text.matchAll(publicLink)].some(([url]) => normalize(url) === target);
}

export function editAttachmentGuidance(media) {
  const files = media.filter(item => item.editFile && (item.kind === 'video' || item.kind === 'audio'))
    .map(({ name, kind, editFile }) => ({ name, kind, file: editFile }));
  if (!files.length) return '';
  return [
    '当前轮附件已由工作台放进当前工程的媒体池。下面的 file 是可直接传给剪辑工具的工程相对路径。',
    JSON.stringify(files),
    '用户要求拆解这次上传的视频时，用附件的 file 调用 edit_analyze_reference，并按需要调用 edit_view 看原素材。先用附件取证，不要把空的链接栏当作缺少素材，也不要用时间线上已有的旧视频代替附件。音视频详情用 edit_media_info。',
  ].join('\n');
}

export function localReferenceAttachment(text, media) {
  if (media.length !== 1 || media[0].kind !== 'video' || !media[0].editFile) return null;
  if (typeof text !== 'string' || !/(?:拆解|分析)/u.test(text) || !/(?:参考片|参考视频|录屏|附件)/u.test(text)) return null;
  if ([...text.matchAll(publicLink)].length) return null;
  const task = text.replace(/(?:不改(?:动)?|别动|不要改(?:动)?)(?:工程|时间线)/gu, '');
  if (/(?:复刻|模仿|套用|生成|替换|制作|导出|剪辑成|做成|落轨|时间线|逐帧|逐字|转写|画面内容|字体|花字)/u.test(task)) return null;
  return media[0];
}

function referenceTime(seconds) {
  const ms = Math.round(seconds * 1000);
  const mins = Math.floor(ms / 60_000);
  const secs = (ms % 60_000 / 1000).toFixed(3).padStart(6, '0');
  return `${String(mins).padStart(2, '0')}:${secs}`;
}

export function formatReferenceAnalysis(result) {
  const { source, coverage, styleProfile: profile, evidence } = result;
  const cuts = evidence.transitionCandidates;
  const sound = evidence.soundAlignment;
  const strongest = [...cuts].sort((a, b) => b.score - a.score).slice(0, 8).sort((a, b) => a.time - b.time);
  const rows = [
    `已在本机拆解你附上的录屏，扫描到 **${referenceTime(coverage.analyzedSeconds)}**${coverage.complete ? '（全片）' : `，源文件总长 ${referenceTime(source.duration)}`}。`,
    `- **镜头节奏**：检测到 ${coverage.shotCandidates - 1} 处画面变化候选。开头第一段约 ${profile.openingShotSeconds.toFixed(2)} 秒，候选镜头的中位时长约 ${profile.typicalShotSeconds.toFixed(2)} 秒。`,
    strongest.length ? `- **画面变化较明显的时点**：${strongest.map(cut => referenceTime(cut.time)).join('、')}。这些时点可用于复核直切、闪白或快速运动。` : '- **画面变化**：当前检测阈值下没有明显切点。',
    source.hasAudio ? `- **声音卡点**：混合音轨检测到 ${profile.audio.onsetCount} 个声音起点，${profile.cutsNearAudioOnsets} 个画面变化出现在声音起点前后 0.12 秒内。${sound.length ? `例如 ${sound.slice(0, 6).map(hit => `${referenceTime(hit.cut)}（声音 ${referenceTime(hit.audioOnset)}）`).join('、')}。` : ''}` : '- **声音卡点**：这条录屏没有可读取的音轨。',
    '这些时点由本机测得。具体转场、字体和声音来源仍需逐镜核对。本轮时间线没有改动。',
  ];
  return rows.join('\n\n');
}

export const nativeEditorAgentTools = Object.freeze([
  {
    name: 'edit_import_reference_link', label: '素材采集师 · 导入视频链接', action: 'import-public-video',
    description: '用本机 yt-dlp 将用户本轮给出的可用 HTTPS 单视频导入当前工程媒体池，保留来源。导入不自动写入画面轨。用于参考时，之后用 edit_analyze_reference 分析实际素材，不要把参考原片当成用户的成片。',
    properties: { url: { type: 'string', minLength: 10, maxLength: 2048 } }, required: ['url'],
  },
  {
    name: 'edit_analyze_reference', label: '参考片分析师 · 拆解参考片', action: 'reference-analysis', readOnly: true,
    description: '按 REA Video 思路用本机从参考视频提取镜头边界、节奏和音频证据。拆解本轮附件时直接传入附件的 editFile，其他素材用 edit_media_pool 的 file 或素材采集师返回的 result.file。再用 edit_view 补看标出的关键帧，用识别到的证据安排自己的字幕、运镜、转场或音效，未知项留空。',
    properties: { file: { type: 'string', minLength: 1, maxLength: 1024 } }, required: ['file'],
  },
  {
    name: 'edit_narration_voices', label: '配音师 · 查看音色', action: 'narration/voices', readOnly: true,
    description: '查看萌样本机配音音色。普通话广播男声用 engine=local、voice=Uncle_Fu。只有用户明确要求使用 VoiceStudio 本身时才查询它的独立服务。',
    properties: { engine: { type: 'string', enum: ['auto', 'local', 'voicestudio', 'macos'] } },
  },
  {
    name: 'edit_generate_narration', label: '配音师 · 生成旁白', action: 'narration/generate',
    description: '把用户给出的旁白文案，或用户授权本轮撰写的文案，合成为实际 WAV，加入当前工程媒体池。普通话广播男声用 engine=local、voice=Uncle_Fu，由萌样本机生成。前一轮 VoiceStudio 的许可提示不妨碍继续用萌样本机音色。使用返回的 result.file 和实际时长，通过 edit_assemble_timeline 的 audioClips 写入可编辑旁白轨 54。试听或只生成音频时停在媒体池。',
    properties: {
      text: { type: 'string', minLength: 1, maxLength: 650 },
      voice: { type: 'string', maxLength: 128 },
      engine: { type: 'string', enum: ['auto', 'local', 'voicestudio', 'macos'] },
      speed: { type: 'number', minimum: 0.75, maximum: 1.3 },
    },
    required: ['text'],
  },
  {
    name: 'edit_sensory_inspect', label: '感官神经 · 眼耳并行审片体检', action: 'native/sensory-inspect', readOnly: true,
    description: '像人眼与人耳一样先看清并听懂当前素材：客观提取画面的亮度、饱和度、色温偏向、多场景光影变化度（判断是单机位口播还是多场景日常 Vlog）以及原声响度、人声密度、停顿分布，并给出建议片型与默认《审美定调单》。剪辑开工前必须先调用本工具，绝不盲剪。',
    properties: {},
  },
  {
    name: 'edit_set_taste_brief', label: '精神中枢 · 落盘审美定调单', action: 'native/taste-brief',
    description: '在动手落轨剪辑前，先由总控大脑确立并保存本片的《审美定调单（Taste Brief）》：锁定片型气质、配乐策略（口播默认 none 禁止乱塞不搭 BGM）、音效克制度（杜绝刺耳和堆砌）、开源高审美字体（思源宋体/霞鹜文楷/思源黑体/得意黑，告别永远默认第一套）、电影无框字幕版式、真实物理胶片 3D LUT（Kodak 2383 / Fuji Classic / Kodak Gold / 清透人像 / 纪实黑白）、剪辑呼吸感以及特效/音效硬性预算上限。',
    properties: {
      genre: { type: 'string', enum: ['talking-head-editorial', 'vlog-cinema', 'vlog-japanese', 'docu-essay', 'energetic-lifestyle'] },
      musicPolicy: { type: 'string', enum: ['none', 'breathe-in', 'whisper-bed'] },
      sfxRestraint: { type: 'string', enum: ['off', 'minimal-warm', 'rhythmic-soft'] },
      typography: { type: 'string', enum: ['source-han-sans', 'source-han-serif', 'lxgw-wenkai', 'smiley-sans'] },
      captionLayout: { type: 'string', enum: ['cinema-minimal', 'editorial-subtle', 'clean-pill'] },
      filmLut: { type: 'string', enum: ['none', 'editorial-clean', 'kodak-2383', 'fuji-classic', 'kodak-gold', 'monochrome-cinema'] },
      pacingStyle: { type: 'string', enum: ['tight-speech', 'vlog-breathing', 'cinema-contemplative'] },
      voiceEnhance: { type: 'string', enum: ['natural', 'studio-close', 'broadcast', 'off'] },
      maxEffects: { type: 'integer', minimum: 0, maximum: 12, description: '若用户按秒指定了较多卡片/动效，可抬升上限（默认 6，最多 12），避免与审美审计冲突。' },
      maxSfx: { type: 'integer', minimum: 0, maximum: 12, description: '若用户按秒指定了较多柔和音效，可抬升上限（默认 6，最多 12），避免与审美审计冲突。' },
      rationale: { type: 'string', maxLength: 420, description: '用 1-2 句大白话说明为什么给这条片子定这个调，以及主动舍弃了哪些会毁掉高级感的干扰元素。' },
    },
    required: ['genre'],
  },
  {
    name: 'edit_find_matched_sfx', label: '听觉神经 · 声学指纹定向选音', action: 'native/matched-sfx', readOnly: true,
    description: '禁止盲选列表第 1 个音效！按情绪（warm-whoosh / soft-air / gentle-accent / ambient-swell / room-tone）从经过真实物理频谱与起音陡度体检的音效索引库中，定向检索最柔和贴合、绝不刺耳、绝不“突”一声突兀的声学素材，返回精确的 warmthScore、频谱重心 Hz 与推荐音量（≤0.14）。',
    properties: {
      mood: { type: 'string', enum: ['warm-whoosh', 'soft-air', 'gentle-accent', 'ambient-swell', 'room-tone'] },
      minWarmth: { type: 'number', minimum: 55, maximum: 95 },
      maxCentroidHz: { type: 'number', minimum: 200, maximum: 2800 },
      maxDurationSec: { type: 'number', minimum: 0.1, maximum: 30 },
      limit: { type: 'integer', minimum: 1, maximum: 10 },
    },
    required: ['mood'],
  },
  {
    name: 'edit_aesthetic_audit', label: '审美监制 · 独立一票否决复审', action: 'native/aesthetic-audit', readOnly: true,
    description: '成片交付前的强制审美监制关卡：自动核查是否先立定调单、特效与音效是否超出克制预算（严禁塞几十个无效特效凑数）、是否存在高频刺耳或音量超标音效、纯口播是否误加不搭 BGM、人声降噪修饰是否开启、Vlog 是否保留呼吸感与字幕是否重叠。只要 blockers 不为空，必须先返修通过再向用户交付！',
    properties: {},
  },
  {
    name: 'edit_voice_enhance', label: '声学修音师 · 口播降噪/远麦去混响与暖声修饰', action: 'native/voice-enhance',
    description: '为当前工程的所有口播主轨设置原生 FFmpeg 人声降噪与声音修饰链（高通去低频轰鸣 + FFT 降噪 + 房间混响门限 + 240Hz 去箱声 + 3.2kHz 清晰度提亮 + 暖声柔化压缩 + -16 LUFS 播客响度标准化），并且自动烘焙进无缝预览流让用户在预览阶段即可实时听见修音效果！当录音离麦较远、有回声或底噪明显时，务必选择 studio-close（远麦去混响·近场播客声）。',
    properties: {
      mode: { type: 'string', enum: ['natural', 'studio-close', 'broadcast', 'off'], description: 'natural=自然降噪修饰，studio-close=远麦去混响·近场播客声（录音距离远/有房间回声/底噪大首选！），broadcast=深度播音室质感，off=关闭。' },
    },
    required: ['mode'],
  },
  {
    name: 'edit_apply_canvas_template', label: '画布包装师 · 套用小圆画布主题', action: 'native/canvas-template',
    description: '给课程、知识讲解或人物小窗视频一键套用内置的 12 套开源「小圆画布（xycut-huabu MIT）」高级视觉画布：支持讲台人物小窗（layout=window，自动铺上高分辨率画布底板并把讲师放进精致圆角画框）或全屏主题包装（layout=presenter），自动同步匹配的开源字体与高对比字幕配色；传 themeId="none" 可关闭恢复原片全屏。',
    properties: {
      themeId: {
        type: 'string',
        enum: ['none', 'chalkboard', 'blueprint-dark', 'motion-whiteboard', 'cream-journal', 'forest-green', 'charcoal-blue', 'tech-purple', 'lilac-neon', 'navy-pink', 'whiteboard-warm', 'illust-fun', 'pop-fun'],
        description: 'chalkboard=黑板粉笔课程、blueprint-dark=深色工程蓝图、motion-whiteboard=极客白板流、cream-journal=奶油手账人文、forest-green=森系绿白科普、charcoal-blue=炭黑电光蓝AI实战、tech-purple=暗紫科技、lilac-neon=淡紫荧光、navy-pink=藏青亮粉、whiteboard-warm=护眼暖白板、illust-fun=晴空插画、pop-fun=活力娱乐、none=关闭画布恢复原片。',
      },
      layout: { type: 'string', enum: ['window', 'presenter'], description: 'window=讲台人物小窗（左主内容区 + 右/左下讲师画框），presenter=全屏原片 + 主题边框与配色字幕。' },
      windowPosition: { type: 'string', enum: ['right', 'left', 'bottom-right'], description: '人物小窗停靠位置，默认 right。' },
      coverTitle: { type: 'string', maxLength: 48, description: '可选：画布主视觉区常驻课程主标题（短句，≤16字为佳）。' },
      coverSubtitle: { type: 'string', maxLength: 64, description: '可选：主标题上方的课程小标签或章节副标题。' },
    },
    required: ['themeId'],
  },
  {
    name: 'edit_detect_pro_tools', label: '引擎探测 · 扫描本机 AE / Blender / 代码引擎', action: 'native/pro-tools/detect', readOnly: true,
    description: '像 Coder 一样先探测本机已安装的专业视频创作引擎：扫描 Blender (bpy 3D)、Adobe After Effects (aerender & ExtendScript .jsx)、DaVinci Resolve、Manim 以及内置 100% 离线的代码动效引擎（Node + VideoToolbox FFmpeg）。在调用 Blender/AE 前先调用本工具确认可用状态。',
    properties: {},
  },
  {
    name: 'edit_run_blender', label: 'Blender 3D · 无头脚本渲染入池', action: 'native/pro-tools/blender',
    description: '像 Coder 一样直接调用本机 Blender 后台无头渲染 3D 视频（如 3D 金属文字片头、摄像机环绕运镜、3D 几何背景），并自动将成品 MP4 导入当前工程素材池。可传自定义 Python(bpy) script（使用环境变量 HELIU_OUTPUT_PATH / HELIU_WIDTH / HELIU_HEIGHT / HELIU_FPS / HELIU_FRAMES / HELIU_TITLE），或直接选内置预设 preset。若本机未安装 Blender 会如实返回未安装提示。',
    properties: {
      script: { type: 'string', maxLength: 32000, description: '可选：自定义 Blender Python (bpy) 渲染脚本；留空时使用内置 3D 预设。' },
      preset: { type: 'string', enum: ['3d-monolith-title', '3d-orbital-ring'], description: '无自定义脚本时的内置 3D 预设。' },
      title: { type: 'string', maxLength: 48, description: '3D 片头主标题文字。' },
      outputName: { type: 'string', maxLength: 48 },
      label: { type: 'string', maxLength: 64 },
      duration: { type: 'number', minimum: 0.5, maximum: 20 },
      fps: { type: 'integer', minimum: 15, maximum: 60 },
      transparent: { type: 'boolean' },
    },
  },
  {
    name: 'edit_run_after_effects', label: 'After Effects · 脚本/aerender 渲染入池', action: 'native/pro-tools/after-effects',
    description: '像 Coder 一样调用本机 Adobe After Effects：支持 (1) mode="aerender" 对本机已有 .aep 工程指定合成后台无头渲染；(2) mode="jsx" 写入 ExtendScript (.jsx) 自动化脚本并驱动 AE 执行渲染（已注入 HELIU_OUTPUT_PATH / HELIU_WIDTH / HELIU_HEIGHT / HELIU_FPS / HELIU_DURATION），渲染完毕自动转码为零卡顿 MP4 导入当前工程素材池。',
    properties: {
      mode: { type: 'string', enum: ['aerender', 'jsx'] },
      aepPath: { type: 'string', maxLength: 512, description: 'aerender 模式：本地 .aep 工程绝对路径。' },
      compName: { type: 'string', maxLength: 128, description: 'aerender 模式：要渲染的合成名称。' },
      jsxScript: { type: 'string', maxLength: 32000, description: 'jsx 模式：ExtendScript 脚本内容。' },
      outputName: { type: 'string', maxLength: 48 },
      label: { type: 'string', maxLength: 64 },
      duration: { type: 'number', minimum: 0.5, maximum: 30 },
    },
    required: ['mode'],
  },
  {
    name: 'edit_run_code_motion', label: 'Remotion 4 代码动效 · 直接编写 React TSX 渲染入池', action: 'native/pro-tools/code-motion',
    description: '内置 Remotion 4 + React 19 代码视频引擎：支持 mode="remotion-tsx"（编写自定义 Remotion React TSX 场景，支持 FredTalk 2.5 规范与透明背景 transparentBackground=true，零黑屏）或 mode="manim"。渲染结果自动加入素材池供时间线 V2 落轨。',
    properties: {
      mode: { type: 'string', enum: ['remotion-tsx', 'ffmpeg-filter', 'node-frames', 'manim'] },
      code: { type: 'string', maxLength: 32000, description: 'remotion-tsx（导出 default React 组件，使用 remotion 的 AbsoluteFill/interpolate/useCurrentFrame/useVideoConfig）或 manim 模式的完整代码。' },
      transparentBackground: { type: 'boolean', description: 'true=输出 VP9 yuva420p 真透明 .webm 叠层；false=输出 30fps H.264 .mp4。' },
      ffmpegFilter: { type: 'string', maxLength: 8000 },
      sceneName: { type: 'string', maxLength: 64 },
      outputName: { type: 'string', maxLength: 48 },
      label: { type: 'string', maxLength: 64 },
      duration: { type: 'number', minimum: 0.5, maximum: 20 },
      fps: { type: 'integer', minimum: 15, maximum: 60 },
    },
    required: ['mode'],
  },
  {
    name: 'edit_search_fredtalk_catalog', label: 'FredTalk 2.5 组件库 · 检索 432 条组件与原生 Remotion 模板', action: 'native/fredtalk-catalog', readOnly: true,
    description: '检索本机已安装的 FredTalk 2.5 组件库（library/catalog.json 共 432 条已认可场景组件）并返回 8 套可一键渲染的原生 Remotion 4 FredTalk 场景模板（ft-op05-flip / ft-109-02-split / ft-102-03-gather / ft-hd02-handoff / ft-ex08-conclusion / ft-109-05-focus / ft-capsule-overlay / ft-108-callout）与 DESIGN.md 固定视觉规则。用户提到 FredTalk 时必须先调用本工具选型！',
    properties: {
      query: { type: 'string', maxLength: 120, description: '画面对象与动作关键词（如 对比 列表 流程 结论 反转 胶囊）。' },
      use: { type: 'string', maxLength: 40, description: '可选制作用途标签（如 explain / handoff / data / images）。' },
      limit: { type: 'integer', minimum: 1, maximum: 12 },
    },
  },
  {
    name: 'edit_browser_capture', label: '内置浏览器控制 · 打开网页并截取高清官网画面入池', action: 'native/browser-capture',
    description: '内置原生 macOS WebKit 浏览器控制工具（无需外部浏览器 MCP 即可直接联网控浏览器！）：打开任意公开 https 网页（如口播里提到的产品官网、价格页、GitHub 项目页、新闻页面），支持滚动 scrollY 与执行 JS 脚本高亮元素，自动套上高质感 macOS 毛玻璃浏览器窗口边框截取高清 PNG 并加入当前工程素材池。口播提到具体软件/网站/价格时优先调用本工具抓真实网页实证插进画面！',
    properties: {
      url: { type: 'string', minLength: 10, maxLength: 2048, description: '要打开并截图的公开 https 网址（如 https://www.typeless.com）。' },
      scrollY: { type: 'integer', minimum: 0, maximum: 12000, description: '截图前向下滚动的像素数，默认 0。' },
      waitMs: { type: 'integer', minimum: 400, maximum: 10000, description: '页面加载后等待渲染毫秒数，默认 1800。' },
      jsScript: { type: 'string', maxLength: 4000, description: '可选：截图前在页面执行的 JS（例如隐藏弹窗或高亮价格卡片）。' },
      frameStyle: { type: 'string', enum: ['macos-window', 'raw'], description: 'macos-window=带精致暗色 macOS 窗口框与域名栏（推荐），raw=裸网页截图。' },
      caption: { type: 'string', maxLength: 80, description: '可选：浏览器窗口底部的证据说明文字（如 Typeless 官网定价 $30/月）。' },
      label: { type: 'string', maxLength: 64, description: '素材池显示名称。' },
      outputName: { type: 'string', maxLength: 32 },
    },
    required: ['url'],
  },
  {
    name: 'edit_web_search_image', label: '联网搜图 · 检索高清免版权配图入池', action: 'native/web-image-search',
    description: '联网从 Openverse 与 Wikimedia Commons 免版权高清图库按关键词搜索贴合口播主题的实拍配图/插图，自动下载并加入当前工程素材池，可用于 B-roll 切镜或画中画补充，避免口播全程干巴巴一张脸。',
    properties: {
      query: { type: 'string', minLength: 2, maxLength: 120, description: '搜索关键词（英文或中英结合命中率最高，如 mechanical keyboard typing / studio microphone / laptop code）。' },
      label: { type: 'string', maxLength: 64 },
      outputName: { type: 'string', maxLength: 32 },
    },
    required: ['query'],
  },
  {
    name: 'edit_render_motion_card', label: 'Remotion 4 动效卡片 · 渲染 FredTalk 2.5 / 杂志级动效卡入池', action: 'native/motion-card',
    description: '内置 Remotion 4 + React 19 高审美动效渲染器（真 Alpha 透明叠层 + 30fps 硬件级 MP4）：支持两套精设计体系——(A) FredTalk 2.5 原生模板：ft-capsule-overlay（透明黑胶囊）、ft-108-callout（透明白浮卡）、ft-op05-flip（OP05 痛点3D翻面）、ft-109-02-split（暗窗侧移+右侧清单）、ft-102-03-gather（三卡汇聚展开）、ft-hd02-handoff（旧窗留位新窗接管）、ft-ex08-conclusion（双组收束大黑结论）、ft-109-05-focus（三行白卡+紫箭头逐行聚焦）；(B) 通用杂志模板：hook-pill / key-point（透明胶囊）、price-compare / feature-list / hero-stat / quote-editorial / chapter-outro（全屏卡）。支持 animated=true 渲染 30fps 动态视频并自动入素材池！',
    properties: {
      template: {
        type: 'string',
        enum: [
          'ft-capsule-overlay', 'ft-108-callout', 'ft-op05-flip', 'ft-109-02-split',
          'ft-102-03-gather', 'ft-hd02-handoff', 'ft-ex08-conclusion', 'ft-109-05-focus',
          'hook-pill', 'key-point', 'price-compare', 'hero-stat', 'feature-list', 'quote-editorial', 'chapter-outro',
        ],
        description: 'FredTalk 风格优先选用 ft-* 模板（ft-capsule-overlay / ft-108-callout 为透明叠层，其余 ft-* 为纯净白底全屏场景）；通用风格选用 hook-pill / key-point / feature-list / quote-editorial / chapter-outro。',
      },
      title: { type: 'string', maxLength: 80, description: '主标题。' },
      subtitle: { type: 'string', maxLength: 140, description: '副标题或说明。' },
      highlight: { type: 'string', maxLength: 32, description: 'FredTalk 专用：主标题中需要以高光紫（#8554E8/#D6BEFF）点亮的单个核心关键词。' },
      tag: { type: 'string', maxLength: 16, description: 'hook-pill / key-point 左侧小标签（如 01 / 02 / LIVE）。' },
      cta: { type: 'string', maxLength: 80, description: 'chapter-outro 互动按钮胶囊文案。' },
      footer: { type: 'string', maxLength: 80, description: 'chapter-outro 底部署名或开源地址（严禁二维码）。' },
      badge: { type: 'string', maxLength: 32, description: '顶部胶囊小标签（如 成本实测 / 核心结论）。' },
      accent: { type: 'string', maxLength: 16, description: '强调色十六进制（如 #d4f075 / #38bdf8 / #f59e0b）。' },
      theme: { type: 'string', enum: ['dark', 'paper'], description: 'dark=深色高级质感（默认），paper=米白杂志纸感。' },
      leftTitle: { type: 'string', maxLength: 40, description: 'price-compare 左侧标题。' },
      rightTitle: { type: 'string', maxLength: 40, description: 'price-compare 右侧标题。' },
      leftValue: { type: 'string', maxLength: 32, description: 'price-compare 左侧大数值（如 $30 / 月）。' },
      rightValue: { type: 'string', maxLength: 32, description: 'price-compare 右侧大数值（如 ¥0 开源）。' },
      leftItems: { type: 'array', maxItems: 5, items: { type: 'string', maxLength: 60 } },
      rightItems: { type: 'array', maxItems: 5, items: { type: 'string', maxLength: 60 } },
      items: { type: 'array', maxItems: 5, items: { type: 'string', maxLength: 80 }, description: 'feature-list 的条目列表。' },
      statValue: { type: 'string', maxLength: 24, description: 'hero-stat 的超大数字或关键词（如 ¥2,500/年）。' },
      statLabel: { type: 'string', maxLength: 80, description: 'hero-stat 下方结论说明。' },
      note: { type: 'string', maxLength: 120 },
      html: { type: 'string', maxLength: 24000, description: 'custom-html 模式的完整 HTML/CSS 片段。' },
      animated: { type: 'boolean', description: 'true=渲染 30fps 带电影缓入推进动效的 MP4；false=渲染超清 PNG。' },
      duration: { type: 'number', minimum: 1.5, maximum: 12, description: 'animated=true 时的时长（秒），默认 3.5。' },
      transparentBackground: { type: 'boolean', description: 'true=透明背景浮层卡片，适合叠加在画中画上不挡主体。' },
      label: { type: 'string', maxLength: 64 },
      outputName: { type: 'string', maxLength: 32 },
    },
    required: ['template'],
  },
  {
    name: 'edit_wechat_channels_search', label: '视频号搜索 · 按关键词查微信视频号候选视频', action: 'native/wechat-channels/search', readOnly: true,
    description: '基于开源 jiamu-wechat-channels-downloader-skill（MIT）：按关键词搜索微信视频号公开视频，返回带序号 index、作者 nickname、标题与 export_id 的候选列表。拿到列表后请展示给用户挑选第几条，再用选中的 export_id 调用 edit_wechat_channels_download。若返回未配置 TikHub API Key，请引导用户前往左侧「连接 AI → 视频号下载与文案提取」填入密钥。',
    properties: {
      keyword: { type: 'string', minLength: 1, maxLength: 120, description: '要搜索的视频号关键词或作者名（如 Claude封号 / AI剪辑）。' },
    },
    required: ['keyword'],
  },
  {
    name: 'edit_wechat_channels_download', label: '视频号下载 · 解密视频并提取文案直入素材池', action: 'native/wechat-channels/download',
    description: '基于开源 jiamu-wechat-channels-downloader-skill（MIT）：传入搜索结果中的 exportId，自动完成微信视频号原视频下载、自动解密为可播放 MP4、下载封面、导入当前工程素材池，并自动提取逐字文案（若已配 DashScope 自动云端转写；未配 DashScope 时可紧接着调用本机离线转写 edit_transcribe）。硬性规则：若返回了 transcriptMarkdown 文案正文，必须把完整文案正文直接回复到聊天框中，不可只发本地路径！',
    properties: {
      exportId: { type: 'string', minLength: 6, maxLength: 256, description: '搜索结果中用户选中的 export_id（如 export/UzFfBgAAxxx）。' },
      transcribe: { type: 'boolean', description: 'true=尝试转写提取文案（默认 true），false=只下载解密不转写。' },
      cover: { type: 'boolean', description: 'true=同时下载高清封面图入素材池（默认 true）。' },
    },
    required: ['exportId'],
  },
  {
    name: 'edit_batch_catalog_media', label: '看片场记 · 批量抽帧看懂全量素材', action: 'native/media-catalog', readOnly: true,
    description: '多素材剪辑（如 10～100 段混乱装修/Vlog/活动视频）必先调用的第一步！一次性批量扫描素材池全部视频/图片，输出带清晰编号 (#01, #02...) 的前/中/后三帧视觉接触表图片与时长/横竖屏/拍摄时间元数据。每批最多看 36 条（3 张接触表），若 hasMore=true 请用 nextBatchIndex 继续看完所有批次。绝不可不看画面就按原始文件名顺序乱剪！',
    properties: {
      batchIndex: { type: 'integer', minimum: 0, maximum: 20, description: '批次编号，默认 0（看 #01-#36）；若 hasMore=true 则依次传 1, 2...' },
      maxSheets: { type: 'integer', minimum: 1, maximum: 3, description: '每次最多返回几张接触表图片（每张 12 条素材），默认 3。' },
    },
  },
  {
    name: 'edit_organize_media_pool', label: '场记排序师 · 重命名 01→N 并按文案重排素材池', action: 'native/media-organize',
    description: '看完所有素材接触表后，立即调用本工具将混乱的素材池按文案或叙事逻辑（如装修：毛坯现状→拆改→水电→泥瓦→木工→油漆→软装成品对比）重新编号重命名（01_场景_景别、02_...）并实时重排工作台右侧「素材」池顺序，同时把拍地/剧烈晃动/糊片标为 usable=false（自动沉底标「废片_」）。若用户要求直接顺片粗剪，可传 autoAssembleRoughCut=true 直接按 01→02→03 顺序与建议裁切点铺上 V1 主轨！',
    properties: {
      storyArcSummary: { type: 'string', maxLength: 320, description: '一句话总结本次重排的叙事主线（如：按装修全流程与口播文案，将 28 段混乱素材重排为 6 大阶段，剔除 4 段晃动废片）。' },
      autoAssembleRoughCut: { type: 'boolean', description: 'true=重排素材池的同时立即按 01→02→03 顺序铺上 V1 粗剪主轨；false=先整理好素材池并向用户展示顺序清单等待确认。' },
      items: {
        type: 'array',
        maxItems: 200,
        items: {
          type: 'object',
          properties: {
            file: { type: 'string', description: '素材池中的原始相对路径，如 assets/library/xxx.mp4' },
            order: { type: 'integer', minimum: 1, maximum: 999, description: '重新排定的叙事顺序号（1, 2, 3...），废片可填 999' },
            newLabel: { type: 'string', maxLength: 64, description: '清晰易懂的中文新名称，如 01_毛坯现状_客厅全景 或 废片_镜头晃动' },
            sceneTag: { type: 'string', maxLength: 24, description: '所属章节/阶段标签，如 毛坯痛点 / 水电改造 / 木工吊顶 / 软装成品' },
            scriptLine: { type: 'string', maxLength: 120, description: '该镜头对应用户文案中的哪一句或哪一段' },
            usable: { type: 'boolean', description: 'true=保留采用，false=废片剔除' },
            reason: { type: 'string', maxLength: 120, description: '入选/排在这个位置或判为废片的简短理由' },
            suggestedTrim: {
              type: 'object',
              properties: {
                start: { type: 'number', minimum: 0 },
                end: { type: 'number', minimum: 0.2 },
              },
              required: ['start', 'end'],
            },
          },
          required: ['file', 'order', 'newLabel', 'usable'],
        },
      },
    },
    required: ['storyArcSummary', 'items'],
  },
  {
    name: 'edit_read_bot_skill', label: '导演审校 · 读取机器人 GitHub 技能包', action: 'native/bot-skills/read', readOnly: true,
    description: '总控剪辑导演在调度任一专职机器人（净口/高光/字幕/译制/复刻/配乐/引擎/小圆画布/短片导演/Renoise 动效）之前，先调用本工具读取该 Bot 当前挂载的 GitHub 开源 SKILL.md（含用户已持久化调教的个人条款）。导演需将其与当前视频真实画面/声音比对，一眼找出不适合本片的默认规矩并当次覆盖！支持传入 skillId 或 botKey（如 clean-filler-cut / highlight-shorts / caption-craft / video-translate-lingo / viral-clone-craft / audio-sound-craft / pro-coder-vfx / xycut-canvas-craft / renoise-creative-direction / renoise-motion-kit / editorial-director）。',
    properties: {
      skillId: { type: 'string', minLength: 2, maxLength: 64, description: '目标机器人技能 ID 或 botKey。' },
    },
    required: ['skillId'],
  },
  {
    name: 'edit_tune_bot_skill', label: '导演调教 · 持久化升级机器人技能包', action: 'native/bot-skills/tune',
    description: '当剪辑导演发现某个机器人的 GitHub 开源 Skill 有不适合用户习惯的条款、且用户明确要求「以后都按这个来 / 帮我调教这个 Bot 的技能 / 还原原版」时，调用本工具将新规则持久化写入该 Bot 的本地专属技能覆盖层（保留原版 GitHub 规范随时可一键 reset_default 还原）。',
    properties: {
      skillId: { type: 'string', minLength: 2, maxLength: 64, description: '要调教的机器人技能 ID 或 botKey。' },
      action: { type: 'string', enum: ['append_override', 'remove_override', 'reset_default'], description: 'append_override=新增或更新一条导演调教规则；remove_override=移除指定标题的调教规则；reset_default=一键还原为 GitHub 原版默认规范。' },
      ruleTitle: { type: 'string', maxLength: 80, description: '规则标题（如：口播默认停顿留 0.4s、访谈禁用强压限 BGM）。' },
      ruleContent: { type: 'string', maxLength: 2000, description: '具体的覆盖执行条款（清晰、可执行、带具体数值或红线）。' },
      reason: { type: 'string', maxLength: 260, description: '为什么这样调教（导演审美复盘理由）。' },
    },
    required: ['skillId', 'action'],
  },
]);

export const nativeEditorAgentGuidance = '三个专项助手是当前剪辑的内置工具。用户一句话包含链接、参考分析和旁白时，直接串联 edit_import_reference_link → edit_analyze_reference → edit_generate_narration → edit_assemble_timeline；前一步回执的 file 与 duration 可直接传给下一步。未指定音色时用配音工具默认音色。落轨只填明确需要的参数；拿到成功回执后简述实际结果，时间线会自动刷新。仅要求查看时间线时无需读项目源码或追加画面抽检。无需选技能、安装插件或另开应用。用户只要试听、拆解或查链接时，保留时间线。平台取不到、模型没有看懂或音频没生成时，按实际工具回执说明缺的环节。';
