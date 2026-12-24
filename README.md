<div align="center">

<img src="docs/screenshots/heliu-logo.png" width="92" alt="合流 AI 剪辑" />

# 合流 AI 剪辑 · Heliu AI Editor

**简体中文** · [English](README.en.md) · [合流官网 heliuai.com](https://heliuai.com/?utm_source=github&utm_medium=readme&utm_campaign=heliu_ai_editor)

把散落的口播、录屏和补拍镜头剪成一条片子。AI 导演可以先建议顺序，你在时间线上决定保留哪一刀。

**[下载 macOS 版](https://github.com/haoxiaolong1102/heliu-ai-editor/releases/latest)** · [观看 2.0 演示（MP4）](https://github.com/haoxiaolong1102/heliu-ai-editor/releases/download/v2.0.0/Heliu-AI-Editor-v2.0.0-Intro-1080p60.mp4) · [报告问题](https://github.com/haoxiaolong1102/heliu-ai-editor/issues)

Apple 芯片 Mac（arm64） · 本地优先 · Remotion 4 × FredTalk 2.5 · [MIT](LICENSE)

</div>

<p align="center">
  <img src="docs/screenshots/heliu-v2-nle.png" width="100%" alt="合流剪辑工作台，预览、素材、字幕与多轨时间线" />
</p>

## 先剪一条 30 秒的产品演示

假设你录了两分钟操作，另有一段口播和三个补拍镜头。可以先给观众看结果，再解释怎么做到。这个流程也适合做课程、功能更新和短视频。

1. **导入素材。** 新建项目，拖入录屏、口播和补拍。先保留原文件，适合用副本练手。
2. **定下第一版。** 手动把结果镜头拖到开头，或在「连接 AI」配置可用模型，给剪辑导演下面这段要求。
3. **检查粗剪。** 逐项确认画幅、动效风格、配乐和失误片段的处理方式。回到时间线听切口、校对产品名和数字，再看字幕有没有挡住操作按钮。
4. **选择交付方式。** 自己发布就导出 MP4，给搭档继续剪可以交剪映草稿或 Remotion 工程。先试导一小段，确认对方能打开、字体和素材都齐全。

> 剪一版 30 秒横屏演示。前 3 秒先放完成后的效果，接着只保留两个关键操作。删掉等待和口误，保留我的原声。给关键按钮加简短字幕。先让我看粗剪，等我确认再导出。

<p align="center">
  <img src="docs/screenshots/heliu-v2-home.png" width="100%" alt="合流 AI 剪辑首页和项目入口" />
</p>

## 下载安装

[GitHub Releases](https://github.com/haoxiaolong1102/heliu-ai-editor/releases) 提供 Apple 芯片 Mac 安装盘。v2.1.0 的中文附件标签为「合流剪辑工作台_macOS_安装包.dmg」，下载文件名可能显示为 [_macOS_.dmg](https://github.com/haoxiaolong1102/heliu-ai-editor/releases/download/v2.1.0/_macOS_.dmg)。此版本没有 Windows 或 Intel Mac 安装包。

打开 DMG，把「合流剪辑工作台」拖进「应用程序」。如 macOS 提示无法验证开发者，请先核对发布来源并阅读 [Apple 的安全提示](https://support.apple.com/zh-cn/102445)。文件异常或来源不明时停止安装。

<details>
<summary>核对 v2.1.0 安装盘的 SHA-256</summary>

在下载文件所在目录运行下面的命令。若文件名不同，替换成实际名称。

```sh
shasum -a 256 "_macOS_.dmg"
```

仅 v2.1.0 的上述 DMG 对应以下 GitHub 发布摘要。其他版本请查看对应的发布记录。

```text
f81407f1bfcdd42cd8cf0cdeb92f810c2cac0c80398154f8d5871ce33abd401a
```

</details>

## 怎么选功能

| 想做什么 | 可以用什么 |
| --- | --- |
| 理清乱序素材 | 导演可抽帧分析、建议排序和标记失误镜头，确认后再继续。 |
| 改善远距离录音 | 试听 `studio-close` 降噪和去混响，对比原声，再决定是否使用音量归一化。 |
| 让画面讲清楚重点 | 用 Apple Vision 辅助避开人脸，用内置浏览器截取有权使用的网页画面，在 V2 轨叠加解释卡。 |
| 做可修改的动效 | 选用 FredTalk 2.5、EVA 或 Renoise 样式，也能用 React 19 和 Remotion 4 编写 TSX 动效。 |
| 交付不同版本 | 导出 1080p 或 4K MP4、剪映草稿、Remotion React 源码、SRT 字幕或工作台工程存档。分辨率和预览流畅度受素材、设备及效果复杂度影响。 |

<details>
<summary>查看 14 项 Bot 分工与动效细节</summary>

- **剪辑导演**负责审阅方案、协调技能，支持调整技能偏好并恢复原版。
- **8 项剪辑技能**包括引擎、净口、字幕、高光切片、参考片分析、双语译制、配乐和短片导演。
- **2 项风格技能**包括 FredTalk 2.5 全片制作和 Renoise 动效。
- **3 项可选扩展**包括 Seedance 视频、分镜参考图和微信视频号素材检索。

v2.1.0 发布说明列出 8 套 FredTalk 场景（OP05、109-02、102-03、HD02、EX08、109-05、透明黑胶囊、白浮卡）。透明叠层使用 VP9，macOS 预览可使用 HEVC Alpha 和 VideoToolbox 预合成。

</details>

## 哪些工作留在本机？

剪辑时间线、媒体处理和工程存储以本机为主。Whisper 运行环境和模型就绪后可以在本地转写。删除项目前请备份需要的素材、工程和导出文件，清理过程可能一并移除工程关联的代理、缓存及会话记录。

- **对话与智能剪辑**　在「连接 AI」选择已配置的 Codex CLI，或配置 OpenAI、Claude、Gemini、DeepSeek 等服务。即使从本机启动 CLI，模型请求仍可能发送到外部服务。
- **生图和视频**　可使用分镜与运镜提示词规划画面。直接调用 Seedance 等生成服务需要相应的供应商配置和额度。
- **网页与素材**　网页截图和联网检索需要访问外部站点。微信视频号检索可选配 TikHub，只处理你有权使用的内容。

连接前先确认服务商的数据处理范围、费用和素材授权。请勿把密钥、私人素材、数据库或未经脱敏的日志发到公开 Issue。开发 API 只应在本机使用。

<p align="center">
  <img src="docs/screenshots/heliu-v2-extensions.png" width="100%" alt="画面风格与可选外部服务配置" />
</p>

## 找工具，或请人看一眼粗剪

缺一个转码或字幕工具？在[合流工具台](https://heliuai.com/toolkit?utm_source=github&utm_medium=readme&utm_campaign=heliu_ai_editor)按设备找。想知道片头有没有讲清楚？可以到[合流社群](https://heliuai.com/community?utm_source=github&utm_medium=readme&utm_campaign=heliu_ai_editor)分享一段可公开的样片，问一句「只看前五秒，你觉得这个产品能帮你做什么？」

## 从源码开发

桌面端使用 React、Vite、TypeScript 和 Go/Wails，`edit-host/` 与 `agent-host/` 提供媒体和智能助手运行环境。以下命令从仓库根目录开始，面向已准备好 Go 1.25、Bun、Node.js 和 macOS 开发工具的 Apple 芯片 Mac。

```sh
(cd web && bun install --frozen-lockfile && bun run build:desktop)
(cd edit-host && bun install --frozen-lockfile && node --test test/*.test.mjs)
(cd backend/cmd/desktop && go run github.com/wailsapp/wails/v2/cmd/wails@v2.16.0 build -platform darwin/arm64 -m -nosyncgomod)
```

这些命令用于前端构建、媒体测试和桌面编译。完整安装盘还需要准备媒体运行环境、模型及外部依赖。参考[仓库结构](docs/repository-layout.md)、[桌面开发文档](docs/desktop-local-development.md)和 [Wails 配置](backend/cmd/desktop/wails.json)。部分上游文档仍沿用 Seal 名称，可用安装包以本仓库 Releases 为准。

## 许可与致谢

项目代码使用 [MIT 许可证](LICENSE)。第三方软件、素材和服务各自适用原有许可及条款，详见 [NOTICE](NOTICE) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

感谢 [Seal](https://github.com/wenlei-xu/Seal)、[BeefTV](https://github.com/glanderness/BeefTV)、[Infinite Canvas](https://github.com/basketikun/infinite-canvas) 的桌面工作台和画布基础，以及 [jiamu-wechat-channels-downloader-skill](https://github.com/Jiamu-AI/jiamu-wechat-channels-downloader-skill)、`xycut-huabu`、`renoise-kit`、`seedance2.0-prompt-skill` 和思源黑体、思源宋体、霞鹜文楷、得意黑字体社区。
