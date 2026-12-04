# 萌样原生剪辑会话过期：复核与最小方案

状态：2026-11-12 只读复核及待实现方案。本文件不是已实现功能说明；本轮不改会话代码、不增加 TTL、不取消鉴权。

## 已确认的链路

- `web/src/pages/edit/project.tsx` 通过 `openEditProject(projectId)` 获取编辑器地址、一次性 ticket 和已保存 revision，然后向内嵌编辑器的 `/__session` 提交表单。
- `web/src/services/api/edit-projects.ts` 的 `openEditProject` 使用现有产品 HTTP 层调用 `/edit-projects/:projectId/open`。项目归属和本地产品身份仍由后端校验。
- 当前桌面打包使用兼容版 `studio-gateway.mjs`、`studio-parent-origin.mjs`、`studio-native-session.mjs`。打包入口见 `scripts/package-mengyang-macos.py`；这些兼容模块目前来自本机兼容目录，而非源码内的同名完整实现，后续实现前应先归入受版本管理的源文件。
- 网关会话固定 12 小时；原生 Wails 内嵌页面使用随机 capability 路径，普通浏览器使用 HttpOnly cookie。session 缺失、过期、原生路径/会话类型不匹配均返回 HTTP 403、`reason: editor_session_required`，显示 `Open this editor through Seal`。
- `studio-native-session.mjs` 仅为同源请求补上原生 capability 路径，不能续期已过期的 session。路径不会附加到外部地址。
- `studio-client.js` 的 fetch 包装会维护写操作队列、operation ID、revision 和写错误，但未识别会话过期，也未向父页面请求重新获取 ticket。父页现有接收器校验 `event.origin`、`event.source` 和 `editId`，已有 `attempt` 状态能驱动重新打开。

## 本次现象与判断边界

现场编辑器进程启动于 11 月 11 日 20:20，报错复核时为 11 月 12 日 12:36，已持续约 16 小时，超过 12 小时会话期限。错误发生于导出进入渲染任务之前。这与过期鉴权分支一致，不能将其归为新的字体补丁失败，也不能单凭英文提示断言资源 URL 改写出错。

行为复核：正常退出剪辑页面并重新打开同一工程后，再点导出已建立新的 revision 7 渲染任务，并越过编译进入“Measuring capture speed”（25%），未再出现鉴权错误。由此确认重新获取会话可恢复该路径；未调大 TTL、绕过 Origin 校验或写数据库。

## 推荐最小实现

1. 内嵌页面收到 HTTP 403 时，只读取 `response.clone()` 的机器字段；仅 `reason === 'editor_session_required'` 触发一次 `beeftv:editor-session-expired` 消息。不要按错误文案猜测，不把 403 的其他权限问题自动续期。消息只带 editId 和本次页面的非敏感 generation，不带 capability、cookie、ticket。
2. 父页沿现有 message 接收边界验证来源、窗口、editId 和 generation，显示“剪辑连接已过期，工程已保存的内容仍在。重新连接后继续”。保持右侧 AI 对话和项目状态。
3. 重新连接复用 `openEditProject` 和表单提交流程，取得新的一次性 ticket，读取最新已保存 revision，只重建编辑 iframe。旧 capability 继续失效，不延长其权限。
4. 无待保存写操作且助手空闲时可自动重连一次；存在排队写入、未保存状态或助手仍在编辑时，只显示明确的重连操作，先保留用户当前输入。不能静默刷新丢掉未保存的修改，也不能无条件重放导致重复导出或重复写入。
5. 重连时让旧 selection、画面比例及更新准备请求以“连接已刷新，请重试”结束；新 iframe ready 后恢复可恢复的播放位置和界面选择，并从后端读取最新工程。恢复展示位置不能触发时间线写操作。
6. 若新 ticket 仍失败，停在可见错误和重试按钮，不循环刷新、不自动更换模型、不泄露授权值到日志或 URL 之外的持久记录。

第一版可以只做过期识别、中文提示和“重新连接”按钮，后续再增加有空闲/未保存判断的自动重连。保持现有 12 小时安全期限和单次 ticket 规则。

## 验收标准

- 模拟时间越过 12 小时，旧能力读取/写入均被拒绝，页面给出中文恢复动作。
- 正常父页面用当前用户身份取得新 ticket 后，读取同一工程最新 revision；旧 session、旧 ticket 重放、伪造来源、不同 editId 和跨源写入仍失败。
- 一次过期通知只请求一次重连；多条并发失败不导致循环重开。
- 右侧对话不丢失，正在运行的后台导出不被重连杀死，失败的导出请求不被偷偷重复提交。
- 用户有尚未保存的修改时不能静默刷新；没有未保存修改时才允许自动恢复。
- 原生 Wails capability 路径及普通浏览器 cookie 模式均回归。只在编辑器本机服务验证，不向第三方发送页面或诊断数据。

