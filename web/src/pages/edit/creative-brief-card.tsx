import { useState } from 'react';
import { Button, Input, InputNumber, Spin } from 'antd';
import { ArrowUpRight, ListVideo, MessageSquareText, Pencil } from 'lucide-react';
import { AppModal } from '@/components/ui/product/app-modal';
import type { CreativeBrief, CreativeBriefState, CreativeReference } from '@/services/api/creative-brief';

const accessLabel: Record<CreativeReference['access'], string> = {
    metadata: '公开作品信息', article: '已读取页面正文', video: '已查看视频',
};

const platformLabel = { youtube: 'YouTube', bilibili: 'B站', douyin: '抖音' };
const sourceNumber = new Intl.NumberFormat('zh-CN');

function referenceDetails(reference: CreativeReference) {
    const seconds = reference.durationSeconds == null ? null : Math.round(reference.durationSeconds);
    const indexed = reference.discovery === 'public_web_index';
    const evidenceLabel = indexed ? '公开网页索引'
        : reference.discovery === 'direct_crawl' ? '作品原页采集'
        : reference.discovery === 'official_embed' ? '平台核验作品标题' : accessLabel[reference.access];
    return [
        reference.platform && platformLabel[reference.platform],
        reference.creator,
        seconds != null && (seconds >= 60 ? `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒` : `${seconds} 秒`),
        reference.viewCount != null && `${sourceNumber.format(reference.viewCount)} 次播放`,
        reference.likeCount != null && `${sourceNumber.format(reference.likeCount)} 个赞`,
        evidenceLabel,
        reference.publishedAt && `${indexed ? '索引所列日期' : '发布'} ${reference.publishedAt.slice(0, 10)}`,
        reference.observedAt && `核对 ${reference.observedAt.slice(0, 10)}`,
    ].filter(Boolean).join(' · ');
}

function referenceLink(value: string) {
    try {
        const url = new URL(value);
        if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
    } catch { /* Invalid references stay visible without a navigation target. */ }
}

