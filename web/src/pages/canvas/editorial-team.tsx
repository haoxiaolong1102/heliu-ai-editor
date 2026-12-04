import { ArrowRight, Check, CircleDot, Download, MessageSquare, RotateCcw } from 'lucide-react';
import type { AssistantSkillProgress, AssistantTurn, AssistantWorkflow, EditorialDecision, EditorialProposal, EditorialRole, EditorialStage, EditorialStageProgress, EditorialStageRole } from '@/services/api/agent-assistant';
import { fullEvaStepCount, skillContinueText, skillStateName, skillStepName } from './assistant-skill-progress';
import './editorial-team.css';

export const CREATIVE_PLANNER = {
    id: 'creative_planning',
    name: '选题策划师',
    nickname: '选题与拍摄',
    purpose: '查案例、聊选题、改文案和拍摄单',
} as const;

export const EDITORIAL_TEAM = [
    {
        id: 'analyze',
        name: '素材分析师',
        nickname: '内容审片',
        short: '分析',
        purpose: '看画面、读口播，检查内容与停顿',
        starter: '分析当前视频的口播、镜头和停顿，告诉我适合怎么剪，先不要改动。',
    },
    {
        id: 'rough_cut',
        name: '初剪师',
        nickname: '结构顺片',
        short: '初剪',
        purpose: '选内容、理结构，保留完整意思',
        starter: '按完整内容做一版粗剪，整理结构和重复素材，不限制成片时长。',
    },
    {
        id: 'direct',
        name: '剪辑导演',
        nickname: '叙事节奏',
        short: '导演',
        purpose: '按最新版设计叙事、镜头和声音',
        starter: '审看当前粗剪，给我两种剪法，说明开场、镜头顺序、花字、转场、配乐和音效各怎么安排。',
    },
    {
        id: 'fine_cut',
        name: '精剪师',
        nickname: '细节气口',
        short: '精剪',
        purpose: '修停顿、接点和节奏，留自然呼吸',
        starter: '在现在这版上继续精剪，清理多余停顿和重复，保留自然呼吸；不要改字幕。',
    },
    {
        id: 'deliver',
        name: '交稿质检员',
        nickname: '成片把关',
        short: '交稿',
        purpose: '查画面、声音、字幕并准备交稿',
        starter: '检查当前成片的画面、声音、字幕和时长，检查后给我抖音封面与发布文案建议。',
    },
] as const;

type TeamRole = EditorialRole | typeof CREATIVE_PLANNER.id;

export function editorialRoleName(role?: TeamRole) {
    if (role === CREATIVE_PLANNER.id) return CREATIVE_PLANNER.name;
    if (role === 'auto') return '剪辑团队 · 全流程';
    if (role === 'shotcraft') return '剪辑团队 · Shotcraft';
    return EDITORIAL_TEAM.find(item => item.id === role)?.name;
}

/**
 * GPT Dots 风格无底色纯色有机圆点形象 (Pure-Color Organic Dots)：
 * - 零外框底色 (transparent container)、零线框几何图
 * - 复刻 GPT Dots / Muse 造型语言：纯色有机软体形态 + 双胶囊深色眼眸 + 群聊三圆点簇拥总控
 */
