import { useMemo, useState } from 'react';
import { Check, Clapperboard, Sparkles } from 'lucide-react';

export interface DirectorChoiceQuestion {
    id: string;
    label: string;
    multi?: boolean;
    options: Array<{ value: string; label: string; hint?: string }>;
}

export interface DirectorChoicesSpec {
    title?: string;
    subtitle?: string;
    confirmLabel?: string;
    questions: DirectorChoiceQuestion[];
}

const CHOICES_BLOCK_RE = /:::heliu-choices\s*([\s\S]*?)\s*:::/iu;

export function stripDirectorChoicesBlock(text: string): string {
    if (!text) return '';
    return text.replace(CHOICES_BLOCK_RE, '').trim();
}

export function parseDirectorChoicesFromReply(text?: string | null): DirectorChoicesSpec | null {
    if (!text) return null;
    const match = CHOICES_BLOCK_RE.exec(text);
    if (!match) return null;
    try {
        const raw = match[1].replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
        const parsed = JSON.parse(raw) as Partial<DirectorChoicesSpec>;
        if (!Array.isArray(parsed.questions) || !parsed.questions.length) return null;
        const questions: DirectorChoiceQuestion[] = [];
        for (let i = 0; i < Math.min(6, parsed.questions.length); i++) {
            const q = parsed.questions[i];
            if (!q || typeof q.label !== 'string' || !Array.isArray(q.options) || !q.options.length) continue;
            const opts: Array<{ value: string; label: string; hint?: string }> = [];
            for (const rawOpt of (q.options as unknown[]).slice(0, 6)) {
                if (typeof rawOpt === 'string' && rawOpt.trim()) {
                    opts.push({ value: rawOpt.trim(), label: rawOpt.trim() });
                } else if (rawOpt && typeof rawOpt === 'object') {
                    const o = rawOpt as Record<string, unknown>;
                    if (typeof o.label === 'string' && o.label.trim()) {
                        opts.push({
                            value: typeof o.value === 'string' && o.value.trim() ? o.value.trim() : o.label.trim(),
                            label: o.label.trim(),
                            ...(typeof o.hint === 'string' && o.hint.trim() ? { hint: o.hint.trim() } : {}),
                        });
                    }
                }
            }
            if (opts.length) {
                questions.push({
                    id: String(q.id || `q_${i + 1}`),
                    label: q.label.trim(),
                    multi: Boolean(q.multi),
                    options: opts,
                });
            }
        }
        if (!questions.length) return null;
        return {
            title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : '导演请你确认几个关键选项',
            subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle.trim() : undefined,
            confirmLabel: typeof parsed.confirmLabel === 'string' && parsed.confirmLabel.trim() ? parsed.confirmLabel.trim() : '确认选择，立刻开始精剪精修',
            questions,
        };
    } catch {
        return null;
    }
}

const ASPECT_OPTIONS = [
    { value: '9:16 竖屏（1080×1920，抖音/视频号/小红书）', short: '9:16 竖屏', hint: '短视频' },
    { value: '16:9 横屏（1920×1080，B站/YouTube）', short: '16:9 横屏', hint: '长视频' },
    { value: '保持原片画幅比例', short: '保持原片', hint: '不裁切' },
] as const;

const MOTION_OPTIONS = [
    { value: 'FredTalk 2.5 极简大片（推荐：纯白浮卡 + 深墨黑胶囊 + 高光紫 #8554E8，调用已安装的 fred-remotion-output 技能包与 Remotion 4 原生 ft-* 场景完整制作）', short: 'FredTalk 2.5 大片', hint: '推荐' },
    { value: 'EVA 克制杂志风（顶部避脸透明悬浮重点胶囊 + EVA 章节条 + 无框清晰字幕，不遮挡人物）', short: 'EVA 杂志精装', hint: '清爽' },
    { value: '高能全套代码动效（开场钩子胶囊 + 要点卡 + 观点全屏卡 + 三步总结卡 + 结尾 CTA，全程 30fps 弹簧动效）', short: '高能全套动效', hint: '信息流' },
    { value: '极简纯净精剪（只删除停顿/重说口误 + 无框清晰字幕，不叠加多余花字卡片）', short: '极简纯净精剪', hint: '纯净' },
] as const;

