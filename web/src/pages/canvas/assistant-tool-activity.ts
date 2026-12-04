import type { AgentToolEvent, AssistantToolActivity } from "@/services/api/agent-assistant";

/** 并行、重复及迟到事件按调用 ID 合并，结束状态不可退回执行中。 */
export function updateToolActivity(items: AssistantToolActivity[], event: AgentToolEvent): AssistantToolActivity[] {
    const index = items.findIndex(item => item.toolCallId === event.toolCallId);
    const previous = items[index];
    if (previous && previous.status !== "running") return items;
    const status = event.phase === "end" ? (event.isError ? "error" : "completed") : "running";
    const updated = status === "running" && (event.phase === "update" || previous?.updated === true);
    const detail = previous?.detail || event.detail ? { ...previous?.detail, ...event.detail } : undefined;
    if (previous?.status === status && Boolean(previous.updated) === updated && JSON.stringify(previous.detail) === JSON.stringify(detail)) return items;
    const item: AssistantToolActivity = { toolCallId: event.toolCallId, tool: previous?.tool || event.tool, status, ...(updated ? { updated: true } : {}), ...(detail ? { detail } : {}) };
    return index < 0 ? [...items, item] : items.map((value, i) => i === index ? item : value);
}

export function settleToolActivity(items: AssistantToolActivity[]): AssistantToolActivity[] {
    return items.map(item => item.status === "running" ? { ...item, status: "interrupted" } : item);
}

export function toolActivityLabel(tool: string): string {
    const exact: Record<string, string> = {
        media_read: "审片师 · 解析音视频素材",
        edit_media_pool: "素材库 · 读取工程媒体池",
        edit_media_info: "审片师 · 解析视频参数与音轨",
        edit_silences: "净口师 · 检测停顿与气口",
        edit_transcribe: "字幕师 · 启动本机离线语音转写",
        media_transcribe: "字幕师 · 提交语音识别任务",
        media_transcription: "字幕师 · 拉取逐字稿与时间戳",
        media_asr_status: "字幕师 · 检查语音识别能力",
        edit_view: "审片师 · 抽帧视觉复核画面",
        conversation_image_read: "审片师 · 查看对话图片",
        edit_read: "导演 · 读取当前工程文档",
        edit_history: "导演 · 读取剪辑历史记录",
        edit_undo_entry: "导演 · 撤销指定剪辑步骤",
        edit_assemble_timeline: "导演精剪 · 多轨剪辑/字幕/音效落盘",
        edit_apply_fine_cut: "精剪师 · 应用逐帧精剪方案",
        edit_sensory_inspect: "感官神经 · 眼耳并行审片体检",
        edit_set_taste_brief: "精神中枢 · 落盘审美定调单",
        edit_find_matched_sfx: "听觉神经 · 声学指纹定向选音",
        edit_aesthetic_audit: "审美监制 · 一票否决复审",
        edit_voice_enhance: "声学修音师 · 口播降噪与暖声修饰",
        edit_apply_canvas_template: "画布包装师 · 套用小圆画布主题",
        edit_detect_pro_tools: "引擎探测 · 扫描本机 AE / Blender / 代码引擎",
        edit_run_blender: "Blender 3D · 无头脚本渲染入池",
        edit_run_after_effects: "After Effects · 脚本/aerender 渲染入池",
        edit_run_code_motion: "代码动效引擎 · 本地程序化渲染入池",
        edit_batch_catalog_media: "看片场记 · 批量抽帧看懂全量素材",
        edit_organize_media_pool: "场记排序师 · 重命名 01→N 并按文案重排素材池",
        edit_native_export: "母片直出师 · 原生硬件无缝导出 MP4",
        edit_delivery_check: "终审质检 · 核查轨界/字幕/音画同步",
        edit_music_beats: "节奏师 · 检测配乐鼓点与节拍",
        edit_yue2_status: "配乐师 · 查询配乐任务状态",
        edit_yue2_generate: "配乐师 · 生成背景音乐",
        edit_split_element: "剪辑师 · 切割片段",
        edit_remove_element: "剪辑师 · 删除片段",
        edit_patch_element: "精修师 · 微调花字与片段属性",
        edit_import_reference_link: "素材采集师 · 导入视频链接",
        edit_analyze_reference: "参考片分析师 · 拆解参考片节奏",
        edit_narration_voices: "配音师 · 查看本机音色",
        edit_generate_narration: "配音师 · 生成真实旁白",
        read: "读取技能说明",
        skill_list: "查看已安装技能", skill_file: "读取技能文件", skill_author: "编写技能", skill_search: "搜索技能", skill_download: "下载技能",
        workspace_info: "检查工作目录", workspace_files: "处理工程文件", workspace_skill: "准备技能脚本", workspace_run: "执行工程脚本", workspace_runs: "读取脚本执行记录", workspace_install: "安装工程依赖",
        workspace_asset_import: "复制素材到工程", workspace_publish: "保存结果到资产库", assets_search: "检索资产库", web_search: "联网搜索", web_read: "读取网页", web_download: "下载工程素材",
        creative_brief_save: "保存策划稿", public_video_crawl: "采集作品原页", public_video_search: "查找公开作品",
        provider_channels_read: "读取模型渠道", provider_script_preview: "检查接口配置", provider_channel_save: "保存模型渠道",
        workflow_read: "读取制作流程", workflow_checkpoint: "保存制作进度", tool_result_read: "读取检查结果", media_generation_propose: "准备生成方案",
        media_generation_task: "查询生成任务", media_generation_list: "读取生成方案",
    };
    if (Object.hasOwn(exact, tool)) return exact[tool];
    if (tool.startsWith("hyperframes_")) {
        const labels: Record<string, string> = { context: "导演 · 读取当前工程与时间线", candidate: "制作候选场景", inspect: "检查场景",
            check: "检查场景可用性", lint: "检查场景结构", snapshot: "查看场景截图", review: "复查画面", candidates: "读取候选场景", export: "提交视频导出", exports: "读取导出任务", apply: "加入剪辑工程", import_asset: "导入素材" };
        return Object.hasOwn(labels, tool.slice(12)) ? labels[tool.slice(12)] : "导演 · 处理剪辑场景";
    }
    if (tool.startsWith("hypit_")) return "执行视频制作";
    if (/asr|transcrib/.test(tool)) return "处理语音识别";
    if (/workflow/.test(tool)) return "更新制作流程";
    if (/asset|media/.test(tool)) return "处理素材";
    if (/generation|generate/.test(tool)) return "准备生成任务";
    if (/edit|timeline|clip/.test(tool)) return "编辑时间线";
    if (/get|read|search|list|context/.test(tool)) return "读取工程内容";
    if (/canvas|node|edge/.test(tool)) return "调整画布";
    return "执行操作";
}
