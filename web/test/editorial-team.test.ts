import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CREATIVE_PLANNER, EDITORIAL_TEAM, EditorialStageReceipts, EditorialTeam, editorialTurns, editorialChecksStale, latestEditorialStages, editorialReview } from '@/pages/canvas/editorial-team';
import { EditorialPreviews } from '@/pages/canvas/editorial-previews';
import type { AssistantSkillProgress, AssistantTurn, AssistantWorkflow, EditorialProposal, EditorialStage, EditorialStageProgress } from '@/services/api/agent-assistant';
import { requestsEditorialExport } from '@/pages/canvas/editing-message-intent';
import { AssistantSkillProgressCard, isEvaVideoSkill, latestSkillRun, wantsSkillContinuation } from '@/pages/canvas/assistant-skill-progress';

const analyze: EditorialStage = { type: 'editorial_stage', role: 'analyze', turnId: 't1', workflowId: 'w1', state: 'verified', revisionBefore: 1, revisionAfter: 1, note: '口播共三个主题' };
const deliver: EditorialStage = { ...analyze, role: 'deliver', state: 'blocked', revisionBefore: 4, revisionAfter: 4, note: '导出尚未完成' };
const turn: AssistantTurn = { turnId: 't1', editorialRole: 'auto', editorialStages: [analyze, deliver], userText: '做完这条片', reply: '导出尚未完成', selectedNodeIds: [], toolCalls: [], change: null, proposals: [], error: null, cancelled: false, createdAt: '2026-11-12T00:00:00Z' };

test('EVA 卡片显示已写入的版本和真正可接续的步骤，不把规划显示成已剪', () => {
    const progress: AssistantSkillProgress = { type: 'skill_progress', turnId: 'eva1', workflowId: 'run', skillName: 'eva-video-style', status: 'blocked', step: 'verifying', note: '画面检查暂停', committedRevision: 8, resumable: true };
    const paused = renderToStaticMarkup(createElement(AssistantSkillProgressCard, { progress, onResume() {} }));
    expect(paused).toContain('已写入时间线 v8');
    expect(paused).toContain('继续 · 核对成片');
    const planning = renderToStaticMarkup(createElement(AssistantSkillProgressCard, { progress: { ...progress, status: 'running', step: 'planning', committedRevision: undefined, resumable: false }, onResume() {} }));
    expect(planning).toContain('规划剪辑');
    expect(planning).toContain('本轮尚未写入时间线');
    expect(planning).not.toContain('继续 ·');
    const active = { ...turn, turnId: progress.turnId, skillProgress: progress };
    expect(latestSkillRun([turn, active])).toBe(active);
    expect(latestSkillRun([active, turn])).toBeUndefined();
    expect(wantsSkillContinuation('ji继续')).toBe(true);
    expect(wantsSkillContinuation('继续保留原字幕')).toBe(false);
    expect(isEvaVideoSkill({ name: 'eva-video-style' })).toBe(true);
    expect(isEvaVideoSkill({ name: 'another-video-style' })).toBe(false);
});

test('EVA 全流程卡片保留各步骤记录，区分切点待检查、实际写入和跳过', () => {
    const progress: AssistantSkillProgress = {
        type: 'skill_progress', turnId: 'eva2', workflowId: 'full-run', skillName: 'eva-video-style', mode: 'full',
        status: 'blocked', step: 'applying', note: '动效与转场可以继续写入。', resumable: true, committedRevision: 4,
        milestones: [
            { step: 'analyzing', note: '口播与当前画幅已检查。' },
            { step: 'rough_cut', note: '没有可信的无声切点，本次保留原片。', status: 'skipped' },
            { step: 'planning', note: '选定章节位置与每处转场。' },
        ],
    };
    const markup = renderToStaticMarkup(createElement(AssistantSkillProgressCard, { progress, onResume() {} }));
    expect(markup).toContain('EVA · 原版剪辑流程');
    expect(markup).toContain('待开始');
    expect(markup).toContain('aria-current="step"');
    expect(markup).toContain('已跳过');
    expect(markup).toContain('没有可信的无声切点，本次保留原片。');
    expect(markup).toContain('继续 · 添加动效与转场');
    expect(markup).not.toContain('继续 · 核对成片');
    expect(markup).toContain('已写入时间线 v4');
});

