---
name: fredtalk-style
displayName: FredTalk 2.5 达人风格
description: 已完整接入本机 FredTalk 2.5（fred-remotion-output）与 Remotion 4 渲染引擎的知识口播/产品讲解全片制作风格：纯净白底 (#ffffff)、深墨黑胶囊 (#19191c) 与高光紫 (#8554E8 / #D6BEFF)、无描边软投影、settle() 平滑无抖动落定，内置 432 条组件库检索与 8 套原生 Remotion 4 FredTalk 场景模板（ft-op05-flip / ft-109-02-split / ft-102-03-gather / ft-hd02-handoff / ft-ex08-conclusion / ft-109-05-focus / ft-capsule-overlay / ft-108-callout）。
metadata:
  author: FredTalk 2.5 (native Remotion 4 in HeliuStudio)
  version: 2.5.0
  category: creator-style
  tags: [fredtalk, remotion, knowledge, talking-head, motion-graphics, clean-ui]
---

# FredTalk 2.5（合流剪辑工作台 · 原生 Remotion 4 完整版）

本工作台已内置完整的 **`fred-remotion-output`（FredTalk 2.5）** 技能包、**`body-text-motion-effects`** 动效库以及 **Remotion 4 原生渲染引擎**。当用户点名使用 **FredTalk** 制作完整视频时，严格按以下步骤执行：

## 1. 先整理粗剪，再进 FredTalk 视觉编排
1. 看片、转写、自动重排有效镜头顺序（剔除 NG / 晃动 / 超过 0.55s 死气口与重说），先落盘干净连贯的 V1 口播主轨。
2. 调用 **`edit_search_fredtalk_catalog`** 检索 FredTalk 2.5 组件库（432 条组件 + 8 套即渲 Remotion 模板），根据口播每段语义选出最匹配的视觉动作。
3. 需要参考更细设计规则时，可用 `read` 直接查阅已安装的 `fred-remotion-output/SKILL.md` 与 `fred-remotion-output/DESIGN.md`。

## 2. 强制视觉与动效铁律（DESIGN.md 第 2 节）
- **画布底**：纯净白 `#ffffff`（仅黑胶囊、MacWindow `#212123` 与 EX08 大结论卡用深墨 `#19191c`）。
- **白色浮卡**：圆角 `24px`，柔投影 `0 16px 25px rgba(0,0,0,0.1333)`，**禁止紫色或黑色描边框**。
- **深墨黑胶囊**：`#19191c` 底、白粗字、右下投影 `30px 22px 25px #0005`。
- **高光紫**：浅底 `#8554E8`、深底 `#D6BEFF`，每句只点亮 1 个核心关键词。
- **无抖动落定**：使用 `settle()` 平滑 ease-out 曲线，禁用花哨过冲抖动；严禁 PPT 页眉/页码/装饰编号/二维码。

## 3. 原生 Remotion 4 FredTalk 场景一键渲染（`edit_render_motion_card`）
直接调用 `edit_render_motion_card(animated: true)` 并选用对应 `ft-*` 模板，自动按当前工程画幅（16:9 或 9:16）渲染并入池，随后落轨到 V2（`track: 1`）：
- `ft-capsule-overlay`：**透明叠层**黑胶囊（`#19191c` + `#D6BEFF`），叠在口播顶部安全区绝不黑屏、不挡脸。
- `ft-108-callout`：**透明叠层**白底无描边浮卡角标/要点说明。
- `ft-op05-flip`（OP05）：痛点白卡 → 3D Y 轴翻面揭示高光结果卡（全屏）。
- `ft-109-02-split`（109-02）：暗色 Mac 窗口侧移 + 右侧逐条紫高光要点清单（全屏）。
- `ft-102-03-gather`（102-03）：三张分散能力/素材卡归入中心 → 展开统一结论（全屏）。
- `ft-hd02-handoff`（HD02）：旧卡缩小留位左侧交代上下文 → 新窗口滑入接管主焦点（全屏）。
- `ft-ex08-conclusion`（EX08）：双组要点展开 → 收束合一大黑卡结论（全屏）。
- `ft-109-05-focus`（109-05）：三行白卡 + 右侧紫色左向箭头随节奏逐行聚焦（全屏片尾/总结）。
- 若需场景级深度定制，还可调用 `edit_run_code_motion(mode="remotion-tsx", code=...)` 编写自定义 FredTalk React TSX 组件直接由 Remotion 4 渲染！
