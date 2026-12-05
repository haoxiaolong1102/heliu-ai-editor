import { App, Button, Dropdown, Tooltip } from "antd";
import { History, MessageSquarePlus, X, Clapperboard, ArrowUpRight } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { WorkingDots } from "@/components/ai/working-indicator";
import { CanvasAssistantHistory } from "./canvas-assistant-history";
import { AssistantExecutionProcess } from './assistant-execution-process';
import { useAssistantMessageQueue, type QueuedAssistantMessage } from './use-assistant-message-queue';
import { AssistantMessageQueueView } from './assistant-message-queue-view';

import { AppDrawer } from "@/components/ui/product/app-drawer";
import { referencedAssetIdsInPrompt, buildAssetMentionReferences, type CanvasResourceReference } from "@/lib/canvas/canvas-resource-references";
import { useAssetStore } from '@/stores/use-asset-store';
import { assistantReferenceImages, prepareAssistantImage, ASSISTANT_IMAGE_LIMIT } from '@/services/assistant-images';
import type { AssistantImage, AssistantMedia } from '@/services/api/agent-assistant';
import { assistantFileKind, prepareAssistantMedia, assistantReferencedMedia, ASSISTANT_FILE_TYPE_NOTICE } from '@/services/assistant-media';
import type { AssistantGenerationProposal } from "@/services/api/agent-assistant";
import { ASSISTANT_STARTER_PROMPTS, EDITING_ASSISTANT_STARTER_PROMPTS, assistantStatusNotice } from "./canvas-assistant-copy";
import { CanvasAssistantComposer } from "./canvas-assistant-composer";
import { CanvasAssistantReply, CanvasAssistantUserMessage } from "./canvas-assistant-turn";
import { ASSISTANT_MAX_WIDTH, ASSISTANT_MIN_WIDTH, type CanvasAssistantController } from "./use-canvas-assistant";
import "./canvas-assistant-sidebar.css";
import { CreatorMediaTasks, useCreatorMediaActions } from './creator-media-tasks';
import { captureUserScope, assertUserScope } from '@/lib/user-scope-guard';
import { getMediaProposalTask } from '@/services/api/creator';
import type { AssistantSkillProgress, AssistantTurn, AssistantWorkflow } from '@/services/api/agent-assistant';
import type { HubSkill } from '@/services/api/skill-hub';
import type { EditorialPreview, EditorialProposal, EditorialStageRole, EditorialRequest } from '@/services/api/agent-assistant';
import { CREATIVE_PLANNER, EditorialStageReceipts, EditorialCartoonAvatar, editorialReview, editorialRoleName, editorialTurns, isEditorialTeamWorkflow } from './editorial-team';
import { EditorialPreviews } from './editorial-previews';
import { latestEditorialWorkflows, resolveWorkflowDisplay } from './creator-workflow';
import { requestsEditorialExport, requestsEditSpecialist, standaloneFineCutRequest, standaloneVlogRequest } from './editing-message-intent';
import { AssistantSkillProgressCard, EVA_FULL_WORKFLOW_REQUEST, isEvaVideoSkill, latestSkillRun, skillContinueText, wantsSkillContinuation } from './assistant-skill-progress';
import { DirectorDynamicChoicesCard, DirectorQuickSetupCard, parseDirectorChoicesFromReply } from '@/components/edit/director-brief-picker';

type Props = {
    captureVisual?: (target: 'preview' | 'selection') => Promise<AssistantImage[]>;
    resolveVisualReferences?: (text: string) => Promise<AssistantImage[]>;
    prepareEditAttachment?: (file: File) => Promise<AssistantMedia>;
    recoverEditAttachment?: (attachment: AssistantMedia) => Promise<AssistantMedia>;
    assistant: CanvasAssistantController;
    canvasTitle: string;
    dockable: boolean;
    readOnly: boolean;
    selectedNodeIds: string[];
    references: CanvasResourceReference[];
    includeAssetLibrary?: boolean;
    workspaceLabel?: string;
    workspaceMode?: "canvas" | "editing";
    dockSide?: "left" | "right";
    editId?: string;
    currentEditRevision?: number;
    onGeneratedMediaSaved?: (editId: string, revision: number) => void;
    onExportCurrent?: () => void;
    referencesLabel?: string;
    onLocateNodes: (nodeIds: string[]) => void;
    onRunProposal: (proposal: AssistantGenerationProposal) => void;
    onOpenModelSettings: () => void;
    proposalFeedback?: Record<string, string>;
    proposalActionLabel?: string;
    prefill?: { id: string; text: string; autoRun?: boolean; focus?: boolean; kind?: 'specialist' | 'planning' };
    creativePlanning?: boolean;
    creativePlanningReady?: boolean;
    creativeBriefState?: 'proposed' | 'verified';
    onCreativePlanningChange?: (active: boolean) => void;
    creativeBriefPanel?: (actions: { onDiscuss: () => void; onHandoff: (revision: number) => void; busy: boolean; handoffDisabled: boolean }) => ReactNode;
};

