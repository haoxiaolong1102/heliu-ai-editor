import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Button } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderOpen, Film, RefreshCw, Upload } from 'lucide-react';
import { AssetLibraryPickerModal } from '@/components/assets/asset-library-picker-modal';
import { AppModal } from '@/components/ui/product/app-modal';
import { captureUserScope, assertUserScope } from '@/lib/user-scope-guard';
import { ApiError } from '@/services/api/request';
import { getEditContext, importEditAsset, listEditExports } from '@/services/api/edit-projects';
import { saveEditExportToFile, saveEditExportToLibrary } from '@/services/edit-export-assets';
import { deleteWorkspaceAsset } from '@/services/workspace-asset-repository';
import { useAssetStore } from '@/stores/use-asset-store';
import { EDIT_MEDIA_FILE_ACCEPT, saveEditFileToLibrary, saveNativeLocalPathToLibrary, type EditFileImportPhase } from '@/services/edit-import-files';
import { chooseDesktopMediaFiles, hasDesktopNativeFilePicker } from '@/services/desktop-native-drop';
import type { EditAssetCommand, EditImportPlacement } from '@/lib/edit-import-message';

export type EditAssetsHandle = { chooseFiles: () => void; isImporting: () => boolean };
type ImportFile = { file?: File; localPath?: string; name: string; operationId: string; done: boolean; assetId?: string; expectedRevision?: number; error?: string; placement: EditImportPlacement };
const importPhaseLabels: Record<EditFileImportPhase, string> = {
    uploading: '复制原文件到本机',
    inspecting: '读取媒体时长和轨道',
    registering: '登记本机素材',
};

