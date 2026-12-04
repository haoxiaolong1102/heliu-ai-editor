import { beforeEach, expect, mock, test } from 'bun:test';

const assets: any[] = [];
const uploads: Array<{ file: File; kind: string }> = [];
const linked: string[] = [];
const nativeUploads: Array<{ file: File; kind: string; meta: { fileName?: string; idempotencyKey?: string; width?: number; durationMs?: number } }> = [];
const probes: Array<{ projectId: string; editId: string; resourceId: string }> = [];
const persistedAssets = new Map<string, any>();
let pendingRemoteUpload = false;
let nativeDesktop = false;
let probeError: Error | undefined;
mock.module('@/lib/user-scope-guard', () => ({ assertUserScope: () => {} }));
mock.module('@/services/image-storage', () => ({ uploadImage: async () => { throw new Error('unexpected image upload'); } }));
mock.module('@/services/file-storage', () => ({ uploadMediaFile: async (file: File, kind: string) => {
    uploads.push({ file, kind });
    return { url: '/api/resources/owned-video/file', storageKey: 'resource:owned-video', durationMs: 3000,
        width: 1920, height: 1080, hasAudio: true, bytes: file.size, mimeType: file.type, pendingRemoteUpload,
        remoteUploadError: pendingRemoteUpload ? 'Network Error' : undefined };
} }));
mock.module('@/services/workspace-asset-repository', () => ({ persistWorkspaceAssetLink: async ({ asset }: any) => linked.push(asset.id) }));
mock.module('@/services/api/workspace-data', () => ({ putWorkspaceAsset: async (id: string, asset: any) => {
    persistedAssets.set(id, asset);
    return { asset };
} }));
mock.module('@/services/api/workspace-assets', () => ({ lookupWorkspaceAssetsByIds: async (ids: string[]) => ({
    assets: ids.flatMap(id => persistedAssets.has(id) ? [persistedAssets.get(id)] : []),
}) }));
mock.module('@/services/api/resources', () => ({
    resourceFileUrl: (id: string) => `/api/resources/${id}/file`,
    resourceStorageKey: (id: string) => `resource:${id}`,
    uploadResourceFile: async (file: File, kind: string, meta: { fileName?: string; idempotencyKey?: string }) => {
        nativeUploads.push({ file, kind, meta });
        return { id: 'native-video', publicUrl: '', mimeType: 'video/mp4', size: file.size };
    },
}));
mock.module('@/services/api/edit-projects', () => ({
    inspectEditImport: async (projectId: string, editId: string, resourceId: string) => {
        probes.push({ projectId, editId, resourceId });
        if (probeError) throw probeError;
        return { width: 1080, height: 1920, durationMs: 6425, hasAudio: false };
    },
}));
mock.module('@/services/workspace-resource-storage', () => ({
    usesBrowserLocalResourceStore: () => !nativeDesktop,
    usesNativeLocalResourceStore: () => nativeDesktop,
}));
mock.module('@/stores/use-asset-store', () => ({ useAssetStore: { getState: () => ({ assets,
    addGenerationAsset: async (effectKey: string, input: any) => {
        const id = `asset-${assets.length}`;
        assets.push({ ...input, id, metadata: { ...input.metadata, generationEffectKey: effectKey } });
        return id;
    },
}) } }));
const { saveEditFileToLibrary, EDIT_MEDIA_FILE_ACCEPT } = await import('@/services/edit-import-files');
const scope = { userScope: 'user:test', epoch: 1 } as any;
beforeEach(() => {
    assets.length = 0;
    uploads.length = 0;
    linked.length = 0;
    nativeUploads.length = 0;
    probes.length = 0;
    persistedAssets.clear();
    pendingRemoteUpload = false;
    nativeDesktop = false;
    probeError = undefined;
});

