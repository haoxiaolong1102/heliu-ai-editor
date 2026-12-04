import { expect, test } from 'bun:test';
import { standaloneFineCutRequest, standaloneVlogRequest } from '@/pages/canvas/editing-message-intent';

const command = '在现在这版上继续精剪，清理多余停顿和重复，保留自然呼吸；不要改字幕。';
const context = { currentRole: 'direct' as const, skillSelected: false, queued: false, explicitRequest: false };

test('导演和团队中的明确精剪要求建立独立待审方案，不沿用导演交接', () => {
    for (const selectedRole of [undefined, 'direct'] as const) {
        for (const text of [command, ` \n${command}\n`, '继续精剪，剪掉停顿', '把这版再精剪一下', '请帮我把这条口播视频再精剪一遍，字幕先别动。',
            '精剪一下，保留自然的呼吸', '对当前时间线进行精剪，清理不自然的停顿', '麻烦你接着精剪，字幕不要改']) {
            expect(standaloneFineCutRequest(text, { ...context, selectedRole })).toEqual({ editorialRole: 'fine_cut', editorialReview: true });
        }
        for (const currentRole of ['analyze', 'rough_cut', 'deliver'] as const) {
            expect(standaloneFineCutRequest('把这版再精剪一下', { ...context, currentRole, selectedRole })).toEqual({ editorialRole: 'fine_cut', editorialReview: true });
        }
    }
});

test('提问、否定和确认不会被识别成新精剪授权', () => {
    for (const text of ['在现在这版上继续精剪吗？', `不要${command}`, `请问${command}`, `确认${command}`, `${command}是否合适？`,
        '确认应用原声先入', '继续', '这里能不能再剪干净一点？', '先不要继续精剪', '我觉得精剪效果很重要', '解释一下继续精剪和初剪的区别',
        '如果可以就继续精剪', '再精剪一下，不要删除停顿', '继续精剪的方案是什么', '把这版再精剪一下可以吗', '别把这版再精剪一下']) {
        expect(standaloneFineCutRequest(text, context)).toBeUndefined();
    }
});

test('保留已选技能、显式工作流、排队消息和其他角色的既有路由', () => {
    for (const guarded of [{ ...context, skillSelected: true }, { ...context, explicitRequest: true }, { ...context, queued: true },
        { ...context, currentRole: 'fine_cut' as const }, { ...context, currentRole: undefined }, { ...context, selectedRole: 'analyze' as const },
        { ...context, selectedRole: 'fine_cut' as const }]) {
        expect(standaloneFineCutRequest(command, guarded)).toBeUndefined();
    }
});

test('导演或团队中的明确完整 Vlog 要求创建 Codex 导演审阅任务', () => {
    for (const selectedRole of [undefined, 'direct'] as const) {
        for (const text of ['按 OpenTake 的方式把这些素材剪成一版完整 Vlog', '请用 Codex 帮我剪一条完整 Vlog，保留咖啡机原声',
            'Codex 剪辑 Vlog', '帮我用 Codex 做一个 Vlog，不要加字幕']) {
            expect(standaloneVlogRequest(text, { ...context, selectedRole })).toEqual({ editorialRole: 'direct', editorialReview: true, editorialMode: 'vlog' });
        }
    }
});

test('Vlog 对话返修、普通精剪与原声小样不创建新制作任务', () => {
    for (const text of [command, '继续精剪，剪掉停顿', '做两版进店小样，一版直切一版原声先入', '开头换成进店镜头，音乐再轻一点',
        'OpenTake 是怎么制作 Vlog 的？', '用 Codex 剪完整 Vlog 可以吗', '不要用 Codex 剪完整 Vlog', '确认用 Codex 剪完整 Vlog']) {
        expect(standaloneVlogRequest(text, context)).toBeUndefined();
    }
    const text = '按 OpenTake 的方式把这些素材剪成完整 Vlog';
    for (const guarded of [{ ...context, skillSelected: true }, { ...context, explicitRequest: true }, { ...context, queued: true },
        { ...context, activeMode: 'vlog' as const }, { ...context, selectedRole: 'rough_cut' as const }]) {
        expect(standaloneVlogRequest(text, guarded)).toBeUndefined();
    }
    expect(standaloneFineCutRequest('继续精剪，剪掉停顿', { ...context, activeMode: 'vlog' })).toBeUndefined();
});
