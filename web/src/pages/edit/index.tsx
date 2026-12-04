import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button, Input, Spin, message } from 'antd';
import {
    ArrowUp,
    Film,
    Link2,
    Paperclip,
    Pencil,
    Plug,
    Plus,
    Search,
    Trash2,
    Upload,
    X,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { WorkspacePage } from '@/components/layout/workspace-page';
import { AppModal } from '@/components/ui/product/app-modal';
import { BotMascot } from '@/components/edit/bot-mascot';
import {
    CORE_BOTS,
    CREATOR_BOTS,
    GENERATION_BOTS,
    type BotDef,
} from '@/components/edit/bot-relay-catalog';
import { useEffectiveConfig } from '@/stores/use-config-store';
import { stageEditOpeningFiles } from '@/lib/edit-opening-files';
import { captureUserScope, assertUserScope } from '@/lib/user-scope-guard';
import { clearLastEditingProjectId } from '@/components/layout/workspace-mode-switch';
import { createEditingProject, deleteEditingProject, getWechatChannelsStatus, listEditingProjects, renameEditingProject, type EditingProject } from '@/services/api/edit-projects';
import { getAgentHostStatus, getLocalCodexStatus } from '@/services/api/agent-assistant';
import { isWailsNativeShell } from '@/services/desktop-media-save';
import { EDIT_MEDIA_FILE_ACCEPT } from '@/services/edit-import-files';
import {
    chooseDesktopMediaFiles,
    hasDesktopNativeFilePicker,
    subscribeDesktopNativeFileDrop,
} from '@/services/desktop-native-drop';
import './edit-home.css';

const acceptedExtensions = new Set(EDIT_MEDIA_FILE_ACCEPT.split(','));
const projectDate = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'short', day: 'numeric' });

type AttachedMedia = {
    id: string;
    name: string;
    file?: File;
    localPath?: string;
};

function formatProjectDate(value: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : projectDate.format(date);
}

function fileNameFromPath(localPath: string): string {
    return localPath.split(/[\\/]/).pop() || localPath;
}

function isSupportedMediaName(name: string): boolean {
    const dot = name.lastIndexOf('.');
    return dot >= 0 && acceptedExtensions.has(name.slice(dot).toLowerCase());
}

