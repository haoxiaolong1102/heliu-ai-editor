# EVA Video Style (`eva-video-style`) 在萌样剪辑工作台的原生执行指南

本指南将 `eva-video-style` 的 22 套动态图形模板（`T01–T21, T23, T24`）、出镜人窗口变形（Morphing Presenter Window）、动态字卡（Kinetic Typography）、擦除转场（Clip-Path Wipe）与 7 类音效（SFX Cues）无缝映射到萌样剪辑工作台的 5 阶段 AI 剪辑团队与原生 `hyperframes_*` / `edit_*` 时间线工具链。

---

## 一、五阶段团队职责与 `eva-video-style` 协同

1. **素材分析师 (`analyze`)**
   - 调用 `edit_media_info`、`edit_transcribe` + `media_transcription(waitSeconds=30)`、`edit_silences` 和 `edit_view(file, times)`。
   - **EVA 专属标定**：
     - 识别口播主画面的人脸与头部安全区（`face: { x, y, h }`），判断人物主体位置（居中/偏左/偏右）、景别（近景/半身/全身）、画幅比例（`1080x1920` 抖音竖屏或 `1920x1080` 横屏）。
     - 诊断音画基础质量：底噪/回声情况、音量动态、曝光与清晰度。
     - 梳理口播全片结构：黄金前 3 秒 Hook、核心观点/步骤拆解、数据/案例支撑、结尾金句/CTA，并标注精确时间戳。

2. **粗剪师 (`rough_cut`)**
   - 基于最新时间线版本（`revision`）与静音/转写证据，调用 `editorial_plan(operations: ['cut'])`。
   - 用 `edit_split_element` / `edit_remove_element` / `edit_patch_element` 精准剔除无效停顿、气口过长、口误重说、重复废话与无声准备片段，保留自然呼吸气口（0.15s–0.30s），理顺叙事主线。
   - 剪切完成后重新调用 `edit_silences` 验证当前保留片段映射无误，再调用 `editorial_handoff(outcome: 'edited', operationKind: 'cut')`。

3. **剪辑导演 (`direct`)**
   - 先调用 `edit_view({ time })`（不传 `file`）查看粗剪后的当前合成画面。
   - **主动为非专业用户做全套专业决策（无需反问用户技术术语）**：
     - **平台与节奏策略**：针对抖音/短视频逻辑设计「黄金前 3 秒强痛点/反差 Hook + 每 1.5–3 秒视觉刺激（字卡弹出/窗口形态切换/高亮标记）+ 情绪递进 + 结尾互动 CTA」。
     - **EVA 模板选型（从 `T01–T24` 中按题材选 2–4 套组合）**：
       - 科技/AI/效率工具：`T01 Acid Lime Kinetic`、`T10 HUD Keynote`、`T11 HUD Dashboard`、`T13 Tech Blue`、`T14 Future Style`。
       - 知识科普/教程拆解：`T08 Neon Explainer`、`T15 Learning Style`、`T23 Creative Pop`（7 彩步骤卡片/环形辐射/路径旅程）。
       - 商业质感/品牌故事/深度观点：`T21 Clean & Minimal`、`T24 Luxury Nude Motion`（裸色 3D 浮雕字 + 象牙白悬浮步骤卡）、`T12 Old Newspaper`。
       - 社交种草/快节奏口播：`T20 Fast-Paced Social Media`、`T16 Comic Pop`、`T05 Red Sunburst Impact`。
     - **出镜人布局与安全区设计**：
       - 横屏（`1920x1080`）：全屏（`0,0,1920,1080`）↔ 右侧圆角卡片（`x:1240,y:150,w:600,h:740,r:36`）↔ 左下角圆窗（`x:80,y:680,w:320,h:320,r:160`）。
       - 竖屏抖音（`1080x1920`）：保留人脸安全区（通常 `y: 280..1150`），将 `eva-video-style` 顶部章节条/标签放在顶部安全区（`y: 120..260`），底部核心观点字卡/步骤卡放在胸口至字幕上方安全区（`y: 1180..1520`），避免遮挡人脸与底部抖音 UI 区（`y > 1680`）。
     - **字体、色彩、转场、音效与音画质建议**：
       - 明确列出每个关键时间点的包装动作（时间段、选用模板编号、文案主标题/副标题、色板、GSAP 动效曲线、匹配的内置音效类型如 `whoosh`/`pop`/`ding`/`impact`），并给出声音降噪/响度均衡（-16 LUFS）与画面锐化/清晰度建议。

