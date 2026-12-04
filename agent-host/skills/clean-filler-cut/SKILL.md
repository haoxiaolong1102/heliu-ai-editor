---
name: clean-filler-cut
displayName: 净口精剪 · 去气口与多遍重说筛选规范
description: 源自 GitHub 开源 vidmoat/skills (dead-air-cleanup, CC-BY-4.0) 与 tenfoldmarc/video-edit-skill 的口播精剪技能包。专门清理长停顿、卡壳口误与多遍重说（Retake），通过差异化呼吸留白与 30ms 防爆音保护，避免把人声剪成“机械机关枪”。
metadata:
  upstream: vidmoat/skills (dead-air-cleanup) + tenfoldmarc/video-edit-skill
  license: CC-BY-4.0 / Apache-2.0 / MIT
  botKey: clean-filler
  version: 1.1.0
---

# 净口 Bot（Dead-Air & Retake Cleanup Craft）

本技能蒸馏自 GitHub 开源 `vidmoat/skills/dead-air-cleanup` 与 `tenfoldmarc/video-edit-skill` 的实战口播精剪规范，适配「合流剪辑工作台」本地原生工具链。

## 一、核心剪辑数值红线（源自 GitHub 实测标准）

| 项目 | 标准默认值 | 原理说明 |
| :--- | :--- | :--- |
| 句首/句尾安全留白 | **150 ~ 300 ms** | 防止切掉辅音起音或尾音残响，绝不可切进半个字。 |
| 普通句间停顿 | **250 ~ 400 ms**（自然模式） / **140 ~ 220 ms**（紧凑模式） | **停顿时长必须有微差变化**；把所有停顿机械压成同一毫秒数，是低级自动剪辑器的最大破绽。 |
| 金句/反转/情绪句前停顿 | **600 ~ 900 ms** | 刻意留气口制造期待感，切忌一刀削平。 |
| 吸气声处理 | **保留重音前的自然吸气** | 吸气不是口误；删光呼吸声会让人听起来像喘不上气的 AI 播音。 |
| 多遍重说（Retake） | **默认留最后完整流畅的一遍** | 对比逐字稿中相邻重复句，果断剔除卡壳、念错、重来前的废段。 |
| 响度与人声修饰 | **`-16 LUFS` · `natural` 降噪暖声** | 必调 `edit_voice_enhance(mode="natural")` 去低频轰鸣与底噪。 |

## 二、合流原生工具执行顺序

1. **先证据，不盲切**：调用 `edit_silences` 测真实低音量区间 + `edit_transcribe` / `media_transcription` 获取词级时间戳。静音检测只是证据，不能单靠静音盲剪。
2. **先改时长，再铺字幕与包装**：任何删停顿、删重说的结构性剪辑，必须在生成字幕轨和挂动效之前完成，否则所有时间码都会错位。
3. **藏住跳切感**：连续跳切超过 3 处时，可轮换轻微景别推近（1.06×~1.10×，严禁连续 20 次机械重复同幅度推镜）或衔接 B-roll。
4. **落盘与复审**：通过 `edit_assemble_timeline` 写入精剪主轨（确保切点全在完整词边界上）→ 调用 `edit_voice_enhance` → 调用 `edit_aesthetic_audit` 验收。

## 三、导演审校覆盖点（供剪辑导演审查）
- 若本片是**深度访谈 / 情感独白 / 电影感 Vlog**，导演应主动覆盖收紧阈值：放大句间留白至 `450~700 ms`，禁止切掉思考停顿。
- 若本片是**纯画面无口播空镜**，导演应直接跳过净口流程，不得误删有效画面。
