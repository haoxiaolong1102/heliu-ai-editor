import { assertUserScope, userScopeMatches, type CapturedUserScope } from '@/lib/user-scope-guard';

export type StagedOpeningPayload = {
    files: File[];
    localPaths: string[];
    prompt?: string;
    autoRun?: boolean;
};

type StagedEntry = StagedOpeningPayload & {
    projectId: string;
    scope: CapturedUserScope;
};

// Keep disk-backed files and desktop native paths in memory until the new
// editor is ready. Router/URL/sessionStorage never contain local paths.
let staged: StagedEntry | undefined;

export function stageEditOpeningFiles(
    projectId: string,
    files: File[],
    scope: CapturedUserScope,
    options?: { localPaths?: string[]; prompt?: string; autoRun?: boolean },
) {
    assertUserScope(scope);
    staged = {
        projectId,
        files,
        localPaths: options?.localPaths ?? [],
        prompt: options?.prompt,
        autoRun: options?.autoRun,
        scope,
    };
}

export function takeEditOpeningPayload(projectId: string, scope: CapturedUserScope): StagedOpeningPayload {
    if (!staged) return { files: [], localPaths: [] };
    if (!userScopeMatches(staged.scope) || !userScopeMatches(scope)) {
        staged = undefined;
        return { files: [], localPaths: [] };
    }
    if (staged.projectId !== projectId) return { files: [], localPaths: [] };
    const payload: StagedOpeningPayload = {
        files: staged.files,
        localPaths: staged.localPaths,
        prompt: staged.prompt,
        autoRun: staged.autoRun,
    };
    staged = undefined;
    return payload;
}

export function takeEditOpeningFiles(projectId: string, scope: CapturedUserScope): File[] {
    return takeEditOpeningPayload(projectId, scope).files;
}
