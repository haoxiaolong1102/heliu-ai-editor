---
name: renoise-motion-kit
displayName: Renoise 动效插件包
description: 接入开源 renoise-kit (MIT) 的 Canvas2D 动效图形引擎、确定性无闪烁像素特效与 290 个峰值标定 CC0 音效。支持在合流剪辑工作台一键调用 10 款原生动效插件（逐字弹跳标题、人物穿插大字、弹性数字滚动、动态柱状图、脉冲折线标注、联动步骤条、擦幕名片条、35mm 确定性胶片颗粒、漂移暖色漏光、条带撕裂故障）及自定义 Canvas2D/RNFX 动效。
metadata:
  upstream: renoise-ai/renoise-kit
  license: MIT
  botKey: renoise-bot
  author: renoise-ai (adapted for HeliuStudio)
  version: 1.0.0
  category: motion-graphics
  tags: [renoise, motion-graphics, canvas2d, fx, sfx, counter, bars, callout, text-behind]
---

# Renoise 动效插件包（合流剪辑工作台原生集成）

本技能将开源项目 `renoise-ai/renoise-kit`（MIT 许可）最强的 **确定性 Canvas2D 动效模板**、`RNFX` 像素级无闪烁特效引擎与 **290 个带峰值标定的 CC0 音效** 无缝接入合流剪辑工作台时间线。

## 一、合流原生 10 款 Renoise 动效预设（直接通过 `edit_assemble_timeline` 的 `presets` 调用）

在合流时间线里，这 10 款动效由 `edit-host/renoise-motion.mjs` 以 GSAP 帧级同步驱动，支持**实时拖动预览、属性面板直接改字、无损 MP4 导出**：

| 预设 ID (`preset`) | 类型 | 默认时长 | 文案格式 (`text`) | 适用场景 |
|---|---|---|---|---|
| `rn-kinetic-headline` | 动效大字 | `3.2s` | `主标题文案\n高光词:关键词1,关键词2` | 逐字/逐词 `outBack` 弹性入场，开场金句与转折点 |
| `rn-text-behind` | 穿插巨字 | `3.6s` | `HELIU STUDIO`（单行巨字） | 人物/主体后方巨幅电影感大字，自动按画幅撑满缓推 |
| `rn-rolling-counter` | 数字滚动 | `3.4s` | `120,000+\n本月新增创作者` | 第一行自动解析前缀/数字/逗号/后缀高速跳数，落定带 `punch` 弹跳冲击 |
| `rn-data-bars` | 动态柱状图 | `4.0s` | `图表标题\n项目A:180\n项目B:75\n项目C:18` | 玻璃态卡片 + 多行数据柱依次弹性生长 + 最大值自动高亮 |
| `rn-pointer-callout` | 折线标注 | `3.2s` | `核心卖点标注文案`（可配 `anchorX`/`anchorY` `0–1`） | 脉冲光环 + 动画引线 + 圆角标签，精准指向画面局部细节 |
| `rn-step-progress` | 步骤进度条 | `4.5s` | `步骤1 \| 步骤2 \| 步骤3 \| 步骤4` | 随片段播放进度自动填充连接线并逐项点亮当前步骤 |
| `rn-lower-third` | 擦幕名片条 | `3.6s` | `主讲人姓名\n身份或出处说明` | 左侧色条展开 + 半透明底板横向擦出双行人物/来源条 |
| `rn-fx-film-grain` | 像素特效 | `4.0s` | 无需文案 | `RNFX.grain` 确定性 35mm 胶片颗粒（`soft-light` 混合，逐帧无随机闪烁） |
| `rn-fx-light-leak` | 像素特效 | `3.5s` | 无需文案 | `RNFX.leak` 暖色漂移电影漏光（`screen` 混合，平滑呼吸漂移） |
| `rn-fx-glitch-burst` | 像素特效 | `1.8s` | 无需文案 | `RNFX.glitch` 水平条带脉冲撕裂（适合高能转折与赛博切镜） |

### 推荐调用方式示例

在 `edit_assemble_timeline` 的 `presets` 数组里直接传入：

```json
{
  "preset": "rn-rolling-counter",
  "start": 2.4,
  "duration": 3.2,
  "text": "320%\n剪辑效率全面提升",
  "accent": "#d4f075"
}
```

```json
{
  "preset": "rn-pointer-callout",
  "start": 6.0,
  "duration": 3.0,
  "text": "4K 零拷贝秒读",
  "anchorX": 0.64,
  "anchorY": 0.42,
  "accent": "#7ff5d6"
}
```

## 二、399 个本地离线 CC0 音效（含 290 个 Renoise 峰值标定音效）

合流内置离线音效库已合并 `renoise-kit` 的全部 290 个 CC0 音效（共 23 个大类）：
- **转场划动**：`掠过 (whoosh)`、`划屏切换 (swipe)`、`翻卡 (card)`
- **信息/科技动效**：`科技数据 (data)`、`故障电流 (glitch)`、`键盘打字 (type)`、`激光 (laser)`
- **强调/结果落点**：`气泡弹出 (pop)`、`情绪爬升 (riser)`、`重击 (hit)`、`拳击重音 (punch)`、`重低音 (boom)`、`升级解锁 (power-up)`、`提示铃 (ding)`、`金币提示 (coin)`、`警示 (error)`、`快门 (camera)`

每条 Renoise 音效在 `catalog.json` 中都带有 `onsetSeconds` 和 `peakSeconds`（峰值时刻），排音效时可将 `start = 切镜时刻 - peakSeconds`，让呼啸/冲击最高点精准砸在切镜帧上。

## 三、深度自定义动效源码参考

当内置 10 款预设不足以表达复杂创意、需要编写自定义 HyperFrames HTML/Canvas 动效时，请用 `read` 读取本技能目录下的原版 MIT 参考源码：
- 确定性特效原语库：`references/fx.js`（提供 `hash`、`rng`、`ease`、`envelope`、`grain`、`vignette`、`leak`、`flash`、`letterbox`、`rgbSplit`、`glitch`、`strobe`、`punch`、`shake`，**严禁在动效帧里使用 `Math.random()`**）
- 7 套模板源码：`references/templates/{headline,text-behind,counter,bars,callout,steps,lower-third}.html`

## 四、使用克制原则

- 单个 30 秒口播中，动效图形叠层建议控制在 3–5 处高价值信息点（数字、对比、步骤、重点标注），避免整条片子密密麻麻遮住主讲人。
- 数据柱状图、计数器、折线标注的文字必须来自用户口播或真实素材，禁止编造虚假数字。
