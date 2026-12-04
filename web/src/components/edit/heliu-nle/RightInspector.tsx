import { useEffect, useState } from 'react';
import { Button, Select, Slider } from 'antd';
import {
  Camera,
  Diamond,
  Gauge,
  Palette,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  Unlink,
  Volume2,
  X,
} from 'lucide-react';
import {
  DEFAULT_TRANSFORM,
  FILM_LOOK_PRESETS,
  TRANSITION_CATALOG,
  type HeliuBlendMode,
  type HeliuClip,
  type HeliuGrade,
  type HeliuTextStyle,
  type HeliuTransitionType,
  type HeliuVoiceEnhanceMode,
} from './types';

type InspectorTab = 'video' | 'color' | 'speed' | 'audio' | 'text';

interface RightInspectorProps {
  clip: HeliuClip | null;
  playhead: number;
  voiceEnhance: HeliuVoiceEnhanceMode;
  onVoiceEnhanceChange: (mode: HeliuVoiceEnhanceMode) => void;
  onClose?: () => void;
  onUpdate: (clipId: string, patch: Partial<HeliuClip>, commit: boolean) => void;
  onDelete: () => void;
  onApplyGradeAll: (grade: HeliuGrade) => void;
  onApplyCaptionStyleAll: (style: HeliuTextStyle) => void;
  onDetachAudio: (clip: HeliuClip) => void;
  onFreezeFrame: (clip: HeliuClip) => void;
  onToggleKeyframe: (clip: HeliuClip) => void;
  onPromptAssistant: (prompt: string) => void;
}

const SPEED_PILLS = [0.5, 0.75, 1, 1.25, 1.5, 2];

function fmtTime(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = (s % 60).toFixed(1).padStart(4, '0');
  return `${String(m).padStart(2, '0')}:${r}`;
}

