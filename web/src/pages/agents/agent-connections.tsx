import { useQuery } from "@tanstack/react-query";
import { Button, Select } from "antd";
import { ArrowLeft, ArrowRight, Download, Film, ImagePlus, MessagesSquare, RefreshCw, Sparkles, Terminal } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import { ModelLogo } from "@/components/model-logo";
import { assistantModelOptions, resolveAssistantModel } from "@/lib/assistant-model";
import { isNativeDesktopRuntime } from "@/lib/runtime-mode";
import { scopedLocalStorage } from "@/lib/user-scope";
import { captureUserScope, userScopeMatches } from "@/lib/user-scope-guard";
import { EDIT_ENGINE_STORAGE_KEY } from "@/pages/canvas/use-canvas-assistant";
import { agentAssistantFailureText, getAgentHostStatus, getLocalCodexStatus, testCurrentAssistant, type AgentHostStatus, type LocalCodexStatus } from "@/services/api/agent-assistant";
import { ApiError } from "@/services/api/request";
import { flushModelConfig, getModelConfigPersistenceState } from "@/services/model-config-repository";
import { modelDisplayName, resolveModelChannel, useConfigStore, useEffectiveConfig } from "@/stores/use-config-store";
import { useUserStore } from "@/stores/use-user-store";
import { agentEditorReturnPath } from "./agent-connection-routing";
import { SeedanceQuickConnect } from "./seedance-quick-connect";
import { WechatChannelsQuickConnect } from "./wechat-channels-quick-connect";
import { getWechatChannelsStatus } from "@/services/api/edit-projects";

type ConnectionMessage = { label: string; detail: string; tone?: "ready" | "warning" };

function assistantMessage(status?: AgentHostStatus): ConnectionMessage {
    if (!status) return { label: "正在读取", detail: "正在检查当前剪辑助手。" };
    if (status.available) return { label: "助手已启动", detail: status.model?.channelName ? `当前服务是 ${status.model.channelName}。` : "可以回剪辑页使用此助手。", tone: "ready" };
    if (status.reason === "host_starting") return { label: "正在启动", detail: "启动后会自动刷新状态。" };
    if (status.reason === "host_busy") return { label: "等待当前任务", detail: "当前助手完成后会自动载入新的模型设置。" };
    if (status.reason === "model_not_configured") return { label: "尚未配置", detail: "先选择一个已添加的模型，或连接 DeepSeek。", tone: "warning" };
    if (status.reason === "credential_missing") return { label: "缺少密钥", detail: "请在管理 API 模型中填写当前服务的密钥。", tone: "warning" };
    if (status.reason === "model_protocol_unsupported" || status.reason === "model_parameters_invalid") {
        return { label: "模型需要配置", detail: "请核对这项服务的模型和协议，或选择另一个已添加的模型。", tone: "warning" };
    }
    return { label: "需要检查", detail: agentAssistantFailureText(status.reason), tone: "warning" };
}

const codexMessages: Record<LocalCodexStatus["state"], ConnectionMessage> = {
    ready: { label: "已登录 · 全局默认", detail: "复用本机 ChatGPT Codex（GPT-6 Sol Ultra），负责全部剪辑对话、口播精剪、Vlog 编导与策划拍摄单。", tone: "ready" },
    "sign-in-required": { label: "需要登录", detail: "先在官方 Codex 登录，然后重新检测。", tone: "warning" },
    missing: { label: "未检测到", detail: "需要安装受支持的官方 Codex CLI。安装后可重新检测。", tone: "warning" },
    unsupported: { label: "平台不支持", detail: "当前版本在 macOS 桌面端支持调用本机 Codex。", tone: "warning" },
    unavailable: { label: "暂时无法检查", detail: "请重试。若仍失败，请检查合流桌面版是否已更新。", tone: "warning" },
};