test('video selection uploads original bytes, registers duration, and links its owned asset once per operation', async () => {
    const file = new File(['original-video-bytes'], '采访.MP4', { type: '' });
    const id = await saveEditFileToLibrary(file, 'same-operation', scope);
    expect(uploads.length).toBe(1);
    expect(uploads[0].kind).toBe('video');
    expect(uploads[0].file.type).toBe('video/mp4');
    expect(await uploads[0].file.text()).toBe('original-video-bytes');
    expect(assets[0].title).toBe('采访');
    expect(assets[0].metadata.sourceFileName).toBe('采访.MP4');
    expect(assets[0].data.durationMs).toBe(3000);
    expect(linked).toEqual([id]);
    expect(await saveEditFileToLibrary(file, 'same-operation', scope)).toBe(id);
    expect(uploads.length).toBe(1);
    expect(assets.length).toBe(1);
});

test('unsupported, empty and oversized files fail before upload', async () => {
    const oversized = new File(['x'], 'large.mp4');
    Object.defineProperty(oversized, 'size', { value: 16 * 1024 * 1024 * 1024 + 1 });
    for (const file of [new File(['x'], 'executable.app'), new File([], 'empty.mp4'), oversized]) {
        await expect(saveEditFileToLibrary(file, 'invalid', scope)).rejects.toThrow();
    }
    expect(uploads).toEqual([]);
    expect(assets).toEqual([]);
    expect(linked).toEqual([]);
    expect(EDIT_MEDIA_FILE_ACCEPT).toBe('.png,.jpg,.jpeg,.webp,.gif,.mp4,.mov,.m4v,.webm,.mp3,.wav,.ogg,.m4a');
});

test('a failed persistent upload never pretends the file has entered the asset library', async () => {
    pendingRemoteUpload = true;
    await expect(saveEditFileToLibrary(new File(['bytes'], 'clip.mp4'), 'failed', scope)).rejects.toThrow('点击顶栏「导入」');
    expect(assets).toEqual([]);
    expect(linked).toEqual([]);
});

test('native editor copies the original File before scoped media inspection and never requests browser poster metadata', async () => {
    nativeDesktop = true;
    const original = new File(['untouched-quicktime-bytes'], '长片.mov', { type: 'video/quicktime' });
    const phases: string[] = [];
    const options = { projectId: 'owner-project', editId: 'actual-timeline', onPhase: (phase: string) => phases.push(phase) };
    const id = await saveEditFileToLibrary(original, 'native', scope, undefined, options);
    expect(nativeUploads[0].file).toBe(original);
    expect(nativeUploads[0].kind).toBe('video');
    expect(await nativeUploads[0].file.text()).toBe('untouched-quicktime-bytes');
    expect(nativeUploads[0].meta.fileName).toBe('长片.mov');
    expect(nativeUploads[0].meta.durationMs).toBeUndefined();
    expect(nativeUploads[0].meta.width).toBeUndefined();
    expect(uploads).toEqual([]);
    expect(probes).toEqual([{ projectId: 'owner-project', editId: 'actual-timeline', resourceId: 'native-video' }]);
    expect(phases).toEqual(['uploading', 'inspecting', 'registering']);
    expect(persistedAssets.get(id).data).toMatchObject({ storageKey: 'resource:native-video', width: 1080, height: 1920,
        durationMs: 6425, hasAudio: false });
    expect(await saveEditFileToLibrary(original, 'native', scope, undefined, options)).toBe(id);
    expect(nativeUploads).toHaveLength(1);
    expect(probes).toHaveLength(1);
});

test('retry of an inspection failure keeps the resource identity and only publishes after a successful probe', async () => {
    nativeDesktop = true;
    const original = new File(['video'], 'clip.mp4', { type: 'video/mp4' });
    const options = { projectId: 'project', editId: 'timeline' };
    probeError = new Error('本机暂时无法读取文件');
    await expect(saveEditFileToLibrary(original, 'recover', scope, undefined, options)).rejects.toThrow(probeError.message);
    expect(persistedAssets.size).toBe(0);
    probeError = undefined;
    expect(await saveEditFileToLibrary(original, 'recover', scope, undefined, options)).toBe('edit_import_recover');
    expect(nativeUploads.map(item => item.meta.idempotencyKey)).toEqual(['editing-file:recover', 'editing-file:recover']);
    expect(persistedAssets.size).toBe(1);
});
