import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { EDIT_TIMELINE_PANEL_ID, EditTimelineTabs } from '@/pages/edit/edit-timeline-tabs';

const main = { id: 'main', editId: 'edit_original', title: '主时间线' };
const second = { id: 'timeline_second', editId: 'edit_branch', title: '竖屏版' };
const callbacks = { onSelect: () => {}, onAdd: () => {}, onRename: () => {}, onRemove: () => {} };

test('the original timeline and a separate second timeline use the current panel and selected state', () => {
    const html = renderToStaticMarkup(<EditTimelineTabs timelines={[main, second]} activeId={second.id} busy={false} {...callbacks} />);
    expect(html).toContain('role="tablist" aria-label="工程时间线"');
    expect(html).toContain(`id="editing-timeline-tab-main" role="tab" aria-selected="false" aria-controls="${EDIT_TIMELINE_PANEL_ID}" tabindex="-1"`);
    expect(html).toContain(`id="editing-timeline-tab-timeline_second" role="tab" aria-selected="true" aria-controls="${EDIT_TIMELINE_PANEL_ID}" tabindex="0"`);
    expect(html).toContain('主时间线');
    expect(html).toContain('竖屏版');
    expect(html).toContain('aria-label="新建空白时间线"');
});

test('pending saves disable selections and new requests while retaining the original timeline label', () => {
    const html = renderToStaticMarkup(<EditTimelineTabs timelines={[main]} activeId={main.id} busy {...callbacks} />);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('disabled="" title="主时间线"');
    expect(html).toContain('disabled="" aria-label="新建空白时间线"');
    expect(html).toContain('role="status">处理中…');
});
