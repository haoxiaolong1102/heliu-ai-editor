export type EditorAssetAction = 'import-file' | 'asset-library' | 'export-results';
export type EditImportPlacement = 'library' | 'timeline';
export type EditAssetCommand =
    | { action: EditorAssetAction; id: string }
    | { action: 'import-files'; id: string; files: File[]; placement?: EditImportPlacement }
    | { action: 'import-local-paths'; id: string; paths: string[]; placement?: EditImportPlacement };

type EditorSource = { studioUrl: string; editId: string };

export function isTrustedEditorMessage(event: Pick<MessageEvent, 'origin' | 'source' | 'data'>,
    launch: EditorSource | null, frameWindow: Window | null | undefined) {
    return Boolean(launch && frameWindow && event.origin === launch.studioUrl && event.source === frameWindow
        && event.data && typeof event.data === 'object' && event.data.editId === launch.editId);
}

export function isEditorAssetAction(action: unknown): action is EditorAssetAction {
    return action === 'import-file' || action === 'asset-library' || action === 'export-results';
}

export function readDroppedEditFiles(files: unknown): File[] {
    return Array.isArray(files) ? files.filter((file): file is File => file instanceof File && file.size > 0) : [];
}

export function readDroppedEditPlacement(value: unknown): EditImportPlacement | undefined {
    return value === 'library' || value === 'timeline' ? value : undefined;
}
