import type { EditorialRequest, EditorialStageRole } from '@/services/api/agent-assistant';

const workflowAction = /(?:一键(?:剪辑|粗剪|精剪|出片|成片)|(?:启动|执行|继续完成|重跑|完成)(?:整个|完整|剪辑团队|剪辑)?(?:流程|工作流|全流程)|(?:整个|完整|全套)剪辑流程|剪辑团队[，、 ]*(?:开始|开工)|分析[、，和]粗剪)/iu;
const exportCommand = /^(?:(?:请|麻烦)\s*)?(?:你\s*)?(?:帮我\s*)?(?:(?:现在|直接|先|质检通过后)\s*)?(?:把(?:这(?:一)?版|当前(?:版本|成片)|成片)\s*)?导出(?=$|[。！，,!.\s]|成|为|这|当前|一(?:个|份|版|下)|个|视频|成片|竖屏|横屏|抖音|小红书|TikTok|快手|视频号|B站|哔哩哔哩|MP4|\d)/iu;
const exportDiscussion = /[？?]|(?:不要|别急着|别|暂时不|先不|不用|不必|无需|取消)\s*(?:现在|直接|先|自动)?\s*导出|导出[^，。]{0,30}(?:怎么|如何|之前|流程|的建议|吗)/u;

export function requestsEditorialWorkflow(text: string) {
    return workflowAction.test(text.trim());
}

export function requestsEditSpecialist(text: string) {
    const task = text.trim();
    if (/https:\/\//u.test(task) && /导入|下载|取素材|参考|拆解|复刻|剪辑|二创|配音|旁白/iu.test(task)) return true;
    if (/(?:\bVoiceStudio\b|\bREA[ -]?Video\b|\byt-dlp\b|素材采集师|参考片分析师|配音师)/iu.test(task)) return true;
    return /(?:拆解|分析|参考|模仿|复刻)[^。！？\n]{0,23}(?:参考片|参考视频|对标视频)|(?:参考片|参考视频|对标视频)[^。！？\n]{0,28}(?:拆解|分析|剪|复刻)|(?:加|做|生成|换|录|试)[^。！？\n]{0,13}(?:旁白|配音|画外音)|(?:配音|旁白|画外音)文案/u.test(task);
}

export function requestsEditorialExport(text: string) {
    return exportCommand.test(text.trim()) && !exportDiscussion.test(text);
}
type EditorialRoutingContext = {
    currentRole?: EditorialStageRole;
    selectedRole?: EditorialStageRole;
    skillSelected: boolean;
    queued: boolean;
    explicitRequest: boolean;
    activeMode?: 'vlog';
};

export function standaloneVlogRequest(text: string, context: EditorialRoutingContext): EditorialRequest | undefined {
    if (context.selectedRole && context.selectedRole !== 'direct' || context.skillSelected || context.queued || context.explicitRequest || context.activeMode === 'vlog') return;
    const command = text.trim();
    if (!command || command.length > 2000 || /[?？]|(?:是否|能否|能不能|可否|可不可以|会不会|要不要|怎么|如何|什么意思|介绍|解释|确认|同意|批准|吗[。！!\s]*$)/iu.test(command)) return;
    if (/^(?:不要|别|先别|不用|无需|暂时不)|(?:不要|别|不用|无需)[^，。；\n]{0,12}(?:做|剪|生成|制作)[^，。；\n]{0,8}vlog/iu.test(command)) return;
    if (!/^(?:(?:请|麻烦)(?:你)?\s*)?(?:帮我\s*)?(?:按|用|照|参考|让|把|Codex)/iu.test(command)
        || !/(?:OpenTake|Codex)/iu.test(command) || !/vlog/iu.test(command) || !/(?:剪|做|制作|生成|出片)/u.test(command)) return;
    return { editorialRole: 'direct', editorialReview: true, editorialMode: 'vlog' };
}

export function standaloneFineCutRequest(text: string, context: EditorialRoutingContext): EditorialRequest | undefined {
    if (!context.currentRole || context.currentRole === 'fine_cut' || context.selectedRole && context.selectedRole !== 'direct'
        || context.skillSelected || context.queued || context.explicitRequest || context.activeMode === 'vlog') return;
    const command = text.trim();
    if (!command || command.length > 500 || /[?？]|(?:吗|么|是否|能否|能不能|可否|可不可以|会不会|要不要|如何|怎么|什么意思|建议|方案|讨论|解释|如果|假如|等我|确认|同意|批准)/u.test(command)) return;
    const constraintsRemoved = command.replace(/(?:不要|不用|无需|别|不必|不需要|先别|先不|暂时不)(?:再)?(?:改动|修改|调整|添加|改变|改|动|加)(?:我的|原有|现有)?字幕|字幕(?:先)?(?:不要|别|不用|无需)(?:改动|修改|调整|改变|改|动)/gu, '');
    if (/(?:不要|不用|无需|别|不必|不需要|不想|不做|不剪|不精剪|不是|不能|不可以|先不|暂不|暂时不)/u.test(constraintsRemoved)) return;
    const imperative = /^(?:(?:请|麻烦)(?:你)?\s*)?(?:帮我\s*)?(?:(?:继续|接着|再|重新|现在|直接|先)\s*)*(?:(?:把|将|对|在|给)\s*)?(?:(?:当前|现在)?(?:的)?(?:这(?:一)?版|这(?:一)?(?:段|条|个)(?:口播)?(?:视频|素材|片子)?|当前(?:的)?(?:时间线|视频|成片)|视频|口播|素材)(?:上)?\s*)?(?:(?:继续|接着|再|重新|现在|直接|先)\s*)*(?:做(?:一版)?|进行)?精剪(?:一下|一遍|一版|一次)?(?=$|[\s，,。；;！!]|并|清理|剪掉|删除|去掉|保留)/u;
    if (!imperative.test(command)) return;
    return { editorialRole: 'fine_cut', editorialReview: true };
}