export function EditorialCartoonAvatar({
    role = 'auto',
    size = 36,
    className = '',
}: {
    role?: TeamRole;
    size?: number;
    className?: string;
}) {
    const resolved = role || 'auto';
    return (
        <span
            className={`editorial-cartoon-avatar ${className}`.trim()}
            data-role={resolved}
            style={{ width: size, height: size }}
            aria-hidden="true"
        >
            {resolved === CREATIVE_PLANNER.id ? (
                <svg viewBox="0 0 36 36" fill="none">
                    <path d="M5 17.7C5.5 10.8 11.3 6.5 17.9 6.3C24.8 6.1 30.4 11.1 30.4 17.6C30.4 25.5 24.4 29.8 16.4 29.6C9.7 29.4 4.6 25.2 5 17.7Z" fill="#B798FF" />
                    <g transform="rotate(-14 17.5 18)">
                        <rect x="13.5" y="14.9" width="2.5" height="5.7" rx="1.25" fill="#291C47" />
                        <rect x="19.2" y="14.9" width="2.5" height="5.7" rx="1.25" fill="#291C47" />
                    </g>
                    <path d="M28.9 2.8C29.5 5.6 30.1 6.2 32.9 6.9C30.1 7.6 29.5 8.2 28.9 11C28.2 8.2 27.6 7.6 24.8 6.9C27.6 6.2 28.2 5.6 28.9 2.8Z" fill="#F6DA7F" />
                </svg>
            ) : resolved === 'analyze' ? (
                /* 素材分析师 (Scout 型)：薄荷青有机豆荚圆点 + 右下伴随小圆点 + 大小观察双眸 */
                <svg viewBox="0 0 36 36" fill="none">
                    <g transform="rotate(-14 17 17)">
                        <rect x="4.5" y="7.5" width="24" height="18.5" rx="9.25" fill="#58BA9D" />
                        <circle cx="16.8" cy="14.2" r="1.45" fill="#132B23" />
                        <circle cx="22.2" cy="14.2" r="2.35" fill="#132B23" />
                    </g>
                    <circle cx="27.8" cy="26.8" r="3.5" fill="#58BA9D" />
                </svg>
            ) : resolved === 'rough_cut' ? (
                /* 粗剪师 (X-Man 型)：暖珀橙倾斜圆角方枕 + 平行双胶囊眼 */
                <svg viewBox="0 0 36 36" fill="none">
                    <g transform="rotate(-24 18 18)">
                        <rect x="6.5" y="6.5" width="23" height="23" rx="7.6" fill="#E89535" />
                        <rect x="13.8" y="14.2" width="2.7" height="6.8" rx="1.35" fill="#2B1C0E" />
                        <rect x="19.5" y="14.2" width="2.7" height="6.8" rx="1.35" fill="#2B1C0E" />
                    </g>
                </svg>
            ) : resolved === 'direct' ? (
                /* 剪辑导演 (Builder 型)：克莱因蓝蓬松云朵圆点 + 倾斜双胶囊眼 */
                <svg viewBox="0 0 36 36" fill="none">
                    <path
                        d="M11.2 27.6H24.6C28.4 27.6 31.2 24.9 31.2 21.3C31.2 18.8 29.7 16.7 27.5 15.9C27.8 15.1 28 14.2 28 13.2C28 9.2 24.8 6 20.8 6C18.7 6 16.9 6.9 15.6 8.3C14.5 7.5 13.1 7 11.6 7C7.9 7 4.9 10 4.9 13.7C4.9 14.5 5 15.2 5.3 15.9C3.4 16.8 2.2 18.8 2.2 21.1C2.2 24.7 5.4 27.6 11.2 27.6Z"
                        fill="#3D7EFF"
                    />
                    <g transform="rotate(-22 17.5 17.5)">
                        <rect x="13.2" y="13.8" width="2.6" height="6.5" rx="1.3" fill="#10214B" />
                        <rect x="18.6" y="13.8" width="2.6" height="6.5" rx="1.3" fill="#10214B" />
                    </g>
                </svg>
            ) : resolved === 'fine_cut' ? (
                /* 精剪师 (产品 CEO 型)：珊瑚红倾斜圆角方枕 + 平行双胶囊眼 */
                <svg viewBox="0 0 36 36" fill="none">
                    <g transform="rotate(-24 18 18)">
                        <rect x="6.5" y="6.5" width="23" height="23" rx="7.6" fill="#DF4242" />
                        <rect x="13.8" y="14.2" width="2.7" height="6.8" rx="1.35" fill="#2E1010" />
                        <rect x="19.5" y="14.2" width="2.7" height="6.8" rx="1.35" fill="#2E1010" />
                    </g>
                </svg>
            ) : resolved === 'deliver' ? (
                /* 交稿质检师 (Echo 型)：象牙白纯净圆点 + 倾斜双胶囊眼 + 右下暖橙星标徽章 */
                <svg viewBox="0 0 36 36" fill="none">
                    <circle cx="16.8" cy="17.2" r="11.4" fill="#F4F4F6" />
                    <g transform="rotate(-24 16.8 17.2)">
                        <rect x="13.8" y="12.2" width="2.6" height="6.6" rx="1.3" fill="#1E1E22" />
                        <rect x="19.2" y="12.2" width="2.6" height="6.6" rx="1.3" fill="#1E1E22" />
                    </g>
                    <circle cx="26.2" cy="25.2" r="5.2" fill="#E89535" />
                    <path
                        d="M26.2 22.1L27.1 24.1L29.3 24.3L27.6 25.8L28.1 27.9L26.2 26.8L24.3 27.9L24.8 25.8L23.1 24.3L25.3 24.1L26.2 22.1Z"
                        fill="#FFF8EB"
                    />
                </svg>
            ) : (
                /* 剪辑团队总控 (三圆点簇拥群聊型)：白圆点 + 暖橙方枕 + 薄荷六边形三小只簇拥 */
                <svg viewBox="0 0 36 36" fill="none">
                    <circle cx="17.6" cy="11.4" r="7.8" fill="#F4F4F6" />
                    <g transform="rotate(-22 17.6 11.4)">
                        <rect x="15.4" y="8.2" width="1.9" height="4.6" rx="0.95" fill="#1E1E22" />
                        <rect x="19.1" y="8.2" width="1.9" height="4.6" rx="0.95" fill="#1E1E22" />
                    </g>
                    <g transform="rotate(-22 11.4 23.6)">
                        <rect x="4.2" y="16.4" width="14.4" height="14.4" rx="4.8" fill="#E89535" />
                        <rect x="8.8" y="21.2" width="1.9" height="4.6" rx="0.95" fill="#2B1C0E" />
                        <rect x="12.4" y="21.2" width="1.9" height="4.6" rx="0.95" fill="#2B1C0E" />
                    </g>
                    <g transform="rotate(-18 23.8 23.4)">
                        <path
                            d="M22.2 15.8C23.2 15.2 24.4 15.2 25.4 15.8L30.2 18.6C31.2 19.2 31.8 20.2 31.8 21.4V25.4C31.8 26.6 31.2 27.6 30.2 28.2L25.4 31C24.4 31.6 23.2 31.6 22.2 31L17.4 28.2C16.4 27.6 15.8 26.6 15.8 25.4V21.4C15.8 20.2 16.4 19.2 17.4 18.6L22.2 15.8Z"
                            fill="#4CC0A4"
                        />
                        <rect x="21.2" y="21.1" width="1.9" height="4.6" rx="0.95" fill="#102A24" />
                        <rect x="24.8" y="21.1" width="1.9" height="4.6" rx="0.95" fill="#102A24" />
                    </g>
                </svg>
            )}
        </span>
    );
}

