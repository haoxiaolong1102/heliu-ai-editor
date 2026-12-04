import { Dropdown } from 'antd';
import { MoreHorizontal, Plus } from 'lucide-react';
import type { EditTimeline } from '@/services/api/edit-projects';

export const EDIT_TIMELINE_PANEL_ID = 'editing-active-timeline';

export function EditTimelineTabs({ timelines, activeId, busy, onSelect, onAdd, onRename, onRemove }: {
    timelines: EditTimeline[];
    activeId?: string;
    busy: boolean;
    onSelect: (timeline: EditTimeline) => void;
    onAdd: () => void;
    onRename: (timeline: EditTimeline) => void;
    onRemove: (timeline: EditTimeline) => void;
}) {
    const active = timelines.find(timeline => timeline.id === activeId);
    return <div className="editing-timeline-bar" aria-busy={busy}>
        <div className="editing-timeline-tabs" role="tablist" aria-label="工程时间线"
            onKeyDown={event => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'));
                if (!tabs.length) return;
                const index = tabs.findIndex(tab => tab === document.activeElement);
                const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
                    : (index + tabs.length + (event.key === 'ArrowLeft' ? -1 : 1)) % tabs.length;
                event.preventDefault();
                tabs[next]?.focus();
            }}>
            {timelines.map((timeline, index) => <button type="button" key={timeline.id}
                id={`editing-timeline-tab-${timeline.id}`} role="tab" aria-selected={timeline.id === activeId}
                aria-controls={EDIT_TIMELINE_PANEL_ID} tabIndex={(active ? active.id === timeline.id : index === 0) ? 0 : -1}
                className="editing-timeline-tab" disabled={busy} title={timeline.title}
                onClick={() => onSelect(timeline)}>{timeline.title}</button>)}
        </div>
        <button type="button" className="editing-timeline-action" disabled={busy} aria-label="新建空白时间线" title="新建空白时间线，沿用当前媒体池"
            onClick={onAdd}><Plus size={15} aria-hidden="true" /></button>
        {active && <Dropdown trigger={['click']} disabled={busy} menu={{
            items: [
                { key: 'rename', label: '重命名时间线' },
                { key: 'remove', label: '移除时间线', danger: true, disabled: timelines.length === 1 },
            ],
            onClick: ({ key }) => { if (key === 'rename') onRename(active); else if (key === 'remove' && timelines.length > 1) onRemove(active); },
        }}>
            <button type="button" className="editing-timeline-action" disabled={busy}
                aria-label={`${active.title}的时间线操作`} title="时间线操作"><MoreHorizontal size={17} aria-hidden="true" /></button>
        </Dropdown>}
        {busy && <span className="editing-timeline-loading" role="status">处理中…</span>}
    </div>;
}
