---
name: video-shotcraft
version: 1.1.0
description: 在萌样中按镜头、音乐与情绪选剪法，使用来自 Video Shotcraft 原版 15 张转场卡的 19 款可编辑动效。支持素材分析、导演和精剪协同。
---

# Video Shotcraft · 萌样剪辑

优先用镜头关系决定怎样切。转场服务于叙事、动作或听觉，强度由内容决定。编辑已有工程时沿用用户选定的比例、音乐、文案和工作范围。

1. **素材分析**。确认当前工程版本、主要镜头和音乐片段 ID。用 `edit_view({contactSheet:true,clipIds:[...]})` 批量看合成画面，必要时为同一镜头抽首尾两个时点观察动作。记录源时间和时间线时间、景别、构图锚点、动作和可用原声。用 `edit_music_beats({clipId})` 从实际配乐取候选重音，记录对应的源位置。音乐情绪、段落和弱拍留白要结合画面判断。
2. **导演选择**。逐个记录重要接缝的决定和依据。连续动作、同向视线、同场景的景别切换优先考虑硬切。真实遮挡、可对齐形状、时间或空间变化才需要相应的转场语法。允许保留呼吸和给情绪反差留空。计划应标明源区间、成片切点、配乐入点、选定的转场样式和持续时间。
3. **精剪落地**。普通聊天可直接调原生编辑工具。团队模式先确认导演交接，按已确认源区间和切点写入。工具允许一次组装新主轨和新转场，给入镜视频指定 `id` 并由转场的 `targetClipId` 引用。已有工程用 `hyperframes_context` 读取 ID，避开同一剪切点的现有转场。
4. **预览判断**。用 `edit_view` 检查切前、过渡中段和切后，确认 `renderMode=composite`。看双画面、接缝、文字遮挡和主体位置，再用 `edit_delivery_check` 核对总时长、音轨与素材。只有工具确认写入后才能报告成片。用户要求交付成片时再按宿主的导出流程执行。

## 原生转场的选型

| 可观察的接缝 | 先考虑的样式（参数用 `shotcraft-` 前缀） |
| --- | --- |
| 实际前景快速遮住主体，或机位移动同向 | `invisible-cut`、`whip-pan`、`mask-wipe` |
| 圆形、线条或字形有可跟随的构图锚点 | `circle-match-iris`、`line-carry-transition`、`letterform-zoom` |
| 光线、质地或时间有明确变化，需要柔化段落边界 | `light-leak-burn`、`gradient-transition`、`ink-bleed-reveal` |
| 段落改换、画面位置整体移交 | `bottom-push-stack-wipe`、`barn-door-split`、`blinds-slice`、`mosaic-reframe` |
| 有实测强重音、明确情绪跃升或对撞关系 | `flash-cut`、`glitch-displace`、`versus-slam` |
| 功能与结果、卡片聚合或文字成为主体 | `card-flip-reveal`、`card-flock-tumble`、`white-flash-logo-simplify-cut` |

使用 `edit_assemble_timeline` 的 `presets`。`targetClipId` 是切点后面的主轨视频 ID，`start` 是它在时间线的准确入点。两个主轨视频必须首尾相接，转场时长至少 0.2 秒且落在该样式及入镜片段允许范围。圆心、窗口和字腔的 `anchorX`、`anchorY` 取画面比例 0 到 1，适用样式可以传 `accent` 和 `text`。下面仅说明字段结构。

```json
{
  "presets": [{"preset":"shotcraft-bottom-push-stack-wipe","targetClipId":"现有后镜头ID","start":3.16,"duration":0.867}]
}
```

单独添加这项时省略 `videoClips`、`audioClips` 和 `replaceOverlays`。修改已有 Shotcraft 时传 `replacePresetClipId`，并保留原接缝和入镜 ID。转场留下独立图形轨，时间线属性面板可更换样式、调时长和该款支持的锚点、文字、颜色。

## 更多配方和实现

`gallery/api/transitions.json` 是原版转场索引，对应原文和样例代码在 `references/shots/transition/` 与 `demos/transition/`。萌样「包装 → 转场」可离线播放带原版画面的样片。原生版本使用当前工程镜头。原 demo 的多页面、图表、品牌字标由用户画面或可编辑文字代入，核心运动经过双镜头适配。

本地适配范围是已有工程里的转场、动效和选型。原版参考中提到的 Remotion、外部渲染、网络素材下载或发布流程不属于这条编辑路径。
