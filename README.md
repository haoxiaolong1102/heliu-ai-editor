<div align="center">

<img src="docs/screenshots/heliu-logo.png" width="112" alt="合流 AI 剪辑" />

# 合流 AI 剪辑（Heliu AI Editor 2.0）

**会看片、不卡顿、内置 Remotion 4 × FredTalk 2.5 的本地优先 AI 视频剪辑工作台**

拖进几十上百段乱序素材，说一句大白话——剪辑导演先看片排顺序、弹出互动选择题让你拍板，再带着 **14 套 GitHub 开源 Bot 技能** 与 **原生 Remotion 4 + FredTalk 2.5 引擎** 完成净口修音、透明动效、网页实拍，支持 **4K 硬件直出 MP4**、**一键导出剪映草稿工程** 与 **可编辑 Remotion 源码工程**。

[![macOS](https://img.shields.io/badge/macOS-Apple_Silicon_(arm64)-111111?style=flat-square)](https://github.com/haoxiaolong1102/heliu-ai-editor/releases/latest)
[![Release](https://img.shields.io/badge/Release-v2.1.0_(Remotion_4_×_FredTalk_2.5)-6f42ff?style=flat-square)](https://github.com/haoxiaolong1102/heliu-ai-editor/releases/latest)
[![License](https://img.shields.io/badge/License-MIT-059669?style=flat-square)](LICENSE)

**[下载 macOS 最新安装盘 (v2.1.0)](https://github.com/haoxiaolong1102/heliu-ai-editor/releases/latest)** · **[开源许可与致谢](#开源许可与上游致谢)**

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

| 传统 AI 剪辑痛点 | 合流 AI 剪辑 2.1 解决方案 |
| :--- | :--- |
| **100 段乱序素材盲剪** | AI 场记先批量抽帧看懂每条画面并自动重排 `01→N`、踢出晃动废片；开剪前弹出**互动选择题**（画幅 / FredTalk 风格 / 配乐 / NG 剔除），你点确认再动手。 |
| **廉价贴纸 & 伪动效、叠层黑屏** | 彻底替换旧背景/卡片逻辑，统一接入 **Remotion 4 + React 19** 与完整 **FredTalk 2.5（432 条组件库 + 8 套原生场景）**，VP9 真透明通道 + macOS HEVC Alpha 旁路，预览与导出全程**零黑屏**。 |
| **剪得一碎，预览切点就卡顿** | 后台 VideoToolbox 硬件预合成单流无缝预览（含 V2 透明叠层合成与实时修音），4K 切 52 刀按空格丝滑顺着看。 |
| **录音离麦远有回声、底噪重** | 内置「远麦去混响（`studio-close`）」DSP 声学修饰链，去底噪、压房间回声、`-16 LUFS` 归一化，**预览时就能实时听见近场播客声**。 |
| **旧工程删不干净、越用越占盘** | 新增原子级级联物理清理：删除剪辑项目时同步清净关联 blob、代理、预览缓存、工作区与会话记录，**彻底零磁盘残留**。 |
| **光剩一张脸干讲太单调** | 内置 macOS 原生 `WKWebView` 浏览器控制，提到官网直接实拍套框截图；Remotion 4 现场渲染 FredTalk / 杂志级卡片与自定义 TSX 动效直入 V2 画中画轨。 |

---

## 哪些「开箱本地自动」vs 哪些「按需连外部 Key」？

很多工具让人搞不清什么要花钱、什么离网能用。合流把边界划得清清楚楚：

### ✅ 开箱本地自动（Mac 独立安装盘自带，不配外部扩展也能完整剪片）
- **AI 场记与导演互动协作**：看片抽帧排序 `01→N`、弹出互动确认选择题、顺片粗剪净口、精剪包装与审美监制复审
- **统一 Remotion 4 × FredTalk 2.5 动效引擎**：免装 AE，内置 8 套 FredTalk 2.5 原生场景（OP05 / 109-02 / 102-03 / HD02 / EX08 / 109-05 / 透明黑胶囊 / 白浮卡）、EVA/Renoise 透明叠层与自定义 React TSX 渲染
- **核心本地剪辑引擎**：单流硬件零卡顿零黑屏预览、远麦去混响实时听、Apple Vision 自动避脸、开源中文字体、物理胶片 3D LUT、删项目零残留清理
- **本地视觉与网页证据**：内置 macOS 原生浏览器自动打开官网实拍截屏（`edit_browser_capture`）、本地 Whisper 离线转写与字幕、本机视频号解密服务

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
- **可选画面风格 2 位**：`FredTalk 2.5 · Remotion 全片制作`、`Renoise 动效 Bot`
- **可选多模态与抓取 3 位**：`Seedance 2.0 · AI 生视频`、`AI 生图 · 分镜参考图`、`微信视频号抓取 Bot`

---

## 极简上手与多格式导出

1. **下载安装**：前往 [GitHub Releases](https://github.com/haoxiaolong1102/heliu-ai-editor/releases/latest) 下载 `合流剪辑工作台_macOS_安装包.dmg`（Apple Silicon `arm64`），双击把 `合流剪辑工作台.app` 拖进「应用程序」。
   > 若首次打开提示 macOS 无法验证开发者，在终端运行一次 `xattr -cr /Applications/合流剪辑工作台.app` 即可正常启动。
2. **拖素材、说大白话**：把几十上百段乱序素材拖进首页，像跟真人剪辑师聊天一样说出你的要求。
3. **先看片点选、再一步成片**：导演先抽帧看片排顺序并弹出互动选择题，确认画幅/FredTalk 风格/配乐/废片剔除后一次性完成精剪包装，随时可在时间线上手动微调。
4. **绝不乱自动导出，多出口自由交付**：你预览验收满意后，点击右上角导出，支持：
   - **4K / 1080p 硬件加速 MP4 成片直出**（含 Remotion 4 真透明叠层、远麦去混响、物理 3D LUT、避脸标题与精校字幕）
   - **一键导出「剪映草稿工程文件」**（完整保留多轨视频、独立人声轨、字幕轨、画中画卡片与切点，打开剪映无缝继续精修）
   - **导出独立可二次编辑的 Remotion React 源码工程**、SRT 字幕与工作台工程存档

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
