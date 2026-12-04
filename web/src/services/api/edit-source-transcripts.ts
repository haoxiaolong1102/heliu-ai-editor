import { getAsrTask } from './creator';
import { http } from './request';
import type { TimelineTranscriptionResult } from './timeline-tasks';
import { assertUserScope, type CapturedUserScope } from '@/lib/user-scope-guard';

type Transcript = {
    taskId: string;
    status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
    revision: number;
    file: string;
    duration: number;
    error?: string;
    timingLevel?: 'segment' | 'token';
    segments?: Array<TimelineTranscriptionResult['segments'][number] & {
        recognizedText?: string;
        words?: Array<{ startMs: number; endMs: number; text: string }>;
    }>;
};

type TranscriptResponse = { transcript: Transcript | null; progress?: number };
type Request = { requestId?: unknown; action?: unknown; file?: unknown; revision?: unknown; index?: unknown; text?: unknown };

export async function handleSourceTranscriptRequest(projectId: string, editId: string, scope: CapturedUserScope, input: Request) {
    const packet = { type: 'beeftv:source-transcript-result', editId, requestId: input?.requestId } as const;
    try {
        assertUserScope(scope);
        if (typeof input.requestId !== 'string' || !/^[\w-]{1,80}$/.test(input.requestId) || typeof input.file !== 'string'
            || input.file.length > 512 || !/\.(mp4|mov|m4v|webm|mkv|mp3|wav|m4a|ogg|aac|flac)$/i.test(input.file)) {
            throw new Error('请选择当前工程里的音频或视频素材。');
        }
        const file = input.file;
        const prefix = `/edit-projects/${encodeURIComponent(projectId)}/edits/${encodeURIComponent(editId)}`;
        const state = (action: 'read' | 'bind' | 'settle' | 'correct', args: object = {}) => http.post<TranscriptResponse>(
            `${prefix}/source-transcripts/${action}`, { file, ...args }, { expectedScope: scope });
        if (input.action === 'correct') {
            if (!Number.isSafeInteger(input.revision) || !Number.isSafeInteger(input.index) || typeof input.text !== 'string'
                || !input.text.trim() || input.text.length > 4000) throw new Error('请修改已识别的段落文字。');
            return { ...packet, result: await state('correct', { revision: input.revision, index: input.index, text: input.text }) };
        }
        if (!['read', 'poll', 'start'].includes(String(input.action))) throw new Error('逐字稿操作不存在。');
        const current = await state('read');
        const transcript = current.transcript;
        if (transcript?.status === 'succeeded') {
            if (input.action !== 'read' || transcript.timingLevel) return { ...packet, result: current };
            try {
                const existing = await getAsrTask(projectId, transcript.taskId, scope);
                const recognized = JSON.parse(existing.resultJson || '{}') as TimelineTranscriptionResult;
                if (existing.status !== 'succeeded' || !Array.isArray(recognized.segments)) return { ...packet, result: current };
                const settled = await state('settle', { taskId: existing.taskId, status: 'succeeded', segments: recognized.segments,
                    timingLevel: recognized.timingLevel === 'token' ? 'token' : 'segment' });
                return { ...packet, result: settled };
            } catch {
                // Old projects can still display and correct their saved text after its recognition task is cleared.
                return { ...packet, result: current };
            }
        }
        if (input.action === 'read') return { ...packet, result: current };
        if (input.action === 'start' && (!transcript || ['failed', 'cancelled'].includes(transcript.status))) {
            const task = await http.post<{ taskId: string; media: { duration: number; source?: { sha256: string }; localFile?: { sha256: string } } }>(
                `${prefix}/transcribe`, { file, route: 'local', language: 'auto', retryFailed: Boolean(transcript) },
                { expectedScope: scope, timeout: 150_000 });
            const sha256 = task.media.source?.sha256 || task.media.localFile?.sha256;
            const bound = await state('bind', { taskId: task.taskId, duration: task.media.duration, sha256 });
            return { ...packet, result: bound };
        }
        if (!transcript || ['failed', 'cancelled'].includes(transcript.status)) return { ...packet, result: current };
        const task = await getAsrTask(projectId, transcript.taskId, scope);
        if (task.status === 'queued' || task.status === 'running') {
            return { ...packet, result: { transcript: { ...transcript, status: task.status }, progress: task.progress } };
        }
        let segments: TimelineTranscriptionResult['segments'] | undefined;
        let timingLevel: TimelineTranscriptionResult['timingLevel'];
        if (task.status === 'succeeded') {
            const result = JSON.parse(task.resultJson || '{}') as TimelineTranscriptionResult;
            if (!Array.isArray(result.segments)) {
                return { ...packet, result: await state('settle', { taskId: task.taskId, status: 'failed', error: '已完成的识别缺少逐字稿数据。' }) };
            }
            segments = result.segments;
            timingLevel = result.timingLevel === 'token' ? 'token' : 'segment';
        }
        return { ...packet, result: await state('settle', { taskId: task.taskId, status: task.status, error: task.error, segments, timingLevel }) };
    } catch (reason) {
        return { ...packet, error: reason instanceof Error ? reason.message : '无法读取逐字稿。' };
    }
}
