# 📹 jiamu-wechat-channels-downloader-skill — 视频号视频下载 + 文案提取 Skill

一个给 **AI 助手（OpenClaw / Codex / WorkBuddy / Claude Code 等）** 使用的 **Skill**：安装之后，你的 AI 就学会了「下载微信视频号视频、提取完整文案」这个技能。

你只需要像聊天一样告诉它**你想要哪条视频**（比如给它标题或关键词线索），它会自动完成**定位视频 → 下载 → 解密 → 语音转文字 → 智能分段**，把完整文案直接发到你的聊天框。

## ✨ 功能特性

| 能力 | 说明 |
|------|------|
| 🔍 关键词搜索 | 通过搜索接口查找视频号视频，无风控风险 |
| 📥 下载 + 自动解密 | 视频号视频是加密流，Skill 内置解密服务自动处理，首次使用自动安装 |
| 🎙️ 语音转文字 | 基于阿里云 DashScope **Fun-ASR** 模型，高精度中文转写 |
| ✂️ 智能分段 | 按句间停顿 + 口语标记词（首先 / 其次 / 所以 / 但是…）自动切分自然段落 |
| 📊 完整输出 | 统计表（点赞/转发/评论/收藏/字数）+ 封面图 + 完整元数据 JSON + Markdown 文案 |
| 💰 费用透明 | 每次操作结束自动输出耗时与费用统计 |
| 🔒 密钥安全 | API Key 存放在 `~/.config` 私有目录（权限 600），不进代码库 |

## 🚀 安装（一句话）

把下面这句话复制给你的 AI 助手：

```text
帮我安装这个 Skill：https://github.com/jiamuAi/jiamu-wechat-channels-downloader-skill
```

不管你的 AI 是 **OpenClaw、Codex、WorkBuddy 还是 Claude Code**，它都会自己完成下载和安装。装完重启会话（或 `openclaw gateway restart`），AI 就学会这个技能了。

## 💬 怎么用（直接跟 AI 聊天）

装完之后**不用记任何命令**，像聊天一样对你的 AI 说：

> 「视频号里有个视频，标题大概是『Claude封号』，帮我把它的文案提取出来发给我」

这个 Skill 的用途是：**把某一条具体视频号视频的内容变成文字**（适合文案学习、内容分析、素材收集）。AI 会这样帮你完成：

1. 根据你给的线索（标题 / 关键词 / 内容特征）在视频号里**定位到那条具体视频**，把结果展示给你
2. 你回一句「对，就是第 3 条」确认
3. AI 自动下载 → 解密 → 转写 → 智能分段
4. 把**完整文案正文**直接发到聊天框（同时视频、封面、文案文件也会保存到本地）

第一次使用如果遇到依赖缺失（比如 FFmpeg、解密服务），AI 会自动完成安装，不需要你操作。你也可以说「只把文案发到聊天框（视频仍会保存到本地）」或「只下载，不用转文字」。

## 🔑 第一次使用：准备 2 个 API Key

跟 AI 说一句「**帮我配置视频号下载的密钥**」，AI 会引导你完成。你需要提前申请两个 API Key；申请 Key 本身免费，实际调用费用见下方「费用说明」：