4. **精剪师 (`fine_cut`)**
   - 读取 `eva-video-style` 技能说明与导演交接方案。
   - 调用 `editorial_plan`（若仅执行视觉包装与音效，声明 `operations: ['packaging']`；若同时精修切点与包装，声明 `operations: ['cut', 'packaging']` 并附带 `cuts`）。
   - **一键生成并挂载 EVA 风格包装场景**：
     1. 调用 `hyperframes_context` 获取当前时间线的真实画幅（`width`, `height`, `fps`, `duration`, `revision`）。
     2. 调用 `hyperframes_candidate` 创建符合 `eva-video-style` 视觉规范的 HTML + CSS + GSAP (`const tl = gsap.timeline({paused:true})`) 包装场景（如前 3 秒 Hook 冲击卡、章节切分大字卡、T23/T24 步骤拆解悬浮卡、T08 荧光笔划重点卡、T10/T11 数据仪表盘或结尾点赞关注卡）。
     3. 调用 `hyperframes_check({ candidateId, command: 'check' })` 确保 `ok: true` 且 `browserSkipped: false`。
     4. 调用 `hyperframes_snapshot({ candidateId })` 抽检渲染帧，确认字卡无溢出、无错位。
     5. 调用 `hyperframes_add_scene({ candidateId, start, track })` 将通过校验的 EVA 包装层挂到时间线上方轨道（如 `track: 1` 或 `track: 2`），使其叠加在口播主视频上方且不裁剪原口播音视频时长。
     6. **自动配齐音效与贴纸素材**：调用 `assets_search({ kind: 'audio', query: '转场' / '弹出' / '叮' / '重音' })` 从内置 255 个音效库中检索真实 `assetId`，通过 `hyperframes_import_asset({ assetId })` 导入时间线并用 `edit_patch_element` 对齐到字卡弹出点（注意：外加音频片段的 `start + duration` 不得超过成片总时长 `duration`，且同一音效素材不要在同一轨道重复使用重叠的源区间）。

5. **交稿质检师 (`deliver`)**
   - 调用 `edit_view({ time })` 抽检关键包装时间点的合成画面（`frames[].file === 'index.html'`）：
     - 核查：人物头部无裁切、EVA 字卡与原字幕无重叠、高对比度可读性、音画同步与成片总时长完整。
   - 若用户请求导出（`exportRequested === true`），调用 `hyperframes_export` 并用 `hyperframes_exports({ waitSeconds: 30 })` 等待 `status === 'complete'` 且 `inputRevision === 当前 revision` 后完成交稿。

---

## 二、将 `eva-video-style` 动效原语转换为原生 HyperFrames GSAP 候选场景

在萌样剪辑工作台中，`hyperframes_candidate` 使用标准 HTML + Scoped CSS + GSAP `tl = gsap.timeline({paused:true})`。以下是 `eva-video-style` 核心动效在 `hyperframes_candidate` 中的标准写法：

### 1. 配色与字体规范（CSS）
```css
:scope {
  --ink: #0b0b0d;
  --paper: #f4f2ec;
  --lime: #d4ff2e;
  --red: #ff2b3d;
  --blue: #2a2cf2;
  --cyan: #22e3ff;
  --orange: #ff7a1a;
  --purple: #8a5cff;
  --nude: #d8c5b5;
  --ivory: #fbf7f1;
  font-family: 'Noto Sans CJK SC', 'PingFang SC', 'Hiragino Sans GB', 'Inter', sans-serif;
}
.eva-chip {
  display: inline-block;
  font-weight: 900;
  padding: 0.14em 0.42em;
  border-radius: 0.18em;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.32);
  line-height: 1.15;
}
.eva-card {
  border-radius: 24px;
  box-shadow: 0 14px 0 rgba(11, 11, 13, 0.88), 0 24px 48px rgba(0, 0, 0, 0.35);
}
```

### 2. 三大标志性运动曲线（GSAP `script`）
- **弹性弹出 (`EV.pop` → `back.out(1.9)`)**：
  ```js
  const tl = gsap.timeline({ paused: true });
  tl.fromTo('.eva-hook-chip',
    { scale: 0, opacity: 0, transformOrigin: '50% 50%' },
    { scale: 1, opacity: 1, duration: 0.38, ease: 'back.out(1.9)' },
    0.05
  );
  ```
- **指数滑入 (`EV.slide` → `expo.out`)**：
  ```js
  tl.fromTo('.eva-step-card',
    { x: -120, opacity: 0 },
    { x: 0, opacity: 1, duration: 0.45, stagger: 0.18, ease: 'expo.out' },
    0.2
  );
  ```
- **荧光笔涂抹高亮 (`T08 Article Highlight` → `backgroundSize`)**：
  ```js
  tl.fromTo('.eva-highlight',
    { backgroundSize: '0% 85%' },
    { backgroundSize: '100% 85%', duration: 0.5, ease: 'power3.out' },
    0.35
  );
  ```
- **T24 奢华裸色柔焦推进 (`T24 lxIn` → `power3.out`)**：
  ```js
  tl.fromTo('.eva-lx-card',
    { scale: 1.16, y: 20, opacity: 0 },
    { scale: 1, y: 0, opacity: 1, duration: 0.65, ease: 'power3.out' },
    0.1
  );
  ```

### 3. 抖音竖屏（`1080x1920`）与横屏（`1920x1080`）安全区铁律
- **叠加层透明背景**：当场景作为叠加包装层（`track: 1` 或 `track: 2`）挂载到主视频上方时，根容器背景必须设为 `transparent`（而非全屏不透明底色），只在顶部 Banner、角落徽章或下三分之一（Lower-Third）区域放置卡片，确保主视频的口播人物清晰可见！
- **只展示真实内容**：严禁在卡片中编造视频未提及的虚假统计数字；所有关键词、步骤标题、金句必须提炼自当前口播的真实 ASR 转写内容。
