import { useRef, useState } from "react";
import { Alert, Form, Input } from "antd";

import { AppModal } from "@/components/ui/product/app-modal";
import { defaultModelCapabilityConfig } from "@/lib/model-capabilities";
import { testChannelModelConnection } from "@/lib/model-connection-test";
import { MODEL_SERVICE_PRESETS } from "@/lib/model-service-presets";
import { assertUserScope, captureUserScope } from "@/lib/user-scope-guard";
import { createModelChannel, type ModelChannel } from "@/stores/use-config-store";
import { useModelConnectionTests } from "@/stores/use-model-connection-tests";

export const DEEPSEEK_ASSISTANT_MODEL = "deepseek-flash";
const preset = MODEL_SERVICE_PRESETS.find(({ id }) => id === "deepseek")!;

export function quickConnectDeepSeekChannel(channels: ModelChannel[], apiKey: string): ModelChannel {
    const existing = channels.find(item => item.scope !== "system" && item.apiFormat === "openai" &&
        [preset.baseUrl, "https://api.deepseek.com"].includes(item.baseUrl.replace(/\/+$/, "")) &&
        (!item.authType || item.authType === "bearer") && !item.headers?.length && !item.credentialRef);
    const capabilityConfig = defaultModelCapabilityConfig("chat-completion", DEEPSEEK_ASSISTANT_MODEL);
    const text = capabilityConfig.text!;
    return createModelChannel({
        ...existing,
        name: existing?.name || preset.name,
        baseUrl: preset.baseUrl,
        apiKey: apiKey.trim(),
        apiFormat: preset.apiFormat,
        enabled: true,
        models: Array.from(new Set([...(existing?.models || []), DEEPSEEK_ASSISTANT_MODEL])),
        modelProfiles: [
            ...(existing?.modelProfiles || []).filter(profile => profile.model !== DEEPSEEK_ASSISTANT_MODEL),
            {
                model: DEEPSEEK_ASSISTANT_MODEL,
                displayName: "DeepSeek Flash",
                capability: "text",
                protocol: "chat-completion",
                capabilityConfig: {
                    ...capabilityConfig,
                    text: { ...text, maxOutputTokens: 8192, contextWindow: 128000, reasoningFormat: "deepseek", reasoningEffort: "off" },
                },
            },
        ],
    });
}

export function DeepSeekQuickConnect({ channels, onClose, onConnected, onSave }: {
    channels: ModelChannel[];
    onClose: () => void;
    onConnected?: () => void;
    onSave: (channel: ModelChannel, assistantModel: string) => Promise<void>;
}) {
    const [apiKey, setApiKey] = useState("");
    const [phase, setPhase] = useState<"testing" | "saving">();
    const [error, setError] = useState("");
    const tested = useRef<{ channel: ModelChannel; detail: string } | null>(null);
    const mountScope = useRef(captureUserScope());

    const connect = async () => {
        if (!apiKey.trim() || phase) return;
        setError("");
        try {
            assertUserScope(mountScope.current);
            if (!tested.current) {
                setPhase("testing");
                const channel = quickConnectDeepSeekChannel(channels, apiKey);
                const detail = await testChannelModelConnection(channel, DEEPSEEK_ASSISTANT_MODEL, "text", "chat-completion");
                tested.current = { channel, detail };
            }
            assertUserScope(mountScope.current);
            setPhase("saving");
            const { channel, detail } = tested.current;
            await onSave(channel, DEEPSEEK_ASSISTANT_MODEL);
            useModelConnectionTests.getState().record(channel, DEEPSEEK_ASSISTANT_MODEL, { success: true, detail });
            if (onConnected) onConnected(); else onClose();
        } catch (failure) {
            const detail = failure instanceof Error ? failure.message : "暂时无法连接，请重试。";
            setError(detail.replaceAll(apiKey.trim(), "[已隐藏]"));
        } finally {
            setPhase(undefined);
        }
    };

    return <AppModal open centered title="连接 DeepSeek" okText="测试并设为助手" cancelText="取消"
        onOk={() => void connect()} onCancel={onClose} confirmLoading={Boolean(phase)} okButtonProps={{ disabled: !apiKey.trim() }}
        cancelButtonProps={{ disabled: Boolean(phase) }} keyboard={!phase} closable={!phase} mask={{ closable: false }}>
        <p className="mb-4 text-sm text-foreground/70">使用 DeepSeek Flash 处理工作台对话、策划和剪辑指令。</p>
        <Form layout="vertical" requiredMark={false} disabled={Boolean(phase)} onFinish={() => void connect()}>
            <Form.Item label="DeepSeek API Key" extra={<a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noreferrer">到 DeepSeek 开放平台创建 API Key ↗</a>}>
                <Input.Password aria-label="DeepSeek API Key" autoComplete="new-password" autoFocus placeholder="在这里填写 API Key" value={apiKey}
                    onChange={event => { setApiKey(event.target.value); tested.current = null; setError(""); }} />
            </Form.Item>
        </Form>
        <p className="text-xs text-foreground/55">测试会向 DeepSeek 发送一条短消息，费用按该账号的 API 用量计算。成功后设为 Agent 模型。</p>
        {phase && <p role="status" className="mt-3 text-sm">{phase === "testing" ? "正在向 DeepSeek 发送测试消息…" : "连接通过，正在保存助手模型…"}</p>}
        {error && <Alert className="mt-3" type="error" showIcon title={error} />}
    </AppModal>;
}