export function RightInspector({
  clip,
  playhead,
  voiceEnhance,
  onVoiceEnhanceChange,
  onClose,
  onUpdate,
  onDelete,
  onApplyGradeAll,
  onApplyCaptionStyleAll,
  onDetachAudio,
  onFreezeFrame,
  onToggleKeyframe,
  onPromptAssistant,
}: RightInspectorProps) {
  const [tab, setTab] = useState<InspectorTab>('video');

  useEffect(() => {
    if (!clip) return;
    if (clip.kind === 'caption' || clip.kind === 'quote' || clip.kind === 'renoise') setTab('text');
    else if (clip.kind === 'audio' || clip.kind === 'sfx') setTab('audio');
    else setTab('video');
  }, [clip?.id]);

  if (!clip) {
    return (
      <aside className="heliu-nle-inspector">
        <div className="heliu-nle-inspector-title">
          <span>属性检查器</span>
          {onClose && (
            <button type="button" className="heliu-nle-icon-btn" title="收起检查器" onClick={onClose}>
              <X size={14} />
            </button>
          )}
        </div>
        <div className="heliu-nle-empty" style={{ marginTop: 24 }}>
          在时间线或视频画面中点选任意片段，可精细调节画面变换、关键帧、电影调色、变速定格、音频淡入淡出与字幕样式。
        </div>
      </aside>
    );
  }

  const tr = { ...DEFAULT_TRANSFORM, ...(clip.transform || {}) };
  const crop = { top: 0, right: 0, bottom: 0, left: 0, ...(clip.crop || {}) };
  const grade: HeliuGrade = {
    brightness: 1,
    contrast: 1,
    saturate: 1,
    temperature: 0,
    vignette: 0,
    ...(clip.grade || {}),
  };
  const speed = clip.playbackRate || 1;
  const localT = Math.max(0, Math.min(clip.duration, playhead - clip.start));
  const hasKfAtPlayhead = Boolean(clip.keyframes?.some(k => Math.abs(k.time - localT) < 0.08));

  const patchTransform = (delta: Partial<typeof tr>) =>
    onUpdate(clip.id, { transform: { ...tr, ...delta } }, true);

  const patchCrop = (delta: Partial<typeof crop>) =>
    onUpdate(clip.id, { crop: { ...crop, ...delta } }, true);

  const patchGrade = (delta: Partial<HeliuGrade>) =>
    onUpdate(clip.id, { grade: { ...grade, ...delta } }, true);

  const patchTextStyle = (delta: Partial<HeliuTextStyle>) =>
    onUpdate(clip.id, { textStyle: { ...(clip.textStyle || {}), ...delta } }, true);

  const isVisual = clip.kind === 'video' || clip.kind === 'image';
  const isTextLike = clip.kind === 'caption' || clip.kind === 'quote' || clip.kind === 'renoise';
  const isAudioLike = clip.kind === 'audio' || clip.kind === 'sfx' || clip.kind === 'video';

  return (
    <aside className="heliu-nle-inspector">
      <div className="heliu-nle-inspector-title">
        <span className="heliu-nle-media-title" title={clip.label}>{clip.label}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
          <button type="button" className="heliu-nle-icon-btn" title="删除片段 (⌫)" onClick={onDelete}>
            <Trash2 size={14} />
          </button>
          {onClose && (
            <button type="button" className="heliu-nle-icon-btn" title="收起检查器" onClick={onClose}>
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* 5 Pro Inspector Tabs */}
      <div className="heliu-nle-insp-tabs">
        <button type="button" className="heliu-nle-insp-tab" data-active={tab === 'video'} onClick={() => setTab('video')} title="画面变换与裁剪">
          <Sliders size={12} /> 画面
        </button>
        <button type="button" className="heliu-nle-insp-tab" data-active={tab === 'color'} onClick={() => setTab('color')} title="调色与暗角">
          <Palette size={12} /> 调色
        </button>
        <button type="button" className="heliu-nle-insp-tab" data-active={tab === 'speed'} onClick={() => setTab('speed')} title="变速与定格">
          <Gauge size={12} /> 变速
        </button>
        <button type="button" className="heliu-nle-insp-tab" data-active={tab === 'audio'} onClick={() => setTab('audio')} title="音量与淡入淡出">
          <Volume2 size={12} /> 音频
        </button>
        <button type="button" className="heliu-nle-insp-tab" data-active={tab === 'text'} onClick={() => setTab('text')} title="文字/转场/特效">
          <Type size={12} /> 文字
        </button>
      </div>

      <div className="heliu-nle-insp-scroll">
        {/* Shared Timing Row */}
        <div className="heliu-nle-field-row">
          <label className="heliu-nle-field">
            入点时间 (秒)
            <input
              type="number"
              step={0.1}
              min={0}
              value={clip.start}
              onChange={e => onUpdate(clip.id, { start: Math.max(0, Number(e.target.value) || 0) }, true)}
            />
          </label>
          <label className="heliu-nle-field">
            持续时长 (秒)
            <input
              type="number"
              step={0.1}
              min={0.1}
              value={clip.duration}
              onChange={e => onUpdate(clip.id, { duration: Math.max(0.1, Number(e.target.value) || 0.5) }, true)}
            />
          </label>
        </div>

        {/* TAB 1: VIDEO / TRANSFORM / CROP / KEYFRAMES */}
        {tab === 'video' && (
          <>
            <div className="heliu-nle-section-head">
              <span>位置 · 缩放 · 旋转</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="heliu-nle-mini-btn"
                  data-primary={hasKfAtPlayhead}
                  title="在当前播放头打/删关键帧（平滑插值动画）"
                  onClick={() => onToggleKeyframe(clip)}
                >
                  <Diamond size={10} /> {hasKfAtPlayhead ? '删关键帧' : '关键帧'}
                </button>
                <button type="button" className="heliu-nle-mini-btn" title="复位变换" onClick={() => onUpdate(clip.id, { transform: { ...DEFAULT_TRANSFORM } }, true)}>
                  <RotateCcw size={10} />
                </button>
              </div>
            </div>
            <div className="heliu-nle-field-row">
              <label className="heliu-nle-field">
                X 偏移 ({tr.x.toFixed(0)}%)
                <Slider min={-100} max={100} step={1} value={tr.x} onChange={v => patchTransform({ x: v })} />
              </label>
              <label className="heliu-nle-field">
                Y 偏移 ({tr.y.toFixed(0)}%)
                <Slider min={-100} max={100} step={1} value={tr.y} onChange={v => patchTransform({ y: v })} />
              </label>
            </div>
            <label className="heliu-nle-field">
              缩放 ({Math.round(tr.scale * 100)}%)
              <Slider min={0.15} max={2.5} step={0.02} value={tr.scale} onChange={v => patchTransform({ scale: v })} />
            </label>
            <div className="heliu-nle-field-row">
              <label className="heliu-nle-field">
                旋转 ({tr.rotation}°)
                <Slider min={-180} max={180} step={1} value={tr.rotation} onChange={v => patchTransform({ rotation: v })} />
              </label>
              <label className="heliu-nle-field">
                不透明度 ({Math.round(tr.opacity * 100)}%)
                <Slider min={0} max={1} step={0.02} value={tr.opacity} onChange={v => patchTransform({ opacity: v })} />
              </label>
            </div>

            {isVisual && (
              <>
                <div className="heliu-nle-field-row">
                  <label className="heliu-nle-field">
                    混合模式
                    <Select
                      size="small"
                      value={tr.blendMode}
                      onChange={v => patchTransform({ blendMode: v as HeliuBlendMode })}
                      options={[
                        { value: 'source-over', label: '正常' },
                        { value: 'screen', label: '滤色 Screen' },
                        { value: 'overlay', label: '叠加 Overlay' },
                        { value: 'soft-light', label: '柔光 Soft Light' },
                        { value: 'multiply', label: '正片叠底' },
                      ]}
                    />
                  </label>
                  <label className="heliu-nle-field">
                    画面填充
                    <Select
                      size="small"
                      value={clip.fit || 'cover'}
                      onChange={v => onUpdate(clip.id, { fit: v as 'cover' | 'contain' }, true)}
                      options={[
                        { value: 'cover', label: '铺满裁剪 Cover' },
                        { value: 'contain', label: '完整保留 Contain' },
                      ]}
                    />
                  </label>
                </div>

                <div className="heliu-nle-section-head"><span>四边画面裁剪 (%)</span></div>
                <div className="heliu-nle-field-row">
                  <label className="heliu-nle-field">上 ({crop.top}%)<Slider min={0} max={45} value={crop.top} onChange={v => patchCrop({ top: v })} /></label>
                  <label className="heliu-nle-field">下 ({crop.bottom}%)<Slider min={0} max={45} value={crop.bottom} onChange={v => patchCrop({ bottom: v })} /></label>
                </div>
                <div className="heliu-nle-field-row">
                  <label className="heliu-nle-field">左 ({crop.left}%)<Slider min={0} max={45} value={crop.left} onChange={v => patchCrop({ left: v })} /></label>
                  <label className="heliu-nle-field">右 ({crop.right}%)<Slider min={0} max={45} value={crop.right} onChange={v => patchCrop({ right: v })} /></label>
                </div>
              </>
            )}

            {clip.keyframes && clip.keyframes.length > 0 && (
              <div style={{ fontSize: 11, color: '#d4f075' }}>
                ◆ 当前片段已打 {clip.keyframes.length} 个关键帧（时间线可见菱形标记）
              </div>
            )}
          </>
        )}

        {/* TAB 2: COLOR GRADING */}
        {tab === 'color' && (
          <>
            <label className="heliu-nle-field">
              电影感滤镜预设
              <Select
                size="small"
                value={grade.presetId || 'natural'}
                onChange={id => {
                  const found = FILM_LOOK_PRESETS.find(p => p.id === id);
                  if (found) onUpdate(clip.id, { grade: { ...found.grade } }, true);
                }}
                options={FILM_LOOK_PRESETS.map(p => ({ value: p.id, label: p.label }))}
              />
            </label>
            <label className="heliu-nle-field">
              曝光 / 亮度 ({grade.brightness.toFixed(2)})
              <Slider min={0.5} max={1.5} step={0.02} value={grade.brightness} onChange={v => patchGrade({ brightness: v })} />
            </label>
            <label className="heliu-nle-field">
              对比度 ({grade.contrast.toFixed(2)})
              <Slider min={0.5} max={1.5} step={0.02} value={grade.contrast} onChange={v => patchGrade({ contrast: v })} />
            </label>
            <label className="heliu-nle-field">
              饱和度 ({grade.saturate.toFixed(2)})
              <Slider min={0} max={1.8} step={0.02} value={grade.saturate} onChange={v => patchGrade({ saturate: v })} />
            </label>
            <label className="heliu-nle-field">
              冷暖色温 ({(grade.temperature || 0) > 0 ? `+${Math.round((grade.temperature || 0) * 100)}` : Math.round((grade.temperature || 0) * 100)})
              <Slider min={-1} max={1} step={0.04} value={grade.temperature || 0} onChange={v => patchGrade({ temperature: v })} />
            </label>
            <label className="heliu-nle-field">
              电影暗角 Vignette ({Math.round((grade.vignette || 0) * 100)}%)
              <Slider min={0} max={1} step={0.04} value={grade.vignette || 0} onChange={v => patchGrade({ vignette: v })} />
            </label>
            <Button size="small" block onClick={() => onApplyGradeAll(grade)}>
              一键同步当前调色到全部主轨视频
            </Button>
          </>
        )}

        {/* TAB 3: SPEED & FREEZE FRAME */}
        {tab === 'speed' && (
          <>
            <label className="heliu-nle-field">
              播放速度 ({speed.toFixed(2)}×)
              <Slider
                min={0.25}
                max={4}
                step={0.05}
                value={speed}
                onChange={v => onUpdate(clip.id, { playbackRate: v }, true)}
              />
            </label>
            <div className="heliu-nle-pill-row">
              {SPEED_PILLS.map(s => (
                <button
                  key={s}
                  type="button"
                  className="heliu-nle-pill"
                  data-active={Math.abs(speed - s) < 0.02}
                  onClick={() => onUpdate(clip.id, { playbackRate: s }, true)}
                >
                  {s}×
                </button>
              ))}
            </div>
            {clip.kind === 'video' && (
              <Button size="small" icon={<Camera size={13} />} block onClick={() => onFreezeFrame(clip)}>
                在当前播放头定格 2 秒画面
              </Button>
            )}
          </>
        )}

        {/* TAB 4: AUDIO */}
        {tab === 'audio' && (
          <>
            {!isAudioLike ? (
              <div className="heliu-nle-empty">该片段不包含音轨。</div>
            ) : (
              <>
                <div className="heliu-nle-section-head"><span>口播人声降噪与远麦去混响（预览与导出同步生效）</span></div>
                <div className="heliu-nle-pill-row">
                  {([
                    { id: 'natural', label: '自然降噪' },
                    { id: 'studio-close', label: '远麦去混响·近场声' },
                    { id: 'broadcast', label: '播客暖声' },
                    { id: 'off', label: '关闭' },
                  ] as const).map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      className="heliu-nle-pill"
                      data-active={voiceEnhance === opt.id}
                      onClick={() => onVoiceEnhanceChange(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {clip.kind === 'sfx' && (
                  <div style={{ fontSize: 11, color: '#8e8e98', lineHeight: 1.5 }}>
                    音效已自动启用柔化低通与音量上限保护，确保点缀自然绝不刺耳。
                  </div>
                )}
                <label className="heliu-nle-field">
                  音量 ({Math.round((clip.volume ?? 1) * 100)}%)
                  <Slider min={0} max={clip.kind === 'sfx' ? 0.35 : 2} step={0.02} value={clip.volume ?? 1} onChange={v => onUpdate(clip.id, { volume: v }, true)} />
                </label>
                <div className="heliu-nle-field-row">
                  <label className="heliu-nle-field">
                    音频淡入 ({(clip.fadeIn || 0).toFixed(2)}s)
                    <Slider min={0} max={2.5} step={0.05} value={clip.fadeIn || 0} onChange={v => onUpdate(clip.id, { fadeIn: v }, true)} />
                  </label>
                  <label className="heliu-nle-field">
                    音频淡出 ({(clip.fadeOut || 0).toFixed(2)}s)
                    <Slider min={0} max={2.5} step={0.05} value={clip.fadeOut || 0} onChange={v => onUpdate(clip.id, { fadeOut: v }, true)} />
                  </label>
                </div>
                {clip.kind === 'video' && (
                  <Button size="small" icon={<Unlink size={13} />} block onClick={() => onDetachAudio(clip)}>
                    分离音视频到独立人声轨 (A1)
                  </Button>
                )}
              </>
            )}
          </>
        )}

        {/* TAB 5: TEXT / TRANSITION / FX */}
        {tab === 'text' && (
          <>
            {isTextLike && (
              <>
                <label className="heliu-nle-field">
                  文字内容
                  <textarea
                    rows={3}
                    value={clip.text || ''}
                    onChange={e => onUpdate(clip.id, { text: e.target.value, label: e.target.value.slice(0, 24) || clip.label }, true)}
                  />
                </label>
                <label className="heliu-nle-field">
                  字号倍率 ({Math.round((clip.textStyle?.fontSize || 1) * 100)}%)
                  <Slider min={0.6} max={1.8} step={0.05} value={clip.textStyle?.fontSize || 1} onChange={v => patchTextStyle({ fontSize: v })} />
                </label>
                <label className="heliu-nle-field">
                  垂直位置 ({clip.textStyle?.yPercent ?? (clip.kind === 'caption' ? 90 : 13)}%)
                  <Slider min={8} max={94} step={1} value={clip.textStyle?.yPercent ?? (clip.kind === 'caption' ? 90 : 13)} onChange={v => patchTextStyle({ yPercent: v })} />
                </label>
                <div className="heliu-nle-field-row">
                  <label className="heliu-nle-field">
                    文字颜色
                    <input type="color" value={clip.textStyle?.color || '#f6f8fc'} onChange={e => patchTextStyle({ color: e.target.value })} />
                  </label>
                  <label className="heliu-nle-field">
                    强调色 / 边框
                    <input type="color" value={clip.accent || '#e9bd67'} onChange={e => onUpdate(clip.id, { accent: e.target.value }, true)} />
                  </label>
                </div>
                {clip.kind === 'caption' && clip.textStyle && (
                  <Button size="small" block onClick={() => onApplyCaptionStyleAll(clip.textStyle!)}>
                    同步此字幕样式到全部字幕
                  </Button>
                )}
              </>
            )}

            {isVisual && (
              <>
                <label className="heliu-nle-field">
                  入场转场效果
                  <Select
                    size="small"
                    value={clip.transitionIn?.type || 'none'}
                    onChange={v =>
                      onUpdate(clip.id, { transitionIn: { type: v as HeliuTransitionType, duration: v === 'none' ? 0 : (clip.transitionIn?.duration || 0.45) } }, true)
                    }
                    options={TRANSITION_CATALOG.map(t => ({ value: t.type, label: t.label }))}
                  />
                </label>
                {clip.transitionIn && clip.transitionIn.type !== 'none' && (
                  <label className="heliu-nle-field">
                    转场时长 ({clip.transitionIn.duration.toFixed(2)}s)
                    <Slider
                      min={0.15}
                      max={1.5}
                      step={0.05}
                      value={clip.transitionIn.duration}
                      onChange={v => onUpdate(clip.id, { transitionIn: { ...clip.transitionIn!, duration: v } }, true)}
                    />
                  </label>
                )}
              </>
            )}
          </>
        )}

        <div style={{ marginTop: 6, paddingTop: 10, borderTop: '1px solid var(--border, #2a2a33)' }}>
          <Button
            size="small"
            icon={<Sparkles size={13} />}
            block
            onClick={() =>
              onPromptAssistant(`请帮我优化时间线 ${fmtTime(clip.start)} 处的「${clip.label}」（画面/文案/节奏/特效）：`)
            }
          >
            让 AI 剪辑导演精修这一段
          </Button>
        </div>
      </div>
    </aside>
  );
}