export function editorialTurns(turns: AssistantTurn[], role?: TeamRole) {
    if (!role || role === 'auto') return turns;
    if (role === CREATIVE_PLANNER.id) return turns.filter(turn => turn.creativePlanning);
    return turns.flatMap(turn => {
        if (turn.editorialRole === role) return [turn];
        const stage = turn.editorialStages?.find(item => item.role === role);
        if (!stage) return [];
        if (turn.editorialStages?.length === 1) return [{ ...turn, editorialRole: role }];
        // 多阶段的历史轮次在角色对话中仅呈现该角色的实际交接。
        return [{ ...turn, editorialRole: stage.role, reply: stage.note, editorialStages: [stage],
            execution: [], finalMessageId: null, toolActivity: [], toolCalls: [], workflows: [], change: null,
            proposals: [], instructions: [], error: stage.state === 'failed' || stage.state === 'blocked' ? stage.note : null,
            errorReason: null, cancelled: false }];
    });
}

export function latestEditorialStages(turns: AssistantTurn[], live: EditorialStage[], selectedWorkflowId?: string) {
    const latest = live.length ? live : [...turns].reverse().find(turn => turn.editorialStages?.length)?.editorialStages || [];
    const workflowId = selectedWorkflowId ?? latest[0]?.workflowId;
    if (!workflowId) return latest;
    // A resumed workflow keeps verified earlier stages. A distinct workflow
    // must never inherit green badges from the previous run.
    const stages = new Map<EditorialStage['role'], EditorialStage>();
    for (const stage of [...turns.flatMap(turn => turn.editorialStages || []), ...live]) {
        if (stage.workflowId === workflowId) stages.set(stage.role, stage);
    }
    return EDITORIAL_TEAM.flatMap(member => stages.has(member.id) ? [stages.get(member.id)!] : []);
}

const stateName = { running: '处理中', proposed: '待确认', verified: '已检查', blocked: '待处理', failed: '未完成' };
const stageProgressName: Record<EditorialStageProgress, string> = {
    collecting_evidence: '本机分析切点',
    model_review: '等待模型判断',
    applying_cuts: '写入时间线',
    verifying: '复核剪切结果',
};

