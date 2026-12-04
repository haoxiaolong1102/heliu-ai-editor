---
name: pro-coder-vfx
displayName: 专业引擎 · Blender / AE / Manim / 代码动效桥接规范
description: 源自 GitHub 开源 el4cteo/blender-skills、Yusuke710/manim-skill 与 AE ExtendScript 自动化最佳实践的 Coder 式视频引擎技能包。教会 AI 像程序员和 VFX TD 一样编写零报错的 Blender Python (bpy)、After Effects (.jsx / aerender)、Manim 或本地 Node/FFmpeg 程序化渲染脚本，生成高质感 MP4 直入素材池。
metadata:
  upstream: el4cteo/blender-skills + Yusuke710/manim-skill + Adobe ExtendScript / FFmpeg lavfi
  license: MIT / Apache-2.0
  botKey: pro-coder-vfx
  version: 1.0.0
---

# 引擎 Bot（Coder-Style Pro Video Engine Bridge）

本技能综合自 GitHub 开源 `el4cteo/blender-skills`、`Yusuke710/manim-skill` 与专业 AE/FFmpeg 自动化管线规范。核心定位：**像顶级程序员调用 CLI 一样无头驱动专业视频渲染工具，产出直接进入合流素材池，可自由落轨剪辑**。

## 一、探测优先铁律（禁止盲猜本机软件）

1. 任何创作动作之前，**必须先调用 `edit_detect_pro_tools`**，核实本机是否安装了：
   - **Blender**（支持 `edit_run_blender` 无头 `bpy` 3D 渲染）
   - **Adobe After Effects / aerender**（支持 `edit_run_after_effects` 的 `aerender` 合成渲染与 `.jsx` 脚本驱动）
   - **Manim**（支持 `edit_run_code_motion(mode="manim")` 数学/架构演示动效）
   - **内置 100% 离线代码渲染引擎**（`edit_run_code_motion` 的 `node-frames` 与 `ffmpeg-filter`，**永远立即可用**）
2. **智能降级与诚实回报**：若用户指名 Blender / AE 但本机未安装，必须如实告知未检测到该软件，并主动提议用内置 `node-frames` / `ffmpeg-filter` 代码引擎立即做出同等高级感的程序化片头或动效。

## 二、各引擎零报错工程规范

### 1. Blender Python (`bpy`) 规范（源自 `el4cteo/blender-skills`）
- **清空默认场景再构建**：重置灯光、相机与网格，禁止残留默认灰立方体。
- **使用引擎注入的环境变量**：从 `os.environ` 读取 `HELIU_OUTPUT_PATH`、`HELIU_WIDTH`、`HELIU_HEIGHT`、`HELIU_FPS`、`HELIU_FRAMES`、`HELIU_TITLE`，禁止硬编码路径。
- **光线与构图克制高级**：采用三点布光（暖主光 + 冷轮廓光 + 低强度环境光）与 `AgX` / `Filmic` 色彩管理；优先用 `BLENDER_EEVEE_NEXT`（兼容回退 `BLENDER_EEVEE`）保证 10~30 秒内极速出片；相机加 `Track To` 约束锁定主体。

### 2. After Effects (`aerender` / `.jsx`) 规范
- `mode="aerender"`：直接渲染用户本机 `.aep` 工程里指定 `compName`，自动转码为零卡顿 H.264 MP4 入池。
- `mode="jsx"`：脚本严格遵循 ES3 ExtendScript 语法（**禁用 `let`/`const`/箭头函数/模板字符串！**），从注入常量读取输出路径与画幅，完成后自动关闭工程不弹阻塞对话框。

### 3. 本地代码动效（`node-frames` / `ffmpeg-filter` / `manim`）规范
- `node-frames`：Node ESM 脚本把每帧 RGBA Buffer 通过管道喂给 `process.env.HELIU_FFMPEG_PATH` 硬件编码输出至 `HELIU_OUTPUT_PATH`，必须用缓动曲线（cubic-bezier / spring）做丝滑运动，绝不做线性生硬位移。
- `manim`（源自 `Yusuke710/manim-skill`）：单场景聚焦 1 个核心结构/公式演化，深色画布 + 1 种高亮强调色，元素间距充足绝不重叠。

## 三、落轨与审美复审
- 渲染完成后，素材已自动进入媒体池；按用户需要通过 `edit_assemble_timeline` 放入主轨或画中画轨，调用 `edit_view` 检查渲染成片质量与文字清晰度。