test('角色频道显示自己的交接，团队频道保留完整原回合与失败记录', () => {
    const result = editorialTurns([turn], 'analyze');
    expect(result).toHaveLength(1);
    expect(result[0].reply).toBe('口播共三个主题');
    expect(result[0].editorialStages).toEqual([analyze]);
    expect(result[0].error).toBeNull();
    expect(editorialTurns([turn], 'deliver')[0].error).toBe('导出尚未完成');
    expect(editorialTurns([turn], 'rough_cut')).toEqual([]);
    expect(editorialTurns([turn])[0]).toBe(turn);
    expect(turn.reply).toBe('导出尚未完成');
});

test('选题策划师在素材分析师前，使用同一对话中的策划回合和拍摄单确认状态', () => {
    const planningTurn: AssistantTurn = { ...turn, turnId: 'plan', creativePlanning: true, editorialRole: undefined, editorialStages: [], userText: '想一个选题' };
    expect(editorialTurns([planningTurn, turn], CREATIVE_PLANNER.id)).toEqual([planningTurn]);
    expect(editorialTurns([planningTurn, turn])).toEqual([planningTurn, turn]);
    const ignore = () => {};
    const html = renderToStaticMarkup(createElement(EditorialTeam, {
        review: editorialReview([], []), onSelect: ignore, onRun: ignore, onAdvance: ignore, onRetry: ignore,
        disabled: false, running: false, planner: { active: true, disabled: false, briefState: 'verified', onSelect: ignore },
    }));
    expect(html.indexOf('选题策划师')).toBeLessThan(html.indexOf('素材分析师'));
    expect(html).toContain('data-role="creative_planning" aria-pressed="true"');
    expect(html).toContain('已确认');
    expect(html).toContain('0/5');
    expect(html).not.toContain('开始分阶段剪辑');
});

test('人工或普通聊天修改版本后，旧团队检查不能冒充当前合格', () => {
    expect(editorialChecksStale([analyze, deliver], 4)).toBe(false);
    expect(editorialChecksStale([analyze, deliver], 5)).toBe(true);
    expect(editorialChecksStale([], 5)).toBe(false);
    const running = { ...analyze, turnId: 't2', workflowId: 'w2', state: 'running' as const, revisionBefore: 5, revisionAfter: undefined };
    expect(latestEditorialStages([turn], [running])).toEqual([running]);
});

test('同一工作流跨回合继续保留已完成阶段，恢复后的结果覆盖旧阻塞', () => {
    const running = { ...deliver, turnId: 't2', state: 'running' as const, revisionAfter: undefined };
    expect(latestEditorialStages([turn], [running])).toEqual([analyze, running]);
    const verified = { ...running, state: 'verified' as const, revisionAfter: 4 };
    const resumed = { ...turn, turnId: 't2', editorialStages: [verified] };
    expect(latestEditorialStages([turn, resumed], [])).toEqual([analyze, verified]);
    expect(turn.editorialStages?.[1].state).toBe('blocked');
});

test('sidebar恢复运行时也合并历史：交稿进行中保留先前分析和粗剪', () => {
    const rough = { ...analyze, role: 'rough_cut' as const, revisionAfter: 2 };
    const previous = { ...turn, editorialStages: [analyze, rough] };
    const live = [
        { ...analyze, role: 'direct' as const, turnId: 'resumed', revisionBefore: 2, revisionAfter: 2 },
        { ...analyze, role: 'fine_cut' as const, turnId: 'resumed', revisionBefore: 2, revisionAfter: 3 },
        { ...analyze, role: 'deliver' as const, turnId: 'resumed', state: 'running' as const, revisionBefore: 3, revisionAfter: undefined },
    ];
    const stages = latestEditorialStages([previous], live);
    expect(stages.map(stage => stage.role)).toEqual(['analyze', 'rough_cut', 'direct', 'fine_cut', 'deliver']);
    expect(stages.map(stage => stage.state)).toEqual(['verified', 'verified', 'verified', 'verified', 'running']);
    expect(editorialReview([previous], live).stages).toEqual(stages);
});