function stageProgressLabel(stage?: EditorialStage) {
    if (stage?.state !== 'running' || !stage.progress || !Object.hasOwn(stageProgressName, stage.progress)) return;
    const { progress, candidateCount, chosenCount } = stage;
    const label = stageProgressName[progress];
    if (progress === 'model_review' && typeof candidateCount === 'number' && Number.isSafeInteger(candidateCount) && candidateCount > 0) {
        return `${label} · ${candidateCount} 个候选切点`;
    }
    if (progress === 'applying_cuts' && typeof chosenCount === 'number' && Number.isSafeInteger(chosenCount) && chosenCount > 0) {
        return `${label} · ${chosenCount} 处剪切`;
    }
    return label;
}

export function isEditorialTeamWorkflow(workflow: AssistantWorkflow) {
    return workflow.editorialRequest?.review === true || workflow.editorialRequest?.role === 'auto' || workflow.editorialRequest?.role === 'shotcraft'
        || (workflow.steps.length === EDITORIAL_TEAM.length && EDITORIAL_TEAM.every((member, index) => workflow.steps[index].id === member.id));
}

export function editorialChecksStale(stages: EditorialStage[], revision?: number) {
    const last = stages.at(-1);
    const reviewedRevision = last?.proposal?.basisRevision ?? last?.revisionAfter;
    return revision !== undefined && reviewedRevision !== undefined && reviewedRevision !== revision;
}

export function editorialReview(turns: AssistantTurn[], live: EditorialStage[], currentRevision?: number) {
    const saved = turns.flatMap(turn => turn.workflows || []).filter(isEditorialTeamWorkflow);
    const liveStage = live.at(-1);
    const workflowId = liveStage?.workflowId || saved.at(-1)?.id;
    const workflow = saved.filter(item => item.id === workflowId).reduce<AssistantWorkflow | undefined>(
        (current, candidate) => !current || candidate.revision >= current.revision ? candidate : current, undefined);
    const liveIndex = EDITORIAL_TEAM.findIndex(member => member.id === liveStage?.role);
    const stages = workflowId ? latestEditorialStages(turns, live, workflowId).filter(stage => {
        if (liveIndex >= 0) return EDITORIAL_TEAM.findIndex(member => member.id === stage.role) <= liveIndex;
        return workflow?.steps.find(step => step.id === stage.role)?.state !== 'pending';
    }).map(stage => {
        if (stage.state !== 'proposed' || stage.proposal) return stage;
        const proposal = workflow?.steps.find(step => step.id === stage.role)?.proposal;
        return proposal ? { ...stage, proposal } : stage;
    }) : [];
    const current = stages.at(-1);
    const order = workflow?.steps.map(step => step.id) || EDITORIAL_TEAM.map(member => member.id);
    const currentIndex = order.indexOf(current?.role || '');
    const next = currentIndex >= 0 ? EDITORIAL_TEAM.find(member => member.id === order[currentIndex + 1]) : undefined;
    const stale = !liveStage && (current?.state === 'verified' || current?.state === 'proposed') && editorialChecksStale(stages, currentRevision);
    return { workflow, current, next, stages, stale };
}

