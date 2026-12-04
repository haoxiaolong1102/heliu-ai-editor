import type { AssistantMedia } from './api/agent-assistant';
import { saveEditFileToLibrary, EDIT_MEDIA_FILE_ACCEPT } from './edit-import-files';
import { assertUserScope, type CapturedUserScope } from '@/lib/user-scope-guard';
import { canvasResourceMentionToken, type CanvasResourceReference } from '@/lib/canvas/canvas-resource-references';
import { getEditContext, importEditAsset } from './api/edit-projects';
import { ApiError } from './api/request';

export const ASSISTANT_FILE_ACCEPT = `${EDIT_MEDIA_FILE_ACCEPT},.avif,.txt,.md,.json,.csv,.srt,.vtt`;
export const ASSISTANT_FILE_TYPE_NOTICE = '支持图片、MP4/MOV/M4V/WebM 视频、MP3/WAV/OGG/M4A 音频，以及 TXT/MD/JSON/CSV/SRT/VTT 文字文件';
type EditAttachmentTarget = {
    projectId: string;
    editId: string;
    assertCurrent: () => void;
    onRevision: (revision: number) => void;
};

export function assistantFileKind(file: Pick<File, 'name' | 'type'>): 'image' | 'video' | 'audio' | 'text' | null {
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (['txt', 'md', 'json', 'csv', 'srt', 'vtt'].includes(extension || '')) return 'text';
    if (['png','jpg','jpeg','webp','gif','avif'].includes(extension || '') || file.type.startsWith('image/')) return 'image';
    if (['mp4','mov','m4v','webm'].includes(extension || '')) return 'video';
    if (['mp3','wav','ogg','m4a'].includes(extension || '')) return 'audio';
    return null;
}
export async function prepareAssistantMedia(file: File, expected: CapturedUserScope, target?: EditAttachmentTarget): Promise<AssistantMedia> {
    const kind = assistantFileKind(file);
    const id = crypto.randomUUID();
    if (kind === 'text') {
        if (!file.size || file.size > 64 * 1024) throw new Error('文字或字幕文件不能超过 64 KiB');
        const bytes = await file.arrayBuffer();
        let content: string;
        try { content = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new Error('请提供 UTF-8 编码的文字或字幕文件'); }
        if (content.includes('\0') || content.length > 16000) throw new Error('文字文件包含二进制内容，或超过 16000 字符');
        assertUserScope(expected);
        return { id, name: file.name.slice(0, 120), kind, content };
    }
    if (kind !== 'video' && kind !== 'audio') throw new Error(ASSISTANT_FILE_TYPE_NOTICE);
    const operationId = `assistant-${id}`;
    target?.assertCurrent();
    const assetId = await saveEditFileToLibrary(file, operationId, expected, undefined, target);
    assertUserScope(expected);
    const attachment = { id, name: file.name.slice(0, 120), kind, assetId };
    if (!target) return attachment;
    return attachSavedEditMedia(attachment, expected, target, operationId);
}
export async function attachSavedEditMedia(attachment: AssistantMedia, expected: CapturedUserScope, target: EditAttachmentTarget,
    operationId = `assistant-${crypto.randomUUID()}`): Promise<AssistantMedia> {
    const { assetId } = attachment;
    if (!assetId || attachment.kind === 'text') throw new Error('找不到原附件，请重新选择文件');
    assertUserScope(expected);
    const importIntoPool = async () => {
        target.assertCurrent();
        const context = await getEditContext(target.projectId, target.editId, expected);
        assertUserScope(expected);
        target.assertCurrent();
        if (context.editId !== target.editId || context.projectId !== target.projectId) throw new Error('剪辑工程已切换，请重新添加附件。');
        return importEditAsset(target.projectId, target.editId, {
            assetId, operationId, expectedRevision: context.revision, addToTimeline: false,
        }, expected);
    };
    const imported = await importIntoPool().catch(error => {
        if (!((error instanceof ApiError) && error.reason === 'revision_conflict')) throw error;
        return importIntoPool();
    });
    assertUserScope(expected);
    target.assertCurrent();
    if (!imported.result?.file || imported.result.assetId !== assetId) throw new Error('工程媒体池未返回附件确认，请重新添加。');
    target.onRevision(imported.revision);
    return { ...attachment, editFile: imported.result.file };
}
export function assistantReferencedMedia(text: string, selected: string[], references: CanvasResourceReference[]): AssistantMedia[] {
    const targets = references.filter(reference => ['video','audio'].includes(reference.kind) && !reference.id.startsWith('media:') &&
        (selected.includes(reference.nodeId) || text.includes(canvasResourceMentionToken(reference))));
    return [...new Map(targets.map(reference => [reference.id, reference])).values()].map(reference => ({ id: `reference:${reference.id}`,
        name: reference.title.slice(0,120), kind: reference.kind as 'video' | 'audio', ...(reference.assetId ? { assetId: reference.assetId } : { nodeId: reference.nodeId }) }));
}
