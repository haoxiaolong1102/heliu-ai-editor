---
name: beeftv-editing
description: Edit an existing HyperFrames timeline in BeefTV through the conversation, including 5-stage Talking-Head polish (removing pauses/retakes, reframing oversized webcam speakers with rounded frames and eye-line lift, rotating dynamic multi-scene backdrops, MG callout cards, film LUTs, and auto-ducked BGM).
---

# BeefTV Pro Timeline Editing

Use the native `edit_*` tools (`edit_assemble_timeline`, `edit_analyze_silence`, `edit_patch_element`, `edit_split_element`, `edit_remove_element`) supplied by BeefTV. These tools operate on the current editing project and create normal HyperFrames editing-history entries.

## 5-Stage Talking-Head Pipeline (口播精剪与防呆板多变背景规范)

Whenever the user asks to edit a talking-head (口播) video, fix pauses/repetitions, shrink an oversized speaker face, fix downward eye gaze, or enrich a dry background:

1. **Stage 1 — Speech & Pause Cleanup (去停顿、去气口、去碎音重复)**:
   - Call `edit_analyze_silence` on the talking-head video first (`thresholdDb: -32, minDuration: 0.26`).
   - Compress pauses `> 0.25s` down to `~0.22s` (keeping `0.11s` natural breath cushion before/after speech) and remove isolated micro-false-starts (`< 0.36s` between silences).
2. **Stage 2 — Anti-Stiff Speaker Reframing & Eye-Line Lift (解决人物太大、摄像头俯拍眼神呆板)**:
   - Never leave a webcam/talking-head clip filling 100% of the canvas (`inset:0`).
   - Place the speaker video on `track: 2` (`z-index: 6`) and cycle `frameMode` across segments in `edit_assemble_timeline`:
     - `frameMode: "card-80"` (`left:10%;top:6%;width:80%;height:80%;border-radius:28px;object-position:50% 64%` — shifts the speaker's eye-line up to the golden third while shrinking face area by 36%)
     - `frameMode: "card-72-split"` (`left:5%;top:7%;width:72%;height:78%;border-radius:26px` — magazine left-split frame leaving 23% right-hand margin for MG callout cards)
     - `frameMode: "cinema-84"` (`left:8%;top:5.5%;width:84%;height:82%;border-radius:30px` — subtle push-in on key emphasis points)
     - `frameMode: "compact-74"` (`left:13%;top:7.5%;width:74%;height:76%;border-radius:30px` — compact portrait window)
3. **Stage 3 — Rotating Multi-Scene Dynamic Backdrops (解决背景太干，多变流光底板铺底)**:
   - Place rotating background presets on `trackIndex: 0` (`z-index: 1`) via the `presets` array in `edit_assemble_timeline` so every segment has a rich, evolving backdrop:
     - `bg-aurora-grid` (深海极光流体网格背景)
     - `bg-warm-cinema` (暖金胶片散景呼吸背景)
     - `bg-cyber-glass` (赛博霓虹暗纹流光背景)
     - `bg-morandi-studio` (高级莫兰迪杂志画报底板)
     - `bg-emerald-forest` (森系暗调柔光底板)
     - `bg-sunset-lounge` (落日琥珀流光底板)
4. **Stage 4 — MG Callouts, Transitions & Film LUTs**:
   - On `card-72-split` segments, add `mg-key-takeaway`, `mg-data-stat`, or `mg-pros-cons` in the right margin.
   - Use cinema transitions (`tr-anticipation-zoom`, `tr-whip-pan`, `tr-impact-shake`, `tr-luma-blend`, `tr-rack-focus`) and film grades (`lut-dg-clean`, `lut-film-70s`, `lut-film-ag200`, `lut-film-tx3200`, `lut-dg-warm`, `lut-sf-moody`, `lut-sf-greens`).
5. **Stage 5 — Audio Roles & Auto-Ducked BGM**:
   - Pair scene transitions with `sfx-whoosh` or `sfx-pop` (`volume: 0.42`) and lay a full-timeline `bgm-chill` or `bgm-groove` bed auto-ducked to `volume: 0.16` under speech.

## Edit an existing project

1. Read `index.html` with `edit_read` before making a change. Use the current selection from the editing context when the user refers to a selected clip. Otherwise identify the target from the timeline or ask which clip they mean if it is ambiguous.
2. For multi-clip assembly, pause cleanup, speaker reframing, or backdrop rotation, prefer `edit_assemble_timeline` in a single atomic call. For small single-element tweaks, use `edit_patch_element`, `edit_split_element`, or `edit_remove_element`.
3. After a successful change, describe what changed in plain language.

## Keep the edit scoped

The editing context is frozen for the current Agent turn. Only edit the project bound to that context.