export function CanvasAssistantSidebar(props: Props) {
    const { assistant, canvasTitle, dockable, readOnly, selectedNodeIds, references, onLocateNodes, onRunProposal, onOpenModelSettings } = props;
    const isEditing = props.workspaceMode === "editing";
    const planningSelected = isEditing && props.creativePlanning;
    const [editorialRole, setEditorialRole] = useState<EditorialStageRole>();
    const [selectedSkill, setSelectedSkill] = useState<HubSkill | null>(null);
    const selectedEva = isEditing && isEvaVideoSkill(selectedSkill);
    const dockSide = props.dockSide || 'right';
    const resizeStart = useRef<{ x: number; width: number } | undefined>(undefined);
    useEffect(() => { setEditorialRole(undefined); }, [assistant.projectId, props.editId]);
    const visibleRole = planningSelected ? CREATIVE_PLANNER.id : editorialRole;
    const showCodexChoice = isEditing && !planningSelected && !editorialRole && !selectedEva && assistant.localCodexState;
    const liveStages = assistant.streaming ? assistant.editorialStages : [];
    const liveStage = liveStages.at(-1);
    const fastFineCut = isEditing && liveStage?.role === 'fine_cut' && liveStage.state === 'running' && Boolean(liveStage.progress);
    const currentSkill = isEditing ? latestSkillRun(assistant.turns)?.skillProgress : undefined;
    const liveSkill = isEditing && assistant.streaming ? assistant.skillProgress : undefined;
    const skillWorking = isEditing && assistant.streaming && Boolean(liveSkill || isEvaVideoSkill(assistant.pendingRequestedSkill));
    const canSupplement = assistant.canSupplement && !fastFineCut && !skillWorking;
    const teamReview = editorialReview(assistant.turns, liveStages, props.currentEditRevision);
    const { workflow: teamWorkflow, current: currentStage } = teamReview;
    const supplementEditorial = isEditing && assistant.activeEngine !== 'codex'
        && Boolean(liveStages.length || editorialRole && teamWorkflow);
    const starterPrompts = isEditing ? EDITING_ASSISTANT_STARTER_PROMPTS : ASSISTANT_STARTER_PROMPTS;
    const visibleTurns = planningSelected ? editorialTurns(assistant.turns, CREATIVE_PLANNER.id) : assistant.turns;
    const editorialWorkflowSnapshots = useMemo(() => latestEditorialWorkflows(assistant.turns), [assistant.turns]);
    const editorialWorkflowSnapshotsRef = useRef(editorialWorkflowSnapshots);
    editorialWorkflowSnapshotsRef.current = editorialWorkflowSnapshots;
    const pendingUserQueue = useRef(false);
    const mediaActions = useCreatorMediaActions(assistant,readOnly,pendingUserQueue,props.editId);
    const callbacksRef = useRef({ onLocateNodes, onRunProposal });
    callbacksRef.current = { onLocateNodes, onRunProposal };
    const locateNodes = useCallback((ids: string[]) => callbacksRef.current.onLocateNodes(ids), []);
    const { message } = App.useApp();
    const [scope] = useState(() => captureUserScope());
    const [resuming, setResuming] = useState(false);
    const resume = useCallback(async (workflow: AssistantWorkflow, turn: AssistantTurn) => {
        if (resuming || assistant.streaming || assistant.sessionBusy) return;
        if (isEvaVideoSkill(turn.requestedSkill) || turn.skillProgress) {
            message.info('请按 EVA 进度卡片上的步骤继续。');
            return;
        }
        const current = resolveWorkflowDisplay(workflow, turn, editorialWorkflowSnapshotsRef.current);
        if (current.editorial && isEditorialTeamWorkflow(current.workflow)) {
            message.info('请在当前对话查看流程记录与可用操作。');
            return;
        }
        if (current.editorial && current.completed) {
            message.info('该流程已完成，可以直接在聊天框提出新的修改要求。');
            return;
        }
        workflow = current.workflow;
        turn = current.turn;
        setResuming(true);
        try {
            const assetIDs = new Set<string>();
            for (const step of workflow.steps) if (step.taskId && step.taskKind === 'generation') {
                const task = await getMediaProposalTask(assistant.projectId, step.taskId, scope);
                for (const output of task.outputs || []) if (output.materializedAssetId) assetIDs.add(output.materializedAssetId);
            }
            assertUserScope(scope);
            await assistant.send(turn.editorialRole ? `继续完成剪辑流程：${workflow.goal}` : `继续已保存的任务 ${workflow.id}：${workflow.goal}。先用 workflow_read 读取最新步骤，核对原任务、候选和文件摘要，复用现有结果，从未完成处继续；不要重复提交已受理的生成或重复加入轨道。`, [],
                [...(turn.references || []), ...[...assetIDs].map(id => ({ kind: 'asset' as const, id }))], undefined, [], [],
                { editorialRole: turn.editorialRole, ...(turn.editorialRole ? { resumeWorkflowId: workflow.id } : {}) });
        } catch (error) { message.error(error instanceof Error ? error.message : '继续任务失败'); }
        finally { setResuming(false); }
    }, [resuming, assistant.streaming, assistant.sessionBusy, assistant.projectId, assistant.send, scope, message]);
    const resumeWorkflow = useCallback((workflow: AssistantWorkflow, turn: AssistantTurn) => { void resume(workflow, turn); }, [resume]);
    const runProposal = useCallback((proposal: AssistantGenerationProposal) => {
        if (proposal.assetGeneration) void mediaActions.start(proposal); else callbacksRef.current.onRunProposal(proposal);
    }, [mediaActions.start]);
    const proposalFeedback = useMemo(() => ({ ...props.proposalFeedback, ...mediaActions.feedback }), [props.proposalFeedback, mediaActions.feedback]);
    const undoTurn = useCallback((turnId: string) => { void assistant.undoTurn(turnId); }, [assistant.undoTurn]);
    const [draft, setDraft] = useState("");
    const [composerFocusRequest, setComposerFocusRequest] = useState(0);
    const [images, setImages] = useState<AssistantImage[]>([]);
    const [media, setMedia] = useState<AssistantMedia[]>([]);
    const decisionBlocked = Boolean(draft.trim() || images.length || media.length || selectedSkill);
    const [imageBusy, setImageBusy] = useState(false);
    const preparingRef = useRef(false);
    const assets = useAssetStore(state => state.assets);
    const imageGeneration = useRef(0);
    const imageScope = useRef({ projectId: assistant.projectId, sessionId: assistant.sessionId, editId: props.editId });
    useLayoutEffect(() => {
        const previous = imageScope.current;
        if (previous.projectId !== assistant.projectId || previous.editId !== props.editId || previous.sessionId && previous.sessionId !== assistant.sessionId) {
            imageGeneration.current++; setImages([]); setMedia([]); setImageBusy(false); preparingRef.current = false;
        }
        imageScope.current = { projectId: assistant.projectId, sessionId: assistant.sessionId, editId: props.editId };
    }, [assistant.projectId, assistant.sessionId, props.editId]);
    const addImages = async (load: () => Promise<AssistantImage[]>) => {
        if (imageBusy || preparingRef.current || assistant.streaming || assistant.modelBusy) return;
        const generation = imageGeneration.current;
        preparingRef.current = true; setImageBusy(true);
        try {
            const added = await load(); assertUserScope(scope);
            if (generation !== imageGeneration.current) return;
            if (images.length + added.length > ASSISTANT_IMAGE_LIMIT) throw new Error('一次消息最多带 8 张图片');
            setImages(current => [...current, ...added]);
        } catch (error) { if (generation === imageGeneration.current) message.error(error instanceof Error ? error.message : '读取图片失败'); }
        finally { if (generation === imageGeneration.current) { preparingRef.current = false; setImageBusy(false); } }
    };
    const addFiles = async (files: File[]) => {
        if (imageBusy || preparingRef.current || assistant.streaming || assistant.modelBusy || !files.length) return;
        if (files.some(file => !assistantFileKind(file))) { message.error(ASSISTANT_FILE_TYPE_NOTICE); return; }
        if (files.filter(file => assistantFileKind(file) === 'image').length + images.length > 8 || files.filter(file => assistantFileKind(file) !== 'image').length + media.length > 8) { message.error('一条消息最多带 8 张图片和 8 个其他附件'); return; }
        const generation = imageGeneration.current; preparingRef.current = true; setImageBusy(true);
        try {
            for (const file of files) {
                if (generation !== imageGeneration.current) return;
                if (assistantFileKind(file) === 'image') {
                    const image = await prepareAssistantImage(file, file.name); assertUserScope(scope);
                    if (generation === imageGeneration.current) setImages(current => [...current, image]);
                } else {
                    const attachment = await (props.prepareEditAttachment ? props.prepareEditAttachment(file) : prepareAssistantMedia(file, scope));
                    assertUserScope(scope);
                    if (generation === imageGeneration.current) setMedia(current => [...current, attachment]);
                }
            }
        } catch (error) { if (generation === imageGeneration.current) message.error(error instanceof Error ? error.message : '准备附件失败，已完成的附件会保留'); }
        finally { if (generation === imageGeneration.current) { preparingRef.current = false; setImageBusy(false); } }
    };
    const reattachMedia = useCallback((attachment: AssistantMedia, previousText: string) => {
        if (!props.recoverEditAttachment || readOnly || imageBusy || preparingRef.current || assistant.streaming || assistant.modelBusy) return;
        const complete = () => {
            setDraft(previous => previous.trim() ? previous : previousText);
            setComposerFocusRequest(previous => previous + 1);
        };
        if (media.some(item => item.assetId && item.assetId === attachment.assetId)) {
            complete();
            return;
        }
        if (media.length >= 8) { message.error('一条消息最多带 8 个附件'); return; }
        const generation = imageGeneration.current;
        preparingRef.current = true;
        setImageBusy(true);
        void props.recoverEditAttachment(attachment).then(ready => {
            assertUserScope(scope);
            if (generation !== imageGeneration.current) return;
            setMedia(previous => [...previous, ready]);
            complete();
        }).catch(error => {
            if (generation === imageGeneration.current) message.error(error instanceof Error ? error.message : '重新附上文件失败');
        }).finally(() => {
            if (generation === imageGeneration.current) { preparingRef.current = false; setImageBusy(false); }
        });
    }, [props.recoverEditAttachment, readOnly, imageBusy, assistant.streaming, assistant.modelBusy, media, scope, message]);
    useEffect(() => { setSelectedSkill(null); }, [assistant.projectId]);
    const [selectionAttached, setSelectionAttached] = useState(true);
    const logRef = useRef<HTMLDivElement | null>(null);
    const logContentRef = useRef<HTMLDivElement | null>(null);
    const followLatestRef = useRef(true);
    const [showLatest, setShowLatest] = useState(false);
    function selectEditorialRole(role?: EditorialStageRole) {
        props.onCreativePlanningChange?.(false);
        setEditorialRole(role);
        followLatestRef.current = true;
        setShowLatest(false);
        assistant.setOpen(true);
    }
    const resumeSkill = useCallback(async (progress: AssistantSkillProgress) => {
        if (!progress.resumable || currentSkill?.turnId !== progress.turnId || resuming || assistant.streaming || assistant.modelBusy || readOnly) return false;
        setResuming(true);
        try {
            assertUserScope(scope);
            setEditorialRole(undefined);
            followLatestRef.current = true;
            assistant.setOpen(true);
            return await assistant.send(skillContinueText(progress), [], [], undefined, [], [], { resumeSkillRunId: progress.workflowId });
        } finally { setResuming(false); }
    }, [currentSkill, resuming, assistant, readOnly, scope]);
    const onResumeSkill = useCallback((progress: AssistantSkillProgress) => {
        void resumeSkill(progress).catch(error => message.error(error instanceof Error ? error.message : '继续技能失败'));
    }, [resumeSkill, message]);
    useLayoutEffect(() => {
        followLatestRef.current = true;
        setShowLatest(false);
    }, [assistant.projectId, assistant.sessionId]);
    useEffect(() => {
        const content = logContentRef.current;
        if (!content) return;
        let frame = 0;
        const observer = new ResizeObserver(() => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                const log = logRef.current;
                if (log && followLatestRef.current) log.scrollTop = log.scrollHeight;
            });
        });
        observer.observe(content);
        return () => { observer.disconnect(); cancelAnimationFrame(frame); };
    }, [dockable, assistant.open]);

    // 新的一条选择又可以被带上：用户移除只对当前这条消息生效。
    useEffect(() => {
        setSelectionAttached(true);
    }, [selectedNodeIds.join(",")]);

    const turnCount = visibleTurns.length;
    useLayoutEffect(() => {
        const node = logRef.current;
        if (node && followLatestRef.current) node.scrollTop = node.scrollHeight;
    }, [turnCount, visibleRole, assistant.streamed, assistant.pendingUserText, assistant.lifecycleNotice, assistant.toolActivity, assistant.execution, assistant.editorialStages, liveSkill, proposalFeedback]);

    const suppressNoModelForCodex = Boolean(
        isEditing
        && assistant.status?.reason === "model_not_configured"
        && (assistant.localCodexState === "ready" || assistant.localCodexState === "checking"),
    );
    const notice = assistant.status && !assistant.status.available && assistant.status.reason !== "host_starting" && !suppressNoModelForCodex
        ? assistantStatusNotice(assistant.status.reason)
        : null;
    const composerReadOnly = readOnly && !(props.creativePlanning && props.creativePlanningReady);
    const composerDisabled = composerReadOnly || fastFineCut || skillWorking;
    const composerReason = composerReadOnly ? (isEditing ? '剪辑工程尚未就绪。' : '这个画布是只读的，不能让助手改动。')
        : skillWorking ? 'EVA 正在制作，暂停后可从已记录的步骤继续。'
        : fastFineCut ? '精剪进行中，完成后可发送新要求。' : undefined;
    const attachedIds = selectionAttached ? selectedNodeIds : [];

    const dispatchMessage = useCallback(async (text: string, nodeIds: string[], options: EditorialRequest & { queued?: boolean; onAdmitted?: () => void } = {}) => {
        const queued = Boolean(options.queued);
        const planning = isEditing && !queued && !options.editorialRole && props.creativePlanning;
        const handoff = isEditing && options.creativeBriefRevision !== undefined;
        if (!text || (readOnly && !(planning && props.creativePlanningReady)) || assistant.streaming || assistant.sessionBusy || preparingRef.current) return false;
        const attachedImages = queued || handoff ? [] : images;
        const attachedMedia = queued || handoff ? [] : media;
        const routingContext = {
            currentRole: currentStage?.role, selectedRole: editorialRole, skillSelected: Boolean(selectedSkill), queued,
            activeMode: teamWorkflow?.editorialRequest?.mode,
            explicitRequest: Boolean(options.editorialRole || options.resumeWorkflowId || options.editorialAction || options.editorialExpectedRole
                || options.editorialProposalId || options.editorialCandidateId || options.exportRequested || options.editorialReview || options.editorialMode),
        };
        const codexOnlyMode = Boolean(assistant.localCodexState && !assistant.status?.model?.id);
        const specialistRequest = isEditing && !routingContext.explicitRequest && !editorialRole && !selectedSkill && requestsEditSpecialist(text);
        const codexEdit = (assistant.assistantEngine === 'codex' || (codexOnlyMode && assistant.localCodexState === 'ready')) && isEditing
            && !isEvaVideoSkill(selectedSkill) && (codexOnlyMode || (!editorialRole && !routingContext.explicitRequest));
        const vlogRequest = isEditing && !planning && !codexEdit && !specialistRequest ? standaloneVlogRequest(text, routingContext) : undefined;
        const fineCutRequest = isEditing && !codexEdit && !specialistRequest ? standaloneFineCutRequest(text, routingContext) : undefined;
        const reviewingCurrentStage = Boolean(editorialRole && currentStage?.role === editorialRole);
        const workflowSkill = !codexEdit && !specialistRequest && !fineCutRequest && !vlogRequest && options.editorialMode !== 'vlog' && teamWorkflow?.editorialRequest?.role === 'shotcraft'
            && (reviewingCurrentStage || options.resumeWorkflowId === teamWorkflow.id)
            ? assistant.turns.findLast(turn => turn.requestedSkill?.name === 'video-shotcraft'
                && turn.editorialStages?.some(stage => stage.workflowId === teamWorkflow.id))?.requestedSkill
            : undefined;
        const requestedSkill = queued || planning || handoff ? undefined : selectedSkill ?? workflowSkill ?? undefined;
        // @ 引用到的素材库素材由界面按用户原文推导后交给后端校验归属：
        // 模型不能自己声明要读哪些素材。
        const assetReferences = [...new Set([...referencedAssetIdsInPrompt(text), ...attachedMedia.flatMap(item => item.assetId ? [item.assetId] : [])])]
            .map((id) => ({ kind: "asset" as const, id }));
        const generation = imageGeneration.current;
        preparingRef.current = true; setImageBusy(true);
            try {
                const available = [...references, ...(props.includeAssetLibrary !== false ? buildAssetMentionReferences(assets) : [])];
                const mediaReferences = [...new Map([...attachedMedia, ...assistantReferencedMedia(text, nodeIds, available)].map(item => [item.assetId || item.nodeId || item.id, item])).values()];
                if (mediaReferences.length > 8) throw new Error('附件和音视频引用合计最多 8 项，请减少引用或选区');
                const referenced = await assistantReferenceImages(text, assistant.status?.model?.maxImages ? nodeIds : [], available, assistant.projectId);
                const editing = await props.resolveVisualReferences?.(text) || [];
                assertUserScope(scope);
                if (generation !== imageGeneration.current) return false;
                const visual = [...attachedImages, ...referenced, ...editing];
                if (visual.length > ASSISTANT_IMAGE_LIMIT) throw new Error('附件和引用合计最多 8 张图片，请减少引用或取消部分选区');
                await mediaActions.resume();
                assertUserScope(scope);
                if (generation !== imageGeneration.current) return false;
                followLatestRef.current = true;
                if (!queued) { setDraft(''); setImages([]); setMedia([]); setSelectedSkill(null); }
                preparingRef.current = false; setImageBusy(false);
                const allAssetReferences = [...new Map([...assetReferences, ...mediaReferences.flatMap(item => item.assetId ? [{ kind: 'asset' as const, id: item.assetId }] : [])].map(item => [item.id, item])).values()];
                const queuedReview = queued && currentStage?.state === 'proposed' && teamWorkflow?.editorialRequest?.review;
                const refineStage = teamWorkflow && currentStage && reviewingCurrentStage && (!queued || queuedReview);
                const exportRequested = !queued && (refineStage ? currentStage.role : editorialRole) === 'deliver' && requestsEditorialExport(text);
                const explicitEva = isEditing && isEvaVideoSkill(requestedSkill);
                if (explicitEva) setEditorialRole(undefined);
                const editorial: EditorialRequest = planning ? { creativePlanning: true } : (codexEdit || explicitEva || specialistRequest) ? {} : vlogRequest || fineCutRequest || (options.editorialRole ? {
                    editorialRole: options.editorialRole,
                    creativeBriefRevision: options.creativeBriefRevision,
                    editorialMode: options.editorialMode,
                    editorialAction: options.editorialAction,
                    editorialExpectedRole: options.editorialExpectedRole,
                    editorialProposalId: options.editorialProposalId,
                    editorialCandidateId: options.editorialCandidateId,
                    resumeWorkflowId: options.resumeWorkflowId,
                    exportRequested: options.exportRequested,
                } : refineStage ? {
                    editorialRole: teamWorkflow.editorialRequest?.role || 'auto',
                    editorialMode: teamWorkflow.editorialRequest?.mode,
                    editorialAction: (currentStage.state === 'failed' || currentStage.state === 'blocked') && /^(?:请|ji\s*)?(?:继续(?:剪(?:辑)?)?|重试|接着来|再试一次)[。！？!?\s]*$/iu.test(text) ? 'retry' : 'revise',
                    editorialExpectedRole: currentStage.role,
                    resumeWorkflowId: teamWorkflow.id,
                    exportRequested,
                } : {});
                if (editorial.editorialRole && ['auto', 'shotcraft', 'rough_cut', 'direct', 'fine_cut'].includes(editorial.editorialRole)) editorial.editorialReview = true;
                const effectiveRole = codexEdit ? (options.editorialRole || editorialRole) : undefined;
                const finalText = effectiveRole && !text.startsWith(`【${editorialRoleName(effectiveRole)}】`)
                    ? `【当前聚焦岗位：${editorialRoleName(effectiveRole)}】\n${text}`
                    : text;
                const admitted = await assistant.send(finalText, nodeIds, allAssetReferences, requestedSkill, visual, mediaReferences, {
                    onAdmitted: !planning && (vlogRequest || fineCutRequest) ? () => {
                        setEditorialRole(vlogRequest ? 'direct' : 'fine_cut');
                        options.onAdmitted?.();
                    } : options.onAdmitted,
                    ...(isEditing ? editorial : {}),
                    ...(codexEdit ? { assistantEngine: 'codex' as const } : {}),
                });
                if (admitted === false && !queued && generation === imageGeneration.current) { setImages(images); setMedia(media); setDraft(current => current || draft); setSelectedSkill(current => current || selectedSkill); }
                return admitted === true;
            } catch (error) { message.error(error instanceof Error ? error.message : '读取引用图片失败'); return false; }
            finally { if (generation === imageGeneration.current) { preparingRef.current = false; setImageBusy(false); } }
    }, [assistant, draft, readOnly, selectedSkill, images, media, references, assets, props.includeAssetLibrary, props.resolveVisualReferences, props.creativePlanning, props.creativePlanningReady, scope, message, mediaActions.resume, isEditing, editorialRole, teamWorkflow, currentStage]);
    const handledPrefillId = useRef<string | null>(null);
    useEffect(() => {
        if (!props.prefill || handledPrefillId.current === props.prefill.id) return;
        const text = props.prefill.text;
        if (props.prefill.autoRun && text.trim()) {
            const waitingCodex = assistant.localCodexState === 'checking' && !assistant.status?.model?.id;
            if (readOnly || waitingCodex || assistant.sessionBusy || assistant.streaming || preparingRef.current) return;
            handledPrefillId.current = props.prefill.id;
            setDraft('');
            void dispatchMessage(text.trim(), selectedNodeIds);
            return;
        }
        handledPrefillId.current = props.prefill.id;
        if (props.prefill.kind) {
            setEditorialRole(undefined);
            setSelectedSkill(null);
            followLatestRef.current = true;
            setShowLatest(false);
        }
        if (text) setDraft(previous => isEditing && previous.trim() && previous.trim() !== text.trim()
            ? `${previous.trimEnd()}\n\n${text}` : text);
        if (props.prefill.focus) setComposerFocusRequest(current => current + 1);
    }, [props.prefill, isEditing, readOnly, assistant.sessionBusy, assistant.streaming, dispatchMessage, selectedNodeIds]);
    const submitQueued = useCallback((item: QueuedAssistantMessage, onAdmitted: () => void) => dispatchMessage(item.text, item.selectedNodeIds, { queued: true, onAdmitted }), [dispatchMessage]);
    const queued = useAssistantMessageQueue({ assistant, submit: submitQueued, disabled: readOnly || !assistant.open, busy: imageBusy || Boolean(images.length || media.length || selectedSkill) });
    pendingUserQueue.current = Boolean(queued.messages.length || queued.busyId);
    useEffect(() => { mediaActions.notifyUserQueueChanged(); }, [queued.messages.length, queued.busyId, mediaActions.notifyUserQueueChanged]);
    const [queueSaving, setQueueSaving] = useState(false);
    const send = useCallback(() => {
        const text = draft.trim() || (images.length || media.length ? '请分析这些附件。' : selectedEva && !props.creativePlanning ? EVA_FULL_WORKFLOW_REQUEST : '');
        if (!text || assistant.sessionBusy || imageBusy || queueSaving || preparingRef.current) return;
        const resumesEva = wantsSkillContinuation(text) && (assistant.assistantEngine !== 'codex' || /EVA/iu.test(text));
        if (!props.creativePlanning && currentSkill?.resumable && !assistant.streaming && !selectedSkill && !images.length && !media.length && resumesEva) {
            void resumeSkill(currentSkill).then(accepted => { if (accepted) setDraft(current => current === draft ? '' : current); })
                .catch(error => message.error(error instanceof Error ? error.message : '继续技能失败'));
            return;
        }
        if (composerDisabled) return;
        if (props.creativePlanning && (assistant.streaming || queued.messages.length)) return;
        if (assistant.streaming && supplementEditorial) {
            if (!canSupplement) { message.info('当前阶段正在准备，请稍后发送。'); return; }
            setQueueSaving(true);
            void assistant.supplement(text).then(accepted => { if (accepted) setDraft(current => current === draft ? '' : current); })
                .finally(() => setQueueSaving(false));
            return;
        }
        if (assistant.streaming || queued.messages.length) {
            if (selectedSkill || images.length || media.length) { message.info('排队消息支持文字和素材引用；附件与技能请在当前轮结束后发送。'); return; }
            setQueueSaving(true);
            void queued.enqueue(text, attachedIds).then(() => setDraft(current => current === draft ? '' : current))
                .catch(error => message.error(error instanceof Error ? error.message : '排队失败，消息仍保留在输入框'))
                .finally(() => setQueueSaving(false));
            return;
        }
        if (queued.paused) void queued.resume().then(() => dispatchMessage(text, attachedIds)).catch(error => message.error(error instanceof Error ? error.message : '发送失败'));
        else void dispatchMessage(text, attachedIds);
    }, [assistant, queued, queueSaving, draft, images, media, selectedSkill, selectedEva, composerDisabled, imageBusy, attachedIds, message, dispatchMessage, supplementEditorial, canSupplement, currentSkill, resumeSkill, props.creativePlanning]);

    const startResize = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        resizeStart.current = { x: event.clientX, width: assistant.width };
        event.currentTarget.setPointerCapture(event.pointerId);
    }, [assistant.width]);

    const sessionItems = assistant.sessions.length
        ? assistant.sessions.map((session) => ({
              key: session.sessionId,
              label: session.title || "还没有内容的对话",
              onClick: () => { setEditorialRole(undefined); void assistant.activateSession(session.sessionId); },
          }))
        : [{ key: "empty", label: "还没有别的对话", disabled: true }];

    const assistantActionsBusy = !assistant.historyLoaded || assistant.modelBusy || assistant.sessionBusy || imageBusy || queueSaving || Boolean(queued.messages.length);
    const actionsDisabled = readOnly || assistantActionsBusy;
    const planningActionsDisabled = !props.creativePlanningReady || assistantActionsBusy || assistant.streaming;
    const planningNavigationDisabled = assistant.streaming || assistant.sessionBusy || imageBusy || queueSaving || Boolean(queued.messages.length);
    const discussCreativeBrief = () => {
        if (planningNavigationDisabled) return;
        setEditorialRole(undefined);
        setSelectedSkill(null);
        props.onCreativePlanningChange?.(true);
        followLatestRef.current = true;
        setShowLatest(false);
        assistant.setOpen(true);
        setComposerFocusRequest(current => current + 1);
    };
    const handoffCreativeBrief = (revision: number) => {
        if (actionsDisabled || assistant.streaming || decisionBlocked) return;
        selectEditorialRole('rough_cut');
        void dispatchMessage('请按已确认拍摄单匹配素材，做一版可审阅的初剪。根据真实画面匹配，请列出镜头与实拍素材的对应关系和缺失项。', [], {
            editorialRole: 'rough_cut', editorialReview: true, creativeBriefRevision: revision,
        });
    };
    const directorProposal = currentStage?.role === 'direct' && currentStage.state === 'proposed' && currentStage.proposal?.previews?.length
        ? currentStage.proposal : undefined;
    const savedDirectorProposal = directorProposal ?? assistant.turns.flatMap(turn => turn.editorialStages || []).findLast(stage => stage.role === 'direct'
        && stage.proposal?.previews?.length && stage.proposal.basisRevision === props.currentEditRevision)?.proposal;
    const discussEditorial = (role: EditorialStageRole) => {
        selectEditorialRole(role);
        setComposerFocusRequest(current => current + 1);
    };
    const approveEditorial = (role: EditorialStageRole, proposal: EditorialProposal, preview?: EditorialPreview) => {
        if (!teamWorkflow || actionsDisabled || assistant.streaming || decisionBlocked || teamReview.stale || currentStage?.state !== 'proposed'
            || currentStage.role !== role || currentStage.proposal?.id !== proposal.id) return;
        if (proposal.previews?.length && (!preview || role !== 'direct' || props.currentEditRevision !== proposal.basisRevision
            || !proposal.previews.some(item => item.candidateId === preview.candidateId))) return;
        selectEditorialRole(role);
        const approval = preview ? `确认应用「${preview.label}」${proposal.previewKind === 'vlog' ? '成片' : '小样'}，请写入正式时间线。` : `确认这份方案，请${editorialRoleName(role)}写入时间线。`;
        void dispatchMessage(approval, [], {
            editorialRole: teamWorkflow.editorialRequest?.role || 'auto', editorialMode: teamWorkflow.editorialRequest?.mode, editorialAction: 'approve',
            editorialExpectedRole: role, editorialProposalId: proposal.id, editorialCandidateId: preview?.candidateId, resumeWorkflowId: teamWorkflow.id,
        });
    };
    const reviewActions = () => {
        if (!teamWorkflow || !currentStage || planningSelected || assistant.streaming) return null;
        const { role, proposal, state } = currentStage;
        const next = teamReview.next;
        const request = {
            editorialRole: teamWorkflow.editorialRequest?.role || 'auto' as const,
            editorialMode: teamWorkflow.editorialRequest?.mode,
            resumeWorkflowId: teamWorkflow.id,
        };
        let action: ReactNode;
        if (teamReview.stale || state === 'blocked' || state === 'failed') {
            const note = draft.trim();
            action = <Button size="small" disabled={actionsDisabled} onClick={() => {
                selectEditorialRole(role);
                void dispatchMessage(note || (teamReview.stale ? '请复查当前时间线，更新本阶段的结论。' : '请从已保存的结果继续完成当前阶段。'), attachedIds, {
                    ...request, editorialAction: teamReview.stale || note ? 'revise' : 'retry', editorialExpectedRole: role,
                });
            }}>{teamReview.stale ? '复查当前版本' : '继续处理'}</Button>;
        } else if (state === 'proposed' && proposal && role !== 'direct') {
            action = <>
                <Button size="small" type="primary" disabled={actionsDisabled || decisionBlocked}
                    onClick={() => approveEditorial(role, proposal)}>应用方案</Button>
                <Button size="small" disabled={actionsDisabled} onClick={() => discussEditorial(role)}>修改方案</Button>
            </>;
        } else if (state === 'verified' && next) {
            action = <Button size="small" disabled={actionsDisabled || decisionBlocked} onClick={() => {
                selectEditorialRole(next.id);
                void dispatchMessage(`确认当前阶段的结果，交给${next.name}。`, [], {
                    ...request, editorialAction: 'advance', editorialExpectedRole: next.id,
                });
            }}>继续下一步</Button>;
        } else if (state === 'verified' && (role === 'deliver' || role === 'fine_cut') && props.onExportCurrent) {
            action = <Button size="small" disabled={actionsDisabled} onClick={props.onExportCurrent}>导出这一版</Button>;
        }
        if (!action && !editorialRole) return null;
        return <div className="canvas-assistant-card-actions">
            {action}
            {editorialRole ? <Button size="small" type="text" onClick={() => selectEditorialRole(undefined)}>结束方案讨论</Button> : null}
        </div>;
    };
    const resizeHandle = dockable && (!isEditing || assistant.open) ? <button
        type="button"
        className="canvas-assistant-resize"
        aria-label="调整助手宽度"
        onPointerDown={startResize}
        onPointerMove={(event) => {
            const start = resizeStart.current;
            if (start && event.currentTarget.hasPointerCapture(event.pointerId)) {
                assistant.setWidth(start.width + (event.clientX - start.x) * (dockSide === 'left' ? 1 : -1));
            }
        }}
        onLostPointerCapture={() => { resizeStart.current = undefined; }}
        onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            const direction = (event.key === 'ArrowRight' ? 1 : -1) * (dockSide === 'left' ? 1 : -1);
            assistant.setWidth(Math.min(ASSISTANT_MAX_WIDTH, Math.max(ASSISTANT_MIN_WIDTH, assistant.width + direction * 16)));
        }}
    /> : null;

    const content = (
        <div className={`canvas-assistant-workspace${isEditing ? " is-editing" : ""}`} data-canvas-no-zoom>
            <div className="canvas-assistant-panel" hidden={isEditing && !assistant.open} style={isEditing && !assistant.open ? { display: 'none' } : undefined}>
                {isEditing ? resizeHandle : null}
                <header className="canvas-assistant-header">
                    <div className="canvas-assistant-heading">
                        <h2>{isEditing ? 'AI 对话' : '创作助手'}</h2>
                        {isEditing ? (planningSelected ? <span>创作策划</span> : null) : <span title={canvasTitle}>{canvasTitle}</span>}
                    </div>
                    <Tooltip title="新对话">
                        <Button type="text" size="small" aria-label="新对话" disabled={assistant.streaming || assistant.sessionBusy} icon={<MessageSquarePlus className="size-4" />} onClick={() => { setEditorialRole(undefined); void assistant.startNewSession(); }} />
                    </Tooltip>
                    <Dropdown trigger={["click"]} placement="bottomRight" menu={{ items: sessionItems, selectedKeys: assistant.sessionId ? [assistant.sessionId] : [] }}>
                        <Button type="text" size="small" aria-label="历史对话" disabled={assistant.streaming || assistant.sessionBusy} icon={<History className="size-4" />} />
                    </Dropdown>
                    <Tooltip title={isEditing ? '收起对话' : '关闭助手'}>
                        <Button type="text" size="small" aria-label={isEditing ? '收起对话' : '关闭助手'} icon={<X className="size-4" />} onClick={() => assistant.setOpen(false)} />
                    </Tooltip>
                </header>

            {notice ? (
                <div className="canvas-assistant-notice" role="status">
                    <span>{notice.text}</span>
                    {notice.action === "model-settings" ? (
                        <Button size="small" onClick={onOpenModelSettings}>{isEditing ? '连接 AI' : notice.actionLabel}</Button>
                    ) : notice.action === "retry" ? (
                        <Button size="small" loading={assistant.statusBusy} onClick={() => void assistant.restartHost()}>{notice.actionLabel}</Button>
                    ) : null}
                </div>
            ) : null}

            <div ref={logRef} className="canvas-assistant-log" tabIndex={0} aria-label="对话记录" onScroll={() => {
                const node = logRef.current;
                if (node) {
                    followLatestRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
                    setShowLatest(!followLatestRef.current);
                }
            }}>
                <div ref={logContentRef} className="canvas-assistant-log-content">
                {assistant.historyError ? <div className="canvas-assistant-notice" role="status"><span>{assistant.historyError}</span><Button size="small" onClick={() => void assistant.reloadHistory()}>重新读取</Button></div> : !assistant.historyLoaded ? <p className="canvas-assistant-meta" role="status">正在读取对话…</p> : null}
                {assistant.historyLoaded && turnCount === 0 && !assistant.pendingUserText && !props.creativePlanning ? (
                    <div className="canvas-assistant-empty">
                        {!isEditing ? <Clapperboard className="canvas-assistant-empty-icon" aria-hidden="true" /> : null}
                        {isEditing ? (
                            <DirectorQuickSetupCard
                                disabled={composerDisabled}
                                onSubmit={(prompt) => void dispatchMessage(prompt, selectedNodeIds)}
                            />
                        ) : (
                            <>
                                <h3>让想法成为画面</h3>
                                <p>从一句灵感开始，一起完善这张画布。</p>
                                {starterPrompts.map((prompt) => (
                                    <button key={prompt} type="button" className="canvas-assistant-starter" onClick={() => setDraft(prompt)}>
                                        <span>{prompt}</span><ArrowUpRight size={14} aria-hidden="true" />
                                    </button>
                                ))}
                            </>
                        )}
                    </div>
                ) : null}

                    <CanvasAssistantHistory
                        turns={visibleTurns}
                        editorialWorkflowSnapshots={editorialWorkflowSnapshots}
                        turnStatus={assistant.turnStatus}
                        logRef={logRef}
                        projectId={assistant.projectId}
                        resumeDisabled={resuming || assistant.streaming || assistant.sessionBusy || readOnly}
                        onResumeWorkflow={resumeWorkflow}
                        onResumeSkill={onResumeSkill}
                        onReattachMedia={props.recoverEditAttachment ? reattachMedia : undefined}
                        reattachMediaDisabled={readOnly || imageBusy || assistant.modelBusy || assistant.streaming}
                        resumableSkillTurnId={currentSkill?.resumable ? currentSkill.turnId : undefined}
                        handledProposals={assistant.handledProposals}
                        proposalFeedback={proposalFeedback}
                        onLocate={locateNodes}
                          onUndo={undoTurn}
                        onRunProposal={runProposal}
                        proposalActionLabel={props.proposalActionLabel}
                        onDismissProposal={assistant.markProposalDismissed}
                    />
                <CreatorMediaTasks assistant={assistant} readOnly={readOnly} items={mediaActions.items} onOutcome={mediaActions.onOutcome} onReject={proposal=>void mediaActions.reject(proposal).catch(error=>message.error(error instanceof Error?error.message:'拒绝失败'))} onStart={proposal => void mediaActions.start(proposal)} feedback={mediaActions.feedback} editId={props.editId} onSavedToEdit={props.onGeneratedMediaSaved} />

                {assistant.pendingUserText ? (
                    <div className="canvas-assistant-turn">
                        {isEditing && (liveStage?.role || visibleRole) ? <strong className="editorial-role-heading"><EditorialCartoonAvatar role={liveStage?.role || visibleRole} size={20} /><span>{editorialRoleName(liveStage?.role || visibleRole)}</span></strong> : null}
                        <CanvasAssistantUserMessage text={assistant.pendingUserText} selectedCount={assistant.pendingSelectedNodeIds.length} requestedSkill={assistant.pendingRequestedSkill} media={assistant.pendingMedia} />
                        {liveSkill ? <AssistantSkillProgressCard progress={liveSkill} /> : null}
                        {isEditing ? <EditorialStageReceipts stages={assistant.editorialStages} /> : null}
                        {assistant.instructions?.map(item => <p className="canvas-assistant-meta" key={item.instructionId}>补充要求：{item.message} · {item.state === 'received' ? '已交给助手' : item.state === 'queued' ? '等待当前步骤结束' : '尚未处理'}</p>)}
                        <AssistantExecutionProcess execution={assistant.execution} items={assistant.toolActivity} live />
                        {assistant.streamed && !assistant.execution.some(item => item.kind === 'message') ? <CanvasAssistantReply text={assistant.streamed} isStreaming={assistant.streaming} /> : null}
                        {assistant.streaming && !liveSkill && (assistant.codexProgress ||
                            (assistant.lifecycleNotice || !fastFineCut) && !assistant.toolActivity.some(item => item.status === 'running')) ? (
                            <p className="canvas-assistant-meta canvas-assistant-working" role="status"><WorkingDots dotSize={3} /><span>{assistant.codexProgress?.note || assistant.lifecycleNotice || (assistant.streamed ? "助手正在回复…" : "助手正在处理…")}</span></p>
                        ) : null}
                    </div>
                ) : null}

                {savedDirectorProposal && props.editId && (!visibleRole || visibleRole === 'direct') ? <EditorialPreviews
                    key={`${assistant.projectId}:${props.editId}:${assistant.sessionId}:${savedDirectorProposal.id}`}
                    proposal={savedDirectorProposal}
                    source={{ projectId: assistant.projectId, editId: props.editId, scope }}
                    currentRevision={props.currentEditRevision}
                    disabled={actionsDisabled || assistant.streaming}
                    decisionBlocked={decisionBlocked}
                    readOnly={!directorProposal}
                    onApprove={preview => { if (directorProposal) approveEditorial('direct', directorProposal, preview); }}
                    onDiscuss={() => discussEditorial('direct')}
                /> : null}
                {isEditing ? reviewActions() : null}

                {isEditing && !assistant.streaming && !assistant.pendingUserText && visibleTurns.length > 0 ? (() => {
                    const lastTurn = visibleTurns[visibleTurns.length - 1];
                    const parsedChoices = lastTurn && !lastTurn.cancelled ? parseDirectorChoicesFromReply(lastTurn.reply) : null;
                    if (!parsedChoices) return null;
                    return (
                        <DirectorDynamicChoicesCard
                            key={lastTurn.turnId}
                            spec={parsedChoices}
                            disabled={composerDisabled}
                            onConfirm={(replyText) => void dispatchMessage(replyText, selectedNodeIds)}
                        />
                    );
                })() : null}

                {props.creativeBriefPanel?.({ onDiscuss: discussCreativeBrief, onHandoff: handoffCreativeBrief,
                    busy: planningActionsDisabled, handoffDisabled: actionsDisabled || assistant.streaming || decisionBlocked })}
                {assistant.error ? (
                    <div className="canvas-assistant-card">
                        <span className="canvas-assistant-failed">{assistant.error}</span>
                        <div className="canvas-assistant-card-actions">
                            {assistant.canRetry ? <Button size="small" onClick={assistant.retryLast}>重试</Button> : null}
                            {!assistant.canRetry && !assistant.historyError ? <Button size="small" onClick={() => void assistant.reloadHistory()}>重新读取</Button> : null}
                            <Button size="small" type="text" onClick={assistant.dismissError}>知道了</Button>
                        </div>
                    </div>
                ) : null}
                </div>
            </div>
            {showLatest ? <Button className="canvas-assistant-latest" size="small" onClick={() => {
                followLatestRef.current = true;
                setShowLatest(false);
                const log = logRef.current;
                if (log) log.scrollTop = log.scrollHeight;
            }}>回到最新消息</Button> : null}

            {assistant.instructionError ? <p className="canvas-assistant-failed" role="status">{assistant.instructionError}</p> : null}
            {mediaActions.permissionError ? <p className="canvas-assistant-failed" role="status">{mediaActions.permissionError}</p>:null}
            {images.length > 0 && assistant.status?.model?.maxImages === 0 ? <div className="canvas-assistant-notice" role="status"><span>当前助手模型未开启图片输入。</span><Button size="small" onClick={onOpenModelSettings}>配置视觉模型</Button></div> : null}
            <AssistantMessageQueueView queue={queued} streaming={assistant.streaming} canGuide={canSupplement} disabled={readOnly} onCheck={() => void assistant.reloadHistory()} />
            <CanvasAssistantComposer
                permissionMode={mediaActions.mode} permissionBusy={mediaActions.permissionBusy} mediaBusy={mediaActions.pending}
                onPermissionModeChange={mode=>void mediaActions.changeMode(mode).catch(error=>message.error(error instanceof Error?error.message:'切换权限失败'))}
                images={images} imageBusy={imageBusy || queueSaving}
                media={media} onRemoveMedia={id => setMedia(current => current.filter(item => item.id !== id))}
                onAddFiles={files => void addFiles(files)}
                onRemoveImage={id => setImages(current => current.filter(image => image.id !== id))}
                onCapturePreview={props.captureVisual ? () => void addImages(() => props.captureVisual!('preview')) : undefined}
                onCaptureSelection={props.captureVisual ? () => void addImages(() => props.captureVisual!('selection')) : undefined}
                value={draft}
                onChange={setDraft}
                focusRequest={composerFocusRequest}
                creativePlanning={props.creativePlanning}
                editorialDiscussion={isEditing && Boolean(editorialRole && editorialRole === currentStage?.role
                    && (currentStage.state === 'proposed' || currentStage.role === 'direct' && currentStage.state === 'verified'))}
                onSend={send}
                onStop={() => { if (queued.loaded) void queued.pause().catch(() => {}); void mediaActions.stop().catch(error=>message.error(error instanceof Error?error.message:'停止制作失败')); }}
                streaming={assistant.streaming}
                canSupplement={!props.creativePlanning && !queueSaving && !skillWorking && (supplementEditorial ? canSupplement : Boolean(assistant.sessionId) && queued.loaded)}
                supplementCurrent={supplementEditorial}
                disabled={composerDisabled}
                disabledReason={composerReason}
                references={references}
                includeAssetLibrary={props.includeAssetLibrary}
                workspaceLabel={props.workspaceLabel}
                referencesLabel={props.referencesLabel}
                selectedCount={selectedNodeIds.length}
                selectionAttached={selectionAttached}
                onDetachSelection={() => setSelectionAttached(false)}
                modelBusy={assistant.modelBusy}
                codex={showCodexChoice ? { state: showCodexChoice, active: assistant.assistantEngine === 'codex', onSelect: assistant.selectAssistantEngine } : undefined}
                selectedSkill={selectedSkill}
                onSelectSkill={setSelectedSkill}
                quickStartLabel={selectedEva && !props.creativePlanning ? '开始 EVA 剪辑' : undefined}
            />
            </div>
        </div>
    );

    if (!dockable) {
        return (
            <AppDrawer
                flush
                open={assistant.open}
                placement="right"
                title={null}
                closable={false}
                onClose={() => assistant.setOpen(false)}
                size={isEditing ? "min(640px, 95vw)" : "min(380px, 92vw)"}
                aria-label="助手"
            >
                {content}
            </AppDrawer>
        );
    }

    return (
        <aside className="canvas-assistant-sidebar" data-dock-side={dockSide} aria-label="助手"
            style={isEditing ? { '--assistant-chat-width': `${assistant.width}px` } as React.CSSProperties : { width: assistant.width, flexBasis: assistant.width }}>
            {!isEditing ? resizeHandle : null}
            {content}
        </aside>
    );
}
