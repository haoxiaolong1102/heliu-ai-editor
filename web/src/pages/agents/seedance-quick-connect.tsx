import { useRef, useState } from "react";
import { Alert, Form, Input } from "antd";

import { AppModal } from "@/components/ui/product/app-modal";
import { defaultModelCapabilityConfig } from "@/lib/model-capabilities";
import { MODEL_SERVICE_PRESETS } from "@/lib/model-service-presets";
import { assertUserScope, captureUserScope } from "@/lib/user-scope-guard";
import { flushModelConfig, getModelConfigPersistenceState } from "@/services/model-config-repository";
import { createModelChannel, useConfigStore, type ModelChannel } from "@/stores/use-config-store";

export const DEFAULT_SEEDANCE_VIDEO_MODEL = "doubao-seedance-2-0-pro";
export const DEFAULT_SEEDREAM_IMAGE_MODEL = "doubao-seedream-4-0";

const arkPreset = MODEL_SERVICE_PRESETS.find(({ id }) => id === "ark")!;

export function buildSeedanceArkChannel(
    channels: ModelChannel[],
    apiKey: string,
    videoModelId: string,
    imageModelId: string,
): ModelChannel {
    const cleanKey = apiKey.trim();
    const cleanVideo = videoModelId.trim();
    const cleanImage = imageModelId.trim();
    const existing = channels.find(
        item =>
            item.scope !== "system" &&
            item.baseUrl.replace(/\/+$/, "") === arkPreset.baseUrl.replace(/\/+$/, ""),
    );

    const nextModels = new Set<string>(existing?.models || []);
    if (cleanVideo) nextModels.add(cleanVideo);
    if (cleanImage) nextModels.add(cleanImage);

    const filteredProfiles = (existing?.modelProfiles || []).filter(
        profile => profile.model !== cleanVideo && profile.model !== cleanImage,
    );

    if (cleanVideo) {
        filteredProfiles.push({
            model: cleanVideo,
            displayName: cleanVideo === DEFAULT_SEEDANCE_VIDEO_MODEL ? "Seedance 2.0 Pro" : `Seedance · ${cleanVideo}`,
            capability: "video",
            protocol: "volcengine-ark-video",
            capabilityConfig: defaultModelCapabilityConfig("volcengine-ark-video", cleanVideo),
        });
    }
    if (cleanImage) {
        filteredProfiles.push({
            model: cleanImage,
            displayName: cleanImage === DEFAULT_SEEDREAM_IMAGE_MODEL ? "Seedream 4.0 生图" : `AI 生图 · ${cleanImage}`,
            capability: "image",
            protocol: "volcengine-ark-image",
            capabilityConfig: defaultModelCapabilityConfig("volcengine-ark-image", cleanImage),
        });
    }

    return createModelChannel({
        ...existing,
        name: existing?.name || "火山方舟 · Seedance 2.0",
        baseUrl: arkPreset.baseUrl,
        apiKey: cleanKey || existing?.apiKey || "",
        apiFormat: arkPreset.apiFormat,
        enabled: true,
        models: Array.from(nextModels),
        modelProfiles: filteredProfiles,
    });
}

