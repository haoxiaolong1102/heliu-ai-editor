import { useEffect, useRef, useState } from 'react';
import { Button } from 'antd';
import { Check, MessageSquare } from 'lucide-react';
import { assertUserScope, type CapturedUserScope } from '@/lib/user-scope-guard';
import { downloadHyperframesPreview } from '@/services/api/edit-projects';
import type { EditorialPreview, EditorialProposal } from '@/services/api/agent-assistant';

type PreviewSource = { projectId: string; editId: string; scope: CapturedUserScope };

function validEditorialPreviews(proposal: EditorialProposal) {
    if (!Array.isArray(proposal.previews)) return [];
    const previews = new Map<string, EditorialPreview>();
    for (const preview of proposal.previews) {
        if (preview && typeof preview.candidateId === 'string' && /^candidate_[a-f0-9]{32}$/.test(preview.candidateId)
            && typeof preview.label === 'string' && preview.label.trim()
            && Number.isFinite(preview.duration) && preview.duration > 0) previews.set(preview.candidateId, preview);
    }
    return [...previews.values()].slice(0, proposal.previewKind === 'vlog' ? 1 : 2);
}

function EditorialPreviewPlayer({ preview, projectId, editId, scope, disabled, readOnly, isVlog, onApprove, onPlay }: PreviewSource & {
    preview: EditorialPreview;
    disabled: boolean;
    readOnly: boolean;
    isVlog: boolean;
    onApprove: (preview: EditorialPreview) => void;
    onPlay: (player: HTMLVideoElement) => void;
}) {
    const mediaLabel = isVlog ? '成片' : '小样';
    const [attempt, setAttempt] = useState(0);
    const [src, setSrc] = useState<string>();
    const [ready, setReady] = useState(false);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        let url: string | undefined;
        void downloadHyperframesPreview(projectId, editId, preview.candidateId, scope, controller.signal).then(blob => {
            if (controller.signal.aborted) return;
            assertUserScope(scope);
            if (blob.type !== 'video/mp4' || !blob.size) throw new Error('预览视频不可用');
            url = URL.createObjectURL(blob);
            setSrc(url);
        }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
        return () => {
            controller.abort();
            if (url) URL.revokeObjectURL(url);
        };
    }, [attempt, editId, preview.candidateId, projectId, scope]);

    const retry = () => {
        setSrc(undefined);
        setReady(false);
        setFailed(false);
        setAttempt(value => value + 1);
    };

    return <article className="editorial-preview-option" aria-label={preview.label}>
        <header><strong>{preview.label}</strong><span>{preview.duration.toFixed(1)} 秒</span></header>
        <div className="editorial-preview-video">
            {failed ? <div role="status">{mediaLabel}暂时无法播放<Button type="link" size="small" onClick={retry}>重试</Button></div>
                : src ? <video aria-label={`${preview.label}${mediaLabel}`} src={src} controls playsInline preload="metadata"
                    onLoadedMetadata={() => setReady(true)} onError={() => setFailed(true)} onPlay={event => onPlay(event.currentTarget)} />
                    : <p role="status">正在加载{mediaLabel}…</p>}
        </div>
        {typeof preview.description === 'string' && preview.description.trim() ? <p>{preview.description}</p> : null}
        {!readOnly ? <Button size="small" icon={<Check size={13} aria-hidden />} disabled={disabled || !ready || failed}
            onClick={() => onApprove(preview)}>{`确认并应用「${preview.label}」`}</Button> : null}
    </article>;
}

export function EditorialPreviews({ proposal, source, currentRevision, disabled, decisionBlocked, readOnly = false, onApprove, onDiscuss }: {
    proposal: EditorialProposal;
    source: PreviewSource;
    currentRevision?: number;
    disabled: boolean;
    decisionBlocked: boolean;
    readOnly?: boolean;
    onApprove: (preview: EditorialPreview) => void;
    onDiscuss: () => void;
}) {
    const players = useRef<HTMLDivElement>(null);
    const isVlog = proposal.previewKind === 'vlog';
    const title = isVlog ? 'Vlog 成片预览' : '导演小样';
    const previews = validEditorialPreviews(proposal);
    const stale = currentRevision !== undefined && currentRevision !== proposal.basisRevision;
    const pauseOthers = (current: HTMLVideoElement) => {
        players.current?.querySelectorAll('video').forEach(player => { if (player !== current && !player.paused) player.pause(); });
    };

    return <section className="editorial-previews" aria-label={title}>
        <header className="editorial-previews-heading">
            <strong>{readOnly ? `已保存的${title}` : title}</strong>
            <span>基于时间线 v{proposal.basisRevision}</span>
        </header>
        {stale ? <p role="status">{isVlog ? '时间线已更新，请让导演复查成片。' : '时间线已更新，请让导演重新制作小样。'}</p> : null}
        {readOnly ? <p role="status">可回看已保存的{isVlog ? '成片' : '小样'}，继续和导演讨论修改。</p> : null}
        <div ref={players} className="editorial-preview-options">
            {previews.map(preview => <EditorialPreviewPlayer key={preview.candidateId} {...source} preview={preview}
                disabled={disabled || decisionBlocked || currentRevision !== proposal.basisRevision} readOnly={readOnly} isVlog={isVlog} onApprove={onApprove} onPlay={pauseOthers} />)}
        </div>
        {!previews.length ? <p role="status">{isVlog ? '本轮成片尚不可播放，请让导演继续制作。' : '本轮没有可播放的小样，请让导演重新制作。'}</p> : null}
        <Button size="small" type="text" icon={<MessageSquare size={13} aria-hidden />} disabled={disabled} onClick={onDiscuss}>和导演讨论修改</Button>
        {decisionBlocked ? <p role="status">请先发送或清除输入框里的修改要求。</p> : null}
    </section>;
}