| 服务 | 用途 | 申请地址 |
|------|------|----------|
| **TikHub** | 视频号搜索 | [注册](https://user.tikhub.io/register?ref=S6u7Gung)（新用户送额度） |
| **DashScope 阿里云** | 语音转文字 | [百炼控制台](https://dashscope.aliyun.com)（新用户每月免费转写额度） |

密钥只保存在你自己电脑的私有目录（`~/.config/wechat-single-video/credentials.json`，权限 600），不会进入代码库。
申请图文教程见 [`API_CONFIG.md`](API_CONFIG.md)。

## 🤖 它是怎么工作的（Skill 的机制）

这个 Skill 由两部分组成：

1. **`SKILL.md`** — 给 AI 助手的「使用说明书」。AI 读完就知道：搜索视频用什么命令、用户选了第几条后怎么下载、转写完成后必须把完整文案正文直接发回聊天框（而不是只给文件路径）。
2. **`scripts/`** — 两个独立 Node.js 脚本，负责实际干活：

```bash
# 脚本一：搜索定位视频（根据关键词/线索找到具体那条视频）
node scripts/search-videos.mjs "Claude封号"

# 脚本二：下载选中的视频（下载 + 解密 + 转写 + 分段一条龙）
node scripts/download-video.mjs --export-id "export/UzFfBgAAxxx"
```

脚本二可选参数：`--no-cover`（跳过封面）、`--no-transcribe`（只下载不转写）。
脚本结束后输出一行 `RESULT_JSON`，包含 `transcript_markdown_path`（文案文件路径）。

## 📂 输出说明

默认输出目录为 `~/Desktop/wechat-videos/single_<作者>/`，可通过环境变量指定：

```bash
export WECHAT_SINGLE_VIDEO_OUTPUT_DIR="$HOME/Downloads/wechat-videos"
```

```
single_<作者>/
├── <日期>_<时长>_<标题>.mp4              ← 加密视频（原样保留）
├── <日期>_<时长>_<标题>_decrypted.mp4    ← 解密后的视频
├── <日期>_<时长>_<标题>_cover.jpg         ← 封面图
├── single_<日期>_<标题>.json             ← 完整元数据（含句子级时间戳）
└── single_<日期>_<标题>.md               ← 文案：统计表 + 智能分段正文
```

## 🔓 解密服务（自动安装，无需手动操作）

视频号下载的视频是加密的，首次运行自动完成：

1. 从开源仓库安装已审核的解密服务 → `~/.local/share/wechat-channel-tools/WeChat-Channels-Video-File-Decryption/api-service`
2. `npm install` 安装依赖
3. `npx playwright install chromium` 安装浏览器（约 150MB）

每次运行使用随机本机端口启动专用进程，发送视频前验证包名、版本、运行引擎和 WASM，用毕自动回收。自定义安装位置可设置 `WECHAT_DECRYPT_SERVICE_DIR`。

## 💰 费用说明

| 环节 | 费用 |
|------|------|
| 搜索 / 获取详情 | TikHub ≈ $0.01 / 次 |
| 下载 / 解密 / 封面 | 免费 |
| 上传 OSS | 免费 |
| 语音转写 | DashScope Fun-ASR ¥0.00022/秒（按实际音频时长） |

## 📦 项目结构

```
jiamu-wechat-channels-downloader-skill/
├── SKILL.md                    # Skill 核心：AI 助手的「使用说明书」
├── scripts/
│   ├── setup.mjs               # 一键安装器（FFmpeg / 解密服务 / Chromium）
│   ├── search-videos.mjs       # 脚本一：关键词搜索视频号视频
│   ├── download-video.mjs      # 脚本二：下载 + 解密 + 转写 + 智能分段
│   ├── load-credentials.mjs    # 凭据加载（环境变量 > 私有凭据文件）
│   ├── decrypt-service.mjs     # 解密服务进程管理
│   ├── decrypt-runtime.mjs     # 解密运行时（包名/版本/WASM 校验）
│   ├── ffmpeg-runtime.mjs      # FFmpeg 解析与安装
│   └── stats-tracker.mjs       # 耗时与费用统计
├── tests/                      # 单元测试（node --test）
├── API_CONFIG.md               # API Key 申请图文教程
├── package.json
└── README.md
```

## 🧪 运行测试

```bash
npm test
```

## ❓ 常见问题

| 现象 | 原因 / 解决 |
|------|------|
| `缺少必要凭据` | API Key 没配置好（跟 AI 说「帮我配置视频号下载的密钥」） |
| 搜索结果为空 | 换个更常用的关键词 |
| 解密失败 | 检查端口冲突；或首次安装未完成 |
| 转写 `无语音内容` | 视频本身没有有效语音（纯音乐/字幕） |
| npm 或 FFmpeg 自动安装失败 | 确认网络可访问 npm/GitHub，重新运行 `node scripts/setup.mjs` |

## ⚠️ 免责声明

- 视频下载链接有效期约 **48 小时**，拿到链接请尽快下载
- 本项目仅用于**个人学习、内容分析**等合法用途，请尊重原作者版权
- 请遵守微信视频号、TikHub、DashScope 等相关平台和服务的使用条款
- 本项目是非官方第三方工具，与微信及上述服务不存在隶属、合作或背书关系；功能可用性可能受上游接口和平台变化影响

## 📄 开源许可

本项目基于 **MIT License** 开源（见 [`LICENSE`](LICENSE)），版权人：佳木 &lt;dukecuic@gmail.com&gt;。

---

⭐ 如果这个 Skill 对你有帮助，欢迎 Star 支持！也欢迎提交 Issue 和 PR。
