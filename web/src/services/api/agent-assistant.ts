// 内置创作助手：浏览器只与同源 Go 代理通信，宿主/owner/模型凭据都不进入页面。
// 三个端点的真实路径都在 /api/assistant/* 下；写错路径会让面板永远拿不到回复。
import { ApiError, apiBaseURL, http } from "./request";
import type { EditWorkspaceContext } from './edit-projects';
import { assertUserScope, captureUserScope, userScopeMatches, type CapturedUserScope } from "@/lib/user-scope-guard";

/** 后端给出的不可用原因（穷举，见契约 A1）；未知值一律走兜底文案。 */
export type AssistantUnavailableReason =
    | "model_not_configured"
    | "credential_missing"
    | "model_protocol_unsupported"
    | "model_parameters_invalid"
    | "host_starting"
    | "host_start_failed"
    | "host_unreachable";

export type AssistantModelInfo = {
    maxOutputTokens?: number;
    contextWindow?: number;
    reasoningFormat?: string;
    reasoningEffort?: string;
    maxImages?: number;
    maxImageBytes?: number;
    id: string;
    channelId: string;
    channelName: string;
};

export type AgentHostStatus = {
    available: boolean;
    reason?: string;
    model?: AssistantModelInfo;
    url?: string;
    health?: { raw?: string };
};

export type AgentToolCall = {
    toolCallId?: string;
    tool: string;
    args?: Record<string, unknown>;
    isError?: boolean;
    error?: string;
    replayed?: boolean;
};

export type AssistantToolDetail = { input?: string; output?: string; truncated?: boolean };

export type AgentToolEvent = {
    type: "tool";
    phase: "start" | "update" | "end";
    toolCallId: string;
    tool: string;
    isError?: boolean;
    detail?: AssistantToolDetail;
};

export type AssistantToolActivity = {
    detail?: AssistantToolDetail;
    updated?: boolean;
    toolCallId: string;
    tool: string;
    status: "running" | "completed" | "error" | "interrupted";
};

export type AssistantExecutionEntry = { kind: 'message'; id: string; text: string } | { kind: 'tool'; toolCallId: string };
export type AssistantMetrics = { firstTokenMs: number | null; totalMs: number; requests?: number; toolSteps?: number;
    model?: string; reasoningEffort?: string; inputTokens?: number; cachedInputTokens?: number; outputTokens?: number };

/** 一个回合真正落到画布上的改动；没写任何东西时后端给 null。 */
export type AssistantTurnChange = {
    revisionBefore: number;
    revisionAfter: number;
    createdNodeIds: string[];
    updatedNodeIds: string[];
    createdEdgeIds: string[];
};

/** 付费生成提议：后端只登记，不生成、不扣费，执行发生在画布既有生成链路。 */
export type AssistantGenerationProposal = {
    proposalId: string;
    kind: "image" | "video" | "audio";
    assetGeneration?: boolean;
    prompt?: string;
    nodeIds: string[];
    model: string;
    modelKey: string;
    note?: string;
    source?: { canvasId: string; canvasRevision: number; modelConfigRevision: number };
};

export type AssistantSkillUse = { id: string; name: string; displayName?: string; version: string; contentHash: string };
const skillSteps = ['analyzing', 'rough_cut', 'planning', 'applying', 'verifying'] as const;
const skillStatuses = ['running', 'waiting', 'completed', 'blocked', 'failed'] as const;
type AssistantSkillStep = typeof skillSteps[number];
type AssistantSkillMilestone = {
    step: AssistantSkillStep;
    note: string;
    status?: 'completed' | 'skipped';
    revision?: number;
};
export type AssistantSkillProgress = {
    type: 'skill_progress';
    turnId: string;
    workflowId: string;
    skillName: 'eva-video-style';
    step: AssistantSkillStep;
    status: typeof skillStatuses[number];
    note: string;
    revision?: number;
    committedRevision?: number;
    resumable?: boolean;
    mode?: 'full' | 'packaging';
    milestones?: AssistantSkillMilestone[];
};

const codexStages = ['connecting', 'retry', 'context', 'evidence', 'analysis', 'speech', 'editing', 'validation', 'exporting', 'review', 'delivery'] as const;
export type AssistantCodexProgress = {
    type: 'codex_progress';
    stage: typeof codexStages[number];
    note: string;
    revision?: number;
};

function readCodexProgress(value: unknown): AssistantCodexProgress | undefined {
    if (!value || typeof value !== 'object') return;
    const progress = value as AssistantCodexProgress;
    if (progress.type !== 'codex_progress' || !codexStages.includes(progress.stage)
        || typeof progress.note !== 'string' || !progress.note.trim()) return;
    return { type: 'codex_progress', stage: progress.stage, note: progress.note.trim().slice(0, 260),
        revision: validEditRevision(progress.revision) ? progress.revision : undefined };
}

