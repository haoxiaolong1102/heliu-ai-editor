import { useState } from "react";
import { Alert, Form, Input } from "antd";

import { AppModal } from "@/components/ui/product/app-modal";
import { saveWechatChannelsCredentials, type WechatChannelsStatus } from "@/services/api/edit-projects";

export function WechatChannelsQuickConnect({
    open,
    status,
    onClose,
    onSaved,
}: {
    open: boolean;
    status?: WechatChannelsStatus;
    onClose: () => void;
    onSaved?: (next: WechatChannelsStatus) => void;
}) {
    const [tikhubKey, setTikhubKey] = useState("");
    const [dashscopeKey, setDashscopeKey] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    const canSubmit = Boolean(tikhubKey.trim() || dashscopeKey.trim() || status?.tikhubConfigured);

    const save = async () => {
        if (!canSubmit || saving) return;
        setSaving(true);
        setError("");
        try {
            const next = await saveWechatChannelsCredentials({
                ...(tikhubKey.trim() ? { tikhubApiKey: tikhubKey.trim() } : {}),
                ...(dashscopeKey.trim() ? { dashscopeApiKey: dashscopeKey.trim() } : {}),
            });
            setTikhubKey("");
            setDashscopeKey("");
            if (onSaved) onSaved(next);
            else onClose();
        } catch (err) {
            const detail = err instanceof Error ? err.message : "保存视频号密钥失败，请重试。";
            setError(detail);
        } finally {
            setSaving(false);
        }
    };

    return (
        <AppModal
            open={open}
            centered
            title="连接微信视频号下载与文案提取（开源 Skill）"
            okText="保存密钥（600 私有权限）"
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
                基于开源 <code>jiamu-wechat-channels-downloader-skill</code>（MIT）：密钥将仅保存在本机 <code>~/.config/wechat-single-video/credentials.json</code>（<code>600</code> 权限）。配置后，在剪辑对话框直接说「搜视频号关键词并下载解密提取文案」，视频自动解密进入素材池并回复完整文案。
            </p>
            <Form layout="vertical" requiredMark={false} disabled={saving} onFinish={() => void save()}>
                <Form.Item
                    label="TikHub API Key（必填，用于视频号搜索与直链获取）"
                    extra={
                        <a
                            href="https://user.tikhub.io/register?ref=S6u7Gung"
                            target="_blank"
                            rel="noreferrer"
                            className="underline"
                        >
                            在默认浏览器打开 TikHub 注册/获取 API 密钥 ↗
                        </a>
                    }
                >
                    <Input.Password
                        aria-label="TikHub API Key"
                        autoComplete="new-password"
                        autoFocus
                        placeholder={status?.tikhubConfigured ? "已保存密钥，留空则沿用现有 TikHub Key" : "粘贴 TikHub API 密钥"}
                        value={tikhubKey}
                        onChange={e => { setTikhubKey(e.target.value); setError(""); }}
                    />
                </Form.Item>
                <Form.Item
                    label="阿里云 DashScope API Key（可选，云端语音转写）"
                    extra={
                        <>
                            不填也能直接下载解密视频，并用合流内置本机离线转写提取文案；需要更快云端智能分段可前往{" "}
                            <a href="https://dashscope.aliyun.com" target="_blank" rel="noreferrer" className="underline">
                                阿里云百炼 DashScope ↗
                            </a>
                        </>
                    }
                >
                    <Input.Password
                        aria-label="阿里云 DashScope API Key"
                        autoComplete="new-password"
                        placeholder={status?.dashscopeConfigured ? "已保存密钥，留空则沿用现有 DashScope Key" : "sk-...（可选）"}
                        value={dashscopeKey}
                        onChange={e => { setDashscopeKey(e.target.value); setError(""); }}
                    />
                </Form.Item>
            </Form>
            {error && <Alert type="error" showIcon message={error} />}
        </AppModal>
    );
}
