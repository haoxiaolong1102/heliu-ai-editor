import { getDesktopAppBinding, type DesktopImportedResource } from '@/services/desktop-runtime';

export type NativeFileDropEvent = {
    x: number;
    y: number;
    paths: string[];
};

export function hasDesktopNativeFileImport(): boolean {
    const binding = getDesktopAppBinding();
    return typeof binding?.ImportDroppedLocalFile === 'function';
}

export function hasDesktopNativeFilePicker(): boolean {
    const binding = getDesktopAppBinding();
    return typeof binding?.ChooseEditMediaFiles === 'function' && typeof binding?.ImportDroppedLocalFile === 'function';
}

export async function chooseDesktopMediaFiles(): Promise<string[] | null> {
    const pick = getDesktopAppBinding()?.ChooseEditMediaFiles;
    if (typeof pick !== 'function') return null;
    const paths = await pick();
    return Array.isArray(paths) ? paths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0) : [];
}

export async function chooseDesktopExportDirectory(): Promise<string | null> {
    const pick = getDesktopAppBinding()?.ChooseExportDirectory;
    if (typeof pick !== 'function') return null;
    const dir = await pick();
    return typeof dir === 'string' && dir.trim() ? dir.trim() : '';
}

export async function importDesktopLocalFile(localPath: string, kind: string, idempotencyKey: string): Promise<DesktopImportedResource> {
    const importer = getDesktopAppBinding()?.ImportDroppedLocalFile;
    if (typeof importer !== 'function') {
        throw new Error('当前环境不支持桌面端原生极速导入');
    }
    return importer(localPath, kind, idempotencyKey);
}

export function subscribeDesktopNativeFileDrop(handler: (event: NativeFileDropEvent) => void): () => void {
    const eventsOn = window.runtime?.EventsOn;
    if (typeof eventsOn !== 'function') return () => {};
    const cancel = eventsOn('mengyang:native-file-drop', (payload: unknown) => {
        if (!payload || typeof payload !== 'object') return;
        const candidate = payload as { x?: unknown; y?: unknown; paths?: unknown };
        const paths = Array.isArray(candidate.paths)
            ? candidate.paths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
            : [];
        if (!paths.length) return;
        handler({
            x: typeof candidate.x === 'number' ? candidate.x : 0,
            y: typeof candidate.y === 'number' ? candidate.y : 0,
            paths,
        });
    });
    return typeof cancel === 'function' ? cancel : () => { window.runtime?.EventsOff?.('mengyang:native-file-drop'); };
}
