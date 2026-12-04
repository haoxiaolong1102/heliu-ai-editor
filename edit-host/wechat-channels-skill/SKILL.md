---
name: jiamu-wechat-channels-downloader-skill
version: 2.10.1
description: 视频号单条视频：搜索关键词 → 选择视频 → 下载、解密、转写和智能分段。当用户需要下载单条视频号视频、提取视频文案时使用。
---

# 视频号单条视频抓取+转写

通过搜索关键词获取视频号视频，自动完成下载、解密、转写、智能分段。

## 环境要求

- Node.js **18+**（脚本用到 fetch / Blob / AbortSignal）
- curl（macOS / Linux / Win10+ 自带）
- git（首次自动安装解密服务时需要）
- FFmpeg 优先使用系统现有版本，缺失时自动安装到用户级共享目录

首次安装后直接运行 `node scripts/setup.mjs`，不要求用户逐项确认。它会优先验证系统 FFmpeg，必要时安装到 `~/.local/share/wechat-channel-tools/ffmpeg/`，并安装共享解密服务及 Playwright Chromium。即使未预先运行安装器，下载转写流程发现 FFmpeg 缺失时也会自动补装。

## 配置密钥

密钥放在私有凭据文件 `~/.config/wechat-single-video/credentials.json`（权限 600）：

```json
{ "tikhub_api_key": "...", "dashscope_api_key": "..." }
```

也可以用环境变量 `TIKHUB_API_KEY` / `DASHSCOPE_API_KEY` 覆盖。详细教程见 `API_CONFIG.md`。

## 架构：两个独立脚本

### 脚本一：搜索视频
```bash
cd <本 skill 目录>
node scripts/search-videos.mjs "Claude封号"
```
输出 JSON：`{ success, keyword, count, results: [{ index, export_id, title, nickname }] }`

AI 把结果展示给用户，用户在聊天里选第几条。

### 脚本二：下载选中的视频
```bash
node scripts/download-video.mjs --export-id "export/UzFfBgAAxxx"
```

可选参数：`--no-cover`（跳过封面）、`--no-transcribe`（跳过转写）

脚本结束时读取终端中的 `RESULT_JSON`，取得 `transcript_markdown_path`。只要执行了转写且该路径不为空，必须立即读取 Markdown 文件，并在聊天框直接回复完整文案正文；不能只回复保存路径、让用户自己打开文件，也不能擅自改写成摘要。正文超过单条消息承载范围时，按原顺序分段连续发送。若返回无语音或转写失败，如实说明状态和错误，不编造文案。

## 输出

默认输出目录 `~/Desktop/wechat-videos/single_<作者>/`（可用环境变量 `WECHAT_SINGLE_VIDEO_OUTPUT_DIR` 改到任意目录）：

```
<输出目录>/single_<作者>/
├── <日期>_<时长>_<标题>.mp4              ← 加密视频
├── <日期>_<时长>_<标题>_decrypted.mp4    ← 解密视频
├── <日期>_<时长>_<标题>_cover.jpg         ← 封面图
├── single_<日期>_<标题>.json             ← 完整元数据
└── single_<日期>_<标题>.md               ← 文案（含统计表+智能分段）
```

## 解密服务（自动安装）

视频号下载的视频是加密的。首次使用时自动把已审核的开源解密服务安装到 `~/.local/share/wechat-channel-tools/WeChat-Channels-Video-File-Decryption/api-service`，无需用户额外确认。安装器固定审核提交，校验源码身份，安装 npm 依赖和 Chromium，并在发送视频前真实验证服务身份与 WASM。已有旧安装会自动复用；自定义位置使用 `WECHAT_DECRYPT_SERVICE_DIR`。详细排障见 `API_CONFIG.md`。

## 规则

- **转写完成后必须把完整文案正文直接发到聊天框，本地文件路径只能作为补充信息**
- **操作完成后输出耗时和费用统计**
- 视频下载链接有效期约 48 小时
- 搜索链路通过公开接口的 `export_id` 获取详情，不涉及个人账号绑定的分享链接，无风控风险