export function EditorialTeam({ role, planner, onSelect, review, disabled, running, onRun, onAdvance, onApprove, onDiscuss, onOpenPreviews, decisionBlocked = false, onRetry, onExport, skillProgress, onResumeSkill, onShowSkill }: {
    role?: EditorialRole;
    planner?: { active: boolean; disabled: boolean; briefState?: 'proposed' | 'verified'; onSelect: () => void };
    onSelect: (role?: EditorialStageRole) => void;
    review: ReturnType<typeof editorialReview>;
    disabled: boolean;
    running: boolean;
    onRun: () => void;
    onAdvance: (role: EditorialStageRole) => void;
    onApprove?: (role: EditorialStageRole, proposal: EditorialProposal) => void;
    onDiscuss?: (role: EditorialStageRole) => void;
    onOpenPreviews?: () => void;
    decisionBlocked?: boolean;
    onRetry: (role: EditorialStageRole, recheck: boolean) => void;
    onExport?: () => void;
    skillProgress?: AssistantSkillProgress;
    onResumeSkill?: () => void;
    onShowSkill?: () => void;
}) {
    const { workflow, current, next, stages, stale } = review;
    const currentMember = EDITORIAL_TEAM.find(member => member.id === current?.role);
    const currentProgress = stageProgressLabel(current);
    const proposal = current?.state === 'proposed' ? current.proposal : undefined;
    const hasPreviews = current?.role === 'direct' && Boolean(proposal?.previews?.length);
    const awaitingApproval = Boolean(workflow && current?.state === 'verified' && next && !stale);
    const verifiedCount = stages.filter(item => item.state === 'verified' && !(item.role === current?.role && (stale || awaitingApproval))).length;
    const canDiscuss = Boolean(workflow && current && !running && onDiscuss
        && (proposal || awaitingApproval && (workflow.editorialRequest?.review || ['analyze', 'direct'].includes(current.role))));
    const fullSkill = skillProgress?.mode === 'full' ? skillProgress : undefined;
    const stepCount = fullSkill ? EDITORIAL_TEAM.length : workflow?.steps.length ?? EDITORIAL_TEAM.length;
    const plannerState = planner?.active && running ? 'running' : planner?.briefState;
    return <section className="editorial-team" aria-label="剪辑团队">
        <div className="editorial-team-top">
            <span className="editorial-team-heading">剪辑团队</span>
            <span className="editorial-team-sync-pill" title={fullSkill ? 'EVA 已记录的制作步骤' : '各剪辑阶段共享同一工程时间线与修改记录'}>
                {fullSkill ? fullEvaStepCount(fullSkill) : verifiedCount}/{stepCount}
            </span>
        </div>
        <div className="editorial-team-roster">
            <button
                type="button"
                className="editorial-team-member editorial-team-all-btn"
                data-role="auto"
                aria-pressed={!role && !planner?.active}
                title="团队对话：查看同一工程的策划、时间线与剪辑记录"
                onClick={() => onSelect(undefined)}
            >
                <span className="editorial-team-avatar-wrap">
                    <EditorialCartoonAvatar role="auto" size={26} />
                </span>
                <span className="editorial-team-member-copy">
                    <span className="editorial-team-member-title">
                        <strong>团队对话</strong>
                        <span className="editorial-team-stage">
                            {stages.length ? `${verifiedCount}/${stepCount}` : '群聊'}
                        </span>
                    </span>
                    <small>{fullSkill ? 'EVA 制作记录' : currentMember ? `当前阶段 · ${currentMember.short}` : '共用当前时间线'}</small>
                </span>
            </button>
            {planner ? <button type="button" className="editorial-team-member" data-role={CREATIVE_PLANNER.id}
                aria-pressed={planner.active} title={`${CREATIVE_PLANNER.name}：${CREATIVE_PLANNER.purpose}`}
                disabled={planner.disabled} onClick={planner.onSelect}>
                <span className="editorial-team-avatar-wrap"><EditorialCartoonAvatar role={CREATIVE_PLANNER.id} size={26} /></span>
                <span className="editorial-team-member-copy">
                    <span className="editorial-team-member-title">
                        <strong>{CREATIVE_PLANNER.name}</strong>
                        <span className="editorial-team-stage" data-state={plannerState}>
                            {plannerState === 'verified' ? <Check size={12} aria-hidden /> : plannerState === 'running' ? <CircleDot size={10} aria-hidden /> : null}
                            {plannerState === 'verified' ? '已确认' : plannerState ? stateName[plannerState] : '待开始'}
                        </span>
                    </span>
                    <small>{CREATIVE_PLANNER.nickname}</small>
                </span>
            </button> : null}
            {EDITORIAL_TEAM.map(member => {
                const stage = stages.find(item => item.role === member.id);
                const isCurrent = stage?.role === current?.role && Boolean(stage);
                const stateKey = stale && isCurrent ? 'stale' : stage?.state;
                const stageLabel = stateKey === 'stale' ? '需复查'
                    : isCurrent && awaitingApproval ? '待确认'
                        : stage ? stage.state === 'verified' ? '已完成' : stateName[stage.state] : '待开始';
                return <button
                    key={member.id}
                    type="button"
                    className="editorial-team-member"
                    data-role={member.id}
                    aria-pressed={role === member.id}
                    aria-current={isCurrent ? 'step' : undefined}
                    title={`${member.name}：${member.purpose}`}
                    onClick={() => onSelect(member.id)}
                >
                    <span className="editorial-team-avatar-wrap">
                        <EditorialCartoonAvatar role={member.id} size={26} />
                    </span>
                    <span className="editorial-team-member-copy">
                        <span className="editorial-team-member-title">
                            <strong>{member.name}</strong>
                            <span className="editorial-team-stage" data-state={stateKey}>
                                {stateKey === 'verified' && !(isCurrent && awaitingApproval) ? <Check size={12} aria-hidden /> : stateKey === 'running' ? <CircleDot size={10} aria-hidden /> : null}
                                {stageLabel}
                            </span>
                        </span>
                        <small>{member.nickname}</small>
                    </span>
                </button>;
            })}
        </div>
        {!planner?.active ? <div className="editorial-team-footer">
            <p className="editorial-team-progress" role="status">
                {skillProgress ? `EVA · ${skillProgress.status === 'running' ? skillStepName(skillProgress.step, skillProgress.mode) : skillStateName[skillProgress.status]}`
                    : running ? (currentProgress || (current?.state === 'running' && currentMember ? `${currentMember.name}正在处理` : '正在准备当前阶段'))
                    : stale ? '时间线已更新，需要复查'
                        : (proposal || awaitingApproval) && decisionBlocked ? '请先发送正在编辑的意见'
                            : awaitingApproval ? '审看这一版后再交接'
                            : hasPreviews ? proposal?.previewKind === 'vlog' ? '预览完整 Vlog，确认后写入时间线' : '对比小样，选定后写入时间线'
                            : proposal ? '查看方案，确认后写入时间线'
                                : current?.state === 'verified' && !next ? current.role === 'deliver' ? '质检完成，可以交稿'
                                    : current.role === 'fine_cut' ? '精剪完成，可以预览或导出' : '本阶段已完成'
                                : current?.state === 'blocked' || current?.state === 'failed' ? '本轮未完成，查看对话说明'
                                    : current ? '已保存本轮进度' : '从素材分析开始'}
            </p>
            {skillProgress?.committedRevision !== undefined ? <small className="editorial-team-progress">已写入时间线 v{skillProgress.committedRevision}</small> : null}
            <div className="editorial-team-actions">
                {skillProgress?.resumable && onResumeSkill ? <button type="button" className="editorial-action-primary" disabled={disabled || running}
                    onClick={onResumeSkill}><RotateCcw size={13} aria-hidden />{skillContinueText(skillProgress)}</button>
                    : fullSkill && onShowSkill ? <button type="button" className="editorial-action-primary" onClick={onShowSkill}>查看 EVA 制作记录</button>
                    : workflow && current && !running ? (
                    stale ? (
                        <button type="button" className="editorial-action-primary" disabled={disabled}
                            onClick={() => onRetry(current.role, true)}><RotateCcw size={13} aria-hidden />复查当前版本</button>
                    ) : hasPreviews ? (
                        <button type="button" className="editorial-action-primary" disabled={!onOpenPreviews}
                            onClick={onOpenPreviews}>{proposal?.previewKind === 'vlog' ? '查看 Vlog 成片' : '查看导演小样'}<ArrowRight size={14} aria-hidden /></button>
                    ) : proposal ? (
                        <button type="button" className="editorial-action-primary" disabled={disabled || decisionBlocked || !onApprove}
                            title={decisionBlocked ? '先发送或清除输入框里的修改要求' : undefined}
                            onClick={() => onApprove?.(current.role, proposal)}><Check size={13} aria-hidden />按此方案{currentMember?.short || '执行'}</button>
                    ) : current.state !== 'verified' ? (
                        <button type="button" className="editorial-action-primary" disabled={disabled}
                            onClick={() => onRetry(current.role, false)}><RotateCcw size={13} aria-hidden />{`重试${currentMember?.short || '当前阶段'}`}</button>
                    ) : next ? (
                        <button type="button" className="editorial-action-primary" disabled={disabled || decisionBlocked}
                            title={decisionBlocked ? '先发送或清除输入框里的修改要求' : undefined} onClick={() => onAdvance(next.id)}>
                            {current.role === 'direct' && workflow.editorialRequest?.review ? '同意，交给精剪师拟方案' : `交给${next.name}`}<ArrowRight size={14} aria-hidden /></button>
                    ) : (current.role === 'deliver' || current.role === 'fine_cut') ? (
                        <button type="button" className="editorial-action-primary" disabled={disabled || !onExport} onClick={onExport}>
                            <Download size={13} aria-hidden />导出这一版</button>
                    ) : null
                ) : (
                    <button type="button" className="editorial-action-primary" onClick={onRun} disabled={disabled || running}>开始分阶段剪辑</button>
                )}
                {canDiscuss && current ? <button type="button" className="editorial-action-secondary" disabled={disabled}
                    onClick={() => onDiscuss?.(current.role)}><MessageSquare size={13} aria-hidden />讨论与修改</button> : null}
            </div>
        </div> : null}
    </section>;
}

