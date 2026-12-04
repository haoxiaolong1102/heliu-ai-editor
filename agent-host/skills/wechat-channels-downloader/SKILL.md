---
name: wechat-channels-downloader
description: 视频号单条视频搜索、下载、自动解密、文案提取与直接入池剪辑。用户要求搜视频号视频、下载微信视频号素材、拆解视频号爆款文案或导入视频号参考片时使用。
metadata:
  displayName: 视频号抓取 Bot · jiamu-wechat-channels-downloader
  version: 2.10.1
  license: MIT
  upstream: https://github.com/jiamuAi/jiamu-wechat-channels-downloader-skill
---

# 视频号单条视频抓取 + 解密 + 文案提取规范

基于开源项目 `jiamuAi/jiamu-wechat-channels-downloader-skill`（MIT，v2.10.1）原生集成到合流剪辑工作台。

## 标准两步工作流（严禁跳过用户选片！）

### 第一步：关键词搜索候选列表
1. 调用 `edit_wechat_channels_search(keyword=...)` 搜索微信视频号公开视频。
2. 将返回的候选列表（序号 `index`、作者 `nickname`、标题/简介 `title`/`desc`）清晰列给用户，请用户回复要下载第几条（若用户已明确指定「直接下第一条 / 帮我下某某作者那条」可直接继续）。
3. 若返回缺少 `TikHub API Key`，清晰引导用户点击左侧 **「连接 AI → 视频号下载与文案提取」** 一键填入密钥（自动按 `600` 权限写入 `~/.config/wechat-single-video/credentials.json`）。

### 第二步：下载、自动解密、提取文案并直入素材池
1. 拿到目标视频的 `export_id` 后，调用 `edit_wechat_channels_download(exportId=..., transcribe=true, cover=true)`。
2. 工具会自动：
   - 拉取视频号详情与高速下载链接；
   - 下载并自动启动共享解密服务完成 MP4 解密；
   - 将**解密后的可播放 MP4** 与封面图直接导入当前工程「素材池」；
   - 若用户配置了 DashScope Key，自动完成语音转写与智能分段；若未配置 DashScope Key，立即补调本机离线转写 `edit_transcribe(file=...)` 提取完整逐字稿，零中断！
3. **文案回复硬性铁律（源自上游 SKILL.md）**：
   - 只要拿到了 `transcriptMarkdown`（或离线转写正文），**必须把完整文案正文直接回复到聊天框中**，绝不能只丢一个本地文件路径让用户自己找文件，也不能擅自缩水成 2 句摘要！
   - 若正文极长，按原顺序分段完整发出，并附上本地桌面备份路径与工程素材池路径，方便用户直接拖上时间线或继续让导演做爆款拆解/二创剪辑。