function readSkillMilestones(value: unknown): AssistantSkillMilestone[] | undefined {
    if (!Array.isArray(value)) return;
    const milestones = new Map<AssistantSkillStep, AssistantSkillMilestone>();
    for (const item of value.slice(0, skillSteps.length)) {
        if (!item || typeof item !== 'object' || !skillSteps.includes(item.step)
            || typeof item.note !== 'string' || !item.note.trim()
            || (item.status !== undefined && item.status !== 'completed' && item.status !== 'skipped')) continue;
        const milestone: AssistantSkillMilestone = { step: item.step, note: item.note.trim().slice(0, 800) };
        if (item.status !== undefined) milestone.status = item.status;
        if (validEditRevision(item.revision)) milestone.revision = item.revision;
        milestones.set(milestone.step, milestone);
    }
    return [...milestones.values()];
}

function readSkillProgress(value: unknown, turnId?: string): AssistantSkillProgress | undefined {
    if (!value || typeof value !== 'object') return;
    const progress = value as AssistantSkillProgress;
    if (progress.type !== 'skill_progress' || progress.skillName !== 'eva-video-style'
        || typeof progress.turnId !== 'string' || !progress.turnId || (turnId && turnId !== progress.turnId)
        || typeof progress.workflowId !== 'string' || !progress.workflowId
        || !skillSteps.includes(progress.step) || !skillStatuses.includes(progress.status)
        || typeof progress.note !== 'string') return;
    return { ...progress, note: progress.note.slice(0, 800),
        revision: validEditRevision(progress.revision) ? progress.revision : undefined,
        committedRevision: validEditRevision(progress.committedRevision) ? progress.committedRevision : undefined,
        mode: progress.mode === 'full' || progress.mode === 'packaging' ? progress.mode : undefined,
        milestones: readSkillMilestones(progress.milestones),
        resumable: progress.resumable === true && ['waiting', 'blocked', 'failed'].includes(progress.status) };
}

function validEditRevision(value?: number): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export type SkillRunRequest = { resumeSkillRunId?: string };
export type AssistantImageInfo = { id: string; name: string; mimeType: 'image/png' | 'image/jpeg'; source?: string };
export type AssistantImage = AssistantImageInfo & { data: string };
export type AssistantMedia = { id: string; name: string; kind: 'video' | 'audio' | 'text'; assetId?: string; nodeId?: string; editFile?: string; content?: string };
export type AssistantInstruction = { instructionId: string; message: string; state: 'queued' | 'received' | 'not_processed' | 'failed'; turnId: string };
export type EditorialRole = 'auto' | 'shotcraft' | 'analyze' | 'rough_cut' | 'direct' | 'fine_cut' | 'deliver';
export type EditorialStageRole = Exclude<EditorialRole, 'auto' | 'shotcraft'>;
export type EditorialStageProgress = 'collecting_evidence' | 'model_review' | 'applying_cuts' | 'verifying';
export type EditorialRequest = {
    creativePlanning?: true;
    creativeBriefRevision?: number;
    editorialRole?: EditorialRole;
    editorialReview?: boolean;
    editorialMode?: 'vlog';
    exportRequested?: boolean;
    resumeWorkflowId?: string;
    editorialAction?: 'advance' | 'approve' | 'revise' | 'retry';
    editorialExpectedRole?: EditorialStageRole;
    editorialProposalId?: string;
    editorialCandidateId?: string;
};
export type EditorialDecision = {
    action: string;
    reason: string;
    kind?: string;
    clipId?: string;
    clipLabel?: string;
    timelineStart?: number;
    timelineEnd?: number;
    targetTime?: number;
};
export type EditorialDetails = { summary: string; decisions: EditorialDecision[]; limitations: string[] };
export type EditorialPreview = { candidateId: string; label: string; duration: number; start?: number; description?: string };
export type EditorialProposal = EditorialDetails & { id: string; basisRevision: number; previews?: EditorialPreview[]; previewKind?: 'vlog' };
export type EditorialStage = {
    type: 'editorial_stage';
    turnId: string;
    role: EditorialStageRole;
    state: 'running' | 'proposed' | 'verified' | 'blocked' | 'failed';
    workflowId: string;
    revisionBefore: number;
    revisionAfter?: number;
    progress?: EditorialStageProgress;
    candidateCount?: number;
    chosenCount?: number;
    note: string;
    proposal?: EditorialProposal;
    details?: EditorialDetails;
    checks?: Array<{ id: string; passed: boolean; note: string }>;
};
export type AssistantWorkflow = { id: string; title: string; goal: string; revision: number; turnId: string; editorialRequest?: { role: EditorialRole; review?: boolean; mode?: 'vlog' }; steps: Array<{ id: string; label: string; state: 'pending' | 'waiting' | 'done'; note?: string; taskId?: string; taskKind?: 'asr' | 'generation'; candidateId?: string; fileHash?: string; operationId?: string; proposal?: EditorialProposal }> };
export type AgentTurnEnd = {
    creativePlanning?: true;
    skillProgress?: AssistantSkillProgress;
    editorialRole?: EditorialRole;
    editorialStages?: EditorialStage[];
    exportRequested?: boolean;
    execution?: AssistantExecutionEntry[];
    finalMessageId?: string | null;
    media?: AssistantMedia[];
    images?: AssistantImageInfo[];
    instructions?: AssistantInstruction[];
    toolActivity?: AssistantToolActivity[];
    requestedSkill?: AssistantSkillUse | null;
    workflows?: AssistantWorkflow[];
    skillsUsed?: AssistantSkillUse[];
    type: "turn_end";
    turnId?: string;
    reply: string;
    toolCalls: AgentToolCall[];
    change?: AssistantTurnChange | null;
    proposals?: AssistantGenerationProposal[];
    error: string | null;
    errorReason?: string | null;
    cancelled: boolean;
    persistence?: string;
    metrics?: AssistantMetrics;
};

