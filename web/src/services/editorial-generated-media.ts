import { assertUserScope, type CapturedUserScope } from "@/lib/user-scope-guard";
import { getEditContext, importEditAsset, listEditMaterials } from "@/services/api/edit-projects";
import { ApiError } from "@/services/api/request";

type Origin = { projectId: string; editId: string; proposalId: string };

export async function saveGeneratedMediaToEdit(origin: Origin, assetIds: string[], scope: CapturedUserScope) {
    const { projectId, editId, proposalId } = origin;
    const existing = (await listEditMaterials(projectId, editId, scope)).materials;
    const files = new Set<string>();
    let context = await getEditContext(projectId, editId, scope);
    for (const assetId of new Set(assetIds)) {
        assertUserScope(scope);
        const listed = existing.find(item => item.assetId === assetId);
        if (listed) {
            files.add(listed.file);
            continue;
        }
        const key = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([proposalId, assetId])));
        const operationId = "genpool_" + [...new Uint8Array(key)].map(byte => byte.toString(16).padStart(2, "0")).join("");
        for (let attempt = 0; ; attempt++) {
            if (context.projectId !== projectId || context.editId !== editId) throw new Error("素材所属时间线已经失效");
            assertUserScope(scope);
            try {
                const receipt = await importEditAsset(projectId, editId, { assetId, operationId, expectedRevision: context.revision, addToTimeline: false }, scope);
                if (!receipt.result.file || receipt.result.assetId !== assetId || receipt.result.clipId !== null) throw new Error("素材保存未收到媒体池回执");
                files.add(receipt.result.file);
                context = { ...context, revision: Math.max(context.revision, receipt.revision) };
                break;
            } catch (error) {
                if (attempt >= 2 || !(error instanceof ApiError) || error.reason !== "revision_conflict") throw error;
                context = await getEditContext(projectId, editId, scope);
            }
        }
    }
    const latest = (await listEditMaterials(projectId, editId, scope)).materials;
    if ([...files].some(file => !latest.some(item => item.file === file))) throw new Error("生成素材已从媒体池移除");
    assertUserScope(scope);
    return { files: [...files], revision: context.revision };
}
