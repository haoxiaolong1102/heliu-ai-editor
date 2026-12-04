import { useEffect, useRef, useState } from 'react';
import { Button } from 'antd';
import { ArrowDownToLine, ArrowUpRight, AudioLines, Captions, Sparkles } from 'lucide-react';
import { AppModal } from '@/components/ui/product/app-modal';
import './edit-workflow-library.css';

const sampleRoot = `${import.meta.env.BASE_URL}editorial-samples/`;

type Sample = {
    path: string;
    name: string;
    details: string;
    mime: 'video/mp4' | 'audio/mpeg';
    credit: string;
    sourceUrl?: string;
};

const samples: Sample[] = [
    { path: 'moon-phase.mp4', name: '月相变化 · NASA SVS.mp4', details: '6 秒 · 1280 × 720 · 静音', mime: 'video/mp4',
        credit: 'NASA Scientific Visualization Studio · 公共领域', sourceUrl: 'https://svs.gsfc.nasa.gov/5415/' },
    { path: 'lunar-steps.mp3', name: '月面漫步 · 萌样配乐.mp3', details: '8 秒 · 轻柔琶音', mime: 'audio/mpeg', credit: '萌样原创示例' },
];

const workflows = [
    { title: '口播精剪', icon: Captions,
        description: '先检查当前时间线，再处理重复口播与不自然的停顿。',
        prompt: '精剪当前时间线的口播。用实际转写和音频检测定位重复话语及过长停顿，保留自然换气、完整句意和原字幕。遇到没有证据的切点先保留，完成后告诉我实际改了哪里，先不导出。' },
    { title: '可编辑章节动画', icon: Sparkles,
        description: '将章节标题放到单独的时间线轨道，方便再改。',
        prompt: '在当前时间线的播放位置添加一个 3 秒的可编辑章节标题，文案为“月亮为什么有阴晴圆缺”。用简洁白字做淡入淡出，保留现有画面、字幕和原音，不遮挡已有内容。完成后查看当前合成画面，先不导出。' },
    { title: '讲解配乐', icon: AudioLines,
        description: '先导入一条配乐，再对齐声音和片段的进出点。',
        prompt: '用我已导入的配乐为当前讲解片段做铺底。检查当前音频轨道，只调整配乐范围和音量，让它在口播下保持轻柔，首尾淡入淡出并对齐画面。没有可用配乐时告诉我需要导入哪种声音，先不导出。' },
];

type Props = {
    open: boolean;
    onClose: () => void;
    onUsePrompt: (text: string) => void;
    onImportFiles: (files: File[]) => void;
    onOpenTextPresets?: () => void;
};

export function EditWorkflowLibrary({ open, onClose, onUsePrompt, onImportFiles, onOpenTextPresets }: Props) {
    const [view, setView] = useState<'media' | 'workflow'>('media');
    const [loading, setLoading] = useState<string>();
    const [error, setError] = useState('');
    const operation = useRef<AbortController | null>(null);

    useEffect(() => {
        if (!open) {
            operation.current?.abort();
            setLoading(undefined);
            setError('');
        }
        return () => operation.current?.abort();
    }, [open]);

    async function importSample(sample: Sample) {
        if (operation.current) return;
        const controller = new AbortController();
        operation.current = controller;
        setLoading(sample.path);
        setError('');

        try {
            const response = await fetch(`${sampleRoot}${sample.path}`, { signal: controller.signal });
            if (!response.ok) throw new Error('无法读取内置示例，请稍后重试。');
            const blob = await response.blob();
            if (!blob.size || blob.type.startsWith('text/')) throw new Error('内置示例文件缺失或不可用。');
            if (controller.signal.aborted) return;
            onImportFiles([new File([blob], sample.name, { type: sample.mime })]);
            onClose();
        } catch (reason) {
            if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '无法读取内置示例。');
        } finally {
            if (operation.current === controller) operation.current = null;
            if (!controller.signal.aborted) setLoading(undefined);
        }
    }

    return <AppModal title="剪辑示例" open={open} onCancel={onClose} width={860} footer={null}>
        {open ? <div className="edit-workflow-library">
            <div className="edit-workflow-library-nav" aria-label="示例分类">
                <button type="button" aria-pressed={view === 'media'} onClick={() => setView('media')}>可剪辑素材</button>
                <button type="button" aria-pressed={view === 'workflow'} onClick={() => setView('workflow')}>工作流提示词</button>
            </div>

            {view === 'media' ? <div className="edit-workflow-samples">
                {samples.map(sample => <article key={sample.path} className="edit-workflow-sample">
                    {sample.mime === 'video/mp4' ? <video aria-label={sample.name} src={`${sampleRoot}${sample.path}`} poster={`${sampleRoot}moon-phase.jpg`} controls playsInline preload="metadata" />
                        : <div className="edit-workflow-sound"><AudioLines size={34} aria-hidden="true" /><audio aria-label={sample.name} src={`${sampleRoot}${sample.path}`} controls preload="none" /></div>}
                    <div className="edit-workflow-sample-copy">
                        <h3>{sample.name}</h3>
                        <p>{sample.details}</p>
                        {sample.sourceUrl ? <a href={sample.sourceUrl} target="_blank" rel="noreferrer">{sample.credit}<ArrowUpRight size={12} aria-hidden="true" /></a> : <p>{sample.credit}</p>}
                        <Button size="small" icon={<ArrowDownToLine size={14} />} disabled={Boolean(loading)} loading={loading === sample.path}
                            aria-label={`导入 ${sample.name}`} onClick={() => void importSample(sample)}>导入并加入轨道</Button>
                    </div>
                </article>)}
            </div> : <div className="edit-workflow-prompts">
                {onOpenTextPresets ? <article className="edit-workflow-prompt">
                    <Sparkles size={23} aria-hidden="true" />
                    <div><h3>可编辑花字与字卡</h3><p>选择章节进度条、对比字卡或关键词，在播放位置添加到时间线。</p></div>
                    <Button size="small" onClick={() => { onOpenTextPresets(); onClose(); }}>打开文字预设</Button>
                </article> : null}
                {workflows.map(({ title, icon: Icon, description, prompt }) => <article key={title} className="edit-workflow-prompt">
                    <Icon size={23} aria-hidden="true" />
                    <div><h3>{title}</h3><p>{description}</p><details><summary>查看完整提示词</summary><p>{prompt}</p></details></div>
                    <Button size="small" disabled={Boolean(loading)} onClick={() => { onUsePrompt(prompt); onClose(); }}>填入助手</Button>
                </article>)}
            </div>}

            {error ? <p className="edit-workflow-error" role="alert">{error}</p> : null}
        </div> : null}
    </AppModal>;
}