export type AssistantTurn = {
    creativePlanning?: true;
    skillProgress?: AssistantSkillProgress;
    editorialRole?: EditorialRole;
    editorialStages?: EditorialStage[];
    exportRequested?: boolean;
    execution?: AssistantExecutionEntry[];
    finalMessageId?: string | null;
    metrics?: AssistantMetrics;
    media?: AssistantMedia[];
    images?: AssistantImageInfo[];
    instructions?: AssistantInstruction[];
    toolActivity?: AssistantToolActivity[];
    requestedSkill?: AssistantSkillUse | null;
    workflows?: AssistantWorkflow[];
    references?: AgentChatReference[];
    skillsUsed?: AssistantSkillUse[];
    turnId: string;
    userText: string;
    selectedNodeIds: string[];
    reply: string;
    toolCalls: AgentToolCall[];
    change: AssistantTurnChange | null;
    proposals: AssistantGenerationProposal[];
    error: string | null;
    errorReason?: string | null;
    cancelled: boolean;
    createdAt: string;
};

export type AssistantSessionSummary = {
    sessionId: string;
    title: string;
    updatedAt: string;
    turnCount: number;
};

export type AssistantSessionList = {
    currentSessionId: string | null;
    sessions: AssistantSessionSummary[];
};

export type AssistantHistory = {
    activeTurn?: { turnId: string; sessionId: string; userText: string; selectedNodeIds: string[]; instructions: AssistantInstruction[]; media?: AssistantMedia[];
        skillProgress?: AssistantSkillProgress;
        codexProgress?: AssistantCodexProgress;
        editorialRole?: EditorialRole; editorialStages?: EditorialStage[]; exportRequested?: boolean;
        execution?: AssistantExecutionEntry[]; toolActivity?: AssistantToolActivity[]; lifecycle?: AgentLifecycleEvent | null } | null;
    sessionId: string;
    turns: (AssistantTurn & { undone?: boolean })[];
};

// UI 会话凭据只保存在内存里：刷新页面即重新签发，不写入 localStorage。
let uiSession: { token: string; expiresAt: number; scope: CapturedUserScope } | null = null;
let uiSessionPending: { promise: Promise<string>; scope: CapturedUserScope } | null = null;
let uiSessionGeneration = 0;

/**
 * 服务端失败原因只用于分支，展示给用户的永远是用户语。
 * 这些 reason 由后端给出（见 handler/agent_proxy.go 与 agent_host_lifecycle.go）。
 */
