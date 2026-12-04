import { expect, mock, test } from 'bun:test';

const saved: File[] = [];
const commits: Array<{ projectId: string; editId: string; input: { assetId: string; operationId: string; expectedRevision: number; addToTimeline?: boolean } }> = [];
let currentRevision = 3;
let forceConflict = false;
mock.module('@/services/edit-import-files', () => ({ EDIT_MEDIA_FILE_ACCEPT:'.mp4,.webm,.mp3,.wav,.ogg,.m4a', saveEditFileToLibrary:async (file:File)=>{ saved.push(file); return 'saved-media'; } }));
mock.module('@/services/api/edit-projects', () => ({
    getEditContext: async (projectId: string, editId: string) => ({ projectId, editId, revision: currentRevision }),
    importEditAsset: async (projectId: string, editId: string, input: typeof commits[number]['input']) => {
        commits.push({ projectId, editId, input });
        if (forceConflict) {
            forceConflict = false;
            currentRevision++;
            throw new ApiError('revision changed', { reason: 'revision_conflict' });
        }
        return { revision: ++currentRevision, result: { assetId: input.assetId, file: 'assets/library/reference.mov' } };
    },
}));
const { ApiError } = await import('@/services/api/request');
const { assistantFileKind, attachSavedEditMedia, prepareAssistantMedia, assistantReferencedMedia } = await import('@/services/assistant-media');
const { captureUserScope } = await import('@/lib/user-scope-guard');

test('file intake distinguishes video/audio/text and sends actual UTF-8 subtitle content', async () => {
    expect(assistantFileKind({name:'sample.MP4',type:'application/octet-stream'})).toBe('video');
    expect(assistantFileKind({name:'voice.wav',type:'audio/wav'})).toBe('audio');
    expect(assistantFileKind({name:'document.pdf',type:'application/pdf'})).toBeNull();
    const content='1\n00:00:00,000 --> 00:00:01,000\nSeal 字幕';
    const file=await prepareAssistantMedia(new File([content],'字幕.srt'),captureUserScope());
    expect(file.kind).toBe('text'); expect(file.content).toBe(content);
    await expect(prepareAssistantMedia(new File([new Uint8Array([255,254])],'坏编码.txt'),captureUserScope())).rejects.toThrow('UTF-8');
    await expect(prepareAssistantMedia(new File(['binary\0text'],'二进制.txt'),captureUserScope())).rejects.toThrow('二进制');
    const audio=await prepareAssistantMedia(new File(['fixture'],'voice.wav'),captureUserScope());
    expect(audio.assetId).toBe('saved-media'); expect(saved.at(-1)?.name).toBe('voice.wav');
});

test('selected canvas video and explicit library audio become resource refs; editor files use edit tools', () => {
    const references=[
        {id:'node-video',nodeId:'n1',kind:'video' as const,title:'画布视频',label:'视频1',active:true},
        {id:'library-audio',nodeId:'library-audio',kind:'audio' as const,title:'旁白',label:'音频1',assetId:'a1',active:true},
        {id:'media:assets/video.mp4',nodeId:'media:assets/video.mp4',kind:'video' as const,title:'工程视频',label:'视频2',mentionToken:'@[media:assets/video.mp4]',active:true},
    ];
    const media=assistantReferencedMedia('@[asset:a1] @[media:assets/video.mp4]',['n1'],references);
    expect(media.map(item=>item.kind)).toEqual(['video','audio']);
    expect(media[0].nodeId).toBe('n1'); expect(media[1].assetId).toBe('a1');
});

test('a MOV attachment binds to the exact project pool file after a revision retry, without adding a clip', async () => {
    const revisions: number[] = [];
    const project = { projectId: 'cut_current', editId: 'edit_current', assertCurrent: () => {}, onRevision: (value: number) => { revisions.push(value); } };
    const before = currentRevision;
    forceConflict = true;
    const ready = await prepareAssistantMedia(new File(['fixture'], '录屏.MOV', { type: 'video/quicktime' }), captureUserScope(), project);
    expect(ready).toMatchObject({ name: '录屏.MOV', kind: 'video', assetId: 'saved-media', editFile: 'assets/library/reference.mov' });
    const retried = commits.slice(-2);
    expect(retried.map(call => call.input.expectedRevision)).toEqual([before, before + 1]);
    expect(retried[0].input.operationId).toBe(retried[1].input.operationId);
    expect(retried.every(call => call.projectId === project.projectId && call.editId === project.editId && call.input.addToTimeline === false)).toBeTrue();
    expect(revisions).toEqual([before + 2]);
});

test('recovering a legacy attachment uses its existing asset and rejects a changed timeline before import', async () => {
    const legacy = { id: 'legacy', name: '旧录屏.mp4', kind: 'video' as const, assetId: 'original-owned-id' };
    const uploadCount = saved.length;
    const start = commits.length;
    const project = { projectId: 'cut_other', editId: 'edit_other', assertCurrent: () => {}, onRevision: () => {} };
    await expect(attachSavedEditMedia(legacy, captureUserScope(), { ...project, assertCurrent: () => { throw new Error('时间线已切换'); } })).rejects.toThrow('时间线已切换');
    expect(commits.length).toBe(start);
    const recovered = await attachSavedEditMedia(legacy, captureUserScope(), project);
    expect(recovered).toMatchObject({ ...legacy, editFile: 'assets/library/reference.mov' });
    expect(saved.length).toBe(uploadCount);
    expect(commits.at(-1)?.input).toMatchObject({ assetId: legacy.assetId, addToTimeline: false });
});
