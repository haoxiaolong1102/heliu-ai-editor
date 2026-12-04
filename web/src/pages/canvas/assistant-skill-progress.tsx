import { Button } from 'antd';
import { Check, Circle, CircleDot, Minus } from 'lucide-react';
import type { AssistantSkillProgress, AssistantSkillUse, AssistantTurn } from '@/services/api/agent-assistant';

export const EVA_FULL_WORKFLOW_REQUEST = '按 EVA 原版流程从头剪辑当前视频，完成剪辑、动效和转场，保留原声';

export function isEvaVideoSkill(skill?: Pick<AssistantSkillUse, 'name'> | null) {
    return skill?.name === 'eva-video-style';
}

const fullEvaSteps = ['analyzing', 'rough_cut', 'planning', 'applying', 'verifying'] as const;
type SkillStep = AssistantSkillProgress['step'];

export function skillStepName(step: SkillStep, mode: AssistantSkillProgress['mode']) {
    switch (step) {
        case 'analyzing': return '分析素材';
        case 'rough_cut': return '剪辑口播';
        case 'planning': return mode === 'full' ? '规划动效与转场' : '规划剪辑';
        case 'applying': return mode === 'full' ? '添加动效与转场' : '写入时间线';
        case 'verifying': return '核对成片';
    }
}

export const skillStateName: Record<AssistantSkillProgress['status'], string> = {
    running: '进行中', waiting: '等待结果', completed: '已完成', blocked: '已暂停', failed: '已暂停',
};

export function skillContinueText(progress: AssistantSkillProgress) {
    return `继续 · ${skillStepName(progress.step, progress.mode)}`;
}

export function fullEvaStepCount(progress: AssistantSkillProgress) {
    const recorded = new Set(progress.milestones?.map(item => item.step));
    return fullEvaSteps.filter(step => recorded.has(step)).length;
}

export function latestSkillRun(turns: AssistantTurn[], workflowId?: string) {
    const turn = workflowId ? turns.findLast(item => item.skillProgress?.workflowId === workflowId) : turns.at(-1);
    return turn?.skillProgress ? turn : undefined;
}

export function wantsSkillContinuation(text: string) {
    return /^(?:请|ji\s*)?(?:继续(?:制作|剪辑)?|接着做|重试)(?:\s*EVA)?[。！!\s]*$/iu.test(text.trim());
}

function SkillStepList({ progress }: { progress: AssistantSkillProgress }) {
    return <ol className="assistant-skill-steps" role="list" aria-label="EVA 制作步骤">
        {fullEvaSteps.map(step => {
            const milestone = progress.milestones?.find(item => item.step === step);
            const isCurrent = step === progress.step && !milestone && progress.status !== 'completed';
            const state = milestone?.status === 'skipped' ? 'skipped' : milestone ? 'completed' : isCurrent ? progress.status : 'pending';
            const Icon = state === 'completed' ? Check : state === 'skipped' ? Minus : isCurrent ? CircleDot : Circle;
            const label = state === 'pending' ? '待开始' : state === 'skipped' ? '已跳过' : skillStateName[state];
            return <li key={step} data-state={state} aria-current={isCurrent ? 'step' : undefined}>
                <div className="assistant-skill-step-label">
                    <Icon size={12} aria-hidden />
                    <strong>{skillStepName(step, progress.mode)}</strong>
                    {milestone?.revision !== undefined ? <small>v{milestone.revision}</small> : null}
                    <span>{label}</span>
                </div>
                {milestone?.note ? <p>{milestone.note}</p> : null}
            </li>;
        })}
    </ol>;
}

export function AssistantSkillProgressCard({ progress, resumeDisabled, onResume }: {
    progress: AssistantSkillProgress;
    resumeDisabled?: boolean;
    onResume?: () => void;
}) {
    const title = progress.mode === 'full' ? 'EVA · 原版剪辑流程' : `EVA · ${skillStepName(progress.step, progress.mode)}`;
    return <section className="canvas-assistant-card assistant-skill-progress" aria-label="EVA 技能进度">
        <p className="assistant-skill-progress-title" role="status"><strong>{title}</strong><span>{skillStateName[progress.status]}</span></p>
        {progress.mode === 'full' ? <SkillStepList progress={progress} /> : null}
        {progress.note && !progress.milestones?.some(item => item.note === progress.note) ? <p role={progress.status === 'running' ? 'status' : undefined}>{progress.note}</p> : null}
        {progress.committedRevision !== undefined ? <p className="canvas-assistant-meta">已写入时间线 v{progress.committedRevision}</p> :
            <p className="canvas-assistant-meta">本轮尚未写入时间线</p>}
        {onResume && progress.resumable ? <Button size="small" disabled={resumeDisabled} onClick={onResume}>{skillContinueText(progress)}</Button> : null}
    </section>;
}