export function agentAssistantFailureText(reason: string | undefined, fallback = "创作助手暂时不可用，请稍后再试") {
    switch (reason) {
        case 'creative_brief_conflict':
            return '拍摄单已有新版。请查看当前拍摄单，再交给剪辑团队。';
        case 'media_input_invalid':
            return '附件无法发送，请检查文件格式、数量，以及素材是否仍在当前工作区。';
        case 'image_input_invalid':
            return '图片未能发送，请检查助手模型是否开启图片引用，以及图片数量和大小限制。';
        case "selected_skill_unavailable":
            return "所选技能已停用、删除或不可用，请在 Skill Hub 核对后重新选择。";
        case 'skill_run_not_found':
        case 'invalid_eva_run':
            return '这个技能步骤已不可续接，请重新读取对话。';
        case 'skill_revision_conflict':
            return '技能暂停后时间线已修改，请查看当前版本再继续。';
        case 'eva_provider_unavailable':
            return 'EVA 制作需要连接 Gemini 账号，请检查助手设置。';
        case "turn_timeout":
            return "这一轮处理超时，已停止继续执行。已落地的改动会保留，可以缩小要求后继续。";
        case "editorial_stage_timeout":
            return "当前剪辑阶段超时。已通过的阶段和已保存的时间线会保留，发「继续」可从暂停处接着做。";
        case "turn_interrupted":
            return "上一轮执行中断，已经落地的改动已保留。请查看画布和改动记录后再继续。";
        case "turn_request_budget_exhausted":
        case "turn_tool_step_budget_exhausted":
            return "这一轮已达到调用上限，已停止继续执行。可以发送新消息继续，已落地的改动会保留。";
        case "request_budget_exhausted":
            return "当前配置的总调用预算已用完，请检查助手运行配置。已落地的改动会保留。";
        case "request_budget_storage_unavailable":
            return "预算记录无法读取或保存，已停止继续调用。请检查磁盘空间和数据目录权限；仍失败时，请从有效备份恢复预算记录后重启助手。";
        case "model_request_failed":
            return "这一轮的模型调用失败，请核对已经落地的改动后再继续。";
        case 'codex_auth_required':
            return 'Codex 需要登录 ChatGPT。请到 AI 配置查看本机连接。';
        case 'codex_director_unavailable':
        case 'codex_edit_unavailable':
        case 'codex_cli_unavailable':
            return '未找到可用的官方 Codex。请到 AI 配置检查本机连接。';
        case 'codex_edit_startup_timeout':
        case 'codex_edit_startup_transport':
            return 'Codex 连接未收到首个响应，本轮没有改动时间线。可以发送「继续」。';
        case 'codex_edit_alternate_unavailable':
            return 'Codex 启动后没有响应，当前也没有找到另一份可用的官方 Codex。请检查 AI 配置中的本机连接。';
        case 'codex_edit_idle_timeout':
            return '一段时间未收到 Codex 的新进度，本轮已暂停。已写入的时间线会保留，可以发送「继续」。';
        case 'codex_edit_timeout':
        case 'codex_director_timeout':
        case 'codex_edit_incomplete':
            return 'Codex 本轮停在制作途中。已写入的时间线会保留，可以发送「继续」。';
        case 'codex_edit_tool_budget_exhausted':
            return '本轮已达到剪辑工具调用上限。已写入的时间线会保留，可以发送「继续」。';
        case 'codex_production_incomplete':
            return '完整制作尚未通过。你可以发送「继续」，从当前时间线补齐未完成的步骤。';
        case 'invalid_assistant_engine':
            return '请在已打开的剪辑工程里使用 Codex 对话。';
        case "gemini_timeout":
            return "Gemini 已连接，本次回复超时。已保存的剪辑会保留，可以发送「继续」。";
        case "gemini_auth_required":
            return "Gemini 要求重新登录。请打开设置中的 Google 账号连接。";
        case "gemini_editorial_model_unavailable":
            return "当前 Google 账号未能选中此剪辑角色指定的 Gemini 模型，请检查账号可用模型后重试。";
        case "gemini_quota_exceeded":
            return "Gemini 账号额度不足。这轮已停止，已经保存的剪辑会保留。";
        case "gemini_invalid_reply":
            return "Gemini 已回复，但返回的剪辑指令无法执行。此轮停在校验步骤。";
        case "gemini_tool_blocked":
            return "Gemini 请求了萌样未提供的工具，已停止该请求。";
        case "gemini_upstream_failed":
            return "这次 Gemini 连接中断或服务未完成回复。已保存的进度可继续查看。";
        case "gemini_cli_unavailable":
        case "gemini_protocol_unsupported":
            return "本机 Google CLI 不可用或版本不兼容，请在助手设置检查连接。";
        case "host_unreachable":
        case "host_unhealthy":
        case "host_token_missing":
        case "host_command_missing":
        case "host_start_failed":
            return "创作助手还没准备好，请稍后再试";
        case "unauthenticated":
        case "read_only_client":
        case "forbidden":
            return "当前页面无法使用创作助手，请重新打开画布";
        case "session_busy":
            return "上一条消息还在处理中，请等它结束";
        case "session_not_current":
            return "你已经换到别的对话了，请重新发送这条消息";
        case "revision_conflict":
            return "工程时间线刚刚发生变化，请重新发送这条要求";
        case "model_not_configured":
            return "当前未配置外部 API 模型；请确认本机 Codex 已连接，或到 AI 配置中填写可用模型";
        default:
            return fallback;
    }
}

export async function getAgentHostStatus(signal?: AbortSignal): Promise<AgentHostStatus> {
    const data = await http.get<AgentHostStatus>("/assistant/status", { signal });
    return data;
}

