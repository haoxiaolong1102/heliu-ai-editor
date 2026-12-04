# 萌样剪辑工作台：SEAL 底座迁移记录

首次记录：2026-11-11；最新现场证据更新：2026-11-12。本文记录当前代码、安装与检查边界。中文标题动效与单个音效的原生编辑、续聊、预览和导出已通过，不代表全部旧功能已迁移或所有复杂长视频场景已验证。

## 已知检查结果

| 检查项 | 当前结果 | 证据或范围 |
| --- | --- | --- |
| 桌面前端构建 | 通过 | `web` 中 `bun run build:desktop` |
| TypeScript 类型检查 | 通过 | `web` 中 `tsc --noEmit`；与 Vite 构建分别执行 |
| 会话恢复回归 | 7 项通过 | `agent-host/session-recovery.node.test.mjs`，包含真实 HTTP host 重启测试；使用测试模型，不等同于真实账号验收 |
| 素材导入回归 | 4 项通过 | `scripts/test_import_mengyang_library.py`，覆盖白名单、仅本机 API、幂等更新与重定向凭据保护 |
| 助手素材归属检查 | 5 项定向 HTTP 测试通过 | 包括 `backend/internal/handler/assistant_library_asset_test.go`；当前用户拥有的、回合中发现或新发布的素材可读，越权和无回合访问仍被拒绝 |
| 画布保存与助手接线回归 | 37 项通过 | 覆盖保存、重命名、发送前同步及现有持久化链路；不将这些检查等同于完整现场验收 |
| 中文候选 HTML 编码回归 | 3 项通过 | `edit-host/test/hyperframes-encoding.test.mjs`，含真实 Chromium 经 HTTP 读取无 charset 响应头页面的验证 |
| 内置画布图片插入与绑定 | 5 项真实 HTTP 测试通过 | `backend/internal/handler/assistant_canvas_asset_test.go`；实际 PNG 上传、插入与原字节读取、移动/绑定、跨用户和跨画布拒绝、CAS、批次失败回滚与真实工具发现 |
| 图片工具桥接与既有写入边界 | 9 项桥接、18 项定向回归通过 | `agent-host/operation-bridge.test.mjs` 及 canvas / agentops 定向检查；不是全后端测试通过的声明 |
| Codex 桥接外部 MCP 隔离 | 21 项回归通过 | `../seal-codex-bridge/test_bridge.py`；进程级禁用外部 MCP，并检查实际生效配置 |
| 离线字体与取消链 | 4 项 Python、6 项 Node 检查通过 | 字体补丁、离线字体解析及渲染取消；取消 5 秒后 SIGTERM、再 2 秒后 SIGKILL，仅针对本任务子进程 |
| 桌面安装与启动 | 2.0.0 已统一部署并打开 | `/Applications/萌样剪辑工作台.app`；最新前端构建和类型检查通过；原 `/Applications/Seal.app` 保留且签名验证仍通过 |
| 旧素材导入 | 305 项完成，0 失败 | 255 条音频、50 张 PNG；导入报告与界面显示一致 |
| 新版原生画布 AI 对话 | 该素材联动场景通过 | 右侧聊天一轮约 26 秒，将真实 Cat face 图片放到已有文字右边；可访问性树与截图均确认图片显示，标题和文字保留，没有新生图或付费生成调用 |
| 新版原生剪辑首轮与预览 | 通过该场景 | 工作台内生成 6 秒标题动效，工程达到 v2，预览画面正确；重启后工程与会话仍在 |
| 新版原生剪辑续聊 | 该连续修改场景通过 | 6 秒首轮之后重启，再在同一聊天将工程改为 5 秒、替换大标题、加入音量 25% 的 Ding 音效，保存至 v7 |
| 新版视频导出 | 本次短片场景通过 | 原生界面导出 v7：5 秒、1920×1080、30fps、H.264 与 AAC；150 帧完整解码，中文和实际音效通过检查 |
| Dock 入口 | 已更新 | 经用户明确授权，用系统配置原位替换为新版应用路径，其余 26 个条目未改动 |

本次导入报告为 `../seal-codex-bridge/mengyang-library-import-report.json`：`selected=305`、`completed=305`、`created=305`、`failed=0`，预计媒体复制量 42,446,875 字节。报告是文件写入证据，界面显示是独立的可见性检查。

## 来源与保留的架构