const AUDIO_OPTIONS = [
    { value: '纯人声 + 克制清脆音效（EVA 标准，不加背景音乐，musicPolicy="none"）', short: '纯人声+音效', hint: '最稳' },
    { value: '科技极简电子垫乐（bgm-tech，低于人声 22dB）+ 轻柔音效', short: '科技电子', hint: 'AI/软件' },
    { value: '温暖治愈 Lo-Fi 垫乐（bgm-chill，低于人声 22dB）+ 轻柔音效', short: '温暖 Lo-Fi', hint: '干货叙事' },
    { value: '电影深沉氛围垫乐（bgm-cinematic，低于人声 22dB）+ 轻柔音效', short: '电影氛围', hint: '故事感' },
] as const;

const FLOW_OPTIONS = [
    { value: '先看片整理素材顺序并给出分镜方案 + 确认选择题，等我拍板后再动手精剪', short: '先看片对方案再剪', hint: '推荐' },
    { value: '直接按以上选定的画幅、动效和声音一步精剪到位（自动整理顺序、去停顿口误、加无框字幕与动效）', short: '直接一步剪完', hint: '全自动' },
] as const;

export function DirectorQuickSetupCard({
    disabled,
    onSubmit,
}: {
    disabled?: boolean;
    onSubmit: (prompt: string) => void;
}) {
    const [aspect, setAspect] = useState<string>(ASPECT_OPTIONS[0].value);
    const [motion, setMotion] = useState<string>(MOTION_OPTIONS[0].value);
    const [audio, setAudio] = useState<string>(AUDIO_OPTIONS[0].value);
    const [flow, setFlow] = useState<string>(FLOW_OPTIONS[0].value);
    const [extra, setExtra] = useState('');

    const handleLaunch = () => {
        if (disabled) return;
        const lines = [
            '请作为我的合流总导演，严格按照下面已确认的参数处理当前工程素材：',
            `1. 【成片画幅】${aspect}`,
            `2. 【动效与包装】${motion}`,
            `3. 【声音与配乐】${audio}`,
            `4. 【执行方式】${flow}`,
        ];
        if (extra.trim()) {
            lines.push(`5. 【补充要求】${extra.trim()}`);
        }
        onSubmit(lines.join('\n'));
    };

    const pillStyle = (active: boolean): React.CSSProperties => ({
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '5px 10px',
        borderRadius: 9,
        fontSize: 12,
        fontWeight: active ? 700 : 500,
        lineHeight: 1.25,
        cursor: disabled ? 'not-allowed' : 'pointer',
        border: active ? '1px solid rgba(163, 230, 53, 0.72)' : '1px solid rgba(255, 255, 255, 0.12)',
        background: active ? 'rgba(163, 230, 53, 0.16)' : 'rgba(255, 255, 255, 0.04)',
        color: active ? '#d9f99d' : 'var(--text-secondary, rgba(226, 232, 240, 0.86))',
        transition: 'all 140ms ease',
    });

    const sectionTitleStyle: React.CSSProperties = {
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: '0.04em',
        color: 'var(--text-tertiary, rgba(148, 163, 184, 0.9))',
        marginBottom: 6,
    };

    return (
        <div
            style={{
                width: '100%',
                textAlign: 'left',
                borderRadius: 14,
                padding: '14px 14px 13px',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                background: 'linear-gradient(160deg, rgba(255, 255, 255, 0.055) 0%, rgba(255, 255, 255, 0.02) 100%)',
                boxShadow: '0 10px 30px rgba(0, 0, 0, 0.18)',
                display: 'flex',
                flexDirection: 'column',
                gap: 11,
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <Clapperboard size={15} style={{ color: '#bef264', flexShrink: 0 }} />
                    <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary, #f8fafc)' }}>
                        导演开剪速选
                    </span>
                </div>
                <span
                    style={{
                        fontSize: 10.5,
                        padding: '2px 7px',
                        borderRadius: 999,
                        background: 'rgba(56, 189, 248, 0.12)',
                        border: '1px solid rgba(56, 189, 248, 0.28)',
                        color: '#7dd3fc',
                        fontWeight: 600,
                    }}
                >
                    Remotion 4 动效引擎就绪 · 免装 AE
                </span>
            </div>

            <div>
                <div style={sectionTitleStyle}>① 成片尺寸</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {ASPECT_OPTIONS.map((opt) => (
                        <button key={opt.short} type="button" disabled={disabled} style={pillStyle(aspect === opt.value)} onClick={() => setAspect(opt.value)}>
                            {aspect === opt.value ? <Check size={12} /> : null}
                            <span>{opt.short}</span>
                        </button>
                    ))}
                </div>
            </div>

            <div>
                <div style={sectionTitleStyle}>② 动效与包装密度</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {MOTION_OPTIONS.map((opt) => (
                        <button key={opt.short} type="button" disabled={disabled} style={pillStyle(motion === opt.value)} onClick={() => setMotion(opt.value)}>
                            {motion === opt.value ? <Check size={12} /> : null}
                            <span>{opt.short}</span>
                            <span style={{ fontSize: 10, opacity: 0.7 }}>{opt.hint}</span>
                        </button>
                    ))}
                </div>
            </div>

            <div>
                <div style={sectionTitleStyle}>③ 配乐与人声</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {AUDIO_OPTIONS.map((opt) => (
                        <button key={opt.short} type="button" disabled={disabled} style={pillStyle(audio === opt.value)} onClick={() => setAudio(opt.value)}>
                            {audio === opt.value ? <Check size={12} /> : null}
                            <span>{opt.short}</span>
                        </button>
                    ))}
                </div>
            </div>

            <div>
                <div style={sectionTitleStyle}>④ 剪辑流程</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {FLOW_OPTIONS.map((opt) => (
                        <button key={opt.short} type="button" disabled={disabled} style={pillStyle(flow === opt.value)} onClick={() => setFlow(opt.value)}>
                            {flow === opt.value ? <Check size={12} /> : null}
                            <span>{opt.short}</span>
                        </button>
                    ))}
                </div>
            </div>

            <input
                type="text"
                value={extra}
                disabled={disabled}
                onChange={(e) => setExtra(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleLaunch(); } }}
                placeholder="补充一句要求（选填，例如：第 5 秒加重点卡、结尾放开源地址）"
                style={{
                    width: '100%',
                    padding: '7px 10px',
                    borderRadius: 9,
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    background: 'rgba(0, 0, 0, 0.20)',
                    color: 'var(--text-primary, #f8fafc)',
                    fontSize: 12,
                    outline: 'none',
                }}
            />

            <button
                type="button"
                disabled={disabled}
                onClick={handleLaunch}
                style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: 10,
                    border: 'none',
                    cursor: disabled ? 'not-allowed' : 'pointer',
                    background: 'linear-gradient(135deg, #bef264 0%, #86efac 100%)',
                    color: '#0b1018',
                    fontSize: 13,
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    opacity: disabled ? 0.55 : 1,
                }}
            >
                <Sparkles size={14} />
                <span>{flow === FLOW_OPTIONS[0].value ? '先让导演看片并出确认方案' : '确认选项，立刻开始精剪精修'}</span>
            </button>
        </div>
    );
}