test('精剪阶段的实时步骤同时显示在团队栏和角色记录中', () => {
    const stage: EditorialStage = { ...analyze, role: 'fine_cut', state: 'running', revisionBefore: 3, revisionAfter: undefined, note: '正在处理 v3' };
    const labels: Record<EditorialStageProgress, string> = {
        collecting_evidence: '本机分析切点',
        model_review: '等待模型判断 · 7 个候选切点',
        applying_cuts: '写入时间线 · 4 处剪切',
        verifying: '复核剪切结果',
    };
    for (const [progress, label] of Object.entries(labels)) {
        const event = { ...stage, progress: progress as EditorialStageProgress, candidateCount: 7, chosenCount: 4 };
        const html = renderToStaticMarkup(createElement(EditorialTeam, {
            review: editorialReview([], [event], 3), running: true, disabled: false,
            onSelect: () => {}, onRun: () => {}, onAdvance: () => {}, onRetry: () => {},
        }));
        expect(html).toContain(`role="status">${label}`);
        expect(html).not.toContain('审看这一版后再交接');
        expect(renderToStaticMarkup(createElement(EditorialStageReceipts, { stages: [event] }))).toContain(`精剪师 · ${label}`);
    }
    expect(renderToStaticMarkup(createElement(EditorialStageReceipts, { stages: [{ ...stage, progress: 'model_review', state: 'blocked', note: '模型连接已断开' }] })))
        .not.toContain('等待模型判断');
});

test('5位剪辑助手与团队总控各自渲染独立多巴胺卡通头像与昵称标签', () => {
    const html = renderToStaticMarkup(createElement(EditorialTeam, {
        role: 'direct',
        review: editorialReview([], [analyze], 1),
        disabled: false,
        running: false,
        onSelect: () => {},
        onRun: () => {},
        onAdvance: () => {},
        onRetry: () => {},
    }));
    expect(html).toContain('data-role="auto"');
    for (const member of EDITORIAL_TEAM) {
        expect(html).toContain(`data-role="${member.id}"`);
        expect(html).toContain(member.name);
        expect(html).toContain(member.nickname);
    }
});

test('仅已验证的当前阶段允许明确交接，人工时间线改动要求先复查', () => {
    const saved = { id: 'w1', title: '剪辑团队', goal: '去停顿', turnId: 't1', revision: 2,
        steps: EDITORIAL_TEAM.map(member => ({ id: member.id, label: member.name, state: member.id === 'analyze' ? 'done' as const : 'pending' as const })) };
    const turns = [{ ...turn, workflows: [saved] }];
    const render = (revision: number) => renderToStaticMarkup(createElement(EditorialTeam, {
        review: editorialReview(turns, [], revision), onSelect: () => {}, onRun: () => {}, onRetry: () => {},
        onAdvance: () => { throw new Error('渲染不能触发交接'); }, disabled: false, running: false,
    }));
    expect(render(1)).toContain('交给初剪师');
    expect(render(1)).not.toContain('导出这一版');
    expect(render(2)).toContain('复查当前版本');
    expect(render(2)).not.toContain('交给初剪师');
    expect(editorialReview(turns, [], 1).stages).toEqual([analyze]);
});

test('待确认初剪在聊天中逐条显示动作、时间、理由与待核对内容', () => {
    const proposal: EditorialProposal = { id: 'plan-2', basisRevision: 1, summary: '先用结尾的观点抓住注意力', decisions: [
        { kind: 'reorder', clipLabel: '结尾镜头', timelineStart: 28.2, timelineEnd: 33, targetTime: 0, action: '把结尾提到开场', reason: '先给出核心观点，观众再看解释。' },
        { kind: 'broll', targetTime: 5, action: '用街口素材做 B-roll', reason: '用实例画面交代场景。' },
    ], limitations: ['片尾原声音量待试听'] };
    const proposed: EditorialStage = { ...analyze, role: 'rough_cut', state: 'proposed', proposal };
    const html = renderToStaticMarkup(createElement(EditorialStageReceipts, { stages: [proposed] }));
    for (const text of ['待确认方案', '时间线 v1', '结尾镜头', '00:28.20–00:33 → 00:00', '把结尾提到开场', '先给出核心观点，观众再看解释。', '用街口素材做 B-roll', '00:05', '片尾原声音量待试听']) {
        expect(html).toContain(text);
    }
});

test('从已保存的单角色工作流恢复审批，已有意见或工程版本变化时禁用旧方案', () => {
    const proposal = { id: 'plan-2', basisRevision: 1, summary: '保留开场两句', decisions: [], limitations: [] };
    const stage: EditorialStage = { ...analyze, role: 'rough_cut', state: 'proposed' };
    const saved: AssistantWorkflow = { id: 'w1', title: '初剪师', goal: '整顺口播', turnId: 't1', revision: 2,
        editorialRequest: { role: 'rough_cut', review: true }, steps: [{ id: 'rough_cut', label: '初剪', state: 'waiting', proposal }] };
    const turns = [{ ...turn, editorialStages: [stage], workflows: [saved] }];
    const render = (revision: number, decisionBlocked = false) => renderToStaticMarkup(createElement(EditorialTeam, {
        review: editorialReview(turns, [], revision), onSelect: () => {}, onRun: () => {}, onRetry: () => {},
        onApprove: () => { throw new Error('渲染不能批准方案'); }, onDiscuss: () => {}, onAdvance: () => {}, disabled: false, running: false, decisionBlocked,
    }));
    expect(editorialReview(turns, [], 1).current?.proposal).toEqual(proposal);
    expect(render(1)).toContain('按此方案初剪');
    expect(render(1)).toContain('讨论与修改');
    expect(render(1)).not.toContain('交给剪辑导演');
    expect(render(1, true)).toMatch(/<button[^>]+class="editorial-action-primary"[^>]+disabled=""/);
    expect(render(2)).toContain('复查当前版本');
    expect(render(2)).not.toContain('按此方案初剪');
});

