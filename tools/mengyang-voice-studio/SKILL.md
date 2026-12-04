---
name: mengyang-voice-studio
description: 中文旁白配音台。为萌样剪辑工程试音和换旁白。支持本机 Qwen 神经语音（男声、女声、情绪）与明确选择时的 Edge 在线语音。电影原声与配乐不属于旁白。
version: 1.0.2
---

# 中文旁白配音台

在萌样右侧「团队对话」里选本技能，用当前工程工具执行，每个成功动作给出实际回执。先用 `edit_read` 读取 `index.html`，区分旁白、电影原声、配乐，取对应的字幕和当前片段区间。先告知这次拟替换哪些旁白，不要以计划代替执行。试音只发布音频到素材库。明确要求换声时，将选定版本写入时间线，保留其他镜头和声音。

调用 `workspace_skill`，`name` 为 `mengyang-voice-studio`。返回相对路径后，用 `workspace_run`（`runtime: node`、`script: <返回路径>/scripts/voice.mjs`、`timeoutSeconds: 120`）。参数是字符串数组。每项都是独立数组元素：

`["--voice", "dylan", "--text", "小美找了小龙一路。可当她终于叫出它的名字，一切都晚了。", "--output", "voice/sintel-dylan.wav", "--style", "男声像熟人讲故事，开场带一点悬念，最后一句放轻。"]`

- 本机音色 `dylan` 自然年轻男声，`uncle-fu` 沉稳男声，`serena` 温柔女声，`vivian` 清晰利落女声。默认本机运行，情绪指令控制重音、停顿和语气。字幕旁白使用同一个说话者，情绪逐段调整。
- 在线备选 `edge-yunxi` 故事男声、`edge-yunjian` 有力度的男声、`edge-xiaoxiao` 温暖女声。只在用户明确选择联网合成或明确授权第三方处理当前文案时用。它会把文字发给 Microsoft，只支持固定音色、语速和音调。没有网络时显示错误。
- 可传 `--seconds 4.633`，以现有片段时长为目标。脚本最多加速 30%，不截断声音，短于目标会留尾余量。若无法在限速内放下句子，报告实际时长，再选择慢节奏区间或合适的句子。不要压住电影原声。
- 只在 `workspace_run` 完成且回执包含实际 `seconds` 时，用 `workspace_publish` 发布 WAV 给用户试听，报告音色、时长、素材名及来源。试听本身不动时间线，不自动回退到系统朗读。

## 把选定旁白放进正式时间线

1. 确认实际旧旁白元素 ID、起点和时长。按这个时长合成选定音色，工作区发布后取 `assetId`。
2. 用 `hyperframes_import_asset` 导入已发布音频。它会先在尾端放一条临时片段。取返回的工程相对路径 `file` 和临时 `clipId`，不要把素材库 ID 当成本地路径。
3. 用 `edit_assemble_timeline` 一次替换旧旁白和这个临时片段。只传 `replaceAudioClipIds: [旧旁白ID, 临时clipId]` 与 `audioClips: [{file, start: 旧起点, duration: 旧时长, sourceStart: 0, trackIndex: 51, label: "中文旁白 · 音色 · 段落"}]`。这一步会恢复总时长。失败时如实报告并用原生撤销处理确切临时导入记录。
4. 若旧旁白使用紧凑的轨道索引，用 `edit_patch_element` 将新元素的 `data-track-index` 改回旧值。保留字幕文字，根据实际声音需要校正对应旁白字幕的起止时刻。用 `edit_read` 和 `edit_delivery_check` 验证原声、配乐、镜头和总时长。未经要求不要导出。