/** UI 会话头由页面内存里的凭据提供；助手的每条路由都走同一套认证。 */
async function uiSessionConfig() {
    const token = await ensureAgentUiSession();
    return { headers: { "X-Beeftv-Ui-Session": token } };
}

export type LocalCodexStatus = {
    state: "ready" | "sign-in-required" | "missing" | "unsupported" | "unavailable";
    available?: boolean;
    reason?: string;
};

export async function getLocalCodexStatus(signal?: AbortSignal, prepare = false): Promise<LocalCodexStatus> {
    // Preparation can include the 14-second login check, a 20-second host start, and a health probe.
    return http.get<LocalCodexStatus>("/assistant/local-codex/status", { ...(await uiSessionConfig()), signal, timeout: prepare ? 40_000 : 17_000,
        ...(prepare ? { params: { prepare: 1 } } : {}) });
}

export async function testCurrentAssistant(): Promise<{ replied: boolean; model: string }> {
    return http.post<{ replied: boolean; model: string }>("/assistant/connection-test", undefined, { ...(await uiSessionConfig()), timeout: 55_000 });
}

/** 重新拉起助手运行环境。失败必须抛出，界面才不会把「没启动」显示成「已就绪」。 */
export async function restartAgentHost(): Promise<void> {
    await http.post<{ restarted: boolean }>("/assistant/host/restart", {}, await uiSessionConfig());
}

/** 读取失败必须与空历史区分，由界面保留原内容并提供重新读取。 */
export async function listAssistantSessions(canvasId: string): Promise<AssistantSessionList> {
    return http.get<AssistantSessionList>(`/assistant/sessions?canvasId=${encodeURIComponent(canvasId)}`, await uiSessionConfig());
}

export async function createAssistantSession(canvasId: string): Promise<string | null> {
    const data = await http.post<{ sessionId: string }>("/assistant/sessions", { canvasId }, await uiSessionConfig());
    if (!data?.sessionId) throw new Error("没能新建对话，请重试");
    return data.sessionId;
}

export async function activateAssistantSession(canvasId: string, sessionId: string): Promise<string | null> {
    const data = await http.post<{ sessionId: string }>("/assistant/sessions/activate", { canvasId, sessionId }, await uiSessionConfig());
    if (!data?.sessionId) throw new Error("没能切换对话，请重试");
    return data.sessionId;
}

export async function getAssistantHistory(canvasId: string, sessionId?: string): Promise<AssistantHistory> {
    const query = new URLSearchParams({ canvasId });
    if (sessionId) query.set("sessionId", sessionId);
    const data = await http.get<AssistantHistory>(`/assistant/history?${query.toString()}`, await uiSessionConfig());
    if (!data || !Array.isArray(data.turns)) throw new Error("没能读取对话，请重试");
    return { ...('activeTurn' in data ? { activeTurn: data.activeTurn ? {
        ...data.activeTurn, skillProgress: readSkillProgress(data.activeTurn.skillProgress, data.activeTurn.turnId),
        codexProgress: readCodexProgress(data.activeTurn.codexProgress),
    } : data.activeTurn } : {}), sessionId: data.sessionId || sessionId || "", turns: data.turns.map((turn) => ({
        ...turn,
        skillProgress: readSkillProgress(turn.skillProgress, turn.turnId),
        error: turn.error ? agentAssistantFailureText(turn.errorReason ?? undefined, "这一轮没有全部完成，请核对已经落地的改动。") : null,
    })) };
}

/** 撤销失败的机器可读原因，映射到卡片里的一句话。 */
export type AssistantUndoFailure = "canvas_changed" | "already_undone" | "no_change" | "unknown";

export type AssistantUndoResult = { ok: true; revision: number } | { ok: false; failure: AssistantUndoFailure };

/**
 * 撤销一整回合的改动。后端以新修订号回滚，不倒退历史；
 * 409 的三种原因必须区分，否则用户看不出「能不能再试」。
 */
export async function undoAssistantTurn(turnId: string, canvasId: string): Promise<AssistantUndoResult> {
    try {
        const data = await http.post<{ revision: number }>(`/assistant/turns/${encodeURIComponent(turnId)}/undo`, { canvasId }, await uiSessionConfig());
        return { ok: true, revision: data?.revision ?? 0 };
    } catch (error) {
        return { ok: false, failure: assistantUndoFailure(error) };
    }
}

export function assistantUndoFailure(error: unknown): AssistantUndoFailure {
    const reason = error instanceof ApiError ? error.reason : undefined;
    switch (reason) {
        case "canvas_changed_since_turn":
            return "canvas_changed";
        case "turn_already_undone":
            return "already_undone";
        case "turn_has_no_change":
            return "no_change";
        default:
            return "unknown";
    }
}

