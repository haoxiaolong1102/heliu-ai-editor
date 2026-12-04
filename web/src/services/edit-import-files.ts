import { assertUserScope, type CapturedUserScope } from '@/lib/user-scope-guard';
import { uploadImage } from '@/services/image-storage';
import { uploadMediaFile } from '@/services/file-storage';
import { persistWorkspaceAssetLink } from '@/services/workspace-asset-repository';
import { useAssetStore, type Asset, type NewAsset } from '@/stores/use-asset-store';
import { putWorkspaceAsset } from '@/services/api/workspace-data';
import { lookupWorkspaceAssetsByIds } from '@/services/api/workspace-assets';
import { resourceFileUrl, resourceStorageKey, uploadResourceFile } from '@/services/api/resources';
import { inspectEditImport } from '@/services/api/edit-projects';
import { usesBrowserLocalResourceStore, usesNativeLocalResourceStore } from '@/services/workspace-resource-storage';
import { importDesktopLocalFile } from '@/services/desktop-native-drop';

const fileTypes: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
    mp4: 'video/mp4', mov: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4',
};
export const EDIT_MEDIA_FILE_ACCEPT = Object.keys(fileTypes).map(extension => `.${extension}`).join(',');

const MAX_EDIT_MEDIA_FILE_BYTES = 16 * 1024 * 1024 * 1024;
export type EditFileImportPhase = 'uploading' | 'inspecting' | 'registering';
type EditFileImportOptions = { projectId: string; editId: string; onPhase?: (phase: EditFileImportPhase) => void };

function importStorageError(detail?: string) {
    if (detail && /timed? out|timeout|超时/i.test(detail)) {
        return new Error('保存素材超时。请确认文件已下载到本机，再重试导入。');
    }
    if (detail && /network error|access denied|not readable|访问被拒绝/i.test(detail)) {
        return new Error('文件尚未保存到本地资源库。请点击顶栏「导入」，重新选择一份可读取的本机文件。');
    }
    return new Error('文件尚未保存到本地资源库。请确认磁盘有可用空间，再重试导入。');
}

/** The original file enters the shared library before the editor receives its asset ID. */
export async function saveEditFileToLibrary(file: File, operationId: string, expected: CapturedUserScope,
    onProgress?: (loaded: number, total: number) => void, options?: EditFileImportOptions) {
    assertUserScope(expected);
    const extension = file.name.split('.').pop()?.toLowerCase() || '';
    const mimeType = fileTypes[extension];
    if (!mimeType) throw new Error('支持 PNG、JPG、WebP、GIF、MP4、MOV、WebM、MP3、WAV、OGG 和 M4A 文件');
    if (!file.size || file.size > MAX_EDIT_MEDIA_FILE_BYTES) throw new Error('文件大小须在 1 字节至 16 GB 之间');
    const effectKey = `editing-file:${operationId}`;
    const assetId = `edit_import_${operationId}`;
    const browserLocal = usesBrowserLocalResourceStore();
    const nativeEdit = options && usesNativeLocalResourceStore() ? options : undefined;
    let asset = useAssetStore.getState().assets.find(value => value.metadata?.generationEffectKey === effectKey);
    if (!asset && !browserLocal) {
        const saved = await lookupWorkspaceAssetsByIds([assetId], { expectedScope: expected });
        if (saved.assets.length === 1 && (saved.assets[0] as { id?: string })?.id === assetId) return assetId;
    }
    if (!asset) {
        const typedFile = () => file.type === mimeType ? file : new File([file], file.name, { type: mimeType, lastModified: file.lastModified });
        const common = { title: file.name.replace(/\.[^.]+$/, ''), tags: [], category: 'material' as const,
            source: '文件导入', coverUrl: '', metadata: { sourceFileName: file.name, editingProjectLocal: true } };
        let input: NewAsset;
        options?.onPhase?.('uploading');
        if (mimeType.startsWith('image/')) {
            const uploaded = await uploadImage(typedFile(), undefined, expected);
            assertUserScope(expected);
            if (uploaded.pendingRemoteUpload) throw importStorageError(uploaded.remoteUploadError);
            input = { ...common, kind: 'image', coverUrl: uploaded.url,
                data: { dataUrl: uploaded.url, storageKey: uploaded.storageKey, width: uploaded.width,
                    height: uploaded.height, bytes: uploaded.bytes, mimeType: uploaded.mimeType } };
        } else {
            const kind = mimeType.startsWith('video/') ? 'video' : 'audio';
            const uploaded = nativeEdit
                ? await saveNativeEditMedia(file, kind, effectKey, expected, onProgress, nativeEdit)
                : await uploadMediaFile(typedFile(), kind, onProgress, expected, effectKey);
            assertUserScope(expected);
            if (uploaded.pendingRemoteUpload) throw importStorageError(uploaded.remoteUploadError);
            if (!uploaded.durationMs || uploaded.durationMs <= 0) throw new Error('无法读取媒体时长，请确认文件可正常播放');
            const data = { url: uploaded.url, storageKey: uploaded.storageKey, durationMs: uploaded.durationMs,
                bytes: uploaded.bytes, mimeType: uploaded.mimeType };
            input = kind === 'video'
                ? { ...common, kind: 'video', data: { ...data, width: uploaded.width || 0,
                    height: uploaded.height || 0, hasAudio: uploaded.hasAudio } }
                : { ...common, kind: 'audio', data };
        }
        options?.onPhase?.('registering');
        if (!browserLocal) {
            const now = new Date().toISOString();
            const record: Asset = { ...input, id: assetId, createdAt: now, updatedAt: now,
                metadata: { ...input.metadata, generationEffectKey: effectKey } };
            const saved = await putWorkspaceAsset(assetId, record, { expectedScope: expected });
            assertUserScope(expected);
            if (saved.asset?.id !== assetId) throw new Error('素材登记没有返回确认，请重试导入');
            return assetId;
        }
        const id = await useAssetStore.getState().addGenerationAsset(effectKey, input);
        assertUserScope(expected);
        asset = useAssetStore.getState().assets.find(value => value.id === id);
    }
    if (!asset) throw new Error('素材尚未登记，请重试导入');
    await persistWorkspaceAssetLink({ asset, expectedScope: expected });
    assertUserScope(expected);
    return asset.id;
}