const decisionKindName: Record<string, string> = {
    hook: '开场', reorder: '调整顺序', trim: '剪切', broll: '补充画面', transition: '转场', caption: '字幕', graphic: '画面包装',
    music: '音乐', sfx: '音效', audio: '声音', keep: '保留',
};

function proposalTime(seconds?: number) {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return;
    const hundredths = Math.round(seconds * 100);
    const minutes = Math.floor(hundredths / 6000);
    const wholeSeconds = Math.floor(hundredths / 100) % 60;
    const fraction = hundredths % 100;
    return `${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}${fraction ? `.${String(fraction).padStart(2, '0')}` : ''}`;
}

function EditorialDecisionItem({ decision }: { decision: EditorialDecision }) {
    const start = proposalTime(decision.timelineStart);
    const end = proposalTime(decision.timelineEnd);
    const target = proposalTime(decision.targetTime);
    const range = start && end && start !== end ? `${start}–${end}` : start || end;
    const timing = range && target && target !== start ? `${range} → ${target}` : range || target;
    const kind = decision.kind ? decisionKindName[decision.kind] : undefined;
    return <li>
        {timing || kind || decision.clipLabel ? <div className="editorial-plan-item-meta">
            {timing ? <span className="editorial-plan-time">{timing}</span> : null}
            {kind ? <span>{kind}</span> : null}
            {decision.clipLabel ? <span>{decision.clipLabel}</span> : null}
        </div> : null}
        <strong>{decision.action}</strong>
        <p>{decision.reason}</p>
    </li>;
}

