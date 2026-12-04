---
name: highlight-shorts
displayName: 高光切片 · 长转短叙事提炼与安全区构图
description: 源自 GitHub 开源 vidmoat/skills (long-to-shorts, CC-BY-4.0) 与 Troyanovsky/video-highlight-distill 的长转短高光切片技能包。聚焦“单段完整观点 + 强开场钩子 + 利落收尾 + 人脸安全区重构图”，杜绝掐头去尾的残缺切片与乱加黑边。
metadata:
  upstream: vidmoat/skills (long-to-shorts) + Troyanovsky/video-highlight-distill
  license: CC-BY-4.0 / Apache-2.0 / MIT
  botKey: long-to-short
  version: 2.0.0
---

# 高光 Bot（Long-to-Shorts Highlight Distiller）

本技能整合自 GitHub 开源 `vidmoat/skills/long-to-shorts` 与 `Troyanovsky/video-highlight-distill` 的高传播切片方法论。

## 一、选段铁律（宁缺毋滥，拒绝硬凑时长）

1. **一刀一个完整故事/观点（One Idea + Payoff）**：
   - 必须包含「抛问题/反常识钩子 → 核心论证/演示 → 明确结论/金句收尾」。
   - **起刀点**直接落在最强抓人那句话（绝不保留「大家好今天聊聊」废话前摇）；**落刀点**在金句/结论说完后 `0.3s` 干脆收住，绝不拖进下一个话题。
2. **不强行凑 30~60 秒**：按用户指定时长预算挑选；如果原片中根本没有符合主题的高光段，如实向用户汇报，绝不随便剪一段凑数。
3. **钩子文案必须出自原话**：若加开场 Hook 标题，只能提炼原片真实说过的金句，禁止编造夸张标题党。

## 二、构图与安全区红线（横转竖必守）

- **严禁黑边缩框（Never Letterbox）**：把 16:9 横屏裁成 9:16 竖屏时，必须使用视觉裁切重构图（`reframe`）把主体铺满画面，禁止上下留大黑边。
- **人脸安全区锁定**：先调用 `edit_view` 抽帧确认主讲人头部与眼睛在画面中的横向位置，确保裁剪框完整包住人物、绝不把人脸切掉一半。
- **竖屏字幕避让底部 22%**：竖屏短视频字幕垂直位置放在底部安全区上方（避开抖音/小红书/Reels 底部文案与右侧点赞按钮区），每行 8~14 个中文字（或 3~4 个英文词）。

## 三、合流原生工具执行链路

1. `edit_transcribe` + `media_transcription` 读取全文逐字稿，按主题和传播力打分选出 Top 1~3 候选片段（给出精确起止时间与入选理由）。
2. `edit_view` 检查候选片段的主讲人构图位置与光线。
3. `edit_set_taste_brief` 锁定目标画幅与克制字幕/调色规范 → `edit_assemble_timeline` 写入高光切片主轨 + 同步字幕 → `edit_voice_enhance` 平衡多人音量 → `edit_aesthetic_audit` 验收。

## 四、导演审校覆盖点
- 若用户原片是**双人访谈/多机位**，导演需确认当前焦点人物，避免把说话人裁出画面。
- 若用户明确只要**保留 16:9 横屏精选集**，导演应覆盖竖屏裁切步骤，维持原生 16:9 画幅。
