import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { App } from 'antd';
import type { AssistantTurn, AssistantWorkflow } from '@/services/api/agent-assistant';
import { CreatorWorkflow, latestEditorialWorkflows, resolveWorkflowDisplay } from '@/pages/canvas/creator-workflow';
import { CanvasAssistantHistory } from '@/pages/canvas/canvas-assistant-history';

function workflow(revision = 1, done = 1, id = 'w1'): AssistantWorkflow {
    return { id, title: '剪辑团队工作流', goal: '完成这条片', revision, turnId: `t${revision}`,
        steps: ['analyze', 'rough_cut', 'direct', 'fine_cut', 'deliver'].map((id, index) => ({ id, label: id, state: index < done ? 'done' : 'pending' })) };
}

function turn(saved: AssistantWorkflow, editorial = true): AssistantTurn {
    return { turnId: saved.turnId, editorialRole: editorial ? 'auto' : undefined, workflows: [saved],
        userText: '剪好这条片', reply: `历史答复 ${saved.revision}`, selectedNodeIds: [], toolCalls: [], change: null,
        proposals: [], error: null, cancelled: false, createdAt: `2026-11-12T00:00:0${saved.revision}Z` };
}

test('同工作流只投影最新revision，旧答复和原始快照保持不变', () => {
    const old = turn(workflow()), latest = turn(workflow(6, 5)), another = turn(workflow(2, 1, 'w2'));
    const snapshot = structuredClone(old);
    const index = latestEditorialWorkflows([old, latest, another, turn(workflow(3, 2))]);
    const current = resolveWorkflowDisplay(old.workflows![0], old, index);
    expect(current.workflow).toBe(latest.workflows![0]);
    expect(current.turn).toBe(latest);
    expect(current.editorial).toBe(true);
    expect(current.completed).toBe(true);
    expect(resolveWorkflowDisplay(another.workflows![0], another, index).completed).toBe(false);
    expect(old).toEqual(snapshot);
});

test('历史UI即使只展示旧回合也显示最新5/5，保留原回复且没有恢复按钮', () => {
    const old = turn(workflow()), latest = turn(workflow(6, 5));
    const html = renderToStaticMarkup(<App><CanvasAssistantHistory turns={[old]} turnStatus={{}} logRef={{ current: null }}
        projectId="p1" editorialWorkflowSnapshots={latestEditorialWorkflows([old, latest])} handledProposals={new Set()}
        onResumeWorkflow={() => { throw new Error('Rendering must never resume a workflow'); }}
        onLocate={() => {}} onUndo={() => {}} onRunProposal={() => {}} onDismissProposal={() => {}} /></App>);
    expect(html).toContain('历史答复 1');
    expect(html).not.toContain('历史答复 6');
    expect(html).toContain('5/5 步已记录');
    expect(html).not.toContain('1/5 步已记录');
    expect(html).toContain('已完成，可继续聊天修改');
    expect(html).not.toContain('从现有结果继续');
    expect(html).not.toContain('继续调整');
});

test('仅editorial完成状态取消恢复，普通工作流原行为不变', () => {
    const finished = workflow(6, 5), generic = turn(finished, false);
    expect(latestEditorialWorkflows([generic]).size).toBe(0);
    expect(resolveWorkflowDisplay(finished, generic).editorial).toBe(false);
    const genericHtml = renderToStaticMarkup(<CreatorWorkflow workflow={finished} projectId="p1" disabled={false} onResume={() => {}} />);
    expect(genericHtml).toContain('继续调整');
    expect(genericHtml).not.toContain('已完成，可继续聊天修改');
    const pendingHtml = renderToStaticMarkup(<CreatorWorkflow editorial workflow={workflow()} projectId="p1" disabled={false} onResume={() => {}} />);
    expect(pendingHtml).toContain('处理记录和待确认方案在当前对话里');
    expect(pendingHtml).not.toContain('从现有结果继续');
    expect(pendingHtml).not.toContain('已完成，可继续聊天修改');
});

test('恢复决策读取最新快照且不把空步骤或阶段回执猜成完整工作流', () => {
    const old = turn(workflow()), latest = turn(workflow(6, 5));
    const current = resolveWorkflowDisplay(old.workflows![0], old, latestEditorialWorkflows([old, latest]));
    // The sidebar uses this exact guard before fetching tasks or calling send.
    expect(current.editorial && current.completed).toBe(true);
    const empty = workflow(); empty.steps = [];
    expect(resolveWorkflowDisplay(empty, turn(empty)).completed).toBe(false);
    const withReceipt = turn(workflow());
    withReceipt.editorialStages = [{ type: 'editorial_stage', role: 'deliver', turnId: 't1', workflowId: 'w1', state: 'verified', revisionBefore: 1, revisionAfter: 1, note: '检查完成' }];
    expect(resolveWorkflowDisplay(withReceipt.workflows![0], withReceipt).completed).toBe(false);
});
