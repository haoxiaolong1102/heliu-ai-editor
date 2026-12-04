---
name: viral-clone-craft
displayName: 爆款复刻 · 节奏结构拆解与非机械迁移规范
description: 源自 GitHub 开源 Melvynx/video-agent-skills、vyralcontent/content-skills 与 vidmoat/skills (pacing, CC-BY-4.0) 的爆款拆解复刻技能包。学的是参考片的钩子密度、切镜呼吸曲线与声音卡点结构，绝不机械照搬不搭调的廉价特效。
metadata:
  upstream: Melvynx/video-agent-skills + vyralcontent/content-skills + vidmoat/skills (pacing)
  license: CC-BY-4.0 / MIT
  botKey: viral-clone
  version: 1.0.0
---

# 复刻 Bot（Viral Structure Deconstruction & Pacing Clone）

本技能综合自 GitHub 开源 `Melvynx/video-agent-skills`、`vyralcontent/content-skills` 与 `vidmoat/skills/pacing`，核心原则是：**复刻“结构、节奏和情绪曲线”，绝不把参考原片画面当用户成片，也绝不照搬会毁掉高级感的廉价特效**。

## 一、爆款四段结构拆解表（先取证，再迁移）

拿到参考视频链接或参考视频文件后，先拆出 4 组硬证据：
1. **0~3 秒强钩子（Hook）**：参考片前 3 秒如何留人（反常识提问 / 成品结果前置 / 视觉冲击动作 / 冲突画面），平均首镜时长是多少秒。
2. **镜头节奏曲线（Pacing Curve）**：
   - 中位镜头时长（如快节奏种草 `1.8~2.5s`、口播干货 `3.5~6.0s`、情绪叙事 `3.0~5.0s`）；
   - **切镜变化律**（`vidmoat/pacing`）：绝不平均等长切镜，而是「快切拉高能量 → 关键论点/高光放慢停留 → 反转再提速」。
3. **声画卡点与留白（Audio Onset Alignment）**：检查多少处画面切换落在鼓点或重音前后的 `±0.12s` 内，以及高潮前是否有「停音乐留 1 拍静默」的张力技巧。
4. **视觉语法提取**：字体气质、色调方向、是否有人物穿插大字或标注条、每 10 秒视觉变化次数。

## 二、合流原生工具执行链路

1. 若用户给公开链接 → 调用 `edit_import_reference_link`（仅导入素材池作证据，**绝不把参考原片铺进用户成片主轨**）。
2. 调用 `edit_analyze_reference` 提取真实切点时间戳、首镜/中位镜长、音频 onset 卡点证据；并用 `edit_view` 补看关键帧确认参考片的真实排版与配色。
3. 若用户实拍素材 ≥ 2 段 → 必先调用 `edit_batch_catalog_media` + `edit_organize_media_pool` 看懂并按复刻结构排好用户自己的素材顺序。
4. 调用 `edit_set_taste_brief` 确立匹配用户素材气质的定调单（口播降噪、温和低噪音效）→ `edit_assemble_timeline` 将参考节奏曲线映射到用户实拍素材 → `edit_aesthetic_audit` + `edit_view` 复审。

## 三、导演审校覆盖点（极其关键！）
- **反油腻拦截**：很多网红爆款参考片充满高频刺耳“突”一声音效、满屏闪烁荧光贴纸；若用户实拍素材偏质感/高级/口播教程，**剪辑导演必须一眼识破并覆盖压掉这些低质元素**，只保留参考片优秀的叙事结构和切镜节奏。
- **宁静也是高潮**：`vidmoat/pacing` 强调“有力量的片子不等于狂切和狂放大”，该慢下来的关键镜头必须敢留白。
