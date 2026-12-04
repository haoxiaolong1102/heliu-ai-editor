import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { App, Button, Dropdown, Input, InputNumber, Spin } from 'antd';
import { Captions, ChevronLeft, Download, FolderOpen, Link2, Mic2, MoreHorizontal, PanelLeft, Plus, Redo2, RefreshCw, ScanLine, Scissors, SlidersHorizontal, Sparkles, Undo2 } from 'lucide-react';
import { createEditTimeline, getEditContext, listEditMaterials, listEditTimelines, listEditingProjects, openEditProject,
    readEditVisual, removeEditTimeline, renameEditTimeline, type EditLaunch, type EditTimeline, type EditTimelines } from '@/services/api/edit-projects';
import { handleSourceTranscriptRequest } from '@/services/api/edit-source-transcripts';
import type { AssistantImage, AssistantMedia } from '@/services/api/agent-assistant';
import { attachSavedEditMedia, prepareAssistantMedia } from '@/services/assistant-media';
import type { CanvasResourceReference } from '@/lib/canvas/canvas-resource-references';
import { CanvasAssistantSidebar } from '@/pages/canvas/canvas-assistant-sidebar';
import { useCanvasAssistant } from '@/pages/canvas/use-canvas-assistant';
import { EditAssets, type EditAssetsHandle } from './edit-assets';
import { EditCover } from './edit-cover';
import { EditProductions } from './edit-productions';
import { DonateTrigger, PostEditDonateToast } from '@/components/layout/donate-modal';
import { EDIT_TIMELINE_PANEL_ID, EditTimelineTabs } from './edit-timeline-tabs';
import { useUserStore } from '@/stores/use-user-store';
import { useThemeStore } from '@/stores/use-theme-store';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { captureUserScope, userScopeMatches } from '@/lib/user-scope-guard';
import { getEditingProject, renameEditingProject } from '@/services/api/edit-projects';
import { AppModal } from '@/components/ui/product/app-modal';
import { registerDesktopUpdatePreparation } from '@/services/desktop-update-preparation';
import { isWailsNativeShell } from '@/services/desktop-media-save';
import { clearLastEditingProjectId } from '@/components/layout/workspace-mode-switch';
import { isEditorAssetAction, isTrustedEditorMessage, readDroppedEditFiles, readDroppedEditPlacement, type EditAssetCommand, type EditImportPlacement } from '@/lib/edit-import-message';
import { subscribeDesktopNativeFileDrop } from '@/services/desktop-native-drop';
import { reportRemoteWorkbenchState } from '@/components/layout/desktop-remote-bridge';
import { takeEditOpeningPayload } from '@/lib/edit-opening-files';
import { EditWorkflowLibrary } from './edit-workflow-library';
import { CreativeBriefCard } from './creative-brief-card';
import { getCreativeBrief, updateCreativeBrief, type CreativeBrief } from '@/services/api/creative-brief';
import { ApiError } from '@/services/api/request';
import { HeliuNLEWorkspace, type HeliuNLEHandle } from '@/components/edit/heliu-nle/HeliuNLEWorkspace';
import './project.css';

const compositionSizes = [
    { key: 'landscape', label: '横屏 · 16:9', width: 1920, height: 1080 },
    { key: 'portrait', label: '竖屏 · 9:16', width: 1080, height: 1920 },
    { key: 'square', label: '正方形 · 1:1', width: 1080, height: 1080 },
    { key: 'classic', label: '经典 · 4:3', width: 1440, height: 1080 },
];

const editingActions = [
    { key: 'cut', label: '去停顿', icon: Scissors, prompt: '帮我剪掉当前口播视频中的明显停顿和气口，保留自然呼吸感。' },
    { key: 'captions', label: '加字幕', icon: Captions, prompt: '请识别当前工程的口播语音，生成带时间戳的中文字幕并加入字幕轨道。' },
    { key: 'voice', label: '配音', icon: Mic2, prompt: '用本机中文音色给这段文案配旁白，放进当前时间线。文案：' },
    { key: 'reference', label: '参考拆解', icon: ScanLine, prompt: '拆解这条参考视频，标出主要镜头、转场和声音配合的时间点。' },
    { key: 'link', label: '链接导入', icon: Link2, prompt: '把这个公开视频链接导入当前工程的媒体池。链接：' },
];

const STARTER_PROMPTS: Record<string, string> = {
    'clean-filler': '请先识别媒体池中口播视频的逐字稿与停顿气口，自动清理明显口误、重复句和多余停顿（保留自然呼吸感），完成后方便我直接导出或微调。',
    'viral-clone': '请先拆解我提供的爆款参考视频（节奏、分镜切点、花字样式与配乐卡点），再套用到我的素材上生成可逐项修改的成片时间线。',
    'long-to-short': '请结合逐字稿和画面分析当前长视频，提炼最有传播力的高光片段，剪成适合短视频平台的紧凑切片并加上同步字幕。',
    'short-film': '请帮我规划分镜、旁白、配乐、转场与动态字幕，把所需素材全部归入媒体池并编排成一条可逐段修改的 AI 短片。',
    'add-captions': '请使用本机语音识别为当前视频生成带精准时间戳的中文字幕轨，并套用清晰易读的字幕样式，方便我直接改字或导出。',
    'video-translate': '请先转录当前视频的原声，再翻译为目标语言并生成可编辑的双语/译文字幕轨（如我选择了配音则同步生成译文配音轨）。',
    'talking-head': '我准备剪一条口播视频，请先帮我检查媒体池素材，去掉明显停顿气口，并加上精准中文字幕和干净的视觉包装。',
    captions: '请识别当前工程的口播语音，生成带时间戳的中文字幕，并在重点句加上合适的动态花字。',
    reference: '请帮我拆解这条参考视频的镜头节奏、转场与声音卡点（我可以直接上传视频附件或贴公开链接）：',
    voiceover: '请帮我用本机中文音色给下面这段文案配旁白，并按节奏编排到时间线。文案：',
};

