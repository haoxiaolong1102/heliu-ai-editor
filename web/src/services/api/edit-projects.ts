import { http } from './request';
import type { CapturedUserScope } from '@/lib/user-scope-guard';
import { runtimeOrigin } from '@/lib/app-routing';
import { useThemeStore } from '@/stores/use-theme-store';

export type EditingProject = { id: string; title: string; createdAt: string; updatedAt: string };
export function listEditingProjects(expectedScope: CapturedUserScope, signal?: AbortSignal) {
    return http.get<{ projects: EditingProject[] }>('/editing-projects', { expectedScope, signal });
}
export function createEditingProject(title: string, operationId: string, expectedScope: CapturedUserScope) {
    return http.post<EditingProject>('/editing-projects', { title, operationId }, { expectedScope });
}
export function getEditingProject(id: string, expectedScope: CapturedUserScope, signal?: AbortSignal) {
    return http.get<EditingProject>(`/editing-projects/${encodeURIComponent(id)}`, { expectedScope, signal });
}
export function renameEditingProject(id: string, title: string, expectedScope: CapturedUserScope) {
    return http.patch<EditingProject>(`/editing-projects/${encodeURIComponent(id)}`, { title }, { expectedScope });
}
export function deleteEditingProject(id: string, expectedScope: CapturedUserScope) {
    return http.delete<{ deleted: boolean }>(`/editing-projects/${encodeURIComponent(id)}`, { expectedScope });
}

export type EditLaunch = {
    projectId: string;
    editId: string;
    revision: number;
    studioUrl: string;
    ticket: string;
    timelineId?: string;
    native?: boolean;
    mediaBaseUrl?: string;
};

export type EditTimeline = { id: string; title: string; editId: string };
export type EditTimelines = { timelines: EditTimeline[]; activeTimelineId: string };
const timelinesPath = (projectId: string) => `/edit-projects/${encodeURIComponent(projectId)}/timelines`;

export function listEditTimelines(projectId: string, expectedScope: CapturedUserScope, signal?: AbortSignal) {
    return http.get<EditTimelines>(timelinesPath(projectId), { expectedScope, signal });
}

export function createEditTimeline(projectId: string, operationId: string, expectedScope: CapturedUserScope) {
    return http.post<EditTimelines & { createdTimelineId?: string }>(timelinesPath(projectId), { operationId }, { expectedScope, timeout: 120_000 });
}

export function renameEditTimeline(projectId: string, timelineId: string, title: string, expectedScope: CapturedUserScope) {
    return http.patch<EditTimelines>(`${timelinesPath(projectId)}/${encodeURIComponent(timelineId)}`, { title }, { expectedScope });
}

export function removeEditTimeline(projectId: string, timelineId: string, expectedScope: CapturedUserScope) {
    return http.delete<EditTimelines>(`${timelinesPath(projectId)}/${encodeURIComponent(timelineId)}`, { expectedScope });
}

export type EditWorkspaceContext = {
    mode: 'edit';
    projectId: string;
    editId: string;
    revision: number;
    selection: unknown;
    overview?: { width: number; height: number; duration: number; clipCount: number; clips: unknown[] };
    recentChanges?: Array<{ id: string; label: string; who?: { kind: string; name: string } }>;
};

export type EditVisualFrame = { mimeType: 'image/jpeg'; data: string; time: number; file: string };
export function readEditVisual(projectId: string, editId: string, input: { file?: string; time?: number; clipIds?: string[]; expectedRevision?: number }, expectedScope?: CapturedUserScope, signal?: AbortSignal) {
    return http.post<{ editId: string; revision: number; images: EditVisualFrame[]; renderMode?: 'composite' | 'source' | 'source-fallback' }>(
        `/edit-projects/${encodeURIComponent(projectId)}/edits/${encodeURIComponent(editId)}/vision`,
        input, { expectedScope, signal, timeout: 120_000 },
    );
}

export function openEditProject(projectId: string, timelineId?: string, expectedScope?: CapturedUserScope, native = true) {
    return http.post<EditLaunch>(`/edit-projects/${encodeURIComponent(projectId)}/open`, {
        parentOrigin: runtimeOrigin(), theme: useThemeStore.getState().theme, native, ...(timelineId ? { timelineId } : {}),
    }, { timeout: 45_000, expectedScope });
}

