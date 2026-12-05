import { Select, Tooltip } from "antd";
import { assistantModelOptions, resolveAssistantModel } from "@/lib/assistant-model";
import { modelDisplayName, resolveModelChannel, useConfigStore } from "@/stores/use-config-store";
import { modelCapabilityConfigFor } from "@/lib/model-capabilities";
import { assistantReasoningSettings, REASONING_LABELS } from "@/lib/assistant-model-settings";
import type { LocalCodexStatus } from '@/services/api/agent-assistant';
import { CODEX_EDIT_LABEL } from './assistant-readiness';

export type CodexEditModelChoice = { state: LocalCodexStatus['state'] | 'checking'; active: boolean; onSelect: (choice: 'codex' | 'configured') => void };
const CODEX_CHOICE = 'local-codex';

export function CanvasAssistantModelPicker({ busy, codex }: { busy: boolean; codex?: CodexEditModelChoice }) {
    const config = useConfigStore((state) => state.config);
    const selected = resolveAssistantModel(config);
    const channel = resolveModelChannel(config, selected);
    const model = selected.split("::").at(-1) || "";
    const profile = channel.modelProfiles?.find(item => item.model === model);
    const text = modelCapabilityConfigFor(config, selected).text!;
    const reasoning = assistantReasoningSettings(text, profile?.protocol || channel.interfaceType || "chat-completion", model, channel.baseUrl);
    const configured = assistantModelOptions(config).map((value) => ({
        value,
        label: modelDisplayName(config, value),
        title: `${modelDisplayName(config, value)} · ${resolveModelChannel(config, value).name}`,
    }));
    const options = codex && codex.state !== 'unsupported' ? [{ value: CODEX_CHOICE, label: CODEX_EDIT_LABEL,
        title: codex.state === 'ready' ? '使用本机 Codex 的 ChatGPT 登录' : '请在 AI 配置查看本机 Codex', disabled: codex.state !== 'ready' }, ...configured] : configured;
    return (
        <div className="canvas-assistant-model-controls">
        <Select
            className="canvas-assistant-model"
            aria-label="助手模型"
            size="small"
            variant="borderless"
            value={codex?.active ? CODEX_CHOICE : selected || undefined}
            placeholder={options.length ? "选择助手模型" : (codex?.state === 'checking' ? "正在检测本机 Codex…" : "暂无可用模型")}
            options={options}
            disabled={busy || options.length === 0}
            placement="topLeft"
            popupMatchSelectWidth={false}
            onChange={(value) => {
                if (busy) return;
                if (value === CODEX_CHOICE && codex?.state === 'ready') codex.onSelect('codex');
                else if (assistantModelOptions(useConfigStore.getState().config).includes(value)) {
                    useConfigStore.getState().updateConfig("assistantModel", value);
                    codex?.onSelect('configured');
                }
            }}
        />
        {!codex?.active ? <Tooltip title={reasoning.levels.length ? "思考强度 · 下一轮生效，较高档位可能增加耗时和用量" : "此模型未配置可调思考参数，可在模型配置 → 配置使用 → 能力与参数中设置"}>
            <Select className="canvas-assistant-reasoning" aria-label="助手思考强度" size="small" variant="borderless" placement="topLeft" popupMatchSelectWidth={false}
                value={reasoning.levels.length ? reasoning.effort : undefined} placeholder="思考" disabled={busy || !reasoning.levels.length}
                options={reasoning.levels.map(value => ({ value, label: REASONING_LABELS[value] }))}
                onChange={reasoningEffort => {
                    if (busy || !reasoning.levels.includes(reasoningEffort)) return;
                    const state = useConfigStore.getState();
                    state.updateConfig("channels", state.config.channels.map(item => item.id !== channel.id ? item : {
                        ...item, modelProfiles: [...(item.modelProfiles || []).filter(entry => entry.model !== model), {
                            ...profile, model, capability: "text", protocol: profile?.protocol || channel.interfaceType || "chat-completion",
                            capabilityConfig: { ...modelCapabilityConfigFor(state.config, selected), text: { ...text, reasoningEffort } },
                        }],
                    }));
                }} />
        </Tooltip> : null}
        </div>
    );
}
