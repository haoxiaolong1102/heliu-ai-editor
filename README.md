<div align="center">

<img src="docs/screenshots/heliu-logo.png" width="112" alt="合流 AI 剪辑" />

# 合流 AI 剪辑（Heliu AI Editor 2.0）

**会看片、不卡顿、能上网的本地优先 AI 视频剪辑工作台**

拖进几十上百段乱序素材，说一句大白话——剪辑导演带着 **14 套 GitHub 开源 Bot 技能** 自动看片重排、净口修音、实拍网页、渲染高颜值卡片，并支持 **4K 硬件直出 MP4** 与 **一键导出剪映草稿工程文件**。

[![macOS](https://img.shields.io/badge/macOS-Apple_Silicon_(arm64)-111111?style=flat-square)](https://github.com/haoxiaolong1102/heliu-ai-editor/releases/latest)
[![Release](https://img.shields.io/badge/Release-v2.0.0_(317MB_DMG)-6f42ff?style=flat-square)](https://github.com/haoxiaolong1102/heliu-ai-editor/releases/latest)
[![License](https://img.shields.io/badge/License-MIT-059669?style=flat-square)](LICENSE)

**[下载 macOS 安装盘 (v2.0.0)](https://github.com/haoxiaolong1102/heliu-ai-editor/releases/latest)** · **[观看 2 分 50 秒配音演示片](https://github.com/haoxiaolong1102/heliu-ai-editor/releases/latest)** · **[开源许可与致谢](#开源许可与上游致谢)**

</div>

---

## 实机预览

<p align="center">
  <img src="docs/screenshots/heliu-v2-home.png" alt="合流 AI 剪辑 2.0 首页" width="100%" />
</p>

<p align="center">
  <img src="docs/screenshots/heliu-v2-nle.png" alt="4K 52 刀零卡顿剪辑台与头顶避脸" width="100%" />
</p>

---

## 解决了哪些真实痛点？

| 传统 AI 剪辑痛点 | 合流 AI 剪辑 2.0 解决方案 |
| :--- | :--- |
| **100 段乱序素材盲剪** | AI 场记先批量抽帧看懂每条画面，按你的文案自动重命名 `01→N`、把晃动糊片标为废片沉底。 |
| **剪得一碎，预览切点就卡顿** | 后台 VideoToolbox 硬件预合成短 GOP 单流无缝预览（`● 无缝零卡顿 · 含实时修音`），4K 切 52 刀按空格丝滑顺着看。 |
| **录音离麦远有回声、底噪重** | 内置「远麦去混响（`studio-close`）」DSP 声学修饰链，去底噪、压房间回声、`-16 LUFS` 归一化，**预览时就能实时听见近场播客声**。 |
| **普通字体丑、标题还糊在人脸** | 接入 Apple Vision 人脸检测自动锁定头顶安全区，物理杜绝挡脸；内置思源黑/宋、霞鹜文楷、得意黑与 Kodak/Fuji 物理 3D LUT。 |
| **光剩一张脸干讲 3 分钟太单调** | 内置 macOS 原生 `WKWebView` 浏览器控制（零 Chromium 臃肿），提到哪个官网直接实拍套框截图；内置杂志级卡片工坊现场渲染价格对比卡/数据动效卡直接插进时间线画中画。 |

---

## 哪些「开箱本地自动」vs 哪些「按需连外部 Key」？

很多工具让人搞不清什么要花钱、什么离网能用。合流把边界划得清清楚楚：

### ✅ 开箱本地自动（317 MB 安装盘自带，不配外部扩展也能完整剪片）
- **AI 场记与导演四步联动**：看片抽帧排序 `01→N`、审片定调、顺片粗剪净口、精剪包装与审美监制复审
- **核心本地剪辑引擎**：单流硬件零卡顿预览、远麦去混响实时听、Apple Vision 自动避脸、开源中文字体、物理胶片 3D LUT
- **本地视觉与网页证据**：内置 macOS 原生浏览器自动打开官网实拍截屏（`edit_browser_capture`）、杂志级价格对比/结论/动效卡片渲染（`edit_render_motion_card`）
- **本地画布与轻量动效**：小圆画布 12 套讲台小窗、Renoise 本地 Canvas2D 动效、本地 Whisper 离线转写与字幕、本机视频号解密服务

### 🔌 按需连接外部（在左下角「连接 AI」配置，完全可选、不绑架流程）
1. **对话大脑模型**：自动识别并连接本机已装好的 **Codex CLI**，也支持填入你自己的 OpenAI / Claude / Gemini / DeepSeek / 自定义兼容 API Key。
2. **Seedance 2.0 生视频 & AI 生图（可选）**：填写火山方舟 / 即梦 Key 后可直接生视频、生首尾帧参考图入素材池；**就算不填 Key，Seedance 摄影指导也会免费为你拆好四维运镜与 `@图片1/@视频1` 提示词直接复制到即梦使用**。
3. **微信视频号搜索抓取（可选）**：基于开源 `jiamu-wechat-channels-downloader-skill`（MIT），填写 TikHub Key 即可按关键词搜索视频号，选定后走**本机免费解密服务**转为可播放 MP4 直入素材池，并提取完整逐字稿。

<p align="center">
  <img src="docs/screenshots/heliu-v2-extensions.png" alt="可选画面风格与外部扩展三卡" width="100%" />
</p>

---

## 内置 14 套 GitHub 开源 Bot 团队（导演统一审校、可随时调教）

- **总控大脑**：`剪辑导演 Bot`（执行前审校所有下游 Bot 技能，觉得哪个 Bot 不顺手，直接说一句「以后都按这个来」即可永久调教，且随时可一键还原原版）
- **核心剪辑 8 位 Bot**：`引擎 Bot（AE/Blender/代码动效）`、`净口 Bot`、`字幕 Bot`、`高光切片 Bot`、`爆款复刻 Bot`、`双语译制 Bot`、`配乐 Bot`、`短片导演 Bot`
- **可选画面风格 2 位**：`小圆画布 · 讲台小窗（12 套）`、`Renoise 动效 Bot`
- **可选多模态与抓取 3 位**：`Seedance 2.0 · AI 生视频`、`AI 生图 · 分镜参考图`、`微信视频号抓取 Bot`

---

## 极简上手与多格式导出

1. **下载安装**：前往 [GitHub Releases](https://github.com/haoxiaolong1102/heliu-ai-editor/releases/latest) 下载 `合流剪辑工作台_macOS_安装包.dmg`（`317 MB`，Apple Silicon `arm64`），双击把 `合流剪辑工作台.app` 拖进「应用程序」。
   > 若首次打开提示 macOS 无法验证开发者，在终端运行一次 `xattr -cr /Applications/合流剪辑工作台.app` 即可正常启动。
2. **拖素材、说大白话**：把几十上百段乱序素材拖进首页，像跟真人剪辑师聊天一样说出你的要求。
3. **四步透明推进**：① 看片重命名排序 → ② 审片定调出方案 → ③ 顺片粗剪净口 → ④ 精剪包装复审，随时可在时间线上手动接管微调。
4. **绝不乱自动导出，多出口自由交付**：你预览验收满意后，点击右上角导出，支持：
   - **4K / 1080p 硬件加速 MP4 成片直出**（含远麦去混响、物理 3D LUT、避脸标题与精校字幕）
   - **一键导出「剪映草稿工程文件」**（完整保留多轨视频、独立人声轨、字幕轨、画中画卡片与切点，打开剪映无缝继续精修）
   - **导出 SRT 字幕、完整逐字稿与工作台工程存档**

---

## 从源码构建（macOS Apple Silicon）

架构采用 **React / Vite / TypeScript（`web/`）+ Go / Wails（`backend/`）+ Node.js 媒体与技能运行端（`edit-host/` & `agent-host/`）**。

```bash
# 1. 前端构建并同步进 Wails 桌面端
cd web && npm install && npm run build

# 2. edit-host 依赖安装与单测验证
cd ../edit-host && npm install && node --test test/*.test.mjs

# 3. 编译 macOS 桌面应用（需提前安装 Go 1.23+ 与 Wails v2 CLI）
cd ../backend/cmd/desktop && wails build -platform darwin/arm64
```

详细目录说明见 [仓库结构](docs/repository-layout.md) 与 [桌面开发文档](docs/desktop-local-development.md)。

---

## 开源许可与上游致谢

本项目代码遵循 [MIT 许可证](LICENSE)。

**合流 AI 剪辑（Heliu AI Editor）** 在优秀开源社区成果之上二次开发与深度整合，谨向以下上游项目及作者致谢（完整版权与许可声明保留于 [LICENSE](LICENSE)、[NOTICE](NOTICE) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）：

- [Seal](https://github.com/wenlei-xu/Seal) / [BeefTV](https://github.com/glanderness/BeefTV) / [Infinite Canvas](https://github.com/basketikun/infinite-canvas)（桌面工作台底座与画布架构）
- [jiamu-wechat-channels-downloader-skill](https://github.com/Jiamu-AI/jiamu-wechat-channels-downloader-skill)（MIT，微信视频号搜索与解密技能）
- `xycut-huabu`、`renoise-kit`、`seedance2.0-prompt-skill` 等开源创作技能与思源黑体 / 思源宋体 / 霞鹜文楷 / 得意黑开源字体社区。
