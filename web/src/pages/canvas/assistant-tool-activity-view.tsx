import { LoaderCircle, ChevronRight, CheckCircle2, AlertCircle, FileText, Terminal, Search, Clapperboard } from "lucide-react";
import { memo, useState } from "react";
import type { AssistantToolActivity } from "@/services/api/agent-assistant";
import { toolActivityLabel } from "./assistant-tool-activity";

const statusLabels = { running: "执行中…", completed: "已完成", error: "调用失败", interrupted: "已中断" };
function toolTarget(item: AssistantToolActivity): string {
    if (!item.detail?.input) return '';
    try {
        const input = JSON.parse(item.detail.input);
        if (!input || typeof input !== 'object' || Array.isArray(input)) return '';
        if (item.tool === 'edit_voice_enhance' && typeof input.mode === 'string') {
            return input.mode === 'broadcast' ? '播音室质感' : input.mode === 'off' ? '已关闭' : '自然降噪修饰';
        }
        if (item.tool === 'edit_native_export') {
            return `${input.resolution === '4k' ? '4K' : '1080p'} 无缝硬件直出`;
        }
        if (item.tool === 'edit_assemble_timeline') {
            const parts: string[] = [];
            if (Array.isArray(input.videoClips) && input.videoClips.length) parts.push(`${input.videoClips.length} 段画面`);
            if (Array.isArray(input.textOverlays) && input.textOverlays.length) parts.push(`${input.textOverlays.length} 条字幕/花字`);
            if (Array.isArray(input.presets) && input.presets.length) parts.push(`${input.presets.length} 个动效/音效`);
            if (parts.length) return parts.join(' · ');
        }
        const target = [input.label, input.command, input.script, input.path, input.file, input.query, input.url, input.candidateId]
            .find(value => typeof value === 'string' && value.trim());
        return typeof target === 'string' ? target.replace(/\s+/g, ' ').trim().slice(0, 240) : '';
    } catch { return ''; }
}

const ToolRow = memo(function ToolRow({ item, index }: { item: AssistantToolActivity; index: number }) {
    const [expanded, setExpanded] = useState(false);
    const StatusIcon = item.status === 'running'
        ? LoaderCircle
        : item.status === 'completed'
            ? CheckCircle2
            : AlertCircle;
    const target = toolTarget(item);
    return <li data-tool-status={item.status} className="canvas-assistant-tool-record">
        <details onToggle={event => setExpanded(event.currentTarget.open)}>
        <summary className="canvas-assistant-tool-record-heading" aria-label={`步骤 ${index + 1} ${toolActivityLabel(item.tool)}${target ? `：${target}` : ''}，${statusLabels[item.status]}`}>
            <span className="canvas-assistant-tool-step-num">{String(index + 1).padStart(2, '0')}</span>
            <StatusIcon size={13} className={item.status === 'running' ? 'canvas-assistant-tool-spinning' : 'canvas-assistant-tool-status-icon'} aria-hidden />
            <span className="canvas-assistant-tool-title-wrap">
                <span className="canvas-assistant-tool-title">{toolActivityLabel(item.tool)}</span>
                {target ? <span className="canvas-assistant-tool-target" title={target}>{target}</span> : null}
            </span>
            {item.status !== 'completed' ? <small className="canvas-assistant-tool-state">{statusLabels[item.status]}</small> : null}
            <ChevronRight size={12} className="canvas-assistant-tool-chevron" aria-hidden />
        </summary>
        {expanded ? <div className="canvas-assistant-tool-record-body">
        {item.detail?.input ? <div className="canvas-assistant-tool-detail"><span>调用参数</span><pre>{item.detail.input}</pre></div> : null}
        {item.detail?.output ? <div className="canvas-assistant-tool-detail"><span>返回回执</span><pre>{item.detail.output}</pre></div> : null}
        {!item.detail?.input && !item.detail?.output ? <p className="canvas-assistant-meta">{item.status === 'running' ? '等待工具返回结果…' : '这条记录没有保存执行详情。'}</p> : null}
        </div> : null}
        </details>
    </li>;
});

function activityIcon(tool: string) {
    if (/^workspace_(run|install)/.test(tool)) return Terminal;
    if (/search/.test(tool)) return Search;
    if (/^(read$|skill_|workflow_|tool_result_read|workspace_(info|files|runs)|web_read)/.test(tool)) return FileText;
    return Clapperboard;
}

function batchLabel(items: AssistantToolActivity[]) {
    const hasEdit = items.some(item => /^hyperframes_|^edit_|^media_transcrib/.test(item.tool));
    if (hasEdit) return '导演分步工具调用链';
    const labels = [...new Set(items.map(item => {
        if (/^workspace_(run|install)$/.test(item.tool)) return '运行了命令';
        if (/^(read$|skill_(file|list)|workflow_read|tool_result_read|workspace_(info|runs))/.test(item.tool)) return '读取了文件与工程';
        if (/^web_|search|crawl/.test(item.tool)) return '检索了资料';
        if (/^workspace_/.test(item.tool)) return '处理了工程文件';
        return '调用了制作工具';
    }))];
    return labels.length <= 2 ? labels.join('，') : '执行了制作操作';
}

export const AssistantToolActivityView = memo(function AssistantToolActivityView({ items }: { items: AssistantToolActivity[] }) {
    if (!items.length) return null;
    const current = items.findLast(item => item.status === 'running');
    const doneCount = items.filter(item => item.status === 'completed').length;
    const Icon = current ? LoaderCircle : activityIcon(items[0].tool);
    return <details open className="canvas-assistant-tool-activity" aria-label="导演分步工具执行记录">
        <summary><Icon size={14} className={current ? 'canvas-assistant-tool-spinning' : undefined} aria-hidden />
            <span>{batchLabel(items)}<small> · {current ? `执行中 ${doneCount}/${items.length}` : `共 ${items.length} 步`}</small></span>
            {current ? <small role="status">{toolActivityLabel(current.tool)}</small> : null}
            <ChevronRight size={13} className="canvas-assistant-tool-chevron" aria-hidden />
        </summary>
        <div className="canvas-assistant-tool-records">
            <ul>{items.map((item, idx) => <ToolRow key={item.toolCallId} item={item} index={idx} />)}</ul>
        </div>
    </details>;
});