export function SeedanceQuickConnect({
    open,
    onClose,
    onConnected,
}: {
    open: boolean;
    onClose: () => void;
    onConnected?: () => void;
}) {
    const channels = useConfigStore(state => state.config.channels || []);
    const existingArk = channels.find(
        item => item.scope !== "system" && item.baseUrl.replace(/\/+$/, "") === arkPreset.baseUrl.replace(/\/+$/, ""),
    );
    const existingVideo = existingArk?.modelProfiles?.find(p => p.capability === "video")?.model || DEFAULT_SEEDANCE_VIDEO_MODEL;
    const existingImage = existingArk?.modelProfiles?.find(p => p.capability === "image")?.model || DEFAULT_SEEDREAM_IMAGE_MODEL;

    const [apiKey, setApiKey] = useState("");
    const [videoModel, setVideoModel] = useState(existingVideo);
    const [imageModel, setImageModel] = useState(existingImage);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const mountScope = useRef(captureUserScope());

    const canSubmit = Boolean((apiKey.trim() || existingArk?.hasApiKey || existingArk?.apiKey) && (videoModel.trim() || imageModel.trim()));

    const save = async () => {
        if (!canSubmit || saving) return;
        setSaving(true);
        setError("");
        try {
            assertUserScope(mountScope.current);
            const { config: latest, replaceConfig } = useConfigStore.getState();
            const nextChannel = buildSeedanceArkChannel(latest.channels || [], apiKey, videoModel, imageModel);
            const nextChannels = [
                ...(latest.channels || []).filter(item => item.id !== nextChannel.id),
                nextChannel,
            ];
            const cleanVideo = videoModel.trim();
            const cleanImage = imageModel.trim();
            replaceConfig({
                ...latest,
                channels: nextChannels,
                ...(cleanVideo ? { videoModel: cleanVideo } : {}),
                ...(cleanImage ? { imageModel: cleanImage } : {}),
            });
            await flushModelConfig();
            assertUserScope(mountScope.current);
            const persisted = getModelConfigPersistenceState();
            if (persisted.status === "error" || persisted.dirty) {
                throw new Error("配置未能成功保存，请重试。");
            }
            if (onConnected) onConnected();
            else onClose();
        } catch (failure) {
            const detail = failure instanceof Error ? failure.message : "保存 Seedance 2.0 配置失败，请重试。";
            setError(apiKey.trim() ? detail.replaceAll(apiKey.trim(), "[已隐藏]") : detail);
        } finally {
            setSaving(false);
        }
    };

    return (
        <AppModal
            open={open}
            centered
            title="连接 Seedance 2.0（AI 生图 & AI 生视频）"
            okText="保存并启用"
            cancelText="取消"
            onOk={() => void save()}
            onCancel={onClose}
            confirmLoading={saving}
            okButtonProps={{ disabled: !canSubmit }}
            cancelButtonProps={{ disabled: saving }}
            keyboard={!saving}
            closable={!saving}
        >
            <p className="mb-4 text-sm text-foreground/70">
                接入火山方舟 Ark API 后，剪辑导演可在需要补镜、首尾帧参考图或即梦 Seedance 2.0 短片镜头时自动调用生图与生视频，生成结果直接进入当前工程素材池。
            </p>
            <Form layout="vertical" requiredMark={false} disabled={saving} onFinish={() => void save()}>
                <Form.Item
                    label="火山方舟 API Key"
                    extra={
                        <a href="https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey" target="_blank" rel="noreferrer">
                            前往火山方舟控制台获取 API Key ↗
                        </a>
                    }
                >
                    <Input.Password
                        aria-label="火山方舟 API Key"
                        autoComplete="new-password"
                        autoFocus
                        placeholder={existingArk?.hasApiKey ? "已保存密钥，留空则沿用现有密钥" : "填写火山方舟 ARK_API_KEY"}
                        value={apiKey}
                        onChange={event => { setApiKey(event.target.value); setError(""); }}
                    />
                </Form.Item>
                <Form.Item
                    label="AI 生视频模型（Seedance 2.0 模型名或推理接入点 ep-...）"
                    extra="支持 Seedance 2.0 全模态参考（@图片1~9 / @视频1~3 / @音频1~3，最长 15 秒）"
                >
                    <Input
                        value={videoModel}
                        placeholder="例如：doubao-seedance-2-0-pro 或 ep-xxxxxxxx"
                        onChange={event => { setVideoModel(event.target.value); setError(""); }}
                    />
                </Form.Item>
                <Form.Item
                    label="AI 生图模型（Seedream，可选）"
                    extra="用于为 Seedance 生成角色定妆照、首尾帧锚点图与高点击封面；不需要可留空"
                >
                    <Input
                        value={imageModel}
                        placeholder="例如：doubao-seedream-4-0 或 ep-xxxxxxxx"
                        onChange={event => { setImageModel(event.target.value); setError(""); }}
                    />
                </Form.Item>
            </Form>
            {error ? <Alert className="mt-3" type="error" showIcon title={error} /> : null}
        </AppModal>
    );
}