export async function ensureAgentUiSession(): Promise<string> {
    const scope = captureUserScope();
    if (uiSession && userScopeMatches(uiSession.scope, scope) && Date.now() + 30_000 < uiSession.expiresAt) return uiSession.token;
    if (uiSessionPending && userScopeMatches(uiSessionPending.scope, scope)) return uiSessionPending.promise;
    const generation = ++uiSessionGeneration;
    const promise = issueAgentUiSession(scope, generation);
    uiSessionPending = { promise, scope };
    try {
        return await promise;
    } finally {
        if (uiSessionPending?.promise === promise) uiSessionPending = null;
    }
}

async function issueAgentUiSession(scope: CapturedUserScope, generation: number): Promise<string> {
    let data: { token?: string; expiresAt?: string };
    try {
        data = await http.post<{ token: string; expiresAt: string }>("/assistant/ui-session", {});
    } catch (error) {
        const status = error instanceof ApiError ? error.status : undefined;
        if (status === 403) {
            throw new Error(agentAssistantFailureText("forbidden"));
        }
        throw new Error(agentAssistantFailureText(undefined, "创作助手暂时不可用，请稍后再试"));
    }
    if (!data?.token) throw new Error("创作助手暂时不可用，请稍后再试");
    assertUserScope(scope);
    if (generation !== uiSessionGeneration) throw new Error("当前页面会话已更新，请重新发送");
    // Invalid/missing expiry is never cached; the server remains the authority on validity.
    const expiresAt = Date.parse(data.expiresAt ?? "");
    uiSession = Number.isFinite(expiresAt) ? { token: data.token, expiresAt, scope } : null;
    return data.token;
}

export function resetAgentUiSession() {
    uiSession = null;
    uiSessionPending = null;
    uiSessionGeneration += 1;
}

export type AgentLifecycleEvent = {
    type: "lifecycle";
    phase: "compaction" | "compaction_end" | "retry" | "retry_end" | "thinking" | "thinking_end";
    reason?: string;
    aborted?: boolean;
    willRetry?: boolean;
    attempt?: number;
    maxAttempts?: number;
    success?: boolean;
};

export type StreamHandlers = {
    onEditorialStage?: (event: EditorialStage) => void;
    onSkillProgress?: (event: AssistantSkillProgress) => void;
    onCodexProgress?: (event: AssistantCodexProgress) => void;
    onInstruction?: (instruction: AssistantInstruction) => void;
    onTurnStart?: (event: { turnId: string; sessionId: string }) => void;
    onTool?: (event: AgentToolEvent) => void;
    onDelta?: (delta: string, messageId?: string) => void;
    onMessage?: (message: { messageId: string; text: string }) => void;
    onTurnEnd?: (end: AgentTurnEnd) => void;
    onLifecycle?: (event: AgentLifecycleEvent) => void;
};

/**
 * 流式结束但本次回合没有结算事件时的用户可见错误。
 *
 * 宿主对每一次对话都恰好发一条 `turn_end`；收到它才算这一回合真的结束。
 * 把「流断了」当成正常结束会让面板停在一段半截回复上，必须显式失败。
 */
export const AGENT_STREAM_INCOMPLETE_MESSAGE = "创作助手的回复没有完整结束，请再试一次";

/**
 * 界面明确引用、且后端会再校验归属的额外资源。
 * 内置助手默认能读当前画布与画布关联的素材/任务；额外画布只读，素材只读。
 */
export type AgentChatReference = {
    kind: "asset" | "canvas";
    id: string;
};

export type AgentChatRequest = EditorialRequest & SkillRunRequest & {
	assistantEngine?: 'codex';
	continuationProposalId?:string;
    media?: AssistantMedia[];
    images?: AssistantImage[];
    selectedSkillId?: string;
    workspaceContext?: EditWorkspaceContext;
    signal?: AbortSignal;
    selectedNodeIds?: string[];
    /** 当前消息里 @ 引用到的资源；后端逐项校验归属，任何一项非法都整轮拒绝。 */
    references?: AgentChatReference[];
    /** 只发当前会话；后端发现它已不是该画布的当前会话会整回合拒绝。 */
    sessionId?: string;
};

/** 已收到回合终态的业务失败，不等同于断流后的「执行结果未知」。 */
export class AgentTurnFailedError extends Error {
    constructor(readonly reason?: string | null) {
        super(agentAssistantFailureText(reason ?? undefined, "这一回合没有完成，请再试一次"));
        this.name = "AgentTurnFailedError";
    }
}

/** The chat was not sent, or Go explicitly rejected it before beginning a turn. */
export class AgentChatNotAdmittedError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "AgentChatNotAdmittedError";
    }
}

