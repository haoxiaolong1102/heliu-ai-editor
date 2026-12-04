import { getAgentHostStatus, type AgentHostStatus, type LocalCodexStatus } from "@/services/api/agent-assistant";
import { assistantStatusNotice } from "./canvas-assistant-copy";

export const CODEX_EDIT_MODEL = 'gpt-6-sol';
export const CODEX_EDIT_LABEL = 'Codex · GPT-6 Sol Ultra';

export function codexAssistantStatus(status: LocalCodexStatus, { allowHostStartup = false } = {}): AgentHostStatus {
    const ready = status.state === 'ready';
    return { available: ready && (status.available === true || allowHostStartup && status.available === undefined),
        reason: ready ? status.reason : status.state === 'sign-in-required' ? 'codex_auth_required' : 'codex_cli_unavailable',
        model: { id: CODEX_EDIT_MODEL, channelId: 'codex', channelName: 'ChatGPT 账号', reasoningEffort: 'ultra',
            maxImages: 8, maxImageBytes: 4 * 1024 * 1024 } };
}

/** Only wait before dispatch. Never replay a chat whose outcome might already include writes. */
export async function waitForAssistant(signal: AbortSignal, readStatus = getAgentHostStatus, attempts = 20): Promise<AgentHostStatus> {
    for (let attempt = 0; attempt < attempts; attempt++) {
        signal.throwIfAborted();
        const status = await readStatus();
        signal.throwIfAborted();
        if (status.available) return status;
        if (status.reason !== "host_starting") throw new Error(assistantStatusNotice(status.reason).text);
        await new Promise<void>((resolve, reject) => {
            const abort = () => { clearTimeout(timer); reject(new DOMException("Stopped", "AbortError")); };
            const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, 500);
            signal.addEventListener("abort", abort, { once: true });
        });
    }
    throw new Error("连接暂时未就绪，你的消息还在，请稍后重试");
}