export default function EditingProjectsPage() {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const [scope] = useState(() => captureUserScope());

    // Project create / rename / delete modals
    const [form, setForm] = useState<{ project?: EditingProject; operationId: string } | null>(null);
    const [deleting, setDeleting] = useState<EditingProject | null>(null);
    const [deletingBusy, setDeletingBusy] = useState(false);
    const [title, setTitle] = useState('');
    const [searchQuery, setSearchQuery] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    const aiConfig = useEffectiveConfig();
    const seedanceConnected = Boolean(aiConfig.videoModel && (aiConfig.videoModels || []).length > 0);
    const imageGenConnected = Boolean(aiConfig.imageModel && (aiConfig.imageModels || []).length > 0);

    // Hero composer state
    const [heroPrompt, setHeroPrompt] = useState('');
    const [heroMedia, setHeroMedia] = useState<AttachedMedia[]>([]);
    const [launching, setLaunching] = useState(false);
    const [launchError, setLaunchError] = useState('');
    const [dragging, setDragging] = useState(false);

    // Single-Bot Modal state
    const [activeBot, setActiveBot] = useState<BotDef | null>(null);
    const [wfMedia, setWfMedia] = useState<AttachedMedia[]>([]);
    const [wfRefUrl, setWfRefUrl] = useState('');
    const [wfStory, setWfStory] = useState('');
    const [wfFillerMode, setWfFillerMode] = useState<'natural' | 'tight'>('natural');
    const [wfAddCaptions, setWfAddCaptions] = useState(true);
    const [wfAspect, setWfAspect] = useState<'9:16' | '16:9'>('9:16');
    const [wfClipSeconds, setWfClipSeconds] = useState<'30' | '60' | '90'>('60');
    const [wfTrackSubject, setWfTrackSubject] = useState('自动锁定主讲人');
    const [wfCaptionStyle, setWfCaptionStyle] = useState('爆款黄字黑描边');
    const [wfTargetLang, setWfTargetLang] = useState('英语');
    const [wfTranslateMode, setWfTranslateMode] = useState<'bilingual' | 'target-only' | 'dub'>('bilingual');
    const [wfMusicMood, setWfMusicMood] = useState('温和低噪点缀');
    const [wfDragging, setWfDragging] = useState(false);

    const dragDepth = useRef(0);
    const launchRunning = useRef(false);
    const heroFileInput = useRef<HTMLInputElement>(null);
    const wfFileInput = useRef<HTMLInputElement>(null);
    const activeBotRef = useRef<BotDef | null>(null);
    activeBotRef.current = activeBot;

    const projects = useQuery({
        queryKey: ['editing-projects', scope.userScope, scope.epoch],
        queryFn: ({ signal }) => listEditingProjects(scope, signal),
    });
    const desktopRuntime = isWailsNativeShell();
    const hostStatus = useQuery({
        queryKey: ['assistant-host-status', scope.userScope],
        queryFn: ({ signal }) => getAgentHostStatus(signal),
        staleTime: 15_000,
        retry: false,
    });
    const codexStatus = useQuery({
        queryKey: ['assistant-local-codex-status', scope.userScope],
        queryFn: ({ signal }) => getLocalCodexStatus(signal),
        enabled: desktopRuntime,
        staleTime: 30_000,
        retry: false,
    });
    const wechatStatus = useQuery({
        queryKey: ['edit-home-wechat-channels-status'],
        queryFn: ({ signal }) => getWechatChannelsStatus(signal),
        staleTime: 30_000,
        retry: false,
    });

    const filteredProjects = useMemo(() => {
        const list = projects.data?.projects || [];
        const q = searchQuery.trim().toLowerCase();
        return q ? list.filter(item => item.title.toLowerCase().includes(q)) : list;
    }, [projects.data?.projects, searchQuery]);

    function appendAttachedPaths(paths: string[], target: 'hero' | 'bot') {
        const valid = paths.filter(p => isSupportedMediaName(fileNameFromPath(p)));
        if (!valid.length) {
            setLaunchError('请拖入或选择 MP4、MOV、WebM、MP3、WAV、M4A、PNG、JPG 等媒体文件。');
            return;
        }
        setLaunchError('');
        const additions: AttachedMedia[] = valid.map(localPath => ({
            id: crypto.randomUUID(),
            name: fileNameFromPath(localPath),
            localPath,
        }));
        if (target === 'bot') setWfMedia(prev => [...prev, ...additions]);
        else setHeroMedia(prev => [...prev, ...additions]);
    }

    function appendAttachedFiles(files: File[], target: 'hero' | 'bot') {
        const valid = files.filter(file => file.size > 0 && isSupportedMediaName(file.name));
        if (!valid.length) {
            setLaunchError('请选择有效的视频、音频或图片文件。');
            return;
        }
        setLaunchError('');
        const additions: AttachedMedia[] = valid.map(file => ({
            id: crypto.randomUUID(),
            name: file.name,
            file,
        }));
        if (target === 'bot') setWfMedia(prev => [...prev, ...additions]);
        else setHeroMedia(prev => [...prev, ...additions]);
    }

    useEffect(() => {
        return subscribeDesktopNativeFileDrop(({ paths }) => {
            if (!paths.length || launchRunning.current) return;
            const target = activeBotRef.current ? 'bot' : 'hero';
            appendAttachedPaths(paths, target);
        });
    }, []);

    async function pickMedia(target: 'hero' | 'bot') {
        if (hasDesktopNativeFilePicker()) {
            try {
                const paths = await chooseDesktopMediaFiles();
                if (paths && paths.length) appendAttachedPaths(paths, target);
                return;
            } catch {
                // Fallback cleanly to standard file input if native panel is unavailable
            }
        }
        const ref = target === 'bot' ? wfFileInput : heroFileInput;
        ref.current?.click();
    }

    function openProjectDialog(project?: EditingProject) {
        setTitle(project?.title || '未命名剪辑工程');
        setError('');
        setForm({ project, operationId: crypto.randomUUID() });
    }

    useEffect(() => {
        if (searchParams.get('mode') !== 'new') return;
        openProjectDialog();
        const next = new URLSearchParams(searchParams);
        next.delete('mode');
        setSearchParams(next, { replace: true });
    }, [searchParams, setSearchParams]);

    async function saveProjectDialog() {
        if (!form) return;
        setSaving(true);
        setError('');
        try {
            const project = form.project
                ? await renameEditingProject(form.project.id, title, scope)
                : await createEditingProject(title, form.operationId, scope);
            assertUserScope(scope);
            setForm(null);
            if (form.project) await projects.refetch();
            else navigate(`/editing/${encodeURIComponent(project.id)}`);
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : '工程保存失败');
        } finally {
            setSaving(false);
        }
    }

    async function launchProjectWithPayload(options: {
        projectTitle: string;
        media: AttachedMedia[];
        prompt?: string;
    }) {
        if (launchRunning.current) return;
        launchRunning.current = true;
        setLaunching(true);
        setLaunchError('');
        try {
            assertUserScope(scope);
            const cleanTitle = options.projectTitle.trim().slice(0, 150) || '未命名剪辑工程';
            const project = await createEditingProject(cleanTitle, crypto.randomUUID(), scope);
            assertUserScope(scope);
            const files = options.media.map(item => item.file).filter((f): f is File => Boolean(f));
            const localPaths = options.media.map(item => item.localPath).filter((p): p is string => Boolean(p));
            if (files.length || localPaths.length || options.prompt) {
                stageEditOpeningFiles(project.id, files, scope, {
                    localPaths,
                    prompt: options.prompt,
                    autoRun: Boolean(options.prompt),
                });
            }
            void projects.refetch();
            setActiveBot(null);
            setHeroPrompt('');
            setHeroMedia([]);
            setWfMedia([]);
            navigate(`/editing/${encodeURIComponent(project.id)}`);
        } catch (reason) {
            setLaunchError(reason instanceof Error ? reason.message : '无法新建并打开工程，请重试');
        } finally {
            launchRunning.current = false;
            setLaunching(false);
        }
    }

    function submitHero() {
        const text = heroPrompt.trim();
        if (!text && !heroMedia.length) {
            openProjectDialog();
            return;
        }
        const derivedTitle = heroMedia[0]?.name.replace(/\.[^.]+$/, '') || text.slice(0, 24) || '新创作工程';
        const effectivePrompt = text
            ? `请由总控剪辑导演全程统筹并直接联动完成到可交付成品（不要初剪后停下）：${text}\n【基础铁律】① 口播人声默认开启降噪与暖声修饰；② 所有音效必须柔和克制、严禁刺耳尖锐音效。`
            : '请由总控剪辑导演先分析我拖入的视频，再全程自动联动完成口播人声降噪修饰、清理停顿口误、生成精校中文字幕，并搭配柔和不刺耳的轻音效与克制的 Renoise 情绪动效，直接做到可交付的完整成品。';
        void launchProjectWithPayload({
            projectTitle: derivedTitle,
            media: heroMedia,
            prompt: effectivePrompt,
        });
    }

    function openBotModal(bot: BotDef) {
        setActiveBot(bot);
        setWfMedia([]);
        setWfRefUrl('');
        setWfStory('');
        setLaunchError('');
    }

    function buildBotPrompt(bot: BotDef): string {
        const skillAuditHeader = `【总控导演 Skill 审校指令】开工前请先调用 edit_read_bot_skill("${bot.skillId}") 读取「${bot.name}」的 GitHub 开源技能包（${bot.skillSource}）及已持久化调教的个人条款；先审片检查其中是否有不适合本片的默认规矩（有冲突请直接覆盖并简短说明），再结合底层原生引擎执行；若我后续说「以后都按这个来 / 调教这个 Bot」，请调用 edit_tune_bot_skill 写回升级。\n\n`;
        const body = (() => {
            switch (bot.key) {
                case 'editorial-director':
                    return `请由【剪辑导演 Bot】统筹全片：如果有多段混乱素材，第一步必须先调用 edit_batch_catalog_media 批量看懂每段画面内容，对照我的文案或叙事逻辑（如装修请按：毛坯现状→拆改→水电→泥瓦→木工→油漆→软装成品对比）调用 edit_organize_media_pool 重命名排序为 01→02→03 并标出废片，同步更新右侧素材池顺序；随后再按排好的顺序推进顺片粗剪、口播人声降噪修饰、净口删停顿口误、精准字幕与克制包装。${wfStory.trim() ? `\n文案与补充说明：${wfStory.trim()}` : ''}`;
                case 'clean-filler':
                    return `请由【净口 Bot】执行「口播去气口、清理口误与人声降噪修饰」：${wfFillerMode === 'natural' ? '保留句间约 0.3 秒自然呼吸，只清理明显长停顿、卡壳和重复口误' : '紧凑剪除停顿气口与重复口误，节奏干脆利落'}，并默认开启口播人声降噪与暖声修饰。${wfAddCaptions ? '清理完成后同步生成可逐句修改的中文字幕轨。' : '不需要自动加字幕。'}完成后请简短汇报删减了哪些段落。`;
                case 'viral-clone': {
                    const refPart = wfRefUrl.trim()
                        ? `爆款参考视频链接：${wfRefUrl.trim()}（请先导入并拆解它的节奏、镜头切点、花字风格和声音卡点）`
                        : '请先拆解我拖入的参考视频的节奏、分镜切点、花字样式与声音卡点';
                    return `请由【复刻 Bot】执行「爆款视频复刻」：${refPart}，然后套用到我的素材上生成完整时间线（口播默认降噪修饰，所有音效保持柔和不刺耳），所有素材与花字保留在媒体池里方便微调。`;
                }
                case 'long-to-short':
                    return `请由【高光 Bot】执行「长视频高光切片与视觉重构图」：先本机转录逐字稿并分析画面，人物追踪策略为「${wfTrackSubject}」，默认开启口播人声降噪修饰，提炼最有传播力的高光段落，裁剪成约 ${wfClipSeconds} 秒的 ${wfAspect} 成片切片，并加上同步字幕与自然转场。`;
                case 'short-film':
                    return `请由【导演 Bot】启动「AI 短片分镜工作流」，画幅 ${wfAspect}，先给出反套路分镜方案，再将旁白、温和配乐、画面素材和动态字幕全部编排入轨：${wfStory.trim() || '请帮我构思一个 30 秒高完播短视频脚本并给出分镜方案。'}`;
                case 'add-captions':
                    return `请由【字幕 Bot】执行「本机离线精校字幕」：识别词级时间戳并按语义自然断句，默认套用「${wfCaptionStyle}」样式，避开人物面部安全区并支持我直接逐句改字。`;
                case 'video-translate': {
                    const modeDesc = wfTranslateMode === 'bilingual'
                        ? `生成原语 + ${wfTargetLang} 双语字幕轨`
                        : wfTranslateMode === 'target-only'
                            ? `仅生成 ${wfTargetLang} 译文字幕轨`
                            : `生成原语 + ${wfTargetLang} 双语字幕轨，并同步生成 ${wfTargetLang} 配音轨（原声自动压低）`;
                    return `请由【译制 Bot】执行「视频翻译与配音」：先本机识别原语，三步反思翻译为${wfTargetLang}，${modeDesc}。`;
                }
                case 'pro-coder-vfx':
                    return `请由【引擎 Bot】像 Coder 一样调用专业视频工具链：先调用 edit_detect_pro_tools 扫描本机 Blender / After Effects / Manim 与内置代码动效引擎；若用户指定了 Blender 或 AE 且本机已安装，直接编写脚本（edit_run_blender / edit_run_after_effects）无头渲染并导入素材池；若本机尚未安装外置软件或需要快速程序化动效，直接调用 edit_run_code_motion 编写本地代码渲染高质感 MP4 片头/动效并放到时间线。${wfStory.trim() ? `\n创作需求：${wfStory.trim()}` : '\n默认需求：先汇报本机专业引擎连通状态，并为当前工程用代码渲染一段 3 秒极简高级黑白几何片头放入素材池。'}`;
                case 'music-bot':
                    return `请由【配乐 Bot】执行「温和低噪音效与克制配乐」：整体氛围选择「${wfMusicMood}」，严禁使用尖锐、金属、警报、高频刺耳音效，只选用柔和温暖的气音过渡或轻柔点缀（音量压在人声下方），口播人声保持降噪清晰（目标 -16 LUFS）。`;
                case 'fredtalk-bot':
                    return `请使用内置【小圆画布 · 讲台小窗】包装当前视频：先审片确认主题，调用 edit_apply_canvas_template 选择合适的小圆画布主题（黑板粉笔 / 深色蓝图 / 暖白板 / 奶油手账等 12 套本地高清画布）与讲台人物小窗排版，搭配开源中文字体、章节名片条与克制金句卡（口播默认降噪修饰，绝不加刺耳音效）。${wfStory.trim() ? `\n补充说明：${wfStory.trim()}` : ''}`;
                case 'eva-bot':
                    return `请由【EVA 节奏 Bot】执行高网感包装：按每 1.5–3 秒视觉节拍为当前视频编排主讲人圆角/圆环视窗平滑变形、酸柠黄高亮重点字卡与柔和低噪卡点音效（人声默认降噪修饰）。`;
                case 'renoise-bot':
                    return `请由【Renoise 动效 Bot】执行情绪与动效包装：在关键观点、情绪转折和金句处挂载原生 rn-* Canvas2D 情绪动效插件（胶片暖阳漏光、35mm 轻胶片颗粒、擦幕名片、脉冲标注或数据计数）并搭配柔和不刺耳的轻音效。`;
                case 'seedance-video':
                    return `请由【Seedance 2.0 · AI 生视频】按即梦 2.0 摄影指导规范执行（画幅 ${wfAspect}）：结合我提供的创意或参考图/参考视频，拆解分镜、四维运镜（推拉升降横移）并写清 @图片1/@视频1 锚点用法；若工作台已在「连接 AI」配置了 Seedance 2.0 / 视频模型，直接发起生成并把镜头归入素材池；若尚未配置 API Key，请输出可直接复制进即梦生成的完整中文 Seedance 2.0 提示词清单。${wfStory.trim() ? `\n画面创意与镜头需求：${wfStory.trim()}` : '\n默认需求：请结合我上传的参考素材（或帮我构思 3 个电影感雨夜空镜），输出标准 Seedance 2.0 分镜提示词与运镜方案。'}`;
                case 'ai-image-gen':
                    return `请由【AI 生图 · 分镜参考图】执行（画幅 ${wfAspect}）：按统一电影/视觉美学生成角色定妆照、Seedance 2.0 首尾帧锚点图（严禁带文字水印与边框，方便后续作 @图片1）、B-roll 插图或留白封面图；若工作台已在「连接 AI」配置生图模型，直接调用生成并放入当前素材池；若尚未配置生图 Key，请输出影视级中文生图提示词并提示我到「连接 AI」一键连接 Seedream。${wfStory.trim() ? `\n画面描述与风格要求：${wfStory.trim()}` : '\n默认需求：请结合当前视频主题，先给出 2~3 张视觉统一的分镜首帧图方案并准备生成。'}`;
                case 'wechat-channels':
                    return `请由【视频号抓取 Bot】按开源 jiamu-wechat-channels-downloader-skill 规范执行：先调用 edit_wechat_channels_search 搜索微信视频号公开视频，列出带序号、作者和简介的候选清单让我挑选；我选定后调用 edit_wechat_channels_download 自动下载解密直入当前工程素材池，并把提取到的完整口播文案正文直接发在聊天框（若未配置 DashScope 云转写则自动衔接本机离线转写 edit_transcribe）。${wfStory.trim() ? `\n我要搜索的视频号关键词/需求：${wfStory.trim()}` : '\n请先问我要搜哪个视频号关键词，或帮我检查 TikHub 密钥配置状态。'}`;
            }
        })();
        return `${skillAuditHeader}${body}`;
    }

    function submitBotWorkflow() {
        if (!activeBot) return;
        if (activeBot.needsMedia && !wfMedia.length) {
            setLaunchError(`请先拖入或选择要处理的视频/音频文件，再让「${activeBot.name}」开工。`);
            return;
        }
        if (activeBot.key === 'viral-clone' && !wfRefUrl.trim() && !wfMedia.length) {
            setLaunchError('请粘贴爆款参考视频链接，或拖入参考视频/你的素材。');
            return;
        }
        if (activeBot.key === 'short-film' && !wfStory.trim() && !wfMedia.length) {
            setLaunchError('请输入你想创作的短片主题、故事或脚本。');
            return;
        }
        const suffix = wfMedia[0]?.name.replace(/\.[^.]+$/, '') || wfStory.trim().slice(0, 18) || '新建';
        void launchProjectWithPayload({
            projectTitle: `${activeBot.defaultProjectPrefix} · ${suffix}`,
            media: wfMedia,
            prompt: buildBotPrompt(activeBot),
        });
    }

    function onDragEnter(event: DragEvent<HTMLElement>) {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        dragDepth.current++;
        setDragging(true);
    }

    function onDragLeave() {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setDragging(false);
    }

    function onDrop(event: DragEvent<HTMLElement>) {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        appendAttachedFiles(Array.from(event.dataTransfer.files), 'hero');
    }

    async function confirmDeleteProject() {
        if (!deleting) return;
        setDeletingBusy(true);
        try {
            await deleteEditingProject(deleting.id, scope);
            assertUserScope(scope);
            clearLastEditingProjectId(deleting.id);
            message.success(`已删除剪辑工程「${deleting.title}」`);
            setDeleting(null);
            await projects.refetch();
        } catch (reason) {
            message.error(reason instanceof Error ? reason.message : '删除剪辑工程失败');
        } finally {
            setDeletingBusy(false);
        }
    }

    const codexReady = desktopRuntime && codexStatus.data?.state === 'ready';
    const aiReady = codexReady || hostStatus.data?.available === true;
    const aiModelLabel = codexReady
        ? '本机 Codex · GPT-6 Sol'
        : (hostStatus.data?.model?.id || hostStatus.data?.model?.channelName || '');

    function renderBotCard(bot: BotDef) {
        return (
            <div
                key={bot.key}
                className="edit-home-bot-card"
                style={{ '--bot-color': bot.color } as React.CSSProperties}
                role="button"
                tabIndex={0}
                onClick={() => !launching && openBotModal(bot)}
                onKeyDown={event => {
                    if ((event.key === 'Enter' || event.key === ' ') && !launching) {
                        event.preventDefault();
                        openBotModal(bot);
                    }
                }}
            >
                <div className="edit-home-bot-avatar" aria-hidden="true">
                    <BotMascot id={bot.key} size={68} />
                </div>
                <div className="edit-home-bot-body">
                    <div className="edit-home-bot-head">
                        <div className="edit-home-bot-names">
                            <strong>{bot.name}</strong>
                            <span className="edit-home-bot-role">{bot.role}</span>
                        </div>
                    </div>
                    <p className="edit-home-bot-desc">{bot.description}</p>
                    <div className="edit-home-bot-meta">
                        <span className="edit-home-bot-badge">{bot.badge}</span>
                        <span className="edit-home-bot-engine">{bot.engine}</span>
                    </div>
                </div>
            </div>
        );
    }

    return <WorkspacePage className="edit-home" fluid sectionPage={false}>
        <div
            className={`edit-home-inner${dragging ? ' is-page-dragging' : ''}`}
            onDragEnter={onDragEnter}
            onDragLeave={onDragLeave}
            onDragOver={event => {
                if (!event.dataTransfer.types.includes('Files')) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = launchRunning.current ? 'none' : 'copy';
            }}
            onDrop={onDrop}
        >
            <header className="edit-home-topbar">
                <div className="edit-home-brand">
                    <img src="/brand/heliu-logo.png" alt="" className="edit-home-brand-logo" />
                    <strong>合流剪辑工作台</strong>
                    <Link
                        className={`edit-home-model-pill${aiReady ? ' is-ready' : ''}`}
                        to="/agents?returnTo=%2Fediting"
                        title={aiReady ? `当前 AI 模型：${aiModelLabel}` : '点击配置你的 AI 模型接口'}
                    >
                        <Plug size={13} aria-hidden="true" />
                        <span>{aiReady ? `AI 已就绪 · ${aiModelLabel || '已连接'}` : '配置 AI 模型（离线剪辑仍可用）'}</span>
                    </Link>
                </div>
                <div className="edit-home-actions">
                    <button type="button" className="edit-home-ai" onClick={() => openProjectDialog()} disabled={launching}>
                        <Plus size={16} aria-hidden="true" />新建剪辑项目
                    </button>
                </div>
            </header>

            <section className="edit-home-hero" aria-label="开始创作">
                <h1>今天想创作什么？</h1>
                <p className="edit-home-hero-sub">
                    拖入视频、说一句大白话，剪辑导演自动统筹降噪修音、去停顿、加字幕与柔和包装直到成片
                </p>

                <div className={`edit-home-composer${dragging ? ' is-dragging' : ''}`}>
                    <textarea
                        rows={3}
                        value={heroPrompt}
                        disabled={launching}
                        placeholder="例如：帮我分析这个视频，剪辑成成品……（拖入视频后直接发送，导演自动统筹全程）"
                        aria-label="今天想创作什么"
                        onChange={event => setHeroPrompt(event.target.value)}
                        onKeyDown={event => {
                            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                                event.preventDefault();
                                submitHero();
                            }
                        }}
                    />

                    {heroMedia.length > 0 ? (
                        <ul className="edit-home-attached" aria-label="已附加素材">
                            {heroMedia.map(item => (
                                <li key={item.id}>
                                    <Film size={13} aria-hidden="true" />
                                    <span title={item.name}>{item.name}</span>
                                    <button
                                        type="button"
                                        aria-label={`移除 ${item.name}`}
                                        onClick={() => setHeroMedia(prev => prev.filter(x => x.id !== item.id))}
                                    >
                                        <X size={12} aria-hidden="true" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    ) : null}

                    <div className="edit-home-composer-bar">
                        <div className="edit-home-composer-tools">
                            <button
                                type="button"
                                className="edit-home-import"
                                disabled={launching}
                                onClick={() => void pickMedia('hero')}
                            >
                                <Paperclip size={14} aria-hidden="true" />
                                添加视频/音频/图片
                            </button>
                            <span className="edit-home-composer-hint">支持拖入 4K 大视频 · 默认口播降噪修音 · 音效绝不刺耳</span>
                        </div>
                        <button
                            type="button"
                            className="edit-home-send"
                            disabled={launching}
                            onClick={submitHero}
                        >
                            {launching ? <Spin size="small" /> : <ArrowUp size={15} aria-hidden="true" />}
                            <span>{launching ? '正在进入工作台…' : heroPrompt.trim() || heroMedia.length ? '交给导演剪成片' : '新建空白项目'}</span>
                        </button>
                    </div>
                </div>

                <input
                    ref={heroFileInput}
                    type="file"
                    accept={EDIT_MEDIA_FILE_ACCEPT}
                    multiple
                    hidden
                    onChange={event => {
                        const files = Array.from(event.currentTarget.files || []);
                        event.currentTarget.value = '';
                        appendAttachedFiles(files, 'hero');
                    }}
                />
                {launchError && !activeBot ? <div className="edit-home-import-error"><p role="alert">{launchError}</p></div> : null}
            </section>

            {/* Core Specialist Bots */}
            <section className="edit-home-featured" aria-labelledby="edit-home-core-bots-title">
                <div className="edit-home-section-head">
                    <h2 id="edit-home-core-bots-title">剪辑导演与专项助手</h2>
                    <span className="edit-home-section-tip">平时直接拖视频发一句话交给导演即可；想单项精修时再点下方卡片</span>
                </div>
                <div className="edit-home-bots-grid">
                    {CORE_BOTS.map(renderBotCard)}
                </div>
            </section>

            {/* Creator Style Bots Shelf */}
            <section className="edit-home-featured" aria-labelledby="edit-home-creator-bots-title">
                <div className="edit-home-section-head">
                    <h2 id="edit-home-creator-bots-title">可选画面风格</h2>
                    <span className="edit-home-section-tip">需要指定特定视觉质感时，可直接点选或剪完后跟导演说「换这种风格」</span>
                </div>
                <div className="edit-home-bots-grid">
                    {CREATOR_BOTS.map(renderBotCard)}
                </div>
            </section>

            {/* Optional AI Image, Seedance 2.0 & WeChat Channels Extension Shelf */}
            <section className="edit-home-featured" aria-labelledby="edit-home-gen-bots-title">
                <div className="edit-home-section-head">
                    <h2 id="edit-home-gen-bots-title">可选扩展 · AI 生图 / Seedance 2.0 / 视频号抓取</h2>
                    <span className="edit-home-section-tip">需要补镜、即梦 Seedance 2.0 生视频或抓取微信视频号素材与文案时按需选用；在「连接 AI」配好后导演可自动调用</span>
                </div>
                <div className="edit-home-bots-grid">
                    {GENERATION_BOTS.map(renderBotCard)}
                </div>
            </section>

            <div className="edit-home-browse">
                <section className="edit-home-recents" aria-labelledby="edit-home-recent-title">
                    <div className="edit-home-recents-head">
                        <h2 id="edit-home-recent-title">我的项目</h2>
                        {(projects.data?.projects.length ?? 0) > 0 ? (
                            <label className="edit-home-search">
                                <Search size={14} aria-hidden="true" />
                                <input
                                    type="search"
                                    value={searchQuery}
                                    placeholder="搜索工程…"
                                    aria-label="搜索剪辑工程"
                                    onChange={event => setSearchQuery(event.target.value)}
                                />
                            </label>
                        ) : null}
                    </div>
                    {projects.isPending ? <div className="edit-home-recents-status" role="status"><Spin size="small" />正在读取工程</div> : null}
                    {projects.isError ? <div className="edit-home-recents-status"><p role="alert">{projects.error.message}</p><Button size="small" onClick={() => void projects.refetch()}>重试</Button></div> : null}
                    {!projects.isPending && !projects.isError && !projects.data?.projects.length ? (
                        <p className="edit-home-recents-status">还没有剪辑项目，拖入视频并说一句大白话即可交给导演开工</p>
                    ) : null}
                    {!projects.isPending && !projects.isError && Boolean(projects.data?.projects.length) && !filteredProjects.length ? (
                        <p className="edit-home-recents-status">没有匹配「{searchQuery}」的剪辑工程</p>
                    ) : null}
                    <ul className="edit-home-projects">
                        {filteredProjects.map(project => <li key={project.id} className="edit-home-project">
                            <Link to={`/editing/${encodeURIComponent(project.id)}`} aria-label={`打开剪辑工程「${project.title}」`} className="edit-home-project-link">
                                <span className="edit-home-project-icon"><Film size={17} aria-hidden="true" /></span>
                                <strong>{project.title}</strong>
                                <time dateTime={project.updatedAt}>{formatProjectDate(project.updatedAt)}</time>
                            </Link>
                            <div className="edit-home-project-actions">
                                <button type="button" aria-label={`重命名 ${project.title}`} title="重命名" onClick={() => openProjectDialog(project)}><Pencil size={15} aria-hidden="true" /></button>
                                <button type="button" aria-label={`删除 ${project.title}`} title="删除剪辑工程" onClick={() => setDeleting(project)}><Trash2 size={15} aria-hidden="true" /></button>
                            </div>
                        </li>)}
                    </ul>
                </section>
            </div>
        </div>

        {/* Dedicated Single-Bot Modal */}
        <AppModal
            title={
                activeBot ? (
                    <span className="edit-home-bot-modal-title">
                        <BotMascot id={activeBot.key} size={36} />
                        <span>
                            <strong>{activeBot.name}</strong>
                            <small>{activeBot.role} · {activeBot.engine}</small>
                        </span>
                    </span>
                ) : ''
            }
            open={Boolean(activeBot)}
            onCancel={() => { if (!launching) { setActiveBot(null); setLaunchError(''); } }}
            footer={null}
        >
            {activeBot ? (
                <div className="edit-home-wf-modal">
                    <p className="edit-home-wf-desc">{activeBot.description}</p>
                    <div
                        style={{
                            marginBottom: 12,
                            padding: '9px 12px',
                            borderRadius: 10,
                            border: '1px solid rgba(255,255,255,0.1)',
                            background: 'rgba(255,255,255,0.035)',
                            fontSize: 12,
                            lineHeight: 1.55,
                            color: 'rgba(244,244,245,0.82)',
                        }}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 3 }}>
                            <strong style={{ color: '#e4e4e7', fontWeight: 600 }}>GitHub 开源 Skill：{activeBot.skillSource}</strong>
                            <span style={{ fontSize: 11, color: '#d4f075', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
                                {activeBot.skillId}
                            </span>
                        </div>
                        <div style={{ color: 'rgba(244,244,245,0.62)' }}>
                            开工前由「剪辑导演」自动审校此 Skill 与当前素材是否冲突并覆盖不合适条款；剪辑时只需说一句「以后都按这个来」，导演即可持久化调教升级此 Skill（随时可一键还原原版）。
                        </div>
                    </div>

                    {activeBot.category === 'generation' ? (
                        <div
                            style={{
                                marginBottom: 12,
                                padding: '8px 12px',
                                borderRadius: 10,
                                border: '1px solid rgba(212,240,117,0.22)',
                                background: 'rgba(212,240,117,0.06)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 10,
                                fontSize: 12,
                            }}
                        >
                            <span style={{ color: 'rgba(244,244,245,0.88)' }}>
                                {activeBot.key === 'seedance-video'
                                    ? (seedanceConnected ? `已连接生视频模型：${aiConfig.videoModel}` : '未连接 Seedance 2.0 API（将先输出即梦可直接复制的提示词）')
                                    : activeBot.key === 'wechat-channels'
                                        ? (wechatStatus.data?.tikhubConfigured
                                            ? `已连接 TikHub（视频号搜索与解密就绪${wechatStatus.data.dashscopeConfigured ? ' · 含 DashScope 云转写' : ' · 转写走本机离线'}）`
                                            : '未配置 TikHub API Key（去「连接 AI」一键填入后即可搜视频号并下载解密提取文案）')
                                        : (imageGenConnected ? `已连接生图模型：${aiConfig.imageModel}` : '未连接生图 API（将先输出影视级中文生图提示词）')}
                            </span>
                            <Button
                                size="small"
                                type="link"
                                style={{ padding: 0, height: 'auto', color: '#d4f075', fontSize: 12 }}
                                onClick={() => { setActiveBot(null); navigate('/agents?returnTo=/editing'); }}
                            >
                                去「连接 AI」配置 →
                            </Button>
                        </div>
                    ) : null}

                    {activeBot.hasReferenceUrl ? (
                        <div className="edit-home-wf-field">
                            <label><Link2 size={14} aria-hidden="true" />粘贴爆款参考视频链接（可选，也可直接拖参考片）</label>
                            <Input
                                value={wfRefUrl}
                                placeholder="粘贴抖音 / B站 / YouTube 等公开视频链接…"
                                onChange={event => setWfRefUrl(event.target.value)}
                            />
                        </div>
                    ) : null}

                    {activeBot.hasStoryInput || activeBot.key === 'fredtalk-bot' ? (
                        <div className="edit-home-wf-field">
                            <label>
                                {activeBot.key === 'fredtalk-bot'
                                    ? '想讲解的主题或口播要点（可选，也可直接拖入原片）'
                                    : activeBot.key === 'wechat-channels'
                                        ? '视频号搜索关键词 / 作者名 / 二创要求'
                                        : '短片主题 / 故事创意 / 脚本'}
                            </label>
                            <Input.TextArea
                                rows={3}
                                value={wfStory}
                                placeholder={
                                    activeBot.key === 'fredtalk-bot'
                                        ? '写下你要讲的重点或直接拖入视频/录屏素材…'
                                        : activeBot.key === 'wechat-channels'
                                            ? '例如：搜索「Claude封号」视频号，帮我列出前 5 条，选定后下载解密并提取完整文案…'
                                            : '描述你想做的短片主题、风格、节奏或直接贴入文案脚本…'
                                }
                                onChange={event => setWfStory(event.target.value)}
                            />
                        </div>
                    ) : null}

                    <div
                        className={`edit-home-wf-drop${wfDragging ? ' is-dragging' : ''}`}
                        onDragOver={event => {
                            if (!event.dataTransfer.types.includes('Files')) return;
                            event.preventDefault();
                            setWfDragging(true);
                        }}
                        onDragLeave={() => setWfDragging(false)}
                        onDrop={event => {
                            if (!event.dataTransfer.types.includes('Files')) return;
                            event.preventDefault();
                            setWfDragging(false);
                            appendAttachedFiles(Array.from(event.dataTransfer.files), 'bot');
                        }}
                    >
                        <Upload size={18} aria-hidden="true" />
                        <div>
                            <strong>{activeBot.key === 'viral-clone' ? '拖入参考视频或你的实拍素材' : activeBot.key === 'short-film' ? '拖入参考图/素材（可选）' : '把视频或音频直接拖到这里'}</strong>
                            <small>桌面端走原生零拷贝极速导入，不卡顿</small>
                        </div>
                        <Button size="small" onClick={() => void pickMedia('bot')}>选择文件</Button>
                    </div>
                    <input
                        ref={wfFileInput}
                        type="file"
                        accept={EDIT_MEDIA_FILE_ACCEPT}
                        multiple
                        hidden
                        onChange={event => {
                            const files = Array.from(event.currentTarget.files || []);
                            event.currentTarget.value = '';
                            appendAttachedFiles(files, 'bot');
                        }}
                    />

                    {wfMedia.length > 0 ? (
                        <ul className="edit-home-attached">
                            {wfMedia.map(item => (
                                <li key={item.id}>
                                    <Film size={13} aria-hidden="true" />
                                    <span title={item.name}>{item.name}</span>
                                    <button type="button" aria-label={`移除 ${item.name}`} onClick={() => setWfMedia(prev => prev.filter(x => x.id !== item.id))}>
                                        <X size={12} aria-hidden="true" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    ) : null}

                    {activeBot.key === 'clean-filler' ? (
                        <div className="edit-home-wf-options">
                            <div className="edit-home-wf-pills">
                                <span>清理力度：</span>
                                <button type="button" aria-pressed={wfFillerMode === 'natural'} onClick={() => setWfFillerMode('natural')}>自然保留呼吸</button>
                                <button type="button" aria-pressed={wfFillerMode === 'tight'} onClick={() => setWfFillerMode('tight')}>紧凑去气口</button>
                            </div>
                            <label className="edit-home-wf-check">
                                <input type="checkbox" checked={wfAddCaptions} onChange={event => setWfAddCaptions(event.target.checked)} />
                                <span>清理后同步生成可编辑中文字幕轨</span>
                            </label>
                        </div>
                    ) : null}

                    {activeBot.key === 'long-to-short' ? (
                        <div className="edit-home-wf-options">
                            <div className="edit-home-wf-pills">
                                <span>人物锁定：</span>
                                {['自动锁定主讲人', '左侧人物居中', '右侧人物居中', '多人智能切换'].map(mode => (
                                    <button key={mode} type="button" aria-pressed={wfTrackSubject === mode} onClick={() => setWfTrackSubject(mode)}>{mode}</button>
                                ))}
                            </div>
                            <div className="edit-home-wf-pills">
                                <span>画幅：</span>
                                <button type="button" aria-pressed={wfAspect === '9:16'} onClick={() => setWfAspect('9:16')}>9:16 竖屏</button>
                                <button type="button" aria-pressed={wfAspect === '16:9'} onClick={() => setWfAspect('16:9')}>16:9 横屏</button>
                                <span style={{ marginLeft: 8 }}>单条时长：</span>
                                {(['30', '60', '90'] as const).map(sec => (
                                    <button key={sec} type="button" aria-pressed={wfClipSeconds === sec} onClick={() => setWfClipSeconds(sec)}>约 {sec} 秒</button>
                                ))}
                            </div>
                        </div>
                    ) : null}

                    {activeBot.key === 'short-film' ? (
                        <div className="edit-home-wf-options">
                            <div className="edit-home-wf-pills">
                                <span>画幅：</span>
                                <button type="button" aria-pressed={wfAspect === '16:9'} onClick={() => setWfAspect('16:9')}>16:9 横屏电影</button>
                                <button type="button" aria-pressed={wfAspect === '9:16'} onClick={() => setWfAspect('9:16')}>9:16 竖屏短剧</button>
                            </div>
                        </div>
                    ) : null}

                    {activeBot.key === 'add-captions' ? (
                        <div className="edit-home-wf-options">
                            <div className="edit-home-wf-pills">
                                <span>字幕样式：</span>
                                {['爆款黄字黑描边', '电影黑底白字', '律动重音字幕', '极简毛玻璃白字'].map(style => (
                                    <button key={style} type="button" aria-pressed={wfCaptionStyle === style} onClick={() => setWfCaptionStyle(style)}>{style}</button>
                                ))}
                            </div>
                        </div>
                    ) : null}

                    {activeBot.key === 'video-translate' ? (
                        <div className="edit-home-wf-options">
                            <div className="edit-home-wf-pills">
                                <span>目标语言：</span>
                                {['英语', '中文', '日语', '韩语'].map(lang => (
                                    <button key={lang} type="button" aria-pressed={wfTargetLang === lang} onClick={() => setWfTargetLang(lang)}>{lang}</button>
                                ))}
                            </div>
                            <div className="edit-home-wf-pills">
                                <span>输出方式：</span>
                                <button type="button" aria-pressed={wfTranslateMode === 'bilingual'} onClick={() => setWfTranslateMode('bilingual')}>双语字幕</button>
                                <button type="button" aria-pressed={wfTranslateMode === 'target-only'} onClick={() => setWfTranslateMode('target-only')}>仅译文字幕</button>
                                <button type="button" aria-pressed={wfTranslateMode === 'dub'} onClick={() => setWfTranslateMode('dub')}>双语字幕 + 译文配音</button>
                            </div>
                        </div>
                    ) : null}

                    {activeBot.key === 'music-bot' ? (
                        <div className="edit-home-wf-options">
                            <div className="edit-home-wf-pills">
                                <span>音乐氛围：</span>
                                {['轻快科技律动', '温暖 Lo-Fi 叙事', '阳光 Vlog 节拍', '悬念推进脉冲', '仅加卡点音效'].map(mood => (
                                    <button key={mood} type="button" aria-pressed={wfMusicMood === mood} onClick={() => setWfMusicMood(mood)}>{mood}</button>
                                ))}
                            </div>
                        </div>
                    ) : null}

                    {launchError ? <p role="alert" className="edit-home-wf-error">{launchError}</p> : null}

                    <div className="edit-home-wf-footer" style={{ justifyContent: 'flex-end', gap: 8 }}>
                        <Button disabled={launching} onClick={() => { setActiveBot(null); setLaunchError(''); }}>取消</Button>
                        <Button type="primary" loading={launching} onClick={submitBotWorkflow}>
                            让 {activeBot.name} 开工
                        </Button>
                    </div>
                </div>
            ) : null}
        </AppModal>

        <AppModal title={form?.project ? '重命名剪辑工程' : '新建剪辑项目'} open={Boolean(form)} onCancel={() => { if (!saving) setForm(null); }}
            onOk={() => void saveProjectDialog()} confirmLoading={saving} okText={form?.project ? '保存' : '创建并进入剪辑'} cancelText="取消">
            <Input autoFocus maxLength={150} value={title} onChange={event => setTitle(event.target.value)} onPressEnter={() => void saveProjectDialog()} placeholder="工程名称" />
            {error ? <p role="alert" className="mt-2 text-sm text-destructive">{error}</p> : null}
        </AppModal>

        <AppModal title="删除剪辑工程" open={Boolean(deleting)} onCancel={() => { if (!deletingBusy) setDeleting(null); }}
            onOk={() => void confirmDeleteProject()} confirmLoading={deletingBusy} okText="确认删除" cancelText="取消"
            okButtonProps={{ danger: true }}>
            <p className="text-sm text-[var(--muted-foreground)]">确认删除剪辑工程「{deleting?.title}」吗？删除后该工程及其关联草稿、时间线与工程内素材将不可恢复。</p>
        </AppModal>
    </WorkspacePage>;
}