export function DirectorDynamicChoicesCard({
    spec,
    disabled,
    onConfirm,
}: {
    spec: DirectorChoicesSpec;
    disabled?: boolean;
    onConfirm: (replyText: string) => void;
}) {
    const initial = useMemo(() => {
        const map: Record<string, string[]> = {};
        for (const q of spec.questions) {
            map[q.id] = q.options[0] ? [q.options[0].value] : [];
        }
        return map;
    }, [spec]);

    const [selected, setSelected] = useState<Record<string, string[]>>(initial);
    const [note, setNote] = useState('');
    const [submitted, setSubmitted] = useState(false);

    const toggleOption = (q: DirectorChoiceQuestion, value: string) => {
        if (disabled || submitted) return;
        setSelected((prev) => {
            const cur = prev[q.id] || [];
            if (!q.multi) return { ...prev, [q.id]: [value] };
            const exists = cur.includes(value);
            const next = exists ? cur.filter((v) => v !== value) : [...cur, value];
            return { ...prev, [q.id]: next.length ? next : [value] };
        });
    };

    const handleConfirm = () => {
        if (disabled || submitted) return;
        setSubmitted(true);
        const lines = ['我已确认以下导演选项，请直接按此方案开始精剪与动效精修（无需再次询问）：'];
        for (const q of spec.questions) {
            const vals = selected[q.id] || [];
            const labels = vals.map((v) => q.options.find((o) => o.value === v)?.label || v).join('、');
            lines.push(`- ${q.label}：${labels}`);
        }
        if (note.trim()) lines.push(`- 补充说明：${note.trim()}`);
        onConfirm(lines.join('\n'));
    };

    return (
        <div
            style={{
                marginTop: 10,
                borderRadius: 14,
                padding: '13px 14px',
                border: '1px solid rgba(190, 242, 100, 0.35)',
                background: 'linear-gradient(160deg, rgba(190, 242, 100, 0.08) 0%, rgba(15, 23, 42, 0.45) 100%)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
            }}
        >
            <div>
                <div style={{ fontSize: 13, fontWeight: 800, color: '#d9f99d', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Clapperboard size={14} />
                    <span>{spec.title}</span>
                </div>
                {spec.subtitle ? <div style={{ fontSize: 11.5, opacity: 0.78, marginTop: 2 }}>{spec.subtitle}</div> : null}
            </div>

            {spec.questions.map((q) => {
                const cur = selected[q.id] || [];
                return (
                    <div key={q.id}>
                        <div style={{ fontSize: 11.5, fontWeight: 700, marginBottom: 5, color: 'var(--text-primary, #f1f5f9)' }}>
                            {q.label}
                            {q.multi ? <span style={{ fontSize: 10.5, opacity: 0.65, marginLeft: 4 }}>（可多选）</span> : null}
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {q.options.map((opt) => {
                                const active = cur.includes(opt.value);
                                return (
                                    <button
                                        key={opt.value}
                                        type="button"
                                        disabled={disabled || submitted}
                                        onClick={() => toggleOption(q, opt.value)}
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: 5,
                                            padding: '5px 10px',
                                            borderRadius: 9,
                                            fontSize: 12,
                                            fontWeight: active ? 700 : 500,
                                            cursor: disabled || submitted ? 'not-allowed' : 'pointer',
                                            border: active ? '1px solid rgba(190, 242, 100, 0.8)' : '1px solid rgba(255, 255, 255, 0.14)',
                                            background: active ? 'rgba(190, 242, 100, 0.20)' : 'rgba(255, 255, 255, 0.04)',
                                            color: active ? '#ecfccb' : 'var(--text-secondary, rgba(226, 232, 240, 0.88))',
                                        }}
                                    >
                                        {active ? <Check size={12} /> : null}
                                        <span>{opt.label}</span>
                                        {opt.hint ? <span style={{ fontSize: 10, opacity: 0.7 }}>{opt.hint}</span> : null}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                );
            })}

            <input
                type="text"
                value={note}
                disabled={disabled || submitted}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleConfirm(); } }}
                placeholder="补充调整意见（选填）"
                style={{
                    width: '100%',
                    padding: '6px 10px',
                    borderRadius: 8,
                    border: '1px solid rgba(255, 255, 255, 0.14)',
                    background: 'rgba(0, 0, 0, 0.22)',
                    color: 'var(--text-primary, #f8fafc)',
                    fontSize: 12,
                    outline: 'none',
                }}
            />

            <button
                type="button"
                disabled={disabled || submitted}
                onClick={handleConfirm}
                style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: 10,
                    border: 'none',
                    cursor: disabled || submitted ? 'not-allowed' : 'pointer',
                    background: submitted ? 'rgba(148, 163, 184, 0.28)' : 'linear-gradient(135deg, #bef264 0%, #4ade80 100%)',
                    color: submitted ? '#cbd5e1' : '#091016',
                    fontSize: 12.5,
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                }}
            >
                <Sparkles size={13.5} />
                <span>{submitted ? '已发送确认，导演正在精剪…' : (spec.confirmLabel || '确认选择，立刻开始精剪精修')}</span>
            </button>
        </div>
    );
}
