---
name: xycut-canvas-craft
displayName: 小圆画布 · 12 套开源课程画布与讲台小窗排版规范
description: 源自 GitHub 开源 dayuanlog/xycut-huabu (MIT) 与 vidmoat/skills (course-editor, CC-BY-4.0) 的知识课程与讲台人物小窗包装技能包。通过 12 套高清本地画布底板、精准学科配色映射、讲台人物圆角画框与“概念切分 + 关键词同频出现”教学美学，零延迟预览与硬件直出一致。
metadata:
  upstream: dayuanlog/xycut-huabu (MIT) + vidmoat/skills (course-editor)
  license: MIT / CC-BY-4.0
  botKey: fredtalk-bot
  version: 1.0.0
---

# 小圆画布 · 讲台小窗 Bot（Course Canvas & Presenter Window Craft）

本技能结合了 GitHub MIT 开源项目 `dayuanlog/xycut-huabu`（12 套高清画布底板）与 `vidmoat/skills/course-editor`（基于 690 万次课程完播数据提炼的在线课程剪辑法则）。

## 一、12 套小圆画布主题精准选型表（按内容气质匹配，严禁随机乱选）

调用 `edit_apply_canvas_template(themeId, layout, windowPosition, coverTitle, coverSubtitle)` 时严格按主题选型：

| 内容与学科类型 | 推荐 `themeId` | 推荐 `layout` & 气质 |
| :--- | :--- | :--- |
| **AI 实战 / 软件架构 / 编程极客** | `blueprint-dark`（深色蓝图）或 `charcoal-blue`（炭黑电光蓝） | `window`（讲台人物小窗）+ 思源黑体 |
| **系统课程 / 数学物理 / 深度教学** | `chalkboard`（黑板粉笔） | `window` + 思源黑体/霞鹜文楷，板书质感强 |
| **商业拆解 / 思维导图 / 方法论科普** | `whiteboard-warm`（护眼暖白板）或 `motion-whiteboard`（极客白板流） | `window` + 思源黑体 |
| **人文读书 / 成长思考 / 情感故事** | `cream-journal`（奶油手账） | `window` 或 `presenter` + 霞鹜文楷/思源宋体 |
| **自然科普 / 效率工具 / 清新知识** | `forest-green`（森系绿白） | `window` + 思源黑体 |
| **科技产品发布 / 前沿趋势** | `tech-purple`（暗紫科技）或 `lilac-neon`（淡紫荧光） | `window` + 思源黑体 |
| **创意设计 / 趣味科普 / 轻松分享** | `illust-fun`（晴空插画）/ `navy-pink`（藏青亮粉）/ `pop-fun`（活力娱乐） | `window` + 得意黑 |

## 二、课程级教学剪辑法则（源自 `vidmoat/course-editor`）

1. **一课一核心概念**：按知识点切分章节，绝不把 20 分钟无结构的念稿一股脑堆出来；每个小节切换处挂 1 条极简章节名片条（`rn-lower-third`）。
2. **关键词同频出现，绝不把全文口播抄到屏幕上**：
   - 画面主视觉区/标题卡每次只展示 **2~3 个核心关键词或极简主标题**（`coverTitle ≤ 16 字`），在讲师说到该概念的瞬间弹出（多媒体邻近效应）。
   - 完整口播句子留在底部独立可编辑字幕轨（单行 ≤ 18 字、最多 2 行），绝不与主视觉标题区重叠。
3. **步骤与总结收尾**：讲解多步骤框架时挂 1 条 `rn-step-progress` 步骤条；课程结尾留 1 张克制金句总结卡（Recap Card）巩固记忆。
4. **声音纪律**：默认关闭 BGM、开启 `edit_voice_enhance(mode="natural")` 做到 `-16 LUFS` 清晰人声，绝不加廉价综艺刺耳音效。

## 三、合流原生工具执行链路

1. `edit_sensory_inspect` + `edit_transcribe` 读懂课程主题、章节结构与人声状态。
2. `edit_set_taste_brief(genre="talking-head-editorial")` 锁定课程克制规范。
3. `edit_apply_canvas_template` 一键启用最匹配的小圆画布主题、讲台小窗停靠位置与课程主副标题。
4. `edit_assemble_timeline` 清理口误并挂载 3~5 处高价值章节/步骤/总结动效与精准字幕 → `edit_voice_enhance` → `edit_aesthetic_audit` + `edit_view` 复核无遮挡。

## 四、导演审校覆盖点
- 若原片本身是**满屏精致实拍电影/风景 Vlog**，导演应提醒或关闭 `window` 讲台小窗（传 `themeId="none"`），避免小窗反而压小了精美实拍画面。