export function loadNativeEditDocument(projectId: string, editId: string, expectedScope?: CapturedUserScope, signal?: AbortSignal) {
    return http.get<any>(`${editPath(projectId, editId)}/native/document`, { expectedScope, signal, timeout: 30_000 });
}

export interface WechatChannelsStatus {
    skillName: string;
    skillVersion: string;
    upstream: string;
    credentialsPath: string;
    tikhubConfigured: boolean;
    dashscopeConfigured: boolean;
    decryptServiceInstalled: boolean;
    readyForSearch: boolean;
    readyForTranscribe: boolean;
}

export function getWechatChannelsStatus(signal?: AbortSignal) {
    return http.get<WechatChannelsStatus>('/edit-projects/wechat-channels/status', { signal, timeout: 10_000 });
}

export function saveWechatChannelsCredentials(payload: {
    tikhubApiKey?: string;
    dashscopeApiKey?: string;
    clearTikhub?: boolean;
    clearDashscope?: boolean;
}) {
    return http.post<WechatChannelsStatus>('/edit-projects/wechat-channels/credentials', payload, { timeout: 10_000 });
}

export function saveNativeEditDocument(projectId: string, editId: string, doc: unknown, expectedScope?: CapturedUserScope) {
    return http.post<{
        ok: boolean;
        revision: number;
        duration: number;
        clipCount: number;
        seamlessPreview?: { status: 'ready' | 'building' | 'none'; key?: string; voiceMode?: 'natural' | 'studio-close' | 'broadcast' | 'off' };
    }>(
        `${editPath(projectId, editId)}/native/save`, doc, { expectedScope, timeout: 30_000 },
    );
}

export function startNativeEditExport(
    projectId: string,
    editId: string,
    options: { title?: string; fileName?: string; outputDir?: string; resolution?: '1080p' | '4k'; aspect?: '16:9' | '9:16'; voiceEnhance?: 'natural' | 'studio-close' | 'broadcast' | 'off' },
    expectedScope?: CapturedUserScope,
) {
    return http.post<any>(`${editPath(projectId, editId)}/native/export`, options, { expectedScope, timeout: 30_000 });
}

export function getNativeEditExportStatus(projectId: string, editId: string, jobId: string, expectedScope?: CapturedUserScope) {
    return http.get<any>(`${editPath(projectId, editId)}/native/export/${encodeURIComponent(jobId)}`, { expectedScope });
}

export function revealNativeExportFile(projectId: string, editId: string, filePath: string, expectedScope?: CapturedUserScope) {
    return http.post<{ ok: boolean; path: string }>(`${editPath(projectId, editId)}/native/reveal`, { path: filePath }, { expectedScope });
}

export function getNativeJianyingStatus(projectId: string, editId: string, expectedScope?: CapturedUserScope) {
    return http.get<{ detected: boolean; draftsRoot?: string }>(`${editPath(projectId, editId)}/native/jianying-status`, { expectedScope });
}

export function exportNativeJianyingDraft(projectId: string, editId: string, payload: { title?: string } = {}, expectedScope?: CapturedUserScope) {
    return http.post<any>(`${editPath(projectId, editId)}/native/export-jianying`, payload, { expectedScope, timeout: 120_000 });
}

export type NativeSfxItem = { id: string; title: string; category: string; duration: number; file: string; license: string };
export function listNativeSfxCatalog(projectId: string, editId: string, expectedScope?: CapturedUserScope) {
    return http.get<{ items: NativeSfxItem[] }>(`${editPath(projectId, editId)}/native/sfx-catalog`, { expectedScope });
}

export function importNativeSfx(projectId: string, editId: string, sfxId: string, expectedScope?: CapturedUserScope) {
    return http.post<{ src: string; label: string; duration: number; category: string }>(
        `${editPath(projectId, editId)}/native/sfx-import`, { sfxId }, { expectedScope },
    );
}

export type NativeAestheticAuditReport = {
    pass: boolean;
    aestheticScore: number;
    grade: string;
    blockers: string[];
    warnings: string[];
    verifiedStrengths: string[];
    summary: string;
    revision?: number;
};

export function runNativeAestheticAudit(projectId: string, editId: string, expectedScope?: CapturedUserScope) {
    return http.post<NativeAestheticAuditReport>(
        `${editPath(projectId, editId)}/native/aesthetic-audit`, {}, { expectedScope, timeout: 30_000 },
    );
}

