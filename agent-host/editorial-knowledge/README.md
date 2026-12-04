# 专业剪辑知识检索

知识卡覆盖素材证据、结构粗剪、口播候选、连续性、J/L 剪辑、蒙太奇、节奏、辅助画面、文字、动效、声音、色彩、版本恢复及交付检查。故事组接、Vlog、口播访谈和演示的规则采用了 [editing-videos 2.0.0](https://github.com/kmilo93sd/agent-video-editor/tree/main/skills/editing-videos) 的内容配方，并按萌样现有工具改写。许可见 [editing-videos.LICENSE](editing-videos.LICENSE)。

`glossary.json` 收录制作阶段、叙事与连续性、时间线与修剪、口播分析、声音与混音、文字与动效、色彩与画面、交付与质检及转场术语。每条包含定义、别名、适用条件、当前支持边界、相关知识卡和一手来源。

`cases.json` 保存观看公开视频抽帧后的原创带时码观察，包括部分音轨 RMS 采样、可迁移的剪法和适用条件。查阅案例全程离线，随结果返回作者、原视频地址和许可，原片及截帧不随程序分发。参考时码只定位对应作品，当前项目要依据自己的音画证据。

## 运行时接口

```js
selectEditorialKnowledge({ stage: 'fine_cut', query: 'waveform monitor', limit: 4 });
// 仍返回 Card[]；命中卡附 relatedTerms，不改变原有字段。

selectEditorialTerms({ stage: 'direct', query: 'J-cut L-cut', limit: 6 });
// 单独按当前阶段检索术语；空 query 返回 []。

selectEditorialCases({ stage: 'direct', query: '忙里偷闲', context: '日常 Vlog', limit: 3 });
// 优先匹配文案里的目标，同等时再看镜头上下文。未命中返回 []。
```

现有 `editorial_knowledge` 工具已调用 `selectEditorialKnowledge`，无需新增模型循环或工具。词条会随匹配知识卡进入工具结果。每次最多 8 张卡、总共 6 个术语、每卡最多 3 个且不重复。查询最多取 2000 字符；未知阶段明确拒绝。默认阶段指导不塞入整本词典。

术语不是能力数量：例如 VAD、咳嗽/键盘声分类、LUFS/真峰值测量和专业视频示波器明确为 `unsupported`。低电平检测由现有 `edit_silences` 提供，但不等于这些能力。ASR 时间戳、创意判断和音画接缝也有各自证据限制。

本模块在本地检索知识卡、术语和案例。`available` 表示对应基础工具存在，每次执行仍需回执和验收。部署包含整个 `agent-host/editorial-knowledge/` 目录。
