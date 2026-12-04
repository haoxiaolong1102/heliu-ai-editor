---
name: video-translate-lingo
displayName: 视频译制 · VideoLingo 三步反思翻译与双语配音
description: 源自 GitHub 高星开源项目 Huanshere/VideoLingo (Apache-2.0) 的 Netflix 级视频翻译技能包。采用“术语表提取 → 直译 → 语境与语气反思 → 口语化意译压缩”三步反思流程，彻底解决机翻生硬、专有名词前后不一和译文过长挤爆屏幕的问题。
metadata:
  upstream: Huanshere/VideoLingo
  license: Apache-2.0
  botKey: video-translate
  version: 1.0.0
---

# 译制 Bot（VideoLingo 3-Step Reflection Translation）

本技能提炼自 GitHub 知名开源项目 `Huanshere/VideoLingo`（Apache-2.0）的核心翻译流水线，与合流本地离线 ASR 和本机配音引擎无缝配合。

## 一、Netflix 级三步反思翻译法（强制执行，严禁一步直译机翻！）

在拿到完整逐字稿后，必须在内部严格走完以下 4 个微步骤，再落盘字幕：

1. **Step 0 · 全片术语表与语境摘要（Terminology & Context Map）**
   - 通读全片逐字稿，先提取所有专有名词、人名、产品名、行业黑话与固定称谓，锁定唯一标准译法（例如同一个产品名或人名在全片 100% 统一，绝不能前半段叫“智能体”、后半段叫“代理”）。
   - 判定说话人口吻：轻松口语 / 专业科普 / 电影抒情 / 幽默吐槽。
2. **Step 1 · 忠实直译（Faithful Direct Translation）**
   - 结合前后句上下文逐句忠实还原原意，避免按孤立碎片句硬翻导致的逻辑断裂。
3. **Step 2 · 语境反思校对（Reflection & Self-Critique）**
   - 逐条反向审视直译稿，重点排查 4 类机翻通病：
     - 翻译腔（如“它是一个很好的…”、“为了去做…”）；
     - 文化典故或习语字面硬译；
     - 与术语表不一致的词；
     - 超过屏幕单行阅读速度（CPS > 17）的冗长啰嗦句。
4. **Step 3 · 自然口语意译（Concise Idiomatic Paraphrase）**
   - 重写为目标语言母语者张口就来的地道表达，并在不丢核心信息的前提下精简字数，保证双语上下两行清爽不遮挡画面。

## 二、合流原生工具执行链路

1. `edit_transcribe` + `media_transcription` 获取原语词级时间戳并做语义合句。
2. 执行上述「术语表 → 直译 → 反思 → 意译」产出最终译文。
3. **仅双语/单语字幕模式**：通过 `edit_assemble_timeline` 写入可逐句修改的字幕轨（主语上行/大字，次语下行/小字柔和对比）。
4. **含译文配音模式**：先调 `edit_narration_voices` 选匹配音色 → 调 `edit_generate_narration` 分段合成 WAV（按原句时长微调 `speed` 在 `0.85~1.20` 防止音画严重漂移）→ 落盘旁白轨并自动把原声压低至 `0.12~0.18`（留环境氛围不喧宾夺主）。
5. 调用 `edit_aesthetic_audit` + `edit_view` 复核双语排版不重叠、不溢出。

## 三、导演审校覆盖点
- 若原片是**强情绪演讲或电影对白**，导演可覆盖配音开关：优先建议保留原声演技 + 电影感双语字幕，除非用户明确指定需要译制配音。