export function EditAssets({ projectId, editId, onRevision, command, hideButtons = false, defaultImportPlacement = 'timeline', ref }: {
    projectId: string; editId: string; onRevision: (revision: number) => void;
    command?: EditAssetCommand; hideButtons?: boolean; defaultImportPlacement?: EditImportPlacement; ref?: Ref<EditAssetsHandle> }) {
    const [pickerOpen, setPickerOpen] = useState(false);
    const [exportsOpen, setExportsOpen] = useState(false);
    const [scope] = useState(() => captureUserScope());
    const [saving, setSaving] = useState<string | null>(null);
    const [downloading, setDownloading] = useState<string | null>(null);
    const [saved, setSaved] = useState<Set<string>>(new Set());
    const [error, setError] = useState('');
    const [fileImportOpen, setFileImportOpen] = useState(false);
    const [fileImportBusy, setFileImportBusy] = useState(false);
    const [fileImportMessage, setFileImportMessage] = useState('');
    const [fileImportError, setFileImportError] = useState('');
    const [files, setFiles] = useState<ImportFile[]>([]);
    const fileInput = useRef<HTMLInputElement>(null);
    const importRunning = useRef(false);
    const handledCommand = useRef<string | undefined>(undefined);
    const operations = useRef(new Map<string, { operationId: string; expectedRevision: number }>());
    const assets = useAssetStore(state => state.assets);
    const queryClient = useQueryClient();
    const libraryPicker = defaultImportPlacement === 'library';
    const libraryBatch = files.length ? files[0].placement === 'library' : libraryPicker;
    function runFileImport(targetFiles: ImportFile[]) {
        if (importRunning.current) return;
        importRunning.current = true;
        setFileImportBusy(true); setFileImportError('');
        void (async () => {
            let lastRevision: number | undefined;
            for (const item of targetFiles) {
                if (item.done) continue;
                assertUserScope(scope);
                item.error = undefined;
                let stage = '准备导入';
                const showStage = (label: string) => {
                    stage = label;
                    setFileImportMessage(`${label} · ${item.name}`);
                };
                showStage(stage);
                const libraryOnly = item.placement === 'library';
                try {
                    let percent = -1;
                    if (!item.assetId) {
                        if (item.localPath) {
                            item.assetId = await saveNativeLocalPathToLibrary(item.localPath, item.operationId, scope, {
                                projectId, editId, onPhase: phase => showStage(importPhaseLabels[phase]),
                            });
                        } else if (item.file) {
                            item.assetId = await saveEditFileToLibrary(item.file, item.operationId, scope, (loaded, total) => {
                                if (total <= 0 || stage !== importPhaseLabels.uploading) return;
                                const next = Math.min(100, Math.floor(loaded * 100 / total));
                                if (next === percent) return;
                                percent = next;
                                setFileImportMessage(next < 100 ? `复制 ${item.name} · ${next}%` : `原文件已读取，正在完成本机保存 · ${item.name}`);
                            }, { projectId, editId, onPhase: phase => showStage(importPhaseLabels[phase]) });
                        } else {
                            throw new Error('缺少待导入的源文件');
                        }
                    }
                    const assetId = item.assetId;
                    showStage(libraryOnly ? '加入工程媒体池' : '加入当前时间线');
                    const commit = async () => {
                        item.expectedRevision ??= lastRevision ?? (await getEditContext(projectId, editId, scope)).revision;
                        return importEditAsset(projectId, editId, { assetId,
                            operationId: item.operationId, expectedRevision: item.expectedRevision,
                            ...(libraryOnly ? { addToTimeline: false } : {}) }, scope);
                    };
                    const result = await commit().catch(reason => {
                        if (!(reason instanceof ApiError && reason.reason === 'revision_conflict')) throw reason;
                        lastRevision = undefined;
                        item.expectedRevision = undefined;
                        return commit();
                    });
                    assertUserScope(scope);
                    item.done = true;
                    lastRevision = result.revision;
                    onRevision(result.revision);
                } catch (reason) {
                    assertUserScope(scope);
                    lastRevision = undefined;
                    if (reason instanceof ApiError && reason.status && reason.status >= 400 && reason.status < 500) item.expectedRevision = undefined;
                    item.error = `${stage}失败。 ${reason instanceof Error ? reason.message : '请重试这份素材。'}`;
                }
                setFiles(previous => [...previous]);
            }
            const failed = targetFiles.filter(item => item.error);
            if (failed.length) {
                setFileImportError(`${failed.length} 个素材未完成。「${failed[0].name}」${failed[0].error}`);
            } else {
                setFileImportMessage(targetFiles[0]?.placement === 'library' ? '已导入工程媒体池。' : '已导入剪辑工程并加入时间线轨道。');
                setFiles([]);
                setFileImportOpen(false);
            }
            void queryClient.invalidateQueries({ queryKey: ['asset-picker'] });
        })().catch(reason => setFileImportError(reason instanceof Error ? reason.message : '导入失败，请重试'))
            .finally(() => {
                importRunning.current = false;
                setFileImportBusy(false);
            });
    }
    function selectFiles(selected: File[], placement = defaultImportPlacement) {
        if (!selected.length) return;
        if (importRunning.current) {
            setFileImportError('当前文件仍在导入，请完成后再选择其他文件。');
            setFileImportOpen(true);
            return;
        }
        const nextFiles: ImportFile[] = selected.map(file => ({ file, name: file.name, operationId: crypto.randomUUID(), done: false, placement }));
        setFiles(nextFiles);
        setFileImportError(''); setFileImportMessage(''); setFileImportOpen(false);
        runFileImport(nextFiles);
    }
    function selectLocalPaths(selectedPaths: string[], placement = defaultImportPlacement) {
        if (!selectedPaths.length) return;
        if (importRunning.current) {
            setFileImportError('当前文件仍在导入，请完成后再选择其他文件。');
            setFileImportOpen(true);
            return;
        }
        const nextFiles: ImportFile[] = selectedPaths.map(localPath => ({
            localPath,
            name: localPath.split(/[\\/]/).pop() || localPath,
            operationId: crypto.randomUUID(),
            done: false,
            placement,
        }));
        setFiles(nextFiles);
        setFileImportError(''); setFileImportMessage(''); setFileImportOpen(false);
        runFileImport(nextFiles);
    }
    function chooseFiles(fromEditorFrame = false) {
        if (importRunning.current) {
            setFileImportOpen(true);
            return;
        }
        if (hasDesktopNativeFilePicker()) {
            void chooseDesktopMediaFiles().then(paths => {
                if (paths && paths.length) selectLocalPaths(paths, defaultImportPlacement);
            }).catch(() => {
                // Fallback to standard file input if native panel fails
                const input = fileInput.current;
                if (input) {
                    try { input.click(); return; } catch { /* fallback modal */ }
                }
                setFileImportOpen(true);
            });
            return;
        }
        // The same top-level document must pick and upload the disk-backed File.
        // A message from the editor is only an intent, and may arrive after the
        // platform has discarded the original click's transient activation.
        const input = fileInput.current;
        if (input && (!fromEditorFrame || navigator.userActivation?.isActive)) {
            try {
                if (!fromEditorFrame) input.click();
                else if (typeof input.showPicker === 'function') input.showPicker();
                else { setFileImportOpen(true); return; }
                return;
            } catch { /* Let the visible picker button receive a direct click. */ }
        }
        if (!files.some(item => !item.done)) setFileImportMessage('');
        setFileImportOpen(true);
    }
    useImperativeHandle(ref, () => ({ chooseFiles: () => chooseFiles(), isImporting: () => importRunning.current || Boolean(saving) }));
    useEffect(() => {
        if (!command || handledCommand.current === command.id) return;
        handledCommand.current = command.id;
        if (command.action === 'import-files') selectFiles(command.files || [], command.placement);
        if (command.action === 'import-local-paths') selectLocalPaths(command.paths || [], command.placement);
        if (command.action === 'import-file') chooseFiles(true);
        if (command?.action === 'asset-library') setPickerOpen(true);
        if (command?.action === 'export-results') { setError(''); setExportsOpen(true); }
    }, [command, fileImportBusy]);
    const exports = useQuery({ queryKey: ['edit-exports', scope.userScope, scope.epoch, projectId, editId],
        queryFn: ({ signal }) => listEditExports(projectId, editId, scope, signal), enabled: exportsOpen,
        refetchInterval: exportsOpen ? 3000 : false });
    return <>
        <input ref={fileInput} type="file" accept={EDIT_MEDIA_FILE_ACCEPT} multiple hidden onChange={event => {
            const selected = Array.from(event.currentTarget.files || []);
            event.currentTarget.value = '';
            selectFiles(selected);
        }} />
        {!hideButtons ? <><Button type="text" icon={<Upload size={16} />} disabled={fileImportBusy} onClick={() => chooseFiles()}>从文件导入</Button>
        <Button type="text" icon={<FolderOpen size={16} />} onClick={() => setPickerOpen(true)}>资产库</Button>
        <Button type="text" icon={<Film size={16} />} onClick={() => { setError(''); setExportsOpen(true); }}>导出结果</Button></> : null}
        {files.length > 0 && (fileImportBusy || fileImportError) ? <div className="editing-import-progress">
            <span role={fileImportError ? 'alert' : 'status'} title={fileImportError || fileImportMessage}>
                {files.filter(item => item.done).length}/{files.length} {libraryBatch ? '已入媒体池' : '已入轨'}
                {' · '}{fileImportError || fileImportMessage || '正在读取文件'}
            </span>
            <Button type="text" size="small" onClick={() => setFileImportOpen(true)}>{fileImportError ? '查看并重试' : '导入详情'}</Button>
        </div> : null}
        <AssetLibraryPickerModal remoteLibrary open={pickerOpen} items={assets.filter(asset => ['image', 'video', 'audio'].includes(asset.kind)).map(asset => ({
            id: asset.id, title: asset.title, category: asset.category || 'other', asset,
            kindLabel: asset.kind === 'image' ? '图片' : asset.kind === 'video' ? '视频' : '音频',
            archived: asset.status === 'archived',
        }))} categoryLabels={{ all: '全部素材', material: '素材', other: '其他' }} multiple={true}
            title="从资产库加入剪辑" eyebrow="剪辑素材" confirmLabel={count => `${libraryPicker ? '加入媒体池' : '加入轨道'}${count ? `（${count}）` : ''}`}
            footerNote={libraryPicker ? '素材会加入当前工程的媒体池，随时可以拖到时间线。' : '素材会依次追加到工程末尾，之后可以在轨道中移动。'} onClose={() => setPickerOpen(false)}
            onDelete={async (ids, expectedScope) => {
                for (const id of ids) {
                    assertUserScope(expectedScope);
                    await deleteWorkspaceAsset(id, expectedScope);
                }
                await queryClient.invalidateQueries({ queryKey: ['asset-picker'] });
                await queryClient.invalidateQueries({ queryKey: ['asset-library'] });
            }}
            onConfirm={async (ids, expectedScope) => {
                if (!ids.length) throw new Error('请至少选择一个素材');
                for (const assetId of ids) {
                    assertUserScope(expectedScope);
                    let operation = operations.current.get(assetId);
                    if (!operation) {
                        const context = await getEditContext(projectId, editId, expectedScope);
                        assertUserScope(expectedScope);
                        operation = { operationId: crypto.randomUUID(), expectedRevision: context.revision };
                        operations.current.set(assetId, operation);
                    }
                    try {
                        const result = await importEditAsset(projectId, editId, { assetId, ...operation,
                            ...(libraryPicker ? { addToTimeline: false } : {}) }, expectedScope);
                        assertUserScope(expectedScope);
                        operations.current.delete(assetId);
                        onRevision(result.revision);
                    } catch (reason) {
                        if (reason instanceof ApiError && reason.status && reason.status >= 400 && reason.status < 500) operations.current.delete(assetId);
                        throw reason;
                    }
                }
                setPickerOpen(false);
            }} />
        <AppModal title="从文件导入" open={fileImportOpen} onCancel={() => setFileImportOpen(false)} footer={null}>
            <p className="text-sm text-[var(--muted-foreground)]">{libraryBatch ? '将选中的视频、图片和音频加入工程媒体池。' : '将选中的视频、图片和音频依次加入当前时间线。'}</p>
            <Button autoFocus icon={<Upload size={16} />} disabled={fileImportBusy} onClick={() => chooseFiles()}>选择文件</Button>
            <ul className="my-3 space-y-1 text-sm">{files.map(item => <li key={item.operationId} className="break-all">
                {item.name}{item.done ? (item.placement === 'library' ? ' · 已加入媒体池' : ' · 已加入轨道') : ''}
                {item.error ? <span className="block text-destructive">{item.error}</span> : null}
            </li>)}</ul>
            {fileImportMessage ? <p role="status">{fileImportMessage}</p> : null}
            {fileImportError ? <p role="alert" className="text-sm">{fileImportError}</p> : null}
            <Button type="primary" loading={fileImportBusy} disabled={!files.some(item => !item.done)} onClick={() => runFileImport(files)}>{fileImportError ? '重试导入' : libraryBatch ? '导入媒体池' : '导入并加入轨道'}</Button>
        </AppModal>
        <AppModal title="导出结果" open={exportsOpen} onCancel={() => { if (!saving) setExportsOpen(false); }} footer={null}>
            <p className="text-sm text-[var(--muted-foreground)]">在编辑器中完成导出后，可将成片保存到统一资产库。</p>
            <Button type="text" icon={<RefreshCw size={16} />} onClick={() => void exports.refetch()}>刷新</Button>
            {exports.isPending ? <p>正在读取导出结果…</p> : null}
            {exports.isError ? <p role="alert">{exports.error.message}</p> : null}
            {exports.isSuccess && !exports.data.length ? <p>还没有导出结果。</p> : null}
            <div className="flex flex-col gap-3">
                {exports.data?.map(exported => <div key={exported.exportId} className="flex items-center justify-between gap-3 border-b border-[var(--border)] py-3">
                    <span>版本 {exported.inputRevision}{exported.aspectRatio ? ` · ${exported.aspectRatio}` : ''} · {new Date(exported.createdAt).toLocaleString()}<br />
                        <small>{exported.status === 'complete' ? '导出完成' : exported.status === 'failed' ? '导出失败' : exported.status === 'cancelled' ? '已取消' : '正在导出'}</small></span>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <Button aria-label="下载视频" loading={downloading === exported.exportId}
                        disabled={Boolean(saving) || Boolean(downloading) || exported.status !== 'complete' || exported.format !== 'mp4'}
                        onClick={() => {
                            setDownloading(exported.exportId); setError('');
                            void saveEditExportToFile(projectId, editId, exported, scope)
                                .catch(reason => setError(reason instanceof Error ? reason.message : '下载失败'))
                                .finally(() => setDownloading(null));
                        }}>下载视频</Button>
                    <Button aria-label={saved.has(exported.exportId) ? '已保存' : saving === exported.exportId ? '正在保存到资产库' : '保存到资产库'}
                        disabled={Boolean(saving) || Boolean(downloading) || saved.has(exported.exportId) || exported.status !== 'complete' || exported.format !== 'mp4'}
                        loading={saving === exported.exportId} onClick={() => {
                            setSaving(exported.exportId); setError('');
                            void saveEditExportToLibrary(projectId, editId, exported, scope).then(() => {
                                assertUserScope(scope); setSaved(previous => new Set(previous).add(exported.exportId));
                                void queryClient.invalidateQueries({ queryKey: ['asset-picker'] });
                            }).catch(reason => setError(reason instanceof Error ? reason.message : '保存失败'))
                                .finally(() => setSaving(null));
                        }}>{saved.has(exported.exportId) ? '已保存' : '保存到资产库'}</Button>
                    </div>
                </div>)}
            </div>
            {error ? <p role="alert">{error}</p> : null}
        </AppModal>
    </>;
}
