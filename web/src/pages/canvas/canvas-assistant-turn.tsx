import { App, Button } from "antd";
import { Copy, Crosshair, Undo2 } from "lucide-react";
import { memo } from "react";
import { GenerationToolCard } from "@/components/ai/generation-tool-card";
import { AssistantExecutionProcess } from './assistant-execution-process';
import { CanvasAssistantReply } from './canvas-assistant-reply';
export { CanvasAssistantReply } from './canvas-assistant-reply';

import { agentAssistantFailureText, type AssistantGenerationProposal, type AssistantTurn, type AssistantWorkflow, type AssistantSkillUse, type AssistantSkillProgress, type AssistantImageInfo, type AssistantMedia } from "@/services/api/agent-assistant";
import { CreatorWorkflow, resolveWorkflowDisplay, type EditorialWorkflowSnapshot } from './creator-workflow';
import { assistantChangeSummary, assistantChangedNodeIds, assistantProposalText, assistantUndoFailureText, assistantVisibleReply } from "./canvas-assistant-copy";
import { dismissedProposalKey, type AssistantTurnStatus } from "./use-canvas-assistant";
import { CREATIVE_PLANNER, editorialRoleName, EditorialStageReceipts, EditorialCartoonAvatar } from './editorial-team';
import { AssistantSkillProgressCard, isEvaVideoSkill } from './assistant-skill-progress';

export type AssistantTurnViewProps = {
    projectId?: string;
    resumeDisabled?: boolean;
    editorialWorkflowSnapshots?: ReadonlyMap<string, EditorialWorkflowSnapshot>;
    onResumeWorkflow?: (workflow: AssistantWorkflow, turn: AssistantTurn) => void;
    onResumeSkill?: (progress: AssistantSkillProgress) => void;
    resumableSkillTurnId?: string;
    turn: AssistantTurn;
    status?: AssistantTurnStatus;
    handledProposals: Set<string>;
    proposalFeedback?: Record<string, string>;
    onLocate: (nodeIds: string[]) => void;
    onUndo: (turnId: string) => void;
    onRunProposal: (proposal: AssistantGenerationProposal) => void;
    onDismissProposal: (proposalId: string) => void;
    proposalActionLabel?: string;
    onReattachMedia?: (attachment: AssistantMedia, previousText: string) => void;
    reattachMediaDisabled?: boolean;
};

export function CanvasAssistantUserMessage({ text, selectedCount, requestedSkill, images = [], media = [], onReattachMedia, reattachMediaDisabled }: { text: string; selectedCount: number; requestedSkill?: AssistantSkillUse | null; images?: AssistantImageInfo[]; media?: AssistantMedia[] } & Pick<AssistantTurnViewProps, 'onReattachMedia' | 'reattachMediaDisabled'>) {
    return (
        <div className="canvas-assistant-user">
            <span style={{ whiteSpace: "pre-wrap" }}>{text}</span>
            {images.length ? <span className="canvas-assistant-meta">已附 {images.length} 张图片：{images.map(image => image.name).join('、')}</span> : null}
            {media.length ? <span className="canvas-assistant-meta">已附文件：{media.map(file => file.name).join('、')}</span> : null}
            {onReattachMedia ? media.filter(file => !file.editFile && file.assetId && (file.kind === 'video' || file.kind === 'audio')).map(file =>
                <Button key={file.id} type="text" size="small" aria-label={`重新附上 ${file.name}`} disabled={reattachMediaDisabled}
                    onClick={() => onReattachMedia(file, text)}>重新附上</Button>) : null}
            {requestedSkill ? <span className="canvas-assistant-meta">指定技能：{requestedSkill.displayName || requestedSkill.name}</span> : null}
            {selectedCount > 0 ? <span className="canvas-assistant-meta">带上了已选的 {selectedCount} 个节点</span> : null}
        </div>
    );
}

