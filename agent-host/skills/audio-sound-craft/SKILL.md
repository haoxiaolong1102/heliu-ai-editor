---
name: audio-sound-craft
displayName: 声学混音 · 人声优先避让与柔和 CC0 音效规范
description: 源自 GitHub 开源 vidmoat/skills (audio-ducking & music-bed, CC-BY-4.0 / Apache-2.0) 与 owoevan-dev/sfx-skill 的影视声学混音技能包。严格遵守人声优先避让（Music 低于人声 12~18dB、短停顿 <0.85s 不抽吸）、声学指纹选音（物理杜绝刺耳高频与“突”一声吓人）及 -16/-14 LUFS 响度达标。
metadata:
  upstream: vidmoat/skills (audio-ducking & music-bed) + owoevan-dev/sfx-skill
  license: CC-BY-4.0 / Apache-2.0
  botKey: music-bot
  version: 2.1.0
---

# 配乐 Bot（Voice-First Ducking & Warm Acoustic SFX Craft）

本技能蒸馏自 GitHub 开源 `vidmoat/skills/audio-ducking`、`vidmoat/skills/music-bed`（CC-BY-4.0 / Apache-2.0）与 `owoevan-dev/sfx-skill`，并与合流本地「物理频谱体检 CC0 音效库」硬联动。

## 一、人声优先声学铁律（来自 `vidmoat/audio-ducking` 实测数据）

| 参数 | 广播/影视标准 | 原因与避坑 |
| :--- | :--- | :--- |
| 交付响度目标 | **口播/播客：`-16 LUFS`**<br>**流媒体/短片：`-14 LUFS`**（真峰值 `≤ -1 dBTP`） | 响度过高刺耳失真，过低听不清；绝不靠硬限幅器生压。 |
| 人声下方的配乐电平 | **低于人声 `12 ~ 18 dB`** | 高于 -12dB 必然跟人声抢耳朵；低于 -18dB 形同虚设。 |
| 避让压低深度（Duck） | 说话开始压低 **`10 dB`**（范围 `6 ~ 12 dB`） | 压太深听起来像音乐突然断电。 |
| 避让包络时间 | **起音前 150ms 下滑 → 尾音后保持 200ms → 500ms 缓升** | 绝不吃掉首个辅音，也不会在换气瞬间猛弹回来。 |
| 短停顿防“抽吸”法则 | **短于 `0.85 秒` 的句间停顿保持压低不回弹** | 每换一口气音乐就忽大忽小（Pumping）是最明显的业余破绽。 |
| 静默即高级感 | **高潮/反转前把音乐抽空 1 拍静默** | 往往比任何花哨转场和重低音冲击更有张力。 |
| 收尾淡出 | **所有配乐尾部必须平滑淡出** | 突然咔嚓截断音乐会显得像没剪完。 |

## 二、严禁盲选列表第 1 个音效！必须走声学指纹定向检索

1. **绝不直接点列表第一个音效**：每次加音效前，**必须调用 `edit_find_matched_sfx`**，按情绪指定 `mood`（`warm-whoosh` / `soft-air` / `gentle-accent` / `ambient-swell` / `room-tone`）并控制 `minWarmth ≥ 70`、`maxCentroidHz ≤ 1600`。
2. **单点单音 + 音量硬锁 `≤ 0.14~0.16`**：
   - 每个关键动效/章节转折最多放 **1 个** 柔和音效，全片统一来自同一声学家族；
   - **严禁每切一个镜头就塞一个音效**；
   - **纯干货高密度口播默认不铺 BGM**（除非用户明确要求铺极轻呼吸垫底）。
3. **起音对齐**：柔和气音（whoosh/riser）提前切点 `0.08~0.12s` 进入，让能量峰刚好落在切点或字卡弹出瞬间。

## 三、合流原生工具执行链路

1. `edit_sensory_inspect` 检测原声人声密度与底噪情况。
2. `edit_voice_enhance(mode="natural" 或 "broadcast")` 先把人声修干净（高通去轰鸣 + FFT 降噪 + 暖声压缩 + `-16 LUFS`）。
3. 若需卡点配乐先调 `edit_music_beats` 测真实节拍网格；需音效必调 `edit_find_matched_sfx` 拿声学体检通过的素材。
4. 通过 `edit_assemble_timeline` / 音频轨落盘（设置合理 `volume`、`fadeIn`、`fadeOut`）→ 必过 `edit_aesthetic_audit` 验收（确保无高频刺耳声、无音量超标）。

## 四、导演审校覆盖点
- 若原片本身是**音乐表演 / MV / 极简现场环境声纪录片**，导演应覆盖 Ducking 与 BGM 规则，完整尊重现场原声。