test('导演小样要求选定具体版本，待播放和旧工程版本不能批准', () => {
    const proposal: EditorialProposal = { id: 'plan-preview', basisRevision: 1, summary: '两种进店剪法', decisions: [], limitations: [], previews: [
        { candidateId: `candidate_${'a'.repeat(32)}`, label: '直切', duration: 5, description: '切到门内时带入店内原声' },
        { candidateId: `candidate_${'b'.repeat(32)}`, label: '原声先入', duration: 5, description: '进门前先听见店内原声' },
    ] };
    const stage: EditorialStage = { ...analyze, role: 'direct', state: 'proposed', proposal };
    const saved: AssistantWorkflow = { id: 'w1', title: '剪辑导演', goal: '比较进店剪法', turnId: 't1', revision: 2,
        editorialRequest: { role: 'direct', review: true }, steps: [{ id: 'direct', label: '导演', state: 'waiting', proposal }] };
    const turns = [{ ...turn, editorialStages: [stage], workflows: [saved] }];
    const ignore = () => {};
    const team = renderToStaticMarkup(createElement(EditorialTeam, {
        review: editorialReview(turns, [], 1), onSelect: ignore, onRun: ignore, onRetry: ignore, onApprove: ignore,
        onDiscuss: ignore, onAdvance: ignore, onOpenPreviews: ignore, disabled: false, running: false,
    }));
    expect(team).toContain('查看导演小样');
    expect(team).not.toContain('按此方案');

    const renderPreviews = (currentRevision: number, readOnly = false) => renderToStaticMarkup(createElement(EditorialPreviews, {
        proposal, source: { projectId: 'p1', editId: 'e1', scope: { userScope: 'local', epoch: 0 } },
        currentRevision, readOnly, onApprove: ignore, onDiscuss: ignore, disabled: false, decisionBlocked: false,
    }));
    const initial = renderPreviews(1);
    expect(initial).toContain('确认并应用「直切」');
    expect(initial).toContain('确认并应用「原声先入」');
    expect(initial.match(/<button[^>]*disabled=/g)).toHaveLength(2);
    expect(renderPreviews(2)).toContain('时间线已更新，请让导演重新制作小样。');
    const recoveredPreview = renderPreviews(1, true);
    expect(recoveredPreview).toContain('已保存的导演小样');
    expect(recoveredPreview).toContain('原声先入');
    expect(recoveredPreview).toContain('和导演讨论修改');
    expect(recoveredPreview).not.toContain('确认并应用');

    const vlogPreview = renderToStaticMarkup(createElement(EditorialPreviews, {
        proposal: { ...proposal, previewKind: 'vlog' }, source: { projectId: 'p1', editId: 'e1', scope: { userScope: 'local', epoch: 0 } },
        currentRevision: 1, onApprove: ignore, onDiscuss: ignore, disabled: false, decisionBlocked: false,
    }));
    expect(vlogPreview).toContain('Vlog 成片预览');
    expect(vlogPreview).toContain('正在加载成片');
    expect(vlogPreview.match(/确认并应用/g)).toHaveLength(1);
    expect(vlogPreview).not.toContain('导演小样');
});

test('交稿聊天识别明确导出要求，交接、讨论和取消均无导出授权', () => {
    for (const command of ['导出一个抖音9:16版', '帮我导出16:9的小红书版', '质检通过后导出', '导出一个抖音版，不要发布']) {
        expect(requestsEditorialExport(command)).toBe(true);
    }
    for (const discussion of ['一键成片', '交给交稿质检员', '抖音要导出哪种画幅？', '导出成片之前先给我看', '导出一个竖屏版，不要直接导出']) {
        expect(requestsEditorialExport(discussion)).toBe(false);
    }
});