export const CanvasAssistantTurnView = memo(function CanvasAssistantTurnView({ turn, status, handledProposals, proposalFeedback, onLocate, onUndo, onRunProposal, onDismissProposal, projectId, onResumeWorkflow, onResumeSkill, resumableSkillTurnId, resumeDisabled, editorialWorkflowSnapshots, proposalActionLabel = '生成', onReattachMedia, reattachMediaDisabled }: AssistantTurnViewProps) {
    const summary = assistantChangeSummary(turn.change);
    const changedNodeIds = assistantChangedNodeIds(turn.change);
    const undone = Boolean(status?.undone);
    const { message } = App.useApp();
    const activity = turn.toolActivity?.length ? turn.toolActivity : (turn.toolCalls || []).map((call, index) => ({ toolCallId: call.toolCallId || `legacy-${index}`, tool: call.tool, status: call.isError ? 'error' as const : 'completed' as const }));
    const stageFallbackReply = !assistantVisibleReply(turn.reply) && turn.editorialStages?.length
        ? turn.editorialStages.filter(stage => stage.note && !stage.proposal && !stage.details).map(stage => `**${editorialRoleName(stage.role)}**：${stage.note}`).join('\n\n')
        : '';
    const effectiveReply = assistantVisibleReply(turn.reply) ? turn.reply : stageFallbackReply;
    const role = turn.creativePlanning ? CREATIVE_PLANNER.id : turn.editorialRole;

    return (
        <div className="canvas-assistant-turn">
            {role ? <strong className="editorial-role-heading"><EditorialCartoonAvatar role={role} size={18} /><span>{editorialRoleName(role)}</span></strong> : null}
            <CanvasAssistantUserMessage text={turn.userText} selectedCount={turn.selectedNodeIds?.length ?? 0} requestedSkill={turn.requestedSkill} images={turn.images} media={turn.media}
                onReattachMedia={onReattachMedia} reattachMediaDisabled={reattachMediaDisabled} />
            {turn.skillProgress ? <AssistantSkillProgressCard progress={turn.skillProgress} resumeDisabled={resumeDisabled}
                onResume={onResumeSkill && resumableSkillTurnId === turn.turnId ? () => onResumeSkill(turn.skillProgress!) : undefined} /> :
                isEvaVideoSkill(turn.requestedSkill) && turn.editorialStages?.length && !turn.change && turn.editorialStages.every(stage => stage.revisionAfter === undefined || stage.revisionAfter === stage.revisionBefore)
                    ? <p className="canvas-assistant-meta">此旧轮次走的是剪辑团队流程，没有写入时间线，也没有可续接的 EVA 技能步骤。</p> : null}
            <EditorialStageReceipts stages={turn.editorialStages} />
            {turn.instructions?.map(item => <p className="canvas-assistant-meta" key={item.instructionId}>补充要求：{item.message} · {item.state === 'received' ? '已交给助手' : '未处理，可在下一条消息中继续'}</p>)}
            <AssistantExecutionProcess execution={turn.execution} finalMessageId={turn.finalMessageId} items={activity} skills={turn.skillsUsed} totalMs={turn.metrics?.totalMs} metrics={turn.metrics} />
            {effectiveReply && effectiveReply !== turn.skillProgress?.note ? <CanvasAssistantReply text={effectiveReply} /> : null}
            {!assistantVisibleReply(effectiveReply) && !turn.skillProgress && !turn.error && !turn.cancelled && !turn.editorialStages?.some(stage => stage.proposal || stage.details) ? <p className="canvas-assistant-meta">本轮没有生成文字摘要，可展开过程查看执行结果。</p> : null}
            {turn.cancelled ? <p className="canvas-assistant-meta">这一条已经停下了。</p> : null}
            {projectId && onResumeWorkflow ? turn.workflows?.map(workflow => {
                const current = resolveWorkflowDisplay(workflow, turn, editorialWorkflowSnapshots);
                return <CreatorWorkflow key={workflow.id} workflow={current.workflow} editorial={current.editorial} projectId={projectId}
                    disabled={Boolean(resumeDisabled)} onResume={() => onResumeWorkflow(current.workflow, current.turn)} />;
            }) : null}
            {turn.error ? <p className="canvas-assistant-failed" role="status">{agentAssistantFailureText(turn.errorReason ?? undefined, "这一轮没有全部完成，请核对已经落地的改动。")}</p> : null}
            {summary ? (
                <div className="canvas-assistant-change">
                    <strong>{summary}</strong>
                    {undone ? (
                        <span className="canvas-assistant-meta">已撤销</span>
                    ) : (
                        <>
                            <div className="canvas-assistant-card-actions">
                                {changedNodeIds.length > 0 ? (
                                    <Button type="text" size="small" icon={<Crosshair className="size-3.5" />} onClick={() => onLocate(changedNodeIds)}>
                                        在画布上查看
                                    </Button>
                                ) : null}
                                <Button type="text" size="small" icon={<Undo2 className="size-3.5" />} loading={status?.undoing} onClick={() => onUndo(turn.turnId)}>
                                    撤销这一轮
                                </Button>
                            </div>
                            {status?.undoFailure ? <span className="canvas-assistant-meta">{assistantUndoFailureText(status.undoFailure)}</span> : null}
                        </>
                    )}
                </div>
            ) : null}

            {(turn.proposals || []).map((proposal) => {
                const started = handledProposals.has(proposal.proposalId);
                const skipped = handledProposals.has(dismissedProposalKey(proposal.proposalId));
                return (
                    <div key={proposal.proposalId} className="canvas-assistant-card">
                        <GenerationToolCard status={started ? "running" : skipped ? "cancelled" : "ready"} heading={<strong>{proposal.kind === "image" ? "生成图片" : proposal.kind === "video" ? "生成视频" : "生成配音"}</strong>}>
                        <span style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{assistantProposalText(proposal)}</span>
                        {!skipped && proposalFeedback?.[proposal.proposalId] ? <span className="canvas-assistant-meta" role="status">{proposalFeedback[proposal.proposalId]}</span> : null}
                        {started ? (
                            <span className="canvas-assistant-meta">已开始生成</span>
                        ) : skipped ? (
                            <span className="canvas-assistant-meta">这次没有生成</span>
                        ) : (
                            <div className="canvas-assistant-card-actions">
                                <Button size="small" type="primary" autoInsertSpace={false} onClick={() => onRunProposal(proposal)}>{proposal.assetGeneration ? '确认并生成' : proposalActionLabel}</Button>
                                <Button size="small" onClick={() => onDismissProposal(proposal.proposalId)}>先不用</Button>
                            </div>
                        )}
                        </GenerationToolCard>
                    </div>
                );
            })}
            {assistantVisibleReply(turn.reply) ? <div className="canvas-assistant-reply-actions"><button type="button" aria-label="复制回复" title="复制回复" onClick={() => {
                void navigator.clipboard.writeText(assistantVisibleReply(turn.reply)).then(() => message.success('已复制')).catch(() => message.error('复制失败，请选中文字复制'));
            }}><Copy size={14} aria-hidden /></button></div> : null}
        </div>
    );
});
