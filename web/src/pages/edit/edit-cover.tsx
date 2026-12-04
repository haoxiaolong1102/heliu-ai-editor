import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Button, Input, Segmented, Spin } from 'antd';
import { Image as ImageIcon } from 'lucide-react';
import { AppModal } from '@/components/ui/product/app-modal';
import { assertUserScope, captureUserScope } from '@/lib/user-scope-guard';
import { getEditContext, readEditVisual } from '@/services/api/edit-projects';
import { saveOwnedOrBrowserBlob } from '@/services/desktop-media-save';

const WIDTH = 1080;
const HEIGHT = 1920;
const TITLE_WIDTH = 856;
const TITLE_FONT = '"PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

type Fit = 'contain' | 'cover';
type Frame = { image: HTMLImageElement; time: number; revision: number };
type Props = {
    projectId: string;
    editId: string;
    title?: string;
    disabled?: boolean;
    readPlayhead: () => Promise<{ playheadTime: number }>;
};

function drawImage(context: CanvasRenderingContext2D, image: HTMLImageElement, scale: number) {
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    context.drawImage(image, (WIDTH - width) / 2, (HEIGHT - height) / 2, width, height);
}

function titleLines(context: CanvasRenderingContext2D, text: string) {
    const lines: string[] = [''];
    for (const character of Array.from(text.trim())) {
        const line = lines.length - 1;
        if (context.measureText(lines[line] + character).width <= TITLE_WIDTH) {
            lines[line] += character;
        } else if (lines.length < 2) {
            lines.push(character);
        } else {
            while (lines[line] && context.measureText(lines[line] + '…').width > TITLE_WIDTH) {
                lines[line] = lines[line].slice(0, -1);
            }
            lines[line] += '…';
            break;
        }
    }
    return lines;
}

function paintCover(context: CanvasRenderingContext2D, image: HTMLImageElement, text: string, fit: Fit) {
    const xScale = WIDTH / image.naturalWidth;
    const yScale = HEIGHT / image.naturalHeight;
    const coverScale = Math.max(xScale, yScale);
    context.fillStyle = '#15233b';
    context.fillRect(0, 0, WIDTH, HEIGHT);
    if (fit === 'contain') {
        context.save();
        context.globalAlpha = 0.48;
        context.filter = 'blur(36px)';
        drawImage(context, image, coverScale * 1.15);
        context.restore();
    }
    drawImage(context, image, fit === 'contain' ? Math.min(xScale, yScale) : coverScale);
    if (!text.trim()) return;

    const shade = context.createLinearGradient(0, 270, 0, 690);
    shade.addColorStop(0, 'rgba(13,22,37,0)');
    shade.addColorStop(0.3, 'rgba(13,22,37,.85)');
    shade.addColorStop(0.72, 'rgba(13,22,37,.85)');
    shade.addColorStop(1, 'rgba(13,22,37,0)');
    context.fillStyle = shade;
    context.fillRect(0, 270, WIDTH, 420);
    context.font = `700 76px ${TITLE_FONT}`;
    context.textBaseline = 'middle';
    context.textAlign = 'center';
    context.fillStyle = '#fff';
    const lines = titleLines(context, text);
    lines.forEach((line, index) => context.fillText(line, WIDTH / 2, 470 + (index - (lines.length - 1) / 2) * 104));
}