export function EditorialStageReceipts({ stages }: { stages?: EditorialStage[] }) {
    if (!stages?.length) return null;
    const detailedStages = stages.filter(stage => stage.proposal || stage.details);
    return <>
        {detailedStages.map(stage => {
            const details = stage.proposal ?? stage.details;
            if (!details) return null;
            const title = stage.state === 'proposed' ? '待确认方案' : stage.role === 'direct' ? '导演方案' : '阶段说明';
            return <article className="editorial-plan" key={stage.role} aria-label={`${editorialRoleName(stage.role)} · ${title}`} data-state={stage.state}>
                <div className="editorial-plan-heading">
                    <strong>{title}</strong><span>时间线 v{stage.proposal?.basisRevision ?? stage.revisionAfter ?? stage.revisionBefore}</span>
                </div>
                <p className="editorial-plan-summary">{details.summary}</p>
                {details.decisions.length ? <ol className="editorial-plan-items">{details.decisions.map((decision, index) =>
                    <EditorialDecisionItem key={`${decision.clipId || ''}-${index}`} decision={decision} />)}</ol> : null}
                {details.limitations.length ? <div className="editorial-plan-notes"><strong>需留意</strong>
                    <ul>{details.limitations.map((note, index) => <li key={index}>{note}</li>)}</ul></div> : null}
            </article>;
        })}
        <details className="editorial-receipts" open={!detailedStages.length}>
        <summary>{stages.some(stage => stage.state === 'blocked' || stage.state === 'failed') ? '有步骤需要处理' : stages.some(stage => stage.state === 'running') ? '工作流正在执行' : '查看工作流检查记录'}</summary>
        <div className="editorial-receipts-list">
            {stages.map(stage => <div key={stage.role} className="editorial-receipt" data-state={stage.state} data-role={stage.role}>
                <div className="editorial-receipt-head">
                    <EditorialCartoonAvatar role={stage.role} size={18} />
                    <strong>{editorialRoleName(stage.role)} · {stageProgressLabel(stage) || stateName[stage.state]}</strong>
                    <small>工程 v{stage.revisionBefore}{stage.revisionAfter !== undefined ? ` → v${stage.revisionAfter}` : ''}</small>
                </div>
                {stage.note !== (stage.proposal ?? stage.details)?.summary ? <p>{stage.note}</p> : null}
                {stage.checks?.map(check => <p key={check.id} className="editorial-receipt-check" data-passed={check.passed}>{check.passed ? '通过' : '未通过'}：{check.note}</p>)}
            </div>)}
        </div>
        </details>
    </>;
}