export function CreativeBriefCard({ state, planning, loading, loadError, hasFootage, busy, handoffDisabled, onReload, onDiscuss, onConfirm, onSave, onHandoff }: {
    state?: CreativeBriefState;
    planning: boolean;
    loading: boolean;
    loadError?: string;
    hasFootage: boolean;
    busy: boolean;
    handoffDisabled: boolean;
    onReload: () => void;
    onDiscuss: () => void;
    onConfirm: (revision: number) => Promise<void>;
    onSave: (revision: number, brief: CreativeBrief) => Promise<void>;
    onHandoff: (revision: number) => void;
}) {
    const [editing, setEditing] = useState<{ revision: number; brief: CreativeBrief }>();
    const [working, setWorking] = useState(false);
    const [error, setError] = useState('');
    const draft = state?.brief;
    const confirmed = Boolean(state?.confirmedBrief && state.confirmedRevision === state.revision);
    if (!planning && !draft && !loadError) return null;

    async function submit(action: () => Promise<void>) {
        setWorking(true);
        setError('');
        try { await action(); }
        catch (reason) { setError(reason instanceof Error ? reason.message : '拍摄单保存失败'); }
        finally { setWorking(false); }
    }
    function setField<K extends keyof CreativeBrief>(key: K, value: CreativeBrief[K]) {
        setEditing(current => current ? { ...current, brief: { ...current.brief, [key]: value } } : current);
    }

    return <section className="creative-brief-card" aria-label="创作简报">
        <div className="creative-brief-heading"><ListVideo size={16} aria-hidden="true" /><strong>拍摄单</strong>
            {draft && state ? <span>{confirmed ? `已确认 v${state.confirmedRevision}` : `待确认 v${state.revision}`}</span> : null}
        </div>
        {loading ? <Spin size="small" /> : null}
        {loadError ? <div role="alert">{loadError}<Button size="small" type="text" onClick={onReload}>重新读取</Button></div> : null}
        {!loading && !draft && !loadError ? <p>可以说「直接采集抖音小狗日常」，或粘贴一条作品原链接，沿着原页的相关推荐找拍摄灵感。</p> : null}
        {draft && state ? <>
            <h3>{draft.title}</h3>
            <p>{[draft.platform, draft.audience].filter(Boolean).join(' · ')}</p>
            {draft.hook ? <p className="creative-brief-hook"><strong>开头</strong> {draft.hook}</p> : null}
            <details className="creative-brief-section"><summary>文案</summary><p className="creative-brief-script">{draft.script}</p></details>
            <details className="creative-brief-section" open><summary>{draft.shots.length} 个拍摄镜头</summary>
                <ol className="creative-brief-shots">{draft.shots.map((shot, index) => <li key={shot.id}>
                    <p><strong className="creative-brief-shot-number" title={shot.id}>{index + 1}.</strong><span className="creative-brief-shot-description">{shot.description}</span><small>{shot.duration} 秒</small></p>
                    <p>{shot.shooting}</p>
                    {shot.fallback ? <p>替代拍法 · {shot.fallback}</p> : null}
                </li>)}</ol>
            </details>
            <details className="creative-brief-section"><summary>参考案例（{draft.references.length}）</summary>
                {draft.researchNote ? <p>{draft.researchNote}</p> : null}
                <ul className="creative-brief-sources">{draft.references.map((reference, index) => {
                    const href = referenceLink(reference.url);
                    return <li key={`${reference.url}:${index}`}>
                        {href ? <a href={href} target="_blank" rel="noopener noreferrer">{reference.title} <ArrowUpRight size={12} aria-hidden="true" /></a> : <strong>{reference.title}</strong>}
                        <small>{referenceDetails(reference)}</small>
                        <p>{reference.observation}</p>
                    </li>;
                })}</ul>
            </details>
            {!confirmed && state.confirmedBrief ? <details className="creative-brief-section"><summary>此前已确认 v{state.confirmedRevision}</summary>
                <p><strong>{state.confirmedBrief.title}</strong></p>
                <ol className="creative-brief-sources">{state.confirmedBrief.shots.map(shot => <li key={shot.id}>{shot.id} · {shot.description}</li>)}</ol>
            </details> : null}
            <div className="creative-brief-actions">
                <Button size="small" icon={<MessageSquareText size={14} />} disabled={busy || working} onClick={onDiscuss}>聊着改拍摄单</Button>
                <Button size="small" icon={<Pencil size={14} />} disabled={busy || working} onClick={() => { setError(''); setEditing({ revision: state.revision, brief: draft }); }}>手改</Button>
                {!confirmed ? <Button size="small" type="primary" loading={working && !editing} disabled={busy || working}
                    onClick={() => void submit(() => onConfirm(state.revision))}>确认拍摄单</Button> : hasFootage ?
                    <Button size="small" type="primary" disabled={busy || working || handoffDisabled} onClick={() => onHandoff(state.confirmedRevision)}>按拍摄单开始剪辑</Button> : null}
            </div>
            {confirmed && !hasFootage ? <p>拍完后导入实拍，就可以开始剪辑。</p> : null}
        </> : null}
        {error && !editing ? <p role="alert" className="text-destructive">{error}</p> : null}
        {editing ? <AppModal title={`手改拍摄单 v${editing.revision}`} open confirmLoading={working} okText="保存草稿"
            onCancel={() => { if (!working) { setEditing(undefined); setError(''); } }}
            onOk={() => void submit(async () => { await onSave(editing.revision, editing.brief); setEditing(undefined); })}>
            <div className="creative-brief-editor">
                <label>标题<Input value={editing.brief.title} onChange={event => setField('title', event.target.value)} /></label>
                <label>开头<Input.TextArea rows={2} value={editing.brief.hook} onChange={event => setField('hook', event.target.value)} /></label>
                <label>文案<Input.TextArea rows={4} value={editing.brief.script} onChange={event => setField('script', event.target.value)} /></label>
                {editing.brief.shots.map((shot, index) => <fieldset key={shot.id}>
                    <legend>镜头 {index + 1} · {shot.id}</legend>
                    <label>拍什么<Input value={shot.description} onChange={event => setField('shots', editing.brief.shots.map((item, i) => i === index ? { ...item, description: event.target.value } : item))} /></label>
                    <label>秒数<InputNumber min={0.1} max={180} step={0.1} value={shot.duration} onChange={duration => { if (duration !== null) setField('shots', editing.brief.shots.map((item, i) => i === index ? { ...item, duration } : item)); }} /></label>
                    <label>拍法<Input.TextArea rows={2} value={shot.shooting} onChange={event => setField('shots', editing.brief.shots.map((item, i) => i === index ? { ...item, shooting: event.target.value } : item))} /></label>
                    <label>替代拍法<Input value={shot.fallback} onChange={event => setField('shots', editing.brief.shots.map((item, i) => i === index ? { ...item, fallback: event.target.value } : item))} /></label>
                </fieldset>)}
                {error ? <p role="alert" className="text-destructive">{error}</p> : null}
            </div>
        </AppModal> : null}
    </section>;
}