export function saveNativeTasteBrief(projectId: string, editId: string, brief: Record<string, unknown>, expectedScope?: CapturedUserScope) {
    return http.post<{ ok: boolean; revision: number; tasteBrief: Record<string, unknown> }>(
        `${editPath(projectId, editId)}/native/taste-brief`, brief, { expectedScope, timeout: 30_000 },
    );
}

export type NativeCanvasThemePalette = {
    paper: string;
    frame: string;
    ink: string;
    accent: string;
    marker: string;
    talkAccent: string;
    ruleA: string;
    ruleB: string;
    dark: boolean;
};

export type NativeCanvasThemeItem = {
    id: string;
    name: string;
    description: string;
    sourceRepo: string;
    license: string;
    coverFile: string;
    plate16x9: string;
    plate9x16: string;
    recommendedFont: 'source-han-sans' | 'source-han-serif' | 'lxgw-wenkai' | 'smiley-sans';
    pattern: string;
    palette: NativeCanvasThemePalette;
};

export function listNativeCanvasTemplates(projectId: string, editId: string, expectedScope?: CapturedUserScope) {
    return http.get<{ source: string; themes: NativeCanvasThemeItem[] }>(
        `${editPath(projectId, editId)}/native/canvas-templates`, { expectedScope },
    );
}

export function importNativeCanvasPlate(
    projectId: string,
    editId: string,
    themeId: string,
    orientation: 'auto' | '16x9' | '9x16' = 'auto',
    expectedScope?: CapturedUserScope,
) {
    return http.post<{ ok: boolean; revision: number; src: string; label: string; kind: 'image'; themeId: string; orientation: string }>(
        `${editPath(projectId, editId)}/native/canvas-plate-import`, { themeId, orientation }, { expectedScope },
    );
}

export type NativeProToolsStatus = {
    blender: { installed: boolean; path: string | null; version: string | null; installHint?: string };
    afterEffects: { installed: boolean; aerenderPath: string | null; appPath: string | null; version: string | null; installHint?: string };
    manim: { installed: boolean; path: string | null; version: string | null; installHint?: string };
    davinciResolve: { installed: boolean; path: string | null };
    codeMotionEngine: { installed: boolean; version: string; capabilities: string[] };
    summary: string;
};

export function detectNativeProTools(projectId: string, editId: string, expectedScope?: CapturedUserScope) {
    return http.get<NativeProToolsStatus>(`${editPath(projectId, editId)}/native/pro-tools`, { expectedScope });
}

export function assembleSortedNativeMediaPool(projectId: string, editId: string, expectedScope?: CapturedUserScope) {
    return http.post<{ ok: boolean; revision: number; clipCount: number; duration: number }>(
        `${editPath(projectId, editId)}/native/media-assemble-sorted`, {}, { expectedScope, timeout: 60_000 },
    );
}

export async function getEditContext(projectId: string, editId: string, expectedScope?: CapturedUserScope): Promise<EditWorkspaceContext> {
    const data = await http.get<Omit<EditWorkspaceContext, 'mode'>>(`/edit-projects/${encodeURIComponent(projectId)}/edits/${encodeURIComponent(editId)}/context`, { expectedScope });
    return { ...data, mode: 'edit' };
}

const editPath = (projectId: string, editId: string) => `/edit-projects/${encodeURIComponent(projectId)}/edits/${encodeURIComponent(editId)}`;

export async function downloadHyperframesPreview(projectId: string, editId: string, candidateId: string, expectedScope: CapturedUserScope, signal: AbortSignal) {
    const response = await http.raw<Blob>({
        url: `${editPath(projectId, editId)}/hyperframes/candidates/${encodeURIComponent(candidateId)}/preview`,
        method: 'GET', responseType: 'blob', timeout: 60_000, expectedScope, signal,
    });
    return response.data;
}

export type EditMaterial = { file: string; title: string; kind: 'image' | 'video' | 'audio'; assetId?: string };
export function listEditMaterials(projectId: string, editId: string, expectedScope: CapturedUserScope, signal?: AbortSignal) {
    return http.get<{ materials: EditMaterial[] }>(`${editPath(projectId, editId)}/materials`, { expectedScope, signal });
}

export type EditExport = {
    exportId: string;
    inputRevision: number;
    createdAt: string;
    status: string;
    progress: number;
    format: string;
    aspectRatio?: '9:16' | '16:9';
};

export function inspectEditImport(projectId: string, editId: string, resourceId: string, expectedScope: CapturedUserScope) {
    return http.post<{ width: number; height: number; durationMs: number; hasAudio: boolean }>(
        `${editPath(projectId, editId)}/inspect-import`, { resourceId }, { timeout: 60_000, expectedScope },
    );
}