基础为 [SEAL v1.7.9](https://github.com/wenlei-xu/Seal/tree/v1.7.9)，源码快照提交 `8738d1b9be3da375123d33e50135fa94bfe5cabb`。源代码位于 `/Volumes/拓展1t/rea/seal-source`。这是基于公开源码的本机衍生版本；保留原 `LICENSE`、`NOTICE`、`THIRD_PARTY_NOTICES.md`，并在应用包内加入 `MENGYANG-NOTICE.txt`。原 NOTICE 中 SEAL、BeefTV、Infinite Canvas 及第三方作者的来源和权利声明继续适用，不暗示原作者背书。

沿用 React / TypeScript / Vite 前端、Wails 桌面壳、Go 本机后端、SQLite、本地资产存储、Pi SDK Agent 和原编辑运行端。没有把旧萌样页面嵌到新界面，也没有另建模拟时间线。

原生剪辑助手的实际链路为：

1. `web/src/pages/edit/project.tsx` 获取当前编辑工程上下文和可视选区，并使用 `useCanvasAssistant`。
2. `web/src/pages/canvas/use-canvas-assistant.ts` 将用户消息与当前工作区状态交给本机助手接口，接收实际工具事件和修改通知。
3. `agent-host/session-owner.mjs` 管理当前会话、历史与每轮启用的技能；`agent-host/server.mjs` 提供会话和聊天服务。
4. `agent-host/edit-bridge.mjs` 调用真实编辑工具，读取工程、媒体信息和渲染画面，使用操作 ID 与预期修订号保护写入。
5. `agent-host/hyperframes-bridge.mjs` 支持候选方案、检查、快照与提交到时间线。`creator-bridge.mjs` 和 `workflow-journal.mjs` 管理创作步骤与可恢复的工作记录。

画布、剪辑沿用共同资产库，但两者不是同一种工程文档。画布组织节点和素材；剪辑维护独立时间线。`web/src/pages/edit/edit-assets.tsx` 保留保存素材到资产库、导入剪辑、刷新资产状态的实际链路。保留 Skill Hub、模型渠道、项目管理、外部 Agent 和原生助手；保留不等于所有渠道、技能和生成类型都已逐项验收。

## 新增与修改的代码

### 界面与导航

| 文件 | 行为 |
| --- | --- |
| `web/src/components/layout/workspace-mode-switch.tsx` | 新增常驻「剪辑 / 画布」双入口，并标识当前模式 |
| `web/src/components/layout/workspace-sidebar-nav.tsx` | 萌样文字品牌、剪辑工作台副文、开发者星爵；新建剪辑优先，保留素材、技能和配置入口 |
| `web/src/components/layout/app-top-nav.tsx` | 画布内部也显示模式切换，避免进入画布后难以返回剪辑 |
| `web/src/router.tsx` | 默认 `/` 进入 `/editing`；原总览保留在 `/overview` |
| `web/src/pages/edit/index.tsx` | 清晰的新建剪辑与画布入口；`?mode=new` 打开原生新建工程流程 |
| `web/src/pages/canvas/canvas-assistant-copy.ts`、`canvas-assistant-sidebar.tsx`、`web/src/pages/edit/project.tsx` | 按显式页面模式区分空态；剪辑显示对话剪辑、停顿、字幕、动效音效、文字出片建议；画布保持原分镜建议，没有增加关键词路由 |
| `web/src/stores/use-appearance-store.ts`、`web/src/lib/skin-themes.ts` | 新默认品牌与深蓝黑主题；保留用户自定义配置 |
| `web/src/styles/globals.css`、`web/src/styles/workspace-product.css` | 统一层级、侧栏与模式栏，少量薄荷色强调，尊重减少动画偏好 |
| `web/index.html`、`web/public/brand/mengyang-wordmark.svg`、`web/src/components/ui/aceternity/full-screen-loader.tsx`、`web/src/pages/home/home-dashboard.tsx` | 标题、加载画面、文字标识与可访问名称改为萌样 |

页面品牌采用文字，不再使用 SEAL 或旧飞鸟图形。此次桌面包仍复用现有萌样图标文件，已独立保存在 `build/mengyang/MengyangMascot.icns`，打包不再依赖旧应用目录；不将其表述为本次新设计的吉祥物。

### 本机壳、会话与迁移工具

- `backend/cmd/desktop/main.go`：应用名与窗口标题改为萌样；默认数据目录为 `MengyangStudio`；运行端路径绑定到当前应用资源；禁用原 SEAL 更新源，避免更新器将衍生包替换回原版。
- `agent-host/session-owner.mjs`、`agent-host/server.mjs`：修复首条助手回复之前的空会话没有落盘、当前指针悬空导致重启后会话 ID 不一致的问题。持久化 SDK 的真实会话头，读取历史时先协调悬空指针；保留现有历史、拒绝过期 ID，不通过伪造消息或重放模型操作修复状态。
- `agent-host/session-recovery.node.test.mjs`：7 项回归覆盖空会话、回复前中断、历史保留、旧悬空指针、损坏指针以及 HTTP host 重启。
- `backend/cmd/mengyang-import-config/main.go`：从原配置正常读取，使用目标工作区自己的加密机制保存；目标已有模型设置时拒绝覆盖。
- `backend/cmd/mengyang-import-library/main.go`、`scripts/import-mengyang-library.py`：通过正常、已认证的本机资产 API 导入审核过的媒体清单，校验文件大小和 SHA-256，使用稳定资产 ID 和幂等键；保留用户已修改的名称与来源元数据。
- `scripts/package-mengyang-macos.py`：生成独立应用包；拒绝覆盖已存在的目标应用；保留授权文件，执行本机签名及签名验证。
- `backend/internal/canvas/agent_asset_binding.go`、`agent_writes.go`、`backend/internal/operations/ops.go`：扩展原 `canvas.nodes.create` / `canvas.node.update`，支持从素材库绑定真实图片和指定画布位置；仍由同一领域服务执行局部修改。
- `agent-host/operation-bridge.mjs`：向内置助手公开 `assetId` / `position` 参数，保留当前画布和回合身份；打包时独立替换该文件，避免修改硬链接的原 SEAL 文件。
- `scripts/mengyang_offline_fonts.py`、`edit-host/render-worker.mjs`、`render-workers.mjs`：为萌样导出进程提供受控离线字体解析和可终止的渲染取消路径；补丁锁定 HyperFrames 0.8.130，版本或锚点不匹配即拒绝修改。

### 现场发现后修复的同步问题

1. **库里存在素材，助手读取却被拒绝。** 原回合权限快照没有包含回合开始后才发现或发布的资产。`backend/internal/handler/assistant_scope.go` 的 `allowOwnedAssistantAssetRead` 及 `agent_ops.go` 调用点，在正常鉴权、活动回合与用户归属校验后，仅补足 `asset.get` 的读取范围，不放宽其他工作区读取或画布写入权限。5 项定向 HTTP 检查通过，包括导入资产和新发布资产的长 ID 场景。
2. **画布刚保存或重命名，助手仍读旧状态。** `web/src/pages/canvas/use-canvas-project-lifecycle.ts` 中本地保存先落盘再同步后端；重命名沿用同一同步路径。`project.tsx` 将 `prepareCanvasForAssistant` 接入 `use-canvas-assistant.ts` 的 `beforeSend`，构建上下文和发消息之前等待真实保存完成。保存失败或真实版本冲突会中止发送，保留原 CAS 与日志机制。相关 37 项回归通过。
3. **中文候选标题预览乱码。** `edit-host/hyperframes-scenes.mjs` 生成的候选 HTML 原先缺少明确字符集，预览 HTTP 响应又没有 charset，浏览器可能按错误编码解码。现在在文档头部声明 `<meta charset="utf-8">`，保留原内容与字体；3 项编码回归包含真实 Chromium HTTP 验证。
4. **实际画面已横屏，顶栏仍显示竖屏。** `web/src/pages/edit/project.tsx` 原先仅在 iframe 首次加载或手动画幅保存回执时设置尺寸。AI 编辑会更新工程版本，但不会更新这个显示值。现在打开工程及保存版本变化时，重新通过现有 `getEditContext` 读取 `overview.width/height`，忽略旧版本与失效请求；移除没有版本号的初始尺寸消息覆盖。该修改只同步显示，不改写工程。
5. **能读到素材，却不能把素材真正放上画布。** 上游 `canvas_nodes_create` 仅有 title/type/prompt，实际领域服务也只创建空节点；更新工具同样缺少图片绑定。现已扩展原 create/update schema 和执行函数，接受当前用户的 `assetId` 与可选 `position`。图片 URL、资源引用、尺寸等由已就绪的真实资产派生，模型不能自行指定 URL；移动或绑定不替换整份文档。沿用用户归属、当前画布范围、CAS、操作幂等与最终资源校验，拒绝跨工作区和无活动回合请求。当前 `assetId` 绑定限已入库的本机图片，不宣称同一新接口已支持全部媒体类型。
6. **模型误走外部 SEAL MCP。** 桥接曾试图用空 `mcp_servers={}` 隔离外部工具，但 Codex 会将它与用户配置合并，已安装的外部 SEAL MCP 仍可能出现。模型遇到内置图片绑定缺口后尝试外部整文档操作，随后被权限边界拒绝。现在桥接启动前通过官方 CLI 获取服务器名称并逐项禁用，启动后再次检查实际配置；检查不通过就不启动模型回合，不修改用户的全局 Codex 配置。所有编辑回到本轮工作台提供的原生动态工具，配套 21 项桥接回归通过。
7. **导出隐式下载字体可能卡住，取消又未真正停进程。** 上游即使已有打包字体，也可能继续请求 Google 字体。萌样导出 worker 的专用标记使隐式字体解析优先使用打包字体或本机字体，保留作者显式写入的 `@font-face`，不全局改变原 SEAL 行为。取消处理兼容 Studio 已先标记 cancelled 的情况；5 秒后向该任务 worker 发送 SIGTERM，再等 2 秒仍未退出才发送 SIGKILL，即在约 7 秒发出强制终止。对应 Node 测试含忽略 IPC/SIGTERM 的子进程，确认关闭在测试的 10 秒界限内返回。字体相关 4 项 Python 与 6 项 Node 检查通过；实际成片导出仍需单独验收。

本轮定向后端回归之外，较宽的测试筛选曾触发两项旧 `generation_propose` 用例，因测试配置没有可用图片模型而失败。此处如实记录，未将定向通过扩展为全后端通过，也未据此更换用户模型。

## 数据和 AI 连接的边界

默认新数据目录为 `~/Library/Application Support/MengyangStudio`，应用标识为 `local.xingjue.mengyang.studio`。数据库、项目、资产、会话与加密后的模型配置属于新工作区；不会隐式继续打开旧 Concat 或 SEAL 的项目目录。开发时仍支持显式 `CANVAS_DESKTOP_DATA_DIR` 覆盖，排查时应核对是否设置了该变量。

新萌样与原 SEAL 可共用已经配置的本机 Codex / ChatGPT 桥接进程。桥接把原生助手协议连接到已有 Codex 登录，编辑工具仍由工作台自身执行；并非要求用户回到 Codex 聊天窗口操作。新工作区只导入所需的模型连接设置，并重新加密保存，没有复制 Codex 登录凭据，也不共用原 SEAL 的会话数据库。

共用桥接服务不等于共用项目状态，也不等于已自动获得生图、配音、音乐或视频生成 API。文本助手与图像、视频、音频、ASR 渠道仍有各自配置；ChatGPT 连接依赖网络、登录状态及账号额度。

跨夜停留约 16 小时的现场操作曾触发编辑器原生会话 401：该会话 TTL 为 12 小时。返回剪辑工程列表，再打开同一工程即可恢复，工程和聊天没有丢失。保留安全 TTL，尚未实现过期前自动续期；这是目前可复现的体验边界，不能写成已自动修复。该 TTL 与模型桥接的单轮执行时限不是同一机制。

## 旧素材兼容范围

迁移清单为 `../seal-codex-bridge/mengyang-legacy-library.json`，源文件按只读方式检查。文件存在、原名可核验且符合现有资产 API 类型的媒体才进入迁移。

| 内容 | 处理结果 |
| --- | --- |
| 255 条音频 | 已导入共同资产库，保留原名和已有来源信息 |
| 50 张 PNG | 已导入共同资产库，界面已显示 |
| 86 个字体文件 | 尚未适配到字体渲染资源；不是图片、视频、音频资产，不能按普通素材上传冒充字体库 |
| 188 个依赖 MOV 适配的贴纸 | 未导入，需进一步解决透明视频及运行端兼容 |
| 954 项旧 SDK 效果集合及其他专用效果包 | 没有整体移植；需逐项确认格式、依赖运行端、参数、预览和导出能力 |
| 旧 Concat 工程 | 未自动转换为 SEAL 时间线，旧工程文件不能直接视为兼容 |
| 未核实名称的 8 条音频、自制 6 条音频、12 个几何或背景贴纸、1 项非媒体动画配方 | 清单排除，没有用占位资源补数量 |

媒体可导入不意味着附带无限制使用许可；原素材来源和已有许可信息保留，不能把底座的 MIT 许可扩展解释为所有素材的许可。此次没有宣称全部特效、字体、动效或旧技能已完成迁移。

## 体积、打包和原版保留

为了避免重复占用大型媒体运行端的磁盘空间，打包脚本优先通过同卷硬链接复用原 SEAL 的 `agent-host`、`edit-host`、CLI 和兼容插件资源，失败时才普通复制。这是硬链接复用，不是仅创建指向原应用路径的快捷方式。

需要修改的 JavaScript 先复制为新文件，再原子替换目标，以获得独立 inode，避免修改原 SEAL。后续维护同样禁止原地写入共享的运行端文件。两个应用共用的文件在普通目录体积统计中可能被重复计数，不能直接相加作为实际新增磁盘占用。

原 `/Applications/Seal.app` 保留作对照。新包使用独立可执行文件、品牌、数据目录和指定运行端。当前构建依赖本机已有的兼容运行端资源，不应描述为已经验证了从零下载全部运行端的一键构建流程。应用采用本机 ad-hoc 签名，不代表 Apple 公证或面向所有电脑的发行认证。

### 旧入口与构建缓存清理

已删除旧「新觉」「星爵」别名应用和用户 Applications 中的旧离线剪辑台备份，以及 Concat 可再生成的 incremental 构建缓存；第一批记录见 `../seal-codex-bridge/legacy-cleanup-20261111.json`，其中 incremental 的已分配空间约 16.34 GiB。其后又删除旧主应用 `/Volumes/拓展1t/rea/星爵剪辑工作台/萌样剪辑工作台.app`（记录大小 407,004,051 字节）及同目录的 `启动新觉工作台.command`、`启动星爵工作台.command`、`启动萌样剪辑工作台.command`。

后续另清除已不需要的构建产物 1,281,912,832 字节，并在确认无运行进程、无新应用依赖后清除旧 Rust `target/quick` 编译产物 4,319,363,072 字节。四批记录合计为 **23,556,215,699 字节，约 23.56 GB**（十进制）。这是累计删除文件的记录口径，包含开发期间新产生后清掉的构建文件，不是安装新版后磁盘可用空间的净增加；也不是运行内存释放量。最后一批审计见 `../seal-codex-bridge/old-rust-quick-cleanup-20261112.json`。

旧工作台源码、真实素材、工程及 API 数据未随入口删除。Dock 已按用户明确授权，通过系统配置将原持久条目原位替换为 `/Applications/萌样剪辑工作台.app`，其余 26 项完全未动。

## 现场端到端验收

下表来自实际操作新版应用，不使用外部制作的成片代替工作台执行结果：

| 场景 | 应记录的证据 | 当前状态 |
| --- | --- | --- |
| 画布原生聊天 | 工程、输入、实际工具事件、画面变化、续聊结果 | 改名后续聊更新标题/文字已自动同步；新增一轮约 26 秒将真实 Cat face 图片置于已有文字右边，可访问性树与截图确认显示，原标题和文字保留；没有调用生图或付费生成 |
| 剪辑原生聊天 | 实际工程、指令、修订与可见修改 | `cut_294bd1d24719980103002f8a457da588` 首轮生成 6 秒标题动效，v2，预览正确；不是在 Codex 外部制作后导入 |
| 重启恢复 | 应用重启后的工程与会话 | 工程与会话仍在，已现场确认 |
| 继续修改同一工程 | 上一轮结果、下一轮修改、历史和工程状态一致性 | 重启后继续修改同一工程，缩至 5 秒、替换大标题、加入音量 25% 的 Ding，保存到 v7，已完成该场景 |
| 素材跨模式使用 | 资产库到画布、资产库到时间线的实际结果 | Cat face 原图片到画布、Ding 音效到剪辑工程均已验证；不代表每一种资产类型已逐项通过 |
| 超时恢复 | 超过原生会话 TTL 后重新进入工程 | 跨夜约 16 小时出现 401，返回列表后打开同一工程恢复；12 小时 TTL 未改，自动续期未做 |
| 预览与导出 | 播放结果、导出文件、时长、音画和文本检查 | 工作台导出记录显示 v7 导出完成；实际 5.000 秒 MP4，1920×1080、30fps、H.264、48kHz 双声道 AAC；150 帧完整解码无错误，中文正确，单次 Ding 有声音，未检测到持续黑屏 |

成片由界面触发的任务 `export_0512b660da19475ca6ada9e020b937ef` 产生，inputRevision=7，764,349 字节；SHA-256 为 `3ec33a9c70fb243f4863cb34f1f5d42afac1ef58396f602d33b331a7b636b549`。验收数据见 `../seal-codex-bridge/qa/mengyang-v7-export-check.json`，抽帧见同目录 `mengyang-v7-export-frame.png`。首个字体阻塞任务保留失败状态，没有伪造成功或修改数据库状态。

此次 5 秒导出约 100 秒，含首次捕获校准，不能称为实时导出。测试范围为中文动效标题与单个音效；长视频、复杂混合素材、旧 SDK 和全量生成渠道仍需分别验证。当前构建、类型检查和自动测试不能替代这些后续产品体验验收。