async function saveNativeEditMedia(file: File, kind: 'video' | 'audio', identity: string, expected: CapturedUserScope,
    onProgress: ((loaded: number, total: number) => void) | undefined, options: EditFileImportOptions) {
    const resource = await uploadResourceFile(file, kind, { fileName: file.name, idempotencyKey: identity, expectedScope: expected }, onProgress);
    assertUserScope(expected);
    options.onPhase?.('inspecting');
    const media = await inspectEditImport(options.projectId, options.editId, resource.id, expected);
    assertUserScope(expected);
    if (!Number.isFinite(media.durationMs) || media.durationMs <= 0
        || (kind === 'video' && (!Number.isSafeInteger(media.width) || media.width <= 0 || !Number.isSafeInteger(media.height) || media.height <= 0))) {
        throw new Error('本机未能读取素材的时长或画面尺寸，请先确认原文件可以播放。');
    }
    return { ...media, url: resource.publicUrl || resourceFileUrl(resource.id), storageKey: resourceStorageKey(resource.id),
        bytes: resource.size || file.size, mimeType: resource.mimeType || file.type, pendingRemoteUpload: false, remoteUploadError: undefined };
}

/** Instant desktop-only local file import via Wails APFS clonefile (no HTTP chunking). */
export async function saveNativeLocalPathToLibrary(localPath: string, operationId: string, expected: CapturedUserScope,
    options: EditFileImportOptions) {
    assertUserScope(expected);
    const fileName = localPath.split(/[\\/]/).pop() || localPath;
    const extension = fileName.split('.').pop()?.toLowerCase() || '';
    const mimeType = fileTypes[extension];
    if (!mimeType) throw new Error('支持 PNG、JPG、WebP、GIF、MP4、MOV、WebM、MP3、WAV、OGG 和 M4A 文件');
    const effectKey = `editing-file:${operationId}`;
    const assetId = `edit_import_${operationId}`;
    const savedExisting = await lookupWorkspaceAssetsByIds([assetId], { expectedScope: expected });
    if (savedExisting.assets.length === 1 && (savedExisting.assets[0] as { id?: string })?.id === assetId) return assetId;

    const kind = mimeType.startsWith('image/') ? 'image' : mimeType.startsWith('video/') ? 'video' : 'audio';
    options.onPhase?.('uploading');
    const resource = await importDesktopLocalFile(localPath, kind, effectKey);
    assertUserScope(expected);
    const url = resource.publicUrl || resourceFileUrl(resource.id);
    const storageKey = resourceStorageKey(resource.id);
    const common = {
        title: fileName.replace(/\.[^.]+$/, ''),
        tags: [],
        category: 'material' as const,
        source: '文件导入',
        coverUrl: '',
        metadata: { sourceFileName: fileName, editingProjectLocal: true },
    };

    let input: NewAsset;
    if (kind === 'image') {
        input = {
            ...common,
            kind: 'image',
            coverUrl: url,
            data: {
                dataUrl: url,
                storageKey,
                width: resource.width || 0,
                height: resource.height || 0,
                bytes: resource.size,
                mimeType: resource.mimeType || mimeType,
            },
        };
    } else {
        options.onPhase?.('inspecting');
        const media = await inspectEditImport(options.projectId, options.editId, resource.id, expected);
        assertUserScope(expected);
        if (!Number.isFinite(media.durationMs) || media.durationMs <= 0
            || (kind === 'video' && (!Number.isSafeInteger(media.width) || media.width <= 0 || !Number.isSafeInteger(media.height) || media.height <= 0))) {
            throw new Error('本机未能读取素材的时长或画面尺寸，请先确认原文件可以播放。');
        }
        const data = {
            url,
            storageKey,
            durationMs: media.durationMs,
            bytes: resource.size,
            mimeType: resource.mimeType || mimeType,
        };
        input = kind === 'video'
            ? { ...common, kind: 'video', data: { ...data, width: media.width || 0, height: media.height || 0, hasAudio: media.hasAudio } }
            : { ...common, kind: 'audio', data };
    }

    options.onPhase?.('registering');
    const now = new Date().toISOString();
    const record: Asset = {
        ...input,
        id: assetId,
        createdAt: now,
        updatedAt: now,
        metadata: { ...input.metadata, generationEffectKey: effectKey },
    };
    const saved = await putWorkspaceAsset(assetId, record, { expectedScope: expected });
    assertUserScope(expected);
    if (saved.asset?.id !== assetId) throw new Error('素材登记没有返回确认，请重试导入');
    return assetId;
}