// NDJSON 流式对话：http 客户端只做信封解包，流式必须用原生 fetch（同源）。
export async function streamAgentChat(
    canvasId: string,
    message: string,
    handlers: StreamHandlers,
    request: AgentChatRequest = {},
): Promise<void> {
    const { signal, selectedNodeIds = [], references = [], sessionId, workspaceContext, selectedSkillId, images = [], media = [], continuationProposalId, editorialRole, editorialReview, editorialMode, exportRequested, resumeWorkflowId, editorialAction, editorialExpectedRole, editorialProposalId, editorialCandidateId, resumeSkillRunId, creativePlanning, creativeBriefRevision, assistantEngine } = request;
    const scope = captureUserScope();
    let token: string;
    try {
        token = await ensureAgentUiSession();
        assertUserScope(scope);
    } catch (error) {
        throw new AgentChatNotAdmittedError(error instanceof Error ? error.message : "消息未发送，请重试");
    }
    signal?.throwIfAborted();
    const body: Record<string, unknown> = { canvasId, message, selectedNodeIds };
    if (assistantEngine === 'codex') body.assistantEngine = assistantEngine;
    if (references.length) body.references = references;
    if (sessionId) body.sessionId = sessionId;
    if (workspaceContext) body.workspaceContext = workspaceContext;
    if (creativePlanning === true) body.creativePlanning = true;
    if (creativeBriefRevision !== undefined) body.creativeBriefRevision = creativeBriefRevision;
    if (editorialRole) body.editorialRole = editorialRole;
    if (editorialReview === true) body.editorialReview = true;
    if (editorialMode) body.editorialMode = editorialMode;
    if (exportRequested === true) body.exportRequested = true;
    if (resumeWorkflowId) body.resumeWorkflowId = resumeWorkflowId;
    if (editorialAction) body.editorialAction = editorialAction;
    if (editorialExpectedRole) body.editorialExpectedRole = editorialExpectedRole;
    if (editorialProposalId) body.editorialProposalId = editorialProposalId;
    if (editorialCandidateId) body.editorialCandidateId = editorialCandidateId;
    if (resumeSkillRunId) body.resumeSkillRunId = resumeSkillRunId;
    if (selectedSkillId) body.selectedSkillId = selectedSkillId;
    if (images.length) body.images = images;
    if (media.length) body.media = media;
    if (continuationProposalId) body.continuationProposalId=continuationProposalId;
    const response = await fetch(`${apiBaseURL}/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Beeftv-Ui-Session": token },
        body: JSON.stringify(body),
        signal,
    });
    if (!response.ok || !response.body) {
        const text = await response.text().catch(() => "");
        let reason = `http_${response.status}`;
        try { reason = JSON.parse(text)?.reason || reason; } catch { /* 非 JSON */ }
        if (response.status === 403 && uiSession?.token === token) resetAgentUiSession();
        const message = agentAssistantFailureText(reason);
        if (response.headers.get("X-Beeftv-Turn-Admission") === "rejected") {
            throw new AgentChatNotAdmittedError(message);
        }
        throw new Error(message);
    }
    const result = await readAgentTurnStream(response.body, handlers, signal);
    if (!result.settled) throw new Error(AGENT_STREAM_INCOMPLETE_MESSAGE);
    if (result.turnEnd && !result.turnEnd.cancelled && result.turnEnd.error) {
        // 上游错误可能包含请求细节，控制台同样不记录原文。
        console.error("创作助手回合失败", { canvasId });
        throw new AgentTurnFailedError(result.turnEnd.errorReason);
    }
}

/**
 * 逐行解析 NDJSON 回合流。
 *
 * 三处必须显式处理，否则会把截断当成成功：
 * 1. 流结束时先 flush 解码器，再处理没有换行符结尾的最后一行；
 * 2. 任何一行 JSON 损坏都按协议破损处理，不能 continue 吞掉；
 * 3. 必须见到 `turn_end` 才认为本次回合已结算。
 */
async function readAgentTurnStream(
    body: ReadableStream<Uint8Array>,
    handlers: StreamHandlers,
    signal?: AbortSignal,
): Promise<{ settled: boolean; turnEnd: AgentTurnEnd | null; malformedLine: string | null }> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let settled = false;
    let turnEnd: AgentTurnEnd | null = null;
    let malformedLine: string | null = null;

    const handleLine = (line: string) => {
        if (settled) return;
        const trimmed = line.trim();
        if (!trimmed) return;
        let payload: Record<string, unknown>;
        try {
            payload = JSON.parse(trimmed) as Record<string, unknown>;
        } catch {
            malformedLine = trimmed.slice(0, 200);
            return;
        }
        if (payload.type === "text_delta" && typeof payload.delta === "string") {
            handlers.onDelta?.(payload.delta, typeof payload.messageId === 'string' ? payload.messageId : undefined);
            return;
        }
        if (payload.type === 'assistant_message' && typeof payload.messageId === 'string' && typeof payload.text === 'string') {
            handlers.onMessage?.({ messageId: payload.messageId, text: payload.text });
            return;
        }
        if (payload.type === 'turn_start' && typeof payload.turnId === 'string' && typeof payload.sessionId === 'string') {
            handlers.onTurnStart?.({ turnId: payload.turnId, sessionId: payload.sessionId });
            return;
        }
        if (payload.type === 'editorial_stage' && typeof payload.turnId === 'string' &&
            ['analyze', 'rough_cut', 'direct', 'fine_cut', 'deliver'].includes(String(payload.role)) &&
            ['running', 'proposed', 'verified', 'blocked', 'failed'].includes(String(payload.state))) {
            handlers.onEditorialStage?.(payload as unknown as EditorialStage);
            return;
        }
        if (payload.type === 'skill_progress') {
            const progress = readSkillProgress(payload);
            if (progress) handlers.onSkillProgress?.(progress);
            return;
        }
        if (payload.type === 'codex_progress') {
            const progress = readCodexProgress(payload);
            if (progress) handlers.onCodexProgress?.(progress);
            return;
        }
        if (payload.type === 'instruction' && payload.instruction && typeof payload.instruction === 'object') {
            handlers.onInstruction?.(payload.instruction as AssistantInstruction);
            return;
        }
        if (payload.type === "tool") {
            if ((payload.phase === "start" || payload.phase === "update" || payload.phase === "end") &&
                typeof payload.toolCallId === "string" && payload.toolCallId.length > 0 && payload.toolCallId.length <= 256 &&
                typeof payload.tool === "string" && /^[\w.:-]{1,128}$/.test(payload.tool)) {
                handlers.onTool?.({ type: "tool", phase: payload.phase, toolCallId: payload.toolCallId, tool: payload.tool,
                    ...(payload.detail && typeof payload.detail === 'object' ? { detail: {
                        ...(typeof (payload.detail as AssistantToolDetail).input === 'string' ? { input: (payload.detail as AssistantToolDetail).input!.slice(0, 6100) } : {}),
                        ...(typeof (payload.detail as AssistantToolDetail).output === 'string' ? { output: (payload.detail as AssistantToolDetail).output!.slice(0, 6100) } : {}),
                        ...((payload.detail as AssistantToolDetail).truncated === true ? { truncated: true } : {}),
                    } } : {}),
                    ...(payload.phase === "end" ? { isError: payload.isError === true } : {}) });
            }
            return;
        }
        if (payload.type === "lifecycle") {
            handlers.onLifecycle?.(payload as unknown as AgentLifecycleEvent);
            return;
        }
        if (payload.type === "agent_end") {
            return;
        }
        if (payload.type === "turn_end") {
            settled = true;
            turnEnd = payload as unknown as AgentTurnEnd;
            if ('skillProgress' in turnEnd) turnEnd.skillProgress = readSkillProgress(turnEnd.skillProgress, turnEnd.turnId);
            handlers.onTurnEnd?.(turnEnd);
        }
    };

    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) {
                buffer += decoder.decode();
                if (buffer.trim()) handleLine(buffer);
                buffer = "";
                break;
            }
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";
            for (const line of lines) handleLine(line);
        }
    } finally {
        reader.releaseLock();
    }
    if (malformedLine !== null) throw new Error(AGENT_STREAM_INCOMPLETE_MESSAGE);
    if (signal?.aborted && !settled) throw new DOMException("请求已取消", "AbortError");
    return { settled, turnEnd, malformedLine };
}

/**
 * 请求停止当前画布正在进行的回合。
 *
 * 停止失败必须如实抛出：只 await fetch 会把 404/5xx 当成「已停止」，
 * 让界面显示与真实运行状态不一致。
 */
export async function cancelAgentChat(canvasId: string): Promise<void> {
    const token = await ensureAgentUiSession();
    const response = await fetch(`${apiBaseURL}/assistant/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Beeftv-Ui-Session": token },
        body: JSON.stringify({ canvasId }),
    });
    const text = await response.text().catch(() => "");
    let payload: { code?: number; reason?: string } | null = null;
    try { payload = JSON.parse(text) as { code?: number; reason?: string }; } catch { payload = null; }
    if (response.status === 403 && uiSession?.token === token) resetAgentUiSession();
    const businessFailed = payload !== null && typeof payload.code === "number" && payload.code !== 0;
    if (!response.ok || businessFailed) {
        throw new Error(agentAssistantFailureText(payload?.reason, "停止失败，请再试一次"));
    }
}

export async function steerAgentChat(canvasId: string, sessionId: string, turnId: string, message: string, instructionId: string) {
    return http.post<AssistantInstruction>('/assistant/steer', { canvasId, sessionId, turnId, message, instructionId }, await uiSessionConfig());
}