export function AgentConnections() {
    const [params] = useSearchParams();
    const back = agentEditorReturnPath(params.get("returnTo"));
    const settings = `/settings?${new URLSearchParams({ capability: "text", returnTo: back })}`;
    const imageSettings = `/settings?${new URLSearchParams({ capability: "image", returnTo: back })}`;
    const videoSettings = `/settings?${new URLSearchParams({ capability: "video", returnTo: back })}`;
    const deepseek = `${settings}&connect=deepseek`;
    const config = useEffectiveConfig();
    const [seedanceOpen, setSeedanceOpen] = useState(false);
    const [wechatOpen, setWechatOpen] = useState(false);
    const wechat = useQuery({
        queryKey: ["ai-connections-wechat-channels"],
        queryFn: ({ signal }) => getWechatChannelsStatus(signal),
        retry: false,
        staleTime: 15_000,
    });
    const wechatMessage: ConnectionMessage = wechat.data?.tikhubConfigured
        ? {
            label: wechat.data.dashscopeConfigured ? "已连接 · 搜索/解密/云转写就绪" : "已连接 · 搜索/解密就绪（转写走本机离线）",
            detail: [
                "TikHub 已配置",
                wechat.data.dashscopeConfigured ? "DashScope 云转写已配置" : "DashScope 未填（自动回退合流本机离线转写）",
                wechat.data.decryptServiceInstalled ? "共享解密服务已就绪" : "首次下载时自动安装开源解密服务",
            ].join(" · "),
            tone: "ready",
        }
        : {
            label: "按需配置（开源 MIT）",
            detail: "填入 TikHub API Key 后即可在剪辑对话框直接搜索微信视频号、下载自动解密直入素材池并提取完整文案。",
        };
    const hasVideoModel = Boolean(config.videoModel && (config.videoModels || []).length > 0);
    const hasImageModel = Boolean(config.imageModel && (config.imageModels || []).length > 0);
    const seedanceMessage: ConnectionMessage = hasVideoModel || hasImageModel
        ? {
            label: hasVideoModel && hasImageModel ? "已连接 · 生图与生视频就绪" : hasVideoModel ? "已连接 · AI 生视频就绪" : "已连接 · AI 生图就绪",
            detail: [
                hasVideoModel ? `生视频：${modelDisplayName(config, config.videoModel)}` : "生视频未配置",
                hasImageModel ? `生图：${modelDisplayName(config, config.imageModel)}` : "生图未配置",
            ].join(" · "),
            tone: "ready",
        }
        : {
            label: "按需配置（可选）",
            detail: "不配也能用 Seedance 2.0 摄影指导写即梦提示词；填好火山方舟 API Key 后，导演可自动调用 Seedance 2.0 生视频与 Seedream 生图直进素材池。",
        };
    const user = useUserStore(state => state.user?.id);
    const customChannelsEnabled = useUserStore(state => state.features.customChannelsEnabled);
    const selected = resolveAssistantModel(config);
    const oldSelection = config.assistantModel;
    const options = assistantModelOptions(config).map(value => ({ value, label: `${modelDisplayName(config, value)} · ${resolveModelChannel(config, value).name}` }));
    const [pendingModel, setPendingModel] = useState("");
    const [testing, setTesting] = useState(false);
    const [unsavedModel, setUnsavedModel] = useState("");
    const [testResult, setTestResult] = useState<{ selected: string; detail: string; success: boolean }>();
    const receipt = testResult?.selected === selected ? testResult : undefined;
    const desktop = isNativeDesktopRuntime();
    const host = useQuery({ queryKey: ["ai-connections-host", user], queryFn: ({ signal }) => getAgentHostStatus(signal), retry: false,
        refetchInterval: ({ state }) => ["host_starting", "host_busy"].includes(state.data?.reason || "") ? 2000 : false });
    const codex = useQuery({ queryKey: ["ai-connections-local-codex", user], queryFn: ({ signal }) => getLocalCodexStatus(signal), enabled: desktop, retry: false, staleTime: 30_000 });
    const hostMessage = host.isError ? { label: "无法读取状态", detail: "请重新检测助手状态。", tone: "warning" as const } : assistantMessage(host.data);
    const codexMessage = !desktop ? codexMessages.unsupported : codex.isError ? codexMessages.unavailable
        : codex.data ? codexMessages[codex.data.state] : { label: "正在检测", detail: "正在查看本机 Codex 的登录状态。" };
    const canTest = Boolean(host.data?.available && !host.isError);
    const editLink = back === "/editing" ? back : `${back}?assistant=1`;
    const [enginePref, setEnginePref] = useState(() => scopedLocalStorage.getItem(EDIT_ENGINE_STORAGE_KEY) || "codex");
    const codexIsDefault = codex.data?.state === "ready" && enginePref !== "configured";
    const selectCodexDefault = () => {
        scopedLocalStorage.setItem(EDIT_ENGINE_STORAGE_KEY, "codex");
        setEnginePref("codex");
    };

    async function saveAssistantModel(value: string) {
        if (pendingModel || testing || !options.some(option => option.value === value)) return;
        setPendingModel(value);
        setUnsavedModel("");
        setTestResult(undefined);
        const scope = captureUserScope();
        try {
            const { config: latest, replaceConfig } = useConfigStore.getState();
            replaceConfig({ ...latest, assistantModel: value, modelSelectionRequired: latest.modelSelectionRequired?.filter(key => key !== "assistantModel") });
            await flushModelConfig();
            if (!userScopeMatches(scope)) return;
            const persisted = getModelConfigPersistenceState();
            if (persisted.status === "error" || persisted.dirty) throw new Error("模型选择还没保存，请重试。");
            await host.refetch();
        } catch {
            if (userScopeMatches(scope)) setUnsavedModel(value);
        } finally {
            setPendingModel("");
        }
    }

    async function checkAssistant() {
        if (!canTest || testing || pendingModel || unsavedModel) return;
        const scope = captureUserScope();
        setTesting(true);
        setTestResult(undefined);
        try {
            const result = await testCurrentAssistant();
            if (!userScopeMatches(scope)) return;
            if (result?.replied !== true) throw new Error("当前助手没有返回有效回复");
            setTestResult({ selected, success: true, detail: "已收到当前助手的回复。" });
        } catch (error) {
            if (!userScopeMatches(scope)) return;
            const reason = error instanceof ApiError ? error.reason : undefined;
            const fallback = reason === "assistant_connection_timeout" ? "测试等待超时，可以重试。" : reason === "host_busy"
                ? "助手正在处理上一条请求，请完成后重试。" : reason === "host_starting"
                    ? "助手还在载入当前模型，请稍后重试。" : "测试消息未收到回复，请检查模型服务是否运行。";
            setTestResult({ selected, success: false, detail: agentAssistantFailureText(reason, fallback) });
        } finally {
            setTesting(false);
        }
    }

    return <>
        <header className="ai-connect-heading">
            <Link className="ai-connect-back" to={back}><ArrowLeft size={15} /> 返回剪辑</Link>
            <h1>连接 AI</h1>
            <p>在这里选剪辑助手，回到剪辑页就能用。</p>
        </header>
        <div className="ai-connect-options">
            <section className="ai-connect-panel" aria-labelledby="ai-connect-codex-title">
                <div className="ai-connect-panel-heading">
                    <div className="ai-connect-symbol ai-connect-symbol--codex"><ModelLogo icon="OpenAI" size={21} color /></div>
                    <div><h2 id="ai-connect-codex-title">本机 Codex（全局默认）</h2><p>复用这台电脑上已经登录的官方 Codex，免配置 API。</p></div>
                </div>
                <div className="ai-connect-status" role="status">
                    <ConnectionState message={codexMessage} />
                    {desktop && <Button size="small" type="text" icon={<RefreshCw size={14} />} loading={codex.isFetching} onClick={() => void codex.refetch()}>重新检测</Button>}
                </div>
                <p className="ai-connect-codex-scope">
                    {codexIsDefault
                        ? "当前全工作台已默认使用本机 Codex，涵盖日常剪辑对话、口播精剪、Vlog 编导、策划拍摄单与成片质检。"
                        : "点击下方即可把本机 Codex 设为全局默认剪辑引擎，无需再依赖 Ollama 或其他 API。"}
                </p>
                <div className="ai-connect-actions">
                    {codex.data?.state === "ready" && !codexIsDefault && <Button type="primary" size="small" onClick={selectCodexDefault}>设为全局默认引擎</Button>}
                    {codex.data?.state === "ready" && <Link className="ai-connect-action" data-emphasis="primary" to={editLink}>直接去剪辑 <ArrowRight size={15} /></Link>}
                    {codex.data?.state === "sign-in-required" && <a href="https://developers.openai.com/codex/auth" target="_blank" rel="noreferrer" className="ai-connect-action"><Terminal size={15} /> 登录说明</a>}
                    {codex.data?.state === "missing" && <a href="https://developers.openai.com/codex/cli" target="_blank" rel="noreferrer" className="ai-connect-action"><Terminal size={15} /> 安装官方 Codex</a>}
                </div>
            </section>
            <section className="ai-connect-panel" aria-labelledby="ai-connect-assistant-title">
                <div className="ai-connect-panel-heading">
                    <div className="ai-connect-symbol"><MessagesSquare aria-hidden="true" size={20} /></div>
                    <div><h2 id="ai-connect-assistant-title">备用 API / 本地模型（可选）</h2><p>仅当你不想使用本机 Codex 时需要配置。</p></div>
                </div>
                <div className="ai-connect-status" role="status">
                    <ConnectionState message={hostMessage} />
                    <Button size="small" type="text" icon={<RefreshCw size={14} />} loading={host.isFetching} onClick={() => void host.refetch()}>刷新</Button>
                </div>
                {(options.length > 0 || canTest) && <div className="ai-connect-current">
                    {options.length > 0 && <label>
                        <span>备用模型</span>
                        <Select aria-label="当前助手模型" value={pendingModel || (selected && options.some(option => option.value === selected) ? selected : undefined)}
                            options={options} placeholder={oldSelection ? "重新选择助手模型" : "选择已添加的模型"} loading={Boolean(pendingModel)}
                            disabled={Boolean(pendingModel) || testing} showSearch={{ optionFilterProp: "label" }} onChange={value => void saveAssistantModel(value)} />
                    </label>}
                    {canTest && <div className="ai-connect-test">
                        <Button disabled={Boolean(pendingModel || unsavedModel)} loading={testing} onClick={() => void checkAssistant()}>发送测试消息</Button>
                        <p role="status" className={receipt?.success === false ? "ai-connect-feedback" : undefined}>{testing ? "正在等当前助手回复…" : receipt?.detail || "测试会发送一条短消息，可能计入所用模型的额度。"}</p>
                    </div>}
                </div>}
                {unsavedModel && <div role="alert"><p className="ai-connect-feedback">模型选择还没保存，请重试。</p><Button size="small" onClick={() => void saveAssistantModel(unsavedModel)}>重试保存</Button></div>}
                <div className="ai-connect-actions">
                    {customChannelsEnabled && <Link className="ai-connect-action" to={deepseek}>连接 DeepSeek <ArrowRight size={15} /></Link>}
                    <Link className="ai-connect-action" to={settings}>管理 API 模型 <ArrowRight aria-hidden="true" size={14} /></Link>
                </div>
            </section>
            <section className="ai-connect-panel ai-connect-panel--wide" aria-labelledby="ai-connect-seedance-title">
                <div className="ai-connect-panel-heading">
                    <div className="ai-connect-symbol"><ModelLogo icon="Volcengine" size={21} color /></div>
                    <div>
                        <h2 id="ai-connect-seedance-title">Seedance 2.0 · AI 生图与 AI 生视频（可选多模态能力）</h2>
                        <p>连接火山方舟 Seedance 2.0 / Seedream 或任意第三方生图/生视频通道，缺镜头、要首尾帧参考图时剪辑导演自动调用。</p>
                    </div>
                </div>
                <div className="ai-connect-status" role="status">
                    <ConnectionState message={seedanceMessage} />
                </div>
                <div className="ai-connect-actions">
                    <Button type="primary" size="small" icon={<Sparkles size={14} />} onClick={() => setSeedanceOpen(true)}>
                        {hasVideoModel || hasImageModel ? "修改 Seedance 2.0 / Seedream 连接" : "一键连接 Seedance 2.0 / Seedream"}
                    </Button>
                    <Link className="ai-connect-action" to={videoSettings}><Film size={14} aria-hidden="true" /> 管理 AI 生视频模型 <ArrowRight size={14} /></Link>
                    <Link className="ai-connect-action" to={imageSettings}><ImagePlus size={14} aria-hidden="true" /> 管理 AI 生图模型 <ArrowRight size={14} /></Link>
                </div>
            </section>
            <section className="ai-connect-panel ai-connect-panel--wide" aria-labelledby="ai-connect-wechat-title">
                <div className="ai-connect-panel-heading">
                    <div className="ai-connect-symbol"><Download aria-hidden="true" size={20} /></div>
                    <div>
                        <h2 id="ai-connect-wechat-title">微信视频号下载与文案提取（jiamu-wechat-channels-downloader-skill）</h2>
                        <p>内置 MIT 开源视频号抓取引擎：搜索关键词 → 选择视频 → 自动下载解密直入素材池 → 提取完整文案正文。</p>
                    </div>
                </div>
                <div className="ai-connect-status" role="status">
                    <ConnectionState message={wechatMessage} />
                    <Button size="small" type="text" icon={<RefreshCw size={14} />} loading={wechat.isFetching} onClick={() => void wechat.refetch()}>刷新</Button>
                </div>
                <div className="ai-connect-actions">
                    <Button type="primary" size="small" icon={<Download size={14} />} onClick={() => setWechatOpen(true)}>
                        {wechat.data?.tikhubConfigured ? "修改 TikHub / DashScope 密钥" : "一键配置视频号密钥"}
                    </Button>
                    <a href="https://github.com/jiamuAi/jiamu-wechat-channels-downloader-skill" target="_blank" rel="noreferrer" className="ai-connect-action">
                        查看 GitHub 开源仓库 <ArrowRight size={14} />
                    </a>
                </div>
            </section>
        </div>
        <SeedanceQuickConnect open={seedanceOpen} onClose={() => setSeedanceOpen(false)} />
        <WechatChannelsQuickConnect
            open={wechatOpen}
            status={wechat.data}
            onClose={() => setWechatOpen(false)}
            onSaved={() => {
                setWechatOpen(false);
                void wechat.refetch();
            }}
        />
    </>;
}

function ConnectionState({ message }: { message: ConnectionMessage }) {
    return <div className="ai-connect-state" data-tone={message.tone}>
        <strong>{message.label}</strong><p>{message.detail}</p>
    </div>;
}