export default function EditProjectPage() {
    const { message } = App.useApp();
    const { projectId = '' } = useParams();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const userId = useUserStore(state => state.user?.id);
    const { theme, setTheme } = useThemeStore();
    const [scope] = useState(() => captureUserScope());
    const queryClient = useQueryClient();
    const [projectRailOpen, setProjectRailOpen] = useState(false);
    const [projectRename, setProjectRename] = useState('');
    const [renamingProject, setRenamingProject] = useState(false);
    const [projectRenameOpen, setProjectRenameOpen] = useState(false);
    const recentProjects = useQuery({ queryKey: ['editing-projects', scope.userScope, scope.epoch], enabled: projectRailOpen,
        queryFn: ({ signal }) => listEditingProjects(scope, signal) });
    const projectKey = ['editing-project', scope.userScope, scope.epoch, projectId] as const;
    const project = useQuery({ queryKey: projectKey,
        queryFn: ({ signal }) => getEditingProject(projectId, scope, signal) });
    const [loadedLaunch, setLaunch] = useState<EditLaunch | null>(null);
    const launch = loadedLaunch?.projectId === projectId ? loadedLaunch : null;
    const timelineKey = ['editing-timelines', scope.userScope, scope.epoch, projectId] as const;
    const timelines = useQuery({ queryKey: timelineKey, enabled: Boolean(launch),
        queryFn: ({ signal }) => listEditTimelines(projectId, scope, signal) });
    const creativeBriefKey = ['editing-creative-brief', scope.userScope, scope.epoch, projectId] as const;
    const creativeBrief = useQuery({ queryKey: creativeBriefKey, enabled: project.data?.id === projectId,
        queryFn: ({ signal }) => getCreativeBrief(projectId, scope, signal) });
    const [planningChoice, setPlanningChoice] = useState<{ projectId: string; active: boolean }>();
    const creativePlanning = planningChoice?.projectId === projectId ? planningChoice.active
        : Boolean(creativeBrief.data?.brief && creativeBrief.data.revision !== creativeBrief.data.confirmedRevision);
    const setCreativePlanning = useCallback((active: boolean) => setPlanningChoice({ projectId, active }), [projectId]);
    async function saveCreativeBrief(revision: number, change: { brief: CreativeBrief } | { confirm: true }) {
        await queryClient.cancelQueries({ queryKey: creativeBriefKey });
        try {
            const next = await updateCreativeBrief(projectId, revision, change, scope);
            if (!userScopeMatches(scope)) return;
            queryClient.setQueryData(creativeBriefKey, next);
            setCreativePlanning(!('confirm' in change));
        } catch (reason) {
            if (reason instanceof ApiError && reason.reason === 'creative_brief_conflict') {
                void creativeBrief.refetch();
                throw new Error('拍摄单已有新版。请查看最新内容，再提交修改。');
            }
            throw reason;
        }
    }
    const [timelineBusy, setTimelineBusy] = useState(false);
    const [timelineDialog, setTimelineDialog] = useState<{ action: 'rename' | 'remove'; timeline: EditTimeline }>();
    const [timelineTitle, setTimelineTitle] = useState('');
    const timelineRequest = useRef<symbol | null>(null);
    const pendingTimelineCreate = useRef<{ projectId: string; operationId: string } | undefined>(undefined);
    const currentProject = useRef(projectId);
    currentProject.current = projectId;
    const activeTimeline = launch ? timelines.data?.timelines.find(item => item.editId === launch.editId) : undefined;
    const [studioReady, setStudioReady] = useState(false);
    const [timelineTabsEditId, setTimelineTabsEditId] = useState('');
    const [inspectorState, setInspectorState] = useState<{ editId: string; open: boolean }>();
    const [historyState, setHistoryState] = useState<{ canUndo: boolean; canRedo: boolean }>({ canUndo: false, canRedo: false });
    const [exportReady, setExportReady] = useState(false);
    const [libraryReady, setLibraryReady] = useState(false);
    const [examplesOpen, setExamplesOpen] = useState(false);
    const [productionsOpen, setProductionsOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);
    const [revision, setRevision] = useState(0);
    const [compositionSize, setCompositionSize] = useState({ width: 0, height: 0 });
    const [customSize, setCustomSize] = useState({ width: 1920, height: 1080 });
    const [customSizeOpen, setCustomSizeOpen] = useState(false);
    const [savingSize, setSavingSize] = useState(false);
    const [sizeError, setSizeError] = useState('');
    const [editCommand, setEditCommand] = useState<EditAssetCommand>();
    const [assistantPrefill, setAssistantPrefill] = useState<{ id: string; text: string; autoRun?: boolean; focus?: boolean; kind?: 'specialist' | 'planning' }>();
    const importFiles = useCallback((files: File[], placement: EditImportPlacement = 'library') => {
        if (files.length && !timelineRequest.current) setEditCommand({ action: 'import-files', id: crypto.randomUUID(), files, placement });
    }, []);
    const importLocalPaths = useCallback((paths: string[], placement: EditImportPlacement = 'library') => {
        if (paths.length && !timelineRequest.current) setEditCommand({ action: 'import-local-paths', id: crypto.randomUUID(), paths, placement });
    }, []);
    useEffect(() => {
        if (!launch) return;
        return subscribeDesktopNativeFileDrop(({ paths }) => {
            importLocalPaths(paths, 'library');
        });
    }, [launch, importLocalPaths]);
    useEffect(() => {
        if (!launch || searchParams.get('examples') !== '1') return;
        setExamplesOpen(true);
        const next = new URLSearchParams(searchParams);
        next.delete('examples');
        setSearchParams(next, { replace: true });
    }, [launch, searchParams, setSearchParams]);
    const sizeRequests = useRef(new Map<string, { resolve: (size: { width: number; height: number }) => void; reject: (error: Error) => void; timeout: number }>());
    const formRef = useRef<HTMLFormElement>(null);
    const frameRef = useRef<HTMLIFrameElement>(null);
    const nativeNleRef = useRef<HeliuNLEHandle>(null);
    const launchRef = useRef(launch);
    launchRef.current = launch;
    const lastEditorRefresh = useRef<{ editId: string; revision: number } | null>(null);
    const editAssetsRef = useRef<EditAssetsHandle>(null);
    const visualRequests = useRef(new Map<string, { resolve: (selection: { playheadTime: number; clipIds: string[] }) => void; reject: (error: Error) => void; timeout: number }>());
    const visualSelection = useCallback(async () => {
        if (launch?.native && nativeNleRef.current) return nativeNleRef.current.getSelection();
        if (!launch || !frameRef.current?.contentWindow) throw new Error('剪辑编辑器尚未就绪');
        const requestId = crypto.randomUUID();
        return new Promise<{ playheadTime: number; clipIds: string[] }>((resolve, reject) => {
            const timeout = window.setTimeout(() => { visualRequests.current.delete(requestId); reject(new Error('读取播放位置超时，请重试')); }, 10_000);
            visualRequests.current.set(requestId, { resolve, reject, timeout });
            frameRef.current!.contentWindow!.postMessage({ type: 'beeftv:visual-context', editId: launch.editId, requestId }, launch.studioUrl);
        });
    }, [launch]);
    useEffect(() => () => {
        for (const pending of visualRequests.current.values()) { window.clearTimeout(pending.timeout); pending.reject(new Error('剪辑页面已切换')); }
        visualRequests.current.clear();
    }, [projectId, launch?.editId]);
    const updateRequests = useRef(new Map<string, { resolve: () => void; reject: (error: Error) => void; timeout: number }>());
    const frameName = `beeftv-edit-${projectId}-${launch?.editId || ''}`;
    const materials = useQuery({ queryKey: ['editing-materials', scope.userScope, scope.epoch, projectId, launch?.editId, revision],
        enabled: Boolean(launch), queryFn: ({ signal }) => listEditMaterials(projectId, launch!.editId, scope, signal) });
    // AI edits also change composition dimensions. Read the saved revision, not
    // just the iframe's one-time composition-size message at initial load.
    useEffect(() => {
        let active = true;
        if (!launch) {
            setCompositionSize({ width: 0, height: 0 });
            return;
        }
        void getEditContext(projectId, launch.editId, scope).then(context => {
            if (!active || context.revision < revision) return;
            const size = context.overview;
            if (size && Number.isSafeInteger(size.width) && Number.isSafeInteger(size.height) && size.width > 0 && size.height > 0) {
                setCompositionSize({ width: size.width, height: size.height });
            }
        }).catch(() => { /* Keep the last confirmed size; retry on the next saved revision. */ });
        return () => { active = false; };
    }, [projectId, launch, revision, scope]);
    const references = useMemo<CanvasResourceReference[]>(() => (materials.data?.materials || []).map(material => ({
        id: `media:${material.file}`, nodeId: '', kind: material.kind, label: material.title, title: material.title,
        text: material.file, active: true, mentionToken: `@[media:${material.file}]`,
    })), [materials.data]);
    const refreshAfterExternalEdit = useCallback((value: number) => {
        if (!launch || launchRef.current !== launch || !userScopeMatches(scope) || !Number.isSafeInteger(value) || value < launch.revision) return;
        const previous = lastEditorRefresh.current;
        if (previous?.editId === launch.editId && previous.revision >= value) return;
        lastEditorRefresh.current = { editId: launch.editId, revision: value };
        setRevision(current => Math.max(current, value));
        if (launch.native) {
            void nativeNleRef.current?.reloadFromDisk();
            return;
        }
        const editorWindow = frameRef.current?.contentWindow;
        if (editorWindow) editorWindow.postMessage({ type: 'beeftv:edit-context', editId: launch.editId, minimumRevision: value }, launch.studioUrl);
    }, [launch, scope]);
    const onGeneratedMediaSaved = useCallback((editId: string, value: number) => {
        if (launchRef.current?.editId === editId) refreshAfterExternalEdit(value);
    }, [refreshAfterExternalEdit]);
    const refreshCurrentEdit = (target: string) => {
        const current = launchRef.current;
        if (!current || current.projectId !== target || !userScopeMatches(scope)) return;
        void getEditContext(target, current.editId, scope).then(context => {
            if (launchRef.current === current && context.editId === current.editId) refreshAfterExternalEdit(context.revision);
        }).catch(() => { /* A later confirmed revision retries synchronization. */ });
    };
    const currentAttachmentTarget = useCallback(() => {
        const current = launch;
        if (!current || !studioReady) throw new Error('剪辑工程尚未打开');
        const assertCurrent = () => {
            if (launchRef.current !== current || timelineRequest.current) throw new Error('时间线已切换，请在当前时间线重新添加附件');
        };
        return { projectId: current.projectId, editId: current.editId, assertCurrent, onRevision: refreshAfterExternalEdit };
    }, [launch, studioReady, refreshAfterExternalEdit]);
    const prepareEditAttachment = useCallback(async (file: File) =>
        prepareAssistantMedia(file, scope, currentAttachmentTarget()), [scope, currentAttachmentTarget]);
    const recoverEditAttachment = useCallback(async (attachment: AssistantMedia) =>
        attachSavedEditMedia(attachment, scope, currentAttachmentTarget()), [scope, currentAttachmentTarget]);
    const assistant = useCanvasAssistant({ canvasId: projectId, keepSessionActive: true, allowLocalCodex: isWailsNativeShell(),
        getWorkspaceContext: async ({ resumeSkill, creativePlanning } = {}) => {
            if (!launch || timelineRequest.current) throw new Error('请等当前时间线打开后再继续');
            const assertActiveTimeline = () => {
                if (launchRef.current !== launch || timelineRequest.current) throw new Error('时间线已切换，请在当前时间线重新发送');
            };
            // Creative planning and saved skills use the committed project without selecting footage in the player.
            const selection = resumeSkill || creativePlanning ? undefined : await visualSelection();
            const context = await getEditContext(projectId, launch.editId, scope);
            assertActiveTimeline();
            if (context.editId !== launch.editId) throw new Error('时间线状态已变化，请重新发送');
            return selection ? { ...context, selection } : context;
        },
        onEditRevision: refreshCurrentEdit,
        onCanvasChanged: refreshCurrentEdit,
    });
    const lastPlanningTurnId = assistant.turns.findLast(turn => turn.creativePlanning)?.turnId;
    const lastPlanningSaveId = assistant.toolActivity.findLast(item => item.tool === 'creative_brief_save' && item.status === 'completed')?.toolCallId;
    const reloadCreativeBrief = creativeBrief.refetch;
    useEffect(() => {
        if (lastPlanningTurnId || lastPlanningSaveId) void reloadCreativeBrief();
    }, [lastPlanningTurnId, lastPlanningSaveId, reloadCreativeBrief]);
    useEffect(() => {
        if (!launch || searchParams.get('planning') !== '1') return;
        setCreativePlanning(true);
        assistant.setOpen(true);
        setAssistantPrefill({ id: crypto.randomUUID(), text: '', focus: true });
        const next = new URLSearchParams(searchParams);
        next.delete('planning');
        setSearchParams(next, { replace: true });
    }, [launch, searchParams, setSearchParams, setCreativePlanning, assistant.setOpen]);
    const locateNodes = useCallback(() => navigate('/project'), [navigate]);
    const runProposal = useCallback(() => navigate('/project'), [navigate]);
    const openConnections = useCallback(() => navigate(`/agents?returnTo=${encodeURIComponent(`/editing/${projectId}`)}`), [navigate, projectId]);
    const assistantRef = useRef(assistant);
    assistantRef.current = assistant;
    const codexOnlyMode = assistant.localCodexState !== undefined && !assistant.status?.model?.id;
    const assistantReady = assistant.localCodexState === 'ready' || (assistant.status?.available === true && (!codexOnlyMode || assistant.localCodexState !== 'checking'));
    const dispatchDirectorPrompt = useCallback((promptText: string) => {
        const clean = promptText.trim();
        if (!clean) return;
        const a = assistantRef.current;
        setCreativePlanning(false);
        a.setOpen(true);
        const useCodex = a.assistantEngine === 'codex' || a.localCodexState === 'ready' || (a.localCodexState !== undefined && !a.status?.model?.id);
        const opts = useCodex ? { assistantEngine: 'codex' as const } : {};
        reportRemoteWorkbenchState({
            phase: 'calling_assistant_send',
            projectId,
            engine: useCodex ? 'codex' : a.assistantEngine,
            promptLen: clean.length,
        });
        void Promise.resolve(a.send(clean, [], [], undefined, [], [], opts)).then(admitted => {
            if (admitted === false) {
                setAssistantPrefill({ id: crypto.randomUUID(), text: clean, autoRun: true, focus: false });
            }
        });
    }, [projectId, setCreativePlanning]);
    const pendingAutoRunRef = useRef<{ prompt: string; startedAt: number } | null>(null);
    useEffect(() => {
        if (launch?.projectId !== projectId || !studioReady) return;
        const opening = takeEditOpeningPayload(projectId, scope);
        const hasMedia = opening.localPaths.length > 0 || opening.files.length > 0;
        if (opening.localPaths.length) importLocalPaths(opening.localPaths, 'timeline');
        else if (opening.files.length) importFiles(opening.files, 'timeline');
        if (opening.prompt) {
            setCreativePlanning(false);
            assistantRef.current.setOpen(true);
            if (opening.autoRun) {
                pendingAutoRunRef.current = { prompt: opening.prompt, startedAt: Date.now() };
                reportRemoteWorkbenchState({
                    phase: hasMedia ? 'importing_media_for_director' : 'waiting_assistant_for_director',
                    projectId,
                    mediaPathsCount: opening.localPaths.length + opening.files.length,
                });
            } else {
                setAssistantPrefill({
                    id: crypto.randomUUID(),
                    text: opening.prompt,
                    autoRun: false,
                    focus: true,
                });
            }
        }
    }, [projectId, launch, studioReady, scope, importFiles, importLocalPaths, setCreativePlanning]);
    useEffect(() => {
        const pending = pendingAutoRunRef.current;
        if (!pending || !launch || !studioReady || timelineBusy || !assistantReady) return;
        const mediaCount = materials.data?.materials?.length ?? 0;
        // Wait for media import when editCommand is still running, or if materials loaded
        if (mediaCount === 0 && Date.now() - pending.startedAt < 15_000) return;
        const timer = window.setTimeout(() => {
            const current = pendingAutoRunRef.current;
            if (!current) return;
            pendingAutoRunRef.current = null;
            const importMs = Date.now() - current.startedAt;
            reportRemoteWorkbenchState({
                phase: 'dispatching_director_prompt',
                projectId,
                mediaCount,
                importMs,
            });
            dispatchDirectorPrompt(current.prompt);
        }, 300);
        return () => window.clearTimeout(timer);
    }, [launch, studioReady, timelineBusy, assistantReady, materials.data, projectId, dispatchDirectorPrompt]);
    useEffect(() => {
        const eventsOn = window.runtime?.EventsOn;
        if (typeof eventsOn !== 'function') return;
        const off = eventsOn('heliu:remote-send-prompt', (payload: unknown) => {
            if (!payload || typeof payload !== 'object') return;
            const req = payload as { requestId?: string; prompt?: string; autoRun?: boolean };
            const text = (req.prompt || '').trim();
            if (!text) return;
            if (req.autoRun) {
                dispatchDirectorPrompt(text);
            } else {
                setCreativePlanning(false);
                assistant.setOpen(true);
                setAssistantPrefill({
                    id: crypto.randomUUID(),
                    text,
                    autoRun: false,
                    focus: true,
                });
            }
        });
        return () => {
            if (typeof off === 'function') off();
            else window.runtime?.EventsOff?.('heliu:remote-send-prompt');
        };
    }, [setCreativePlanning, assistant.setOpen, dispatchDirectorPrompt]);
    useEffect(() => {
        const mediaCount = materials.data?.materials?.length ?? 0;
        const turns = assistant.turns || [];
        const lastTurn = turns.length ? turns[turns.length - 1] : undefined;
        reportRemoteWorkbenchState({
            route: `/editing/${projectId}`,
            projectId,
            editId: launch?.editId || '',
            studioReady,
            mediaCount,
            assistantOpen: assistant.open,
            assistantEngine: assistant.assistantEngine,
            localCodexState: assistant.localCodexState || '',
            assistantStatus: assistant.status ? { available: assistant.status.available, reason: assistant.status.reason } : null,
            assistantStreaming: assistant.streaming,
            assistantSessionBusy: assistant.sessionBusy,
            turnCount: turns.length,
            turnStatus: assistant.turnStatus || '',
            toolActivity: assistant.toolActivity || '',
            assistantError: assistant.error || '',
            streamedPreview: typeof assistant.streamed === 'string' ? assistant.streamed.slice(-400) : '',
            lastTurnPreview: lastTurn ? JSON.stringify(lastTurn).slice(0, 500) : '',
        });
    }, [
        projectId,
        launch?.editId,
        studioReady,
        materials.data,
        assistant.open,
        assistant.assistantEngine,
        assistant.localCodexState,
        assistant.status,
        assistant.streaming,
        assistant.sessionBusy,
        assistant.turns,
        assistant.turnStatus,
        assistant.toolActivity,
        assistant.error,
        assistant.streamed,
    ]);
    useEffect(() => {
        if (!launch) return;
        const starter = searchParams.get('starter');
        if (!starter) return;
        const prompt = STARTER_PROMPTS[starter];
        setCreativePlanning(false);
        assistant.setOpen(true);
        setAssistantPrefill({ id: crypto.randomUUID(), text: prompt || '', focus: true });
        const next = new URLSearchParams(searchParams);
        next.delete('starter');
        setSearchParams(next, { replace: true });
    }, [launch, searchParams, setSearchParams, setCreativePlanning, assistant.setOpen]);
    useEffect(() => {
        if (searchParams.get('assistant') !== '1') return;
        assistant.setOpen(true);
        setAssistantPrefill({ id: crypto.randomUUID(), text: '', focus: true });
        const next = new URLSearchParams(searchParams);
        next.delete('assistant');
        setSearchParams(next, { replace: true });
    }, [searchParams, setSearchParams, assistant.setOpen]);

    const prepareCurrentEdit = useCallback(async () => {
        const current = launchRef.current;
        if (!current) throw new Error('剪辑工程尚未就绪');
        if (current.native) return;
        const frame = frameRef.current?.contentWindow;
        if (!frame) throw new Error('剪辑工程尚未就绪');
        const requestId = crypto.randomUUID();
        await new Promise<void>((resolve, reject) => {
            const timeout = window.setTimeout(() => { updateRequests.current.delete(requestId); reject(new Error('等待剪辑保存超时，请稍后再试')); }, 10_000);
            updateRequests.current.set(requestId, { resolve, reject, timeout });
            frame.postMessage({ type: 'beeftv:prepare-update', editId: current.editId, requestId }, current.studioUrl);
        });
    }, []);
    useEffect(() => registerDesktopUpdatePreparation(async () => {
        if (assistant.modelBusy) throw new Error('创作助手仍在工作，请等本轮制作结束再更新');
        if (savingSize || timelineRequest.current || editAssetsRef.current?.isImporting()) throw new Error('剪辑工程正在保存，请稍后再更新');
        await prepareCurrentEdit();
    }), [assistant.modelBusy, savingSize, prepareCurrentEdit]);
    useEffect(() => () => {
        for (const pending of updateRequests.current.values()) { window.clearTimeout(pending.timeout); pending.reject(new Error('剪辑页面已经关闭，请重试更新')); }
        updateRequests.current.clear();
    }, []);

    useEffect(() => {
        if (project.isError) clearLastEditingProjectId(projectId);
    }, [project.isError, projectId]);

    const installLaunch = useCallback((result: EditLaunch | null) => {
        if (launchRef.current && launchRef.current.editId !== result?.editId) setAssistantPrefill(undefined);
        setError(null);
        setStudioReady(false);
        setTimelineTabsEditId('');
        setInspectorState(undefined);
        setHistoryState({ canUndo: false, canRedo: false });
        setExportReady(false);
        setLibraryReady(false);
        setCompositionSize({ width: 0, height: 0 });
        setEditCommand(undefined);
        setProductionsOpen(false);
        setCustomSizeOpen(false);
        setSizeError('');
        lastEditorRefresh.current = null;
        launchRef.current = result;
        setLaunch(result);
        setRevision(result?.revision ?? 0);
    }, []);

    useEffect(() => {
        if (project.data?.id !== projectId) return;
        try {
            sessionStorage.setItem('mengyang:last-editing-project-id', projectId);
            localStorage.setItem('mengyang:last-editing-project-id', projectId);
            if (project.data?.title) {
                sessionStorage.setItem('mengyang:last-editing-project-title', project.data.title);
                localStorage.setItem('mengyang:last-editing-project-title', project.data.title);
            }
        } catch { /* ignore storage quota errors */ }
        let active = true;
        timelineRequest.current = null;
        setTimelineBusy(false);
        setTimelineDialog(undefined);
        installLaunch(null);
        void openEditProject(projectId, undefined, scope).then(result => {
            if (!active) return;
            installLaunch(result);
            void queryClient.invalidateQueries({ queryKey: ['editing-timelines', scope.userScope, scope.epoch, projectId] });
        }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : '编辑工程打开失败'); });
        return () => { active = false; };
    }, [projectId, project.data?.id, attempt, installLaunch, queryClient, scope]);

    async function changeTimelines(work: (isCurrent: () => boolean) => Promise<void>, flush: boolean) {
        if (timelineRequest.current || !userScopeMatches(scope)) return;
        if (assistant.modelBusy || savingSize || editAssetsRef.current?.isImporting()) {
            message.info('请等当前剪辑或素材导入完成，再操作时间线。');
            return;
        }
        const request = Symbol();
        timelineRequest.current = request;
        const isCurrent = () => timelineRequest.current === request && currentProject.current === projectId && userScopeMatches(scope);
        setTimelineBusy(true);
        try {
            if (flush && launchRef.current && studioReady) await prepareCurrentEdit();
            if (!isCurrent()) return;
            await queryClient.cancelQueries({ queryKey: timelineKey });
            if (isCurrent()) await work(isCurrent);
        } catch (reason) {
            if (isCurrent()) {
                message.error(reason instanceof Error ? reason.message : '时间线操作失败，请重试');
                void timelines.refetch();
            }
        } finally {
            if (timelineRequest.current === request) {
                timelineRequest.current = null;
                setTimelineBusy(false);
            }
        }
    }

    async function activateTimeline(target: EditTimeline, isCurrent: () => boolean) {
        const next = await openEditProject(projectId, target.id, scope);
        if (next.projectId !== projectId || next.editId !== target.editId) throw new Error('打开的时间线与所选时间线不一致，请重新选择');
        if (!isCurrent()) return;
        installLaunch(next);
        queryClient.setQueryData<EditTimelines>(timelineKey, prior => prior ? { ...prior, activeTimelineId: target.id } : prior);
    }

    function selectTimeline(target: EditTimeline) {
        if (launchRef.current?.editId === target.editId) return;
        void changeTimelines(isCurrent => activateTimeline(target, isCurrent), true);
    }

    function addTimeline() {
        void changeTimelines(async isCurrent => {
            const prior = pendingTimelineCreate.current;
            const operationId = prior?.projectId === projectId ? prior.operationId : crypto.randomUUID();
            pendingTimelineCreate.current = { projectId, operationId };
            const result = await createEditTimeline(projectId, operationId, scope);
            if (pendingTimelineCreate.current?.operationId === operationId) pendingTimelineCreate.current = undefined;
            if (!isCurrent()) return;
            queryClient.setQueryData(timelineKey, result);
            const next = result.timelines.find(item => item.id === (result.createdTimelineId || result.activeTimelineId));
            if (!next) throw new Error('新时间线未返回，请重新读取');
            await activateTimeline(next, isCurrent);
        }, true);
    }

    function confirmTimelineDialog() {
        if (!timelineDialog) return;
        const { action, timeline } = timelineDialog;
        const name = timelineTitle.trim();
        if (action === 'rename' && !name) return;
        if (action === 'rename' && name === timeline.title) { setTimelineDialog(undefined); return; }
        if (action === 'remove' && (timelines.data?.timelines.length || 0) <= 1) return;
        void changeTimelines(async isCurrent => {
            const result = action === 'rename'
                ? await renameEditTimeline(projectId, timeline.id, name, scope)
                : await removeEditTimeline(projectId, timeline.id, scope);
            if (!isCurrent()) return;
            queryClient.setQueryData(timelineKey, result);
            setTimelineDialog(undefined);
            if (action === 'remove' && launchRef.current?.editId === timeline.editId) {
                installLaunch(null);
                const next = result.timelines.find(item => item.id === result.activeTimelineId);
                try {
                    if (!next) throw new Error('没有可打开的时间线');
                    await activateTimeline(next, isCurrent);
                } catch (reason) {
                    if (isCurrent()) setError(reason instanceof Error ? reason.message : '未能打开剩余时间线');
                }
            }
        }, action === 'remove');
    }

    useEffect(() => { if (launch && !launch.native) formRef.current?.submit(); }, [launch]);

    function promptInChat(text: string, kind: 'specialist' | 'planning' = 'specialist') {
        setCreativePlanning(kind === 'planning');
        assistant.setOpen(true);
        setAssistantPrefill({ id: crypto.randomUUID(), text, kind, focus: true });
    }

    async function saveProjectName() {
        const title = projectRename.trim();
        if (!title || !project.data || renamingProject) return;
        if (title === project.data.title) {
            setProjectRenameOpen(false);
            return;
        }
        setRenamingProject(true);
        try {
            const renamed = await renameEditingProject(projectId, title, scope);
            if (!userScopeMatches(scope) || currentProject.current !== projectId) return;
            queryClient.setQueryData(projectKey, renamed);
            void queryClient.invalidateQueries({ queryKey: ['editing-projects', scope.userScope, scope.epoch] });
            setProjectRenameOpen(false);
        } catch (reason) {
            if (currentProject.current === projectId) message.error(reason instanceof Error ? reason.message : '项目名称保存失败');
        } finally {
            setRenamingProject(false);
        }
    }

    function sendTheme() {
        if (!launch) return;
        const style = getComputedStyle(frameRef.current?.closest('.editing-project') || document.documentElement);
        const color = (name: string) => style.getPropertyValue(name).trim();
        frameRef.current?.contentWindow?.postMessage({ type: 'beeftv:edit-theme', editId: launch.editId, theme,
            colors: { background: color('--edit-shell'), surface: color('--edit-panel'), raised: color('--edit-raised'),
                foreground: color('--edit-ink'), muted: color('--edit-muted'), border: color('--edit-divider'),
                accent: color('--edit-accent'), onAccent: color('--edit-accent-ink') } }, launch.studioUrl);
    }
    function sendStudioCommand(type: 'beeftv:open-export' | 'beeftv:reveal-library' | 'beeftv:reveal-text-presets' | 'beeftv:workspace-chrome' | 'beeftv:toggle-inspector' | 'beeftv:undo' | 'beeftv:redo') {
        if (!launch || launchRef.current !== launch) return;
        if (launch.native) {
            if (type === 'beeftv:undo') nativeNleRef.current?.undo();
            if (type === 'beeftv:redo') nativeNleRef.current?.redo();
            if (type === 'beeftv:open-export') nativeNleRef.current?.openExport();
            if (type === 'beeftv:toggle-inspector') nativeNleRef.current?.toggleInspector();
            return;
        }
        frameRef.current?.contentWindow?.postMessage({ type, editId: launch.editId,
            ...(type === 'beeftv:workspace-chrome' ? { compact: true, shellInspector: true } : {}) }, launch.studioUrl);
    }
    const sendTimelineTabs = useCallback(() => {
        if (!launch || launchRef.current !== launch || !timelines.data) return;
        frameRef.current?.contentWindow?.postMessage({
            type: 'beeftv:timeline-tabs',
            editId: launch.editId,
            timelines: timelines.data.timelines.map(({ id, title }) => ({ id, title })),
            activeId: activeTimeline?.id,
            busy: timelineBusy,
        }, launch.studioUrl);
    }, [launch, timelines.data, activeTimeline?.id, timelineBusy]);
    useEffect(() => { sendTheme(); }, [theme, launch]);
    useEffect(() => { sendTimelineTabs(); }, [sendTimelineTabs]);
    useEffect(() => {
        const receive = (event: MessageEvent) => {
            if (launch?.projectId !== projectId || launchRef.current !== launch
                || !isTrustedEditorMessage(event, launch, frameRef.current?.contentWindow)) return;
            if (event.data.type === 'beeftv:source-transcript-request') {
                const studio = frameRef.current?.contentWindow;
                void handleSourceTranscriptRequest(projectId, launch.editId, scope, event.data).then(packet => {
                    if (launchRef.current === launch && userScopeMatches(scope)) studio?.postMessage(packet, launch.studioUrl);
                });
                return;
            }
            if (event.data.type === 'beeftv:visual-context-result') {
                const pending = visualRequests.current.get(event.data.requestId);
                if (!pending) return;
                window.clearTimeout(pending.timeout); visualRequests.current.delete(event.data.requestId);
                if (event.data.error) pending.reject(new Error(event.data.error));
                else if (!Number.isFinite(event.data.selection?.playheadTime) || !Array.isArray(event.data.selection?.clipIds)) pending.reject(new Error('播放位置无效'));
                else pending.resolve(event.data.selection);
                return;
            }
            if (event.data.type === 'beeftv:update-prepared') {
                const pending = updateRequests.current.get(event.data.requestId);
                if (!pending) return;
                window.clearTimeout(pending.timeout); updateRequests.current.delete(event.data.requestId);
                if (event.data.error) pending.reject(new Error(event.data.error)); else pending.resolve();
                return;
            }
            if (event.data.type === 'beeftv:edit-theme-ready') {
                sendTheme();
                sendStudioCommand('beeftv:workspace-chrome');
                setStudioReady(true);
            }
            if (event.data.type === 'beeftv:timeline-tabs-ready') {
                setTimelineTabsEditId(launch.editId);
                sendTimelineTabs();
                return;
            }
            if (event.data.type === 'beeftv:inspector-state') {
                setInspectorState(event.data.ready === true && typeof event.data.visible === 'boolean'
                    ? { editId: launch.editId, open: event.data.visible } : undefined);
                return;
            }
            if (event.data.type === 'beeftv:history-state') {
                setHistoryState({ canUndo: event.data.canUndo === true, canRedo: event.data.canRedo === true });
                return;
            }
            if (event.data.type === 'beeftv:timeline-tab-action') {
                if (timelineBusy || timelineRequest.current) return;
                const available = timelines.data?.timelines || [];
                const { action, timelineId } = event.data;
                if (action === 'add') {
                    void addTimeline();
                    return;
                }
                const timeline = available.find(item => item.id === timelineId);
                if (!timeline) return;
                if (action === 'select') void selectTimeline(timeline);
                if (action === 'rename') {
                    setTimelineTitle(timeline.title);
                    setTimelineDialog({ action, timeline });
                }
                if (action === 'remove' && available.length > 1) setTimelineDialog({ action, timeline });
                return;
            }
            if (event.data.type === 'beeftv:export-ready') setExportReady(event.data.ready === true);
            if (event.data.type === 'beeftv:library-ready') setLibraryReady(event.data.ready === true);
            if (event.data.type === 'beeftv:import-dropped-files') importFiles(readDroppedEditFiles(event.data.files), readDroppedEditPlacement(event.data.placement));
            if (event.data.type === 'beeftv:editor-action') {
                if (timelineRequest.current) return;
                const action = event.data.action;
                if (isEditorAssetAction(action)) setEditCommand({ action, id: crypto.randomUUID() });
                if (action === 'assistant') {
                    assistant.setOpen(true);
                    if (typeof event.data.prompt === 'string') setAssistantPrefill({ id: crypto.randomUUID(), text: event.data.prompt });
                }
                if (action === 'aspect-ratio') {
                    setCustomSize({ width: compositionSize.width || 1920, height: compositionSize.height || 1080 });
                    setCustomSizeOpen(true); setSizeError('');
                }
            }
            if (event.data.type === 'beeftv:export-download-error') message.error(event.data.error || '视频下载失败，请重试');
            if (event.data.type === 'beeftv:edit-state' && Number.isSafeInteger(event.data.revision)) {
                setRevision(current => Math.max(current, event.data.revision));
            }
            if (event.data.type === 'beeftv:composition-size-saved' || event.data.type === 'beeftv:composition-size-error') {
                const pending = sizeRequests.current.get(event.data.requestId);
                if (!pending) return;
                window.clearTimeout(pending.timeout);
                sizeRequests.current.delete(event.data.requestId);
                if (event.data.type === 'beeftv:composition-size-error') pending.reject(new Error(event.data.error || '画面比例保存失败'));
                else pending.resolve({ width: event.data.width, height: event.data.height });
            }
        };
        window.addEventListener('message', receive);
        return () => window.removeEventListener('message', receive);
    }, [launch, projectId, theme, message, compositionSize, assistant.setOpen, importFiles, sendTimelineTabs, timelines.data, timelineBusy]);

    async function applyCompositionSize(width: number, height: number) {
        if (timelineRequest.current) return;
        if (!launch || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1
            || width > 8192 || height > 8192 || width * height > 16_777_216) {
            setSizeError('宽高须为 1 至 8192 的整数，且画面总像素不能超过 1677 万');
            return;
        }
        setSavingSize(true);
        setSizeError('');
        try {
            if (launch.native && nativeNleRef.current) {
                const savedSize = await nativeNleRef.current.setCompositionSize(width, height);
                setCompositionSize(savedSize);
                setCustomSizeOpen(false);
                return;
            }
            const requestId = crypto.randomUUID();
            const contentWindow = frameRef.current?.contentWindow;
            if (!contentWindow) throw new Error('剪辑编辑器尚未准备好');
            const savedSize = await new Promise<{ width: number; height: number }>((resolve, reject) => {
                const timeout = window.setTimeout(() => {
                    sizeRequests.current.delete(requestId);
                    reject(new Error('保存画面比例超时，请重试'));
                }, 30_000);
                sizeRequests.current.set(requestId, { resolve, reject, timeout });
                contentWindow.postMessage({ type: 'beeftv:set-composition-size', editId: launch.editId,
                    requestId, width, height }, launch.studioUrl);
            });
            setCompositionSize(savedSize);
            setCustomSizeOpen(false);
        } catch (error) {
            setSizeError(error instanceof Error ? error.message : '画面比例保存失败');
        } finally {
            setSavingSize(false);
        }
    }
    const aspectLabel = compositionSizes.find(size => Math.abs(compositionSize.width / compositionSize.height - size.width / size.height) < 0.01)?.label.split(' · ')[1]
        || (compositionSize.width > 0 && compositionSize.height > 0 ? '自定义' : '读取中');
    const assistantConfigured = assistant.status?.available === true;
    const nativeTimelineTabs = Boolean(studioReady && launch && timelineTabsEditId === launch.editId);
    const inspectorReady = Boolean(studioReady && launch && inspectorState?.editId === launch.editId);
    const prevAssistantStreaming = useRef(false);
    const donateToastShown = useRef(false);
    const [donateToastVisible, setDonateToastVisible] = useState(false);

    useEffect(() => {
        if (prevAssistantStreaming.current && !assistant.streaming && !donateToastShown.current) {
            donateToastShown.current = true;
            setDonateToastVisible(true);
        }
        prevAssistantStreaming.current = Boolean(assistant.streaming);
    }, [assistant.streaming]);

    return <section className="editing-project flex h-full min-h-0 flex-col" data-appearance={theme}
        onDragOver={event => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = launch && !timelineRequest.current ? 'copy' : 'none';
        }}
        onDrop={event => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault();
            if (launch) importFiles(readDroppedEditFiles(Array.from(event.dataTransfer.files)));
        }}>
        <header className="editing-project-header">
            <div className="editing-project-header-left">
                <Link to="/editing" className="editing-project-back editing-project-home" title="返回工作台首页" aria-label="返回工作台首页">
                    <ChevronLeft size={16} aria-hidden="true" />
                </Link>
                <button type="button" className="editing-project-back" aria-expanded={projectRailOpen} aria-controls="editing-project-rail"
                    title="展开或收起工程列表" aria-label="工程列表"
                    onClick={() => setProjectRailOpen(open => !open)}><PanelLeft size={15} aria-hidden="true" /></button>
                <Button type="text" size="small" className="editing-tool-chat" icon={<Sparkles size={14} />}
                    aria-expanded={assistant.open} aria-controls="editing-assistant" title="显示或收起左侧 AI 对话"
                    onClick={() => assistant.setOpen(!assistant.open)}>AI 对话</Button>
                <DonateTrigger compact />
                <div className="editing-project-specialists" role="group" aria-label="快捷剪辑功能">
                    {editingActions.map(({ key, label, icon: Icon, prompt }) => (
                        <Button key={key} data-tool={key} type="text" size="small" icon={<Icon size={14} />}
                            aria-label={label} title={label} disabled={!studioReady || timelineBusy || assistant.streaming}
                            onClick={() => promptInChat(prompt)} />
                    ))}
                </div>
            </div>
            <div className="editing-project-header-center">
                <h1 className="editing-project-name">
                    {project.data ? <button type="button" title={`点击重命名：${project.data.title}`} aria-label={`重命名工程：${project.data.title}`} onClick={() => {
                        setProjectRename(project.data!.title);
                        setProjectRenameOpen(true);
                    }}>{project.data.title}</button> : '剪辑工程'}
                </h1>
                {studioReady ? <span className="editing-project-saved" title={`已自动保存 · 版本 ${revision}`} aria-label="自动保存" /> : null}
                {project.isError ? <span role="alert" className="text-xs">{project.error.message}</span> : null}
            </div>
            <div className="editing-project-tools">
                <div className="editing-history-group" role="group" aria-label="撤销与重做">
                    <Button size="small" type="text" icon={<Undo2 size={15} />} aria-label="撤销" title="撤销 (⌘Z)"
                        disabled={!studioReady || timelineBusy || !historyState.canUndo}
                        onClick={() => sendStudioCommand('beeftv:undo')} />
                    <Button size="small" type="text" icon={<Redo2 size={15} />} aria-label="重做" title="重做 (⇧⌘Z)"
                        disabled={!studioReady || timelineBusy || !historyState.canRedo}
                        onClick={() => sendStudioCommand('beeftv:redo')} />
                </div>
                <span className="editing-header-sep" aria-hidden="true" />
                <Dropdown disabled={!launch || timelineBusy || savingSize} trigger={['click']} menu={{ items: [
                    ...compositionSizes.map(size => ({ key: size.key, label: <span className="flex min-w-40 items-center justify-between gap-5"><span>{size.label}</span><span className="text-xs text-[var(--muted-foreground)]">{size.width} × {size.height}</span></span> })),
                    { type: 'divider' },
                    { key: 'custom', label: '自定义尺寸…' },
                ], onClick: ({ key }) => {
                    const preset = compositionSizes.find(size => size.key === key);
                    if (preset) void applyCompositionSize(preset.width, preset.height);
                    else if (key === 'custom') {
                        setCustomSize({ width: compositionSize.width || 1920, height: compositionSize.height || 1080 });
                        setCustomSizeOpen(true);
                        setSizeError('');
                    }
                } }}>
                    <Button size="small" type="text" loading={savingSize} disabled={!launch} aria-label={`画面比例 ${aspectLabel}`}>{savingSize ? '保存中' : aspectLabel}</Button>
                </Dropdown>
                {launch ? <EditCover key={launch.editId} projectId={projectId} editId={launch.editId}
                    title={project.data?.title} readPlayhead={visualSelection} disabled={!studioReady || timelineBusy} /> : null}
                <Dropdown trigger={['click']} menu={{ items: [
                    { key: 'import', label: '从文件导入', disabled: !launch || timelineBusy },
                    { key: 'examples', label: '剪辑案例', disabled: !launch },
                    { key: 'planning', label: '帮我想一条', disabled: !studioReady || timelineBusy || assistant.streaming },
                    { key: 'productions', label: '制作任务', disabled: !launch },
                    { key: 'exports', label: '导出记录', disabled: !launch },
                    { type: 'divider' },
                    { key: 'connections', label: assistantConfigured ? '管理 AI 连接' : '连接 AI' },
                    { key: 'theme', label: theme === 'dark' ? '切换到浅色' : '切换到深色' },
                    { key: 'projects', label: '返回全部工程' },
                ], onClick: ({ key }) => {
                    if (key === 'import') editAssetsRef.current?.chooseFiles();
                    if (key === 'examples') setExamplesOpen(true);
                    if (key === 'planning') promptInChat('帮我想一条视频，从选题、文案到拍摄单。我的想法：', 'planning');
                    if (key === 'productions') setProductionsOpen(true);
                    if (key === 'exports') setEditCommand({ action: 'export-results', id: crypto.randomUUID() });
                    if (key === 'connections') openConnections();
                    if (key === 'theme') setTheme(theme === 'dark' ? 'light' : 'dark');
                    if (key === 'projects') navigate('/editing');
                } }}>
                    <Button size="small" type="text" aria-label="更多剪辑工具" title="更多剪辑工具" icon={<MoreHorizontal size={16} />} />
                </Dropdown>
                <span className="editing-header-sep" aria-hidden="true" />
                <Button size="small" type="text" icon={<SlidersHorizontal size={15} />} aria-pressed={inspectorReady && inspectorState?.open === true}
                    title="显示或收起右侧检查器（属性面板）" aria-label="片段属性" disabled={!inspectorReady || timelineBusy}
                    onClick={() => sendStudioCommand('beeftv:toggle-inspector')} />
                <Button
                    type="primary"
                    size="small"
                    className="editing-export-cta"
                    style={exportReady && !timelineBusy ? { background: '#d97746', borderColor: '#d97746', color: '#ffffff' } : undefined}
                    icon={<Download size={14} />}
                    title="导出成片 MP4 或剪映草稿工程"
                    disabled={!exportReady || timelineBusy}
                    onClick={() => sendStudioCommand('beeftv:open-export')}
                >导出</Button>
            </div>
        </header>
        {launch ? <EditAssets ref={editAssetsRef} key={`${userId}:${launch.editId}`} projectId={projectId} editId={launch.editId}
            command={editCommand} hideButtons defaultImportPlacement="library" onRevision={refreshAfterExternalEdit} /> : null}
        {launch ? <EditProductions key={`production:${userId}:${launch.editId}`} projectId={projectId} editId={launch.editId}
            open={productionsOpen} onClose={() => setProductionsOpen(false)} onRevision={refreshAfterExternalEdit} /> : null}
        <div className="editing-project-workspace" data-chat-open={assistant.open}>
            {projectRailOpen ? <aside id="editing-project-rail" className="editing-project-rail" aria-label="剪辑工程">
                <nav className="editing-project-rail-navigation" aria-label="工程操作">
                    <Link to="/editing?mode=new"><Plus size={16} aria-hidden="true" />新建工程</Link>
                    <Link to="/editing" aria-label="返回剪辑工程列表"><FolderOpen size={16} aria-hidden="true" />全部工程</Link>
                    <Link to="/assets">我的资产</Link>
                </nav>
                <h2>最近工程</h2>
                {recentProjects.isPending ? <p role="status">正在读取工程…</p> : null}
                {recentProjects.isError ? <button type="button" onClick={() => void recentProjects.refetch()}>重新读取工程</button> : null}
                <ul>
                    {recentProjects.data?.projects.slice(0, 16).map(item => <li key={item.id}>
                        <Link to={`/editing/${encodeURIComponent(item.id)}`} aria-current={item.id === projectId ? 'page' : undefined} title={item.title}
                            onClick={() => { if (window.innerWidth < 900) setProjectRailOpen(false); }}>{item.title}</Link>
                    </li>)}
                </ul>
            </aside> : null}
            <main className="relative min-w-0 flex-1">
                {timelines.data && !nativeTimelineTabs ? <EditTimelineTabs timelines={timelines.data.timelines} activeId={activeTimeline?.id}
                    busy={timelineBusy || (!launch && !error)} onSelect={selectTimeline} onAdd={addTimeline}
                    onRename={timeline => { setTimelineTitle(timeline.title); setTimelineDialog({ action: 'rename', timeline }); }}
                    onRemove={timeline => setTimelineDialog({ action: 'remove', timeline })} /> : null}
                {launch && timelines.isError ? <div className="editing-materials-error" role="alert">时间线列表读取失败
                    <Button type="text" size="small" onClick={() => void timelines.refetch()}>重试</Button></div> : null}
                {materials.isError ? <div className="editing-materials-error" role="alert">素材列表读取失败<Button type="text" size="small" onClick={() => void materials.refetch()}>重试</Button></div> : null}
                <div id={EDIT_TIMELINE_PANEL_ID} className="editing-timeline-panel" role={activeTimeline && !nativeTimelineTabs ? 'tabpanel' : undefined}
                    aria-labelledby={activeTimeline && !nativeTimelineTabs ? `editing-timeline-tab-${activeTimeline.id}` : undefined}>
                    {!launch && !error && !project.isError ? <div className="grid h-full place-items-center"><Spin tip="正在打开时间线" /></div> : null}
                    {project.isError ? <div role="alert" className="grid h-full place-items-center">无法打开这份剪辑工程，请返回工程列表。</div> : null}
                    {error ? <div className="grid h-full place-items-center"><div role="alert"><p>{error}</p><Button icon={<RefreshCw size={16} />} onClick={() => setAttempt(value => value + 1)}>重新打开</Button></div></div> : null}
                    {launch ? (launch.native ? (
                        <HeliuNLEWorkspace
                            ref={nativeNleRef}
                            key={launch.editId}
                            projectId={projectId}
                            editId={launch.editId}
                            projectTitle={project.data?.title || '剪辑工程'}
                            mediaBaseUrl={launch.mediaBaseUrl || ''}
                            scope={scope}
                            onReady={({ revision: rev, width, height }) => {
                                setRevision(rev);
                                if (width > 0 && height > 0) setCompositionSize({ width, height });
                                setStudioReady(true);
                                setExportReady(true);
                                setLibraryReady(true);
                                setInspectorState({ editId: launch.editId, open: false });
                            }}
                            onRevisionChange={rev => setRevision(current => Math.max(current, rev))}
                            onHistoryChange={setHistoryState}
                            onInspectorChange={open => setInspectorState({ editId: launch.editId, open })}
                            onImportFiles={() => editAssetsRef.current?.chooseFiles()}
                            onPromptAssistant={text => promptInChat(text)}
                        />
                    ) : <>
                        <form ref={formRef} action={`${launch.studioUrl}/__session`} method="post" target={frameName} hidden>
                            <input name="ticket" value={launch.ticket} readOnly />
                        </form>
                        <iframe ref={frameRef} key={launch.editId} name={frameName} title="剪辑预览与时间线" className="min-h-0 w-full flex-1 border-0"
                            inert={timelineBusy} allow="clipboard-read; clipboard-write"
                            onLoad={() => { sendTheme(); sendStudioCommand('beeftv:workspace-chrome'); sendTimelineTabs(); }} />
                    </>) : null}
                </div>
            </main>
            <div id="editing-assistant" className="editing-assistant-column">
                <CanvasAssistantSidebar assistant={assistant} canvasTitle={project.data?.title || '剪辑工程'} workspaceMode="editing" dockSide="left" editId={launch?.editId} currentEditRevision={revision} dockable readOnly={!launch || !studioReady || timelineBusy} prefill={assistantPrefill}
                creativePlanning={creativePlanning} creativePlanningReady={Boolean(launch)}
                creativeBriefState={creativeBrief.data?.brief ? creativeBrief.data.revision === creativeBrief.data.confirmedRevision ? 'verified' : 'proposed' : undefined}
                onCreativePlanningChange={setCreativePlanning}
                creativeBriefPanel={({ onDiscuss, onHandoff, busy, handoffDisabled }) => <CreativeBriefCard key={projectId}
                    state={creativeBrief.data} planning={creativePlanning} loading={creativeBrief.isPending}
                    loadError={creativeBrief.isError ? '拍摄单读取失败' : undefined}
                    hasFootage={Boolean(materials.data?.materials.some(material => material.kind === 'video'))}
                    busy={busy} handoffDisabled={handoffDisabled} onDiscuss={onDiscuss} onHandoff={onHandoff}
                    onReload={() => void reloadCreativeBrief()}
                    onConfirm={revision => saveCreativeBrief(revision, { confirm: true })}
                    onSave={(revision, brief) => saveCreativeBrief(revision, { brief })} />}
                onExportCurrent={exportReady ? () => sendStudioCommand('beeftv:open-export') : undefined}
                onGeneratedMediaSaved={onGeneratedMediaSaved}
                prepareEditAttachment={prepareEditAttachment}
                recoverEditAttachment={recoverEditAttachment}
                captureVisual={async target => {
                    if (!launch) throw new Error('剪辑工程尚未打开');
                    const selection = await visualSelection();
                    if (target === 'selection' && !selection.clipIds.length) throw new Error('请先在时间线上选择片段');
                    const context = await getEditContext(projectId, launch.editId, scope);
                    const result = await readEditVisual(projectId, launch.editId, { expectedRevision: context.revision,
                        ...(target === 'selection' ? { clipIds: selection.clipIds } : { time: selection.playheadTime }) }, scope);
                    return result.images.map((image): AssistantImage => ({ id: crypto.randomUUID(), name: `${target === 'selection' ? '选中片段' : '当前画面'} · ${image.time.toFixed(2)}s`,
                        mimeType: image.mimeType, data: image.data, source: `edit:${launch.editId};revision:${result.revision};time:${image.time};clips:${selection.clipIds.join(',')}`.slice(0, 512) }));
                }}
                resolveVisualReferences={async text => {
                    if (!launch) throw new Error('剪辑工程尚未打开');
                    const files = [...new Set(Array.from(text.matchAll(/@\[media:([^\]]+)\]/g), match => match[1]))];
                    if (files.length > 8) throw new Error('一次最多引用 8 个工程素材');
                    const images: AssistantImage[] = [];
                    for (const file of files) {
                        const material = materials.data?.materials.find(material => material.file === file);
                        if (!material) throw new Error('引用的素材已变化，请重新选择');
                        if (material.kind !== 'image') continue;
                        const result = await readEditVisual(projectId, launch.editId, { file }, scope);
                        images.push(...result.images.map((image): AssistantImage => ({ id: crypto.randomUUID(), name: material.title.slice(0, 120),
                            mimeType: image.mimeType, data: image.data, source: `media:${file};revision:${result.revision};time:${image.time}`.slice(0, 512) })));
                    }
                    return images;
                }}
                selectedNodeIds={[]} references={references} includeAssetLibrary={false}
                workspaceLabel={activeTimeline ? `时间线 · ${activeTimeline.title}` : '当前剪辑工程'} referencesLabel="工程素材" onLocateNodes={locateNodes}
                proposalActionLabel="生成素材" onRunProposal={runProposal}
                onOpenModelSettings={openConnections} /></div>
        </div>
        <AppModal title="重命名工程" open={projectRenameOpen}
            onCancel={() => { if (!renamingProject) setProjectRenameOpen(false); }}
            onOk={() => void saveProjectName()} confirmLoading={renamingProject}
            okText="保存" cancelText="取消" okButtonProps={{ disabled: !projectRename.trim() }}>
            <Input aria-label="工程名称" value={projectRename} autoFocus maxLength={150} disabled={renamingProject}
                onChange={event => setProjectRename(event.target.value)} onPressEnter={() => void saveProjectName()} />
        </AppModal>
        <AppModal title={timelineDialog?.action === 'remove' ? '移除时间线' : '重命名时间线'} open={Boolean(timelineDialog)}
            onCancel={() => { if (!timelineBusy) setTimelineDialog(undefined); }} onOk={confirmTimelineDialog}
            confirmLoading={timelineBusy} okText={timelineDialog?.action === 'remove' ? '移除' : '保存'}
            okButtonProps={{ danger: timelineDialog?.action === 'remove', disabled: timelineDialog?.action === 'rename' && !timelineTitle.trim() }}
            cancelText="取消">
            {timelineDialog?.action === 'remove'
                ? <p>从这个工程的标签中移除「{timelineDialog.timeline.title}」？工程素材会保留。</p>
                : <Input aria-label="时间线名称" placeholder="输入时间线名称" value={timelineTitle} maxLength={100}
                    disabled={timelineBusy} autoFocus onChange={event => setTimelineTitle(event.target.value)} onPressEnter={confirmTimelineDialog} />}
        </AppModal>
        {launch ? <EditWorkflowLibrary open={examplesOpen} onClose={() => setExamplesOpen(false)}
            onOpenTextPresets={libraryReady ? () => sendStudioCommand('beeftv:reveal-text-presets') : undefined}
            onUsePrompt={text => {
                setExamplesOpen(false);
                setCreativePlanning(false);
                assistant.setOpen(true);
                setAssistantPrefill({ id: crypto.randomUUID(), text });
            }}
            onImportFiles={files => {
                setExamplesOpen(false);
                setEditCommand({ action: 'import-files', id: crypto.randomUUID(), files });
            }} /> : null}
        <AppModal title="自定义画面尺寸" open={customSizeOpen} onCancel={() => { if (!savingSize) setCustomSizeOpen(false); }}
            onOk={() => void applyCompositionSize(customSize.width, customSize.height)} confirmLoading={savingSize} okText="应用">
            <p className="mb-3 text-sm text-[var(--muted-foreground)]">设置工程的画面宽高，时间线素材会按新画幅重新预览。</p>
            <div className="mb-4 grid grid-cols-2 gap-2">{compositionSizes.map(size => <Button key={size.key} disabled={savingSize}
                onClick={() => void applyCompositionSize(size.width, size.height)}>{size.label}</Button>)}</div>
            <div className="grid grid-cols-2 gap-3">
                <label className="grid gap-1 text-sm">宽度<InputNumber min={1} max={8192} precision={0} value={customSize.width} onChange={width => setCustomSize(size => ({ ...size, width: Number(width) || 0 }))} /></label>
                <label className="grid gap-1 text-sm">高度<InputNumber min={1} max={8192} precision={0} value={customSize.height} onChange={height => setCustomSize(size => ({ ...size, height: Number(height) || 0 }))} /></label>
            </div>
            {sizeError ? <p role="alert" className="mt-3 text-sm text-destructive">{sizeError}</p> : null}
        </AppModal>
        {sizeError && !customSizeOpen ? <span role="alert" className="absolute left-4 top-14 z-10 rounded bg-surface p-2 text-xs text-destructive">{sizeError}</span> : null}
        <PostEditDonateToast visible={donateToastVisible} onDismiss={() => setDonateToastVisible(false)} />
    </section>;
}