export function importEditAsset(projectId: string, editId: string, input: { assetId: string; operationId: string; expectedRevision: number; addToTimeline?: boolean }, expectedScope: CapturedUserScope) {
    return http.post<{ revision: number; replayed?: boolean; result: { clipId: string | null; assetId: string; file: string } }>(`${editPath(projectId, editId)}/assets/import`, input, { timeout: 900_000, expectedScope });
}

export function listEditExports(projectId: string, editId: string, expectedScope: CapturedUserScope, signal?: AbortSignal) {
    return http.get<EditExport[]>(`${editPath(projectId, editId)}/exports`, { expectedScope, signal });
}

export async function downloadEditExport(projectId: string, editId: string, exportId: string, expectedScope: CapturedUserScope) {
    const response = await http.raw<Blob>({ url: `${editPath(projectId, editId)}/exports/${encodeURIComponent(exportId)}/file`, method: 'GET', responseType: 'blob', timeout: 300_000, expectedScope });
    return response.data;
}

export type HypitJob = {
    jobId: string;
    command: 'check' | 'plan' | 'build';
    source: string;
    status: 'running' | 'complete' | 'failed' | 'cancelled' | 'interrupted';
    createdAt: string;
    error?: string;
};

export function listHypitJobs(projectId: string, editId: string, expectedScope: CapturedUserScope, signal?: AbortSignal) {
    return http.post<HypitJob[]>(`${editPath(projectId, editId)}/hypit/list`, {}, { expectedScope, signal });
}

export function cancelHypitJob(projectId: string, editId: string, jobId: string, expectedScope: CapturedUserScope) {
    return http.post<HypitJob>(`${editPath(projectId, editId)}/hypit/cancel`, { jobId }, { expectedScope });
}

export function publishHypitJob(projectId: string, editId: string, jobId: string, expectedScope: CapturedUserScope) {
    return http.post<{ candidateId: string; duration: number }>(`${editPath(projectId, editId)}/hypit/publish`, { jobId }, { expectedScope, timeout: 60_000 });
}

export function appendHypitCandidate(projectId: string, editId: string, input: { candidateId: string; expectedRevision: number; operationId: string }, expectedScope: CapturedUserScope) {
    return http.post<{ revision: number }>(`${editPath(projectId, editId)}/promote`, { ...input, append: true }, { expectedScope, timeout: 60_000 });
}

export function replaceHypitCandidate(projectId: string, editId: string, input: { candidateId: string; expectedRevision: number; operationId: string; replaceSceneId: string }, expectedScope: CapturedUserScope) {
    return http.post<{ revision: number }>(`${editPath(projectId, editId)}/promote`, input, { expectedScope, timeout: 60_000 });
}

export type HyperframesCandidate = { kind?: string; candidateId: string; baseRevision: number; duration: number; createdAt: string; canvas: { width: number; height: number } };
export type HyperframesReview = { ok: boolean; report?: { ok: boolean; browserSkipped: boolean }; log?: string; stderr?: string;
    images: { data: string; mimeType: string; file: string }[] };
export function listHyperframesCandidates(projectId: string, editId: string, expectedScope: CapturedUserScope, signal?: AbortSignal) {
    return http.post<HyperframesCandidate[]>(`${editPath(projectId, editId)}/hyperframes/candidates`, {}, { expectedScope, signal });
}
export function reviewHyperframesCandidate(projectId: string, editId: string, candidateId: string, expectedScope: CapturedUserScope) {
    return http.post<HyperframesReview>(`${editPath(projectId, editId)}/hyperframes/review`, { candidateId }, { expectedScope });
}
export function checkHyperframesCandidate(projectId: string, editId: string, candidateId: string, expectedScope: CapturedUserScope) {
    return http.post<HyperframesReview>(`${editPath(projectId, editId)}/hyperframes/inspect`, { candidateId, command: 'check' }, { expectedScope, timeout: 150_000 });
}
export function promoteHyperframesCandidate(projectId: string, editId: string, input: { candidateId: string; expectedRevision: number; operationId: string; replaceSceneId?: string }, expectedScope: CapturedUserScope) {
    return http.post<{ revision: number }>(`${editPath(projectId, editId)}/promote`, { ...input, append: !input.replaceSceneId }, { expectedScope, timeout: 60_000 });
}