export function EditCover({ projectId, editId, title, disabled, readPlayhead }: Props) {
    const [scope] = useState(captureUserScope);
    const [open, setOpen] = useState(false);
    const [frame, setFrame] = useState<Frame>();
    const [fit, setFit] = useState<Fit>('contain');
    const [coverTitle, setCoverTitle] = useState('');
    const [error, setError] = useState('');
    const [saveError, setSaveError] = useState('');
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const request = useRef<AbortController | null>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    useEffect(() => () => request.current?.abort(), []);

    useLayoutEffect(() => {
        if (!open || !frame) return;
        const context = canvas.current?.getContext('2d', { alpha: false });
        if (context) paintCover(context, frame.image, coverTitle, fit);
        else setError('无法渲染封面，请重新打开工程。');
    }, [open, frame, coverTitle, fit]);

    async function capture() {
        if (request.current || disabled) return;
        const controller = new AbortController();
        request.current = controller;
        setOpen(true);
        setFrame(undefined);
        setError('');
        setSaveError('');
        setSaved(false);
        try {
            assertUserScope(scope);
            const { playheadTime } = await readPlayhead();
            if (controller.signal.aborted) return;
            const context = await getEditContext(projectId, editId, scope);
            const result = await readEditVisual(projectId, editId, { time: playheadTime, expectedRevision: context.revision },
                scope, controller.signal);
            if (controller.signal.aborted) return;
            if (result.renderMode !== 'composite' || !result.images[0]?.data) {
                throw new Error('当前画面未成功合成。请把播放头移到有画面的片段再试。');
            }
            const image = new Image();
            image.src = `data:image/jpeg;base64,${result.images[0].data}`;
            await image.decode();
            assertUserScope(scope);
            if (!controller.signal.aborted) setFrame({ image, time: result.images[0].time, revision: result.revision });
        } catch (reason) {
            if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '读取时间线画面失败。');
        } finally {
            if (request.current === controller) request.current = null;
        }
    }

    async function save() {
        const element = canvas.current;
        if (!frame || saving || !element || error) return;
        setSaving(true);
        setSaveError('');
        setSaved(false);
        try {
            assertUserScope(scope);
            const blob = await new Promise<Blob>((resolve, reject) => element.toBlob(
                value => value ? resolve(value) : reject(new Error('封面图片生成失败，请重试。')), 'image/jpeg', 0.94,
            ));
            assertUserScope(scope);
            const destination = await saveOwnedOrBrowserBlob(`${title?.trim().slice(0, 64) || '萌样'}-抖音封面-9x16.jpg`, blob);
            if (destination === 'saved') setSaved(true);
        } catch (reason) {
            setSaveError(reason instanceof Error ? reason.message : '保存封面失败，请重试。');
        } finally {
            setSaving(false);
        }
    }

    return <>
        <Button type="text" size="small" icon={<ImageIcon size={15} />} disabled={disabled}
            onClick={() => void capture()}>封面</Button>
        <AppModal title="抖音竖版封面" open={open} width={620}
            onCancel={() => {
                if (saving) return;
                request.current?.abort();
                request.current = null;
                setOpen(false);
                setFrame(undefined);
            }}
            onOk={() => void save()} okText="保存 JPEG" cancelText="关闭"
            okButtonProps={{ disabled: !frame || Boolean(error) }} confirmLoading={saving}>
            <p className="mb-3 text-sm text-[var(--muted-foreground)]">1080 × 1920 独立封面。移动时间线播放头后打开这里即可换画面。</p>
            {!frame && !error ? <Spin description="正在读取播放头画面"><div className="h-48" /></Spin> : null}
            {error ? <Alert type="error" showIcon description={error}
                action={<Button size="small" onClick={() => void capture()}>重试</Button>} /> : null}
            {frame ? <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <canvas ref={canvas} width={WIDTH} height={HEIGHT} role="img" aria-label="9:16 封面预览"
                    className="mx-auto block h-auto max-h-[min(54vh,410px)] max-w-full rounded-md bg-[var(--muted)] object-contain" />
                <div className="flex flex-col gap-3">
                    <div className="text-xs text-[var(--muted-foreground)]">时间线 {frame.time.toFixed(2)} 秒 · 版本 {frame.revision}</div>
                    <label className="grid gap-1.5 text-sm">
                        <span>封面标题</span>
                        <Input value={coverTitle} onChange={event => setCoverTitle(event.target.value)} maxLength={32}
                            placeholder="可选" disabled={saving} />
                    </label>
                    <Segmented aria-label="画面构图" value={fit} onChange={setFit} disabled={saving}
                        options={[{ label: '保留全画面', value: 'contain' }, { label: '裁切铺满', value: 'cover' }]} />
                    {saveError ? <Alert type="error" showIcon description={saveError} /> : null}
                    {saved ? <p role="status" className="text-sm">封面图片已导出。</p> : null}
                </div>
            </div> : null}
        </AppModal>
    </>;
}
