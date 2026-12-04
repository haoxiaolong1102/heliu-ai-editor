import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Slider } from 'antd';
import {
  AudioLines,
  Film,
  Layers,
  Pause,
  Play,
  Plus,
  Scissors,
  Search,
  Sparkles,
  Trash2,
  Type,
} from 'lucide-react';
import {
  detectNativeProTools,
  listNativeCanvasTemplates,
  listNativeSfxCatalog,
  runNativeAestheticAudit,
  type NativeAestheticAuditReport,
  type NativeCanvasThemeItem,
  type NativeProToolsStatus,
  type NativeSfxItem,
} from '@/services/api/edit-projects';
import type { CapturedUserScope } from '@/lib/user-scope-guard';
import {
  CAPTION_STYLE_PRESETS,
  FILM_LOOK_PRESETS,
  HELIU_FONT_OPTIONS,
  HELIU_LUT_OPTIONS,
  HELIU_TASTE_PRESETS,
  RENOISE_PRESET_CATALOG,
  TRANSITION_CATALOG,
  type HeliuCanvasTemplate,
  type HeliuClip,
  type HeliuGrade,
  type HeliuMediaItem,
  type HeliuTasteBrief,
  type HeliuTextStyle,
  type HeliuTimelineDoc,
  type HeliuTransitionType,
} from './types';

export type LeftToolTab = 'taste' | 'canvas' | 'media' | 'script' | 'captions' | 'sfx' | 'transitions' | 'fx' | 'color';

interface LeftToolDockProps {
  projectId: string;
  editId: string;
  mediaBaseUrl: string;
  scope: CapturedUserScope;
  doc: HeliuTimelineDoc;
  playhead: number;
  selectedClip: HeliuClip | null;
  activeTab: LeftToolTab;
  onTabChange: (tab: LeftToolTab) => void;
  onImportFiles: () => void;
  onAddMedia: (item: HeliuMediaItem, targetTrack?: 'video-main' | 'video-pip') => void;
  onSeek: (time: number) => void;
  onEditCaptionText: (clipId: string, text: string) => void;
  onRippleDeleteRange: (start: number, end: number) => void;
  onAddTextClip: (kind: 'caption' | 'quote', style?: HeliuTextStyle) => void;
  onApplyCaptionStyleAll: (style: HeliuTextStyle) => void;
  onImportAndAddSfx: (sfx: NativeSfxItem) => void;
  onApplyTransition: (type: HeliuTransitionType, duration: number) => void;
  onAddRenoisePreset: (preset: (typeof RENOISE_PRESET_CATALOG)[number]) => void;
  onApplyFilmLook: (grade: HeliuGrade, applyAll: boolean) => void;
  onUpdateTasteBrief: (patch: Partial<HeliuTasteBrief>) => void;
  onApplyTasteWithDirector: (brief: HeliuTasteBrief) => void;
  onTriggerDirectorStage: (stage: 'sort' | 'inspect' | 'roughcut' | 'package') => void;
  onApplyCanvasTemplate: (template: HeliuCanvasTemplate | null) => void;
  onImportCanvasPlate: (theme: NativeCanvasThemeItem) => void;
  onTriggerProEngine: (engine: 'blender' | 'after-effects' | 'code-motion') => void;
  onAssembleSortedMedia: () => void;
}

const TOP_TABS: Array<{ key: LeftToolTab; label: string }> = [
  { key: 'taste', label: '定调' },
  { key: 'canvas', label: '画布' },
  { key: 'media', label: '素材' },
  { key: 'script', label: '文案' },
  { key: 'captions', label: '字幕' },
  { key: 'sfx', label: '音效' },
  { key: 'transitions', label: '转场' },
  { key: 'fx', label: '特效' },
  { key: 'color', label: '调色' },
];

function fmtSec(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function LeftToolDock({
  projectId,
  editId,
  mediaBaseUrl,
  scope,
  doc,
  playhead,
  selectedClip,
  activeTab,
  onTabChange,
  onImportFiles,
  onAddMedia,
  onSeek,
  onEditCaptionText,
  onRippleDeleteRange,
  onAddTextClip,
  onApplyCaptionStyleAll,
  onImportAndAddSfx,
  onApplyTransition,
  onAddRenoisePreset,
  onApplyFilmLook,
  onUpdateTasteBrief,
  onApplyTasteWithDirector,
  onTriggerDirectorStage,
  onApplyCanvasTemplate,
  onImportCanvasPlate,
  onTriggerProEngine,
  onAssembleSortedMedia,
}: LeftToolDockProps) {
  const [scriptSearch, setScriptSearch] = useState('');
  const [sfxList, setSfxList] = useState<NativeSfxItem[]>([]);
  const [sfxLoaded, setSfxLoaded] = useState(false);
  const [canvasThemes, setCanvasThemes] = useState<NativeCanvasThemeItem[]>([]);
  const [canvasLoaded, setCanvasLoaded] = useState(false);
  const [proTools, setProTools] = useState<NativeProToolsStatus | null>(null);
  const [proToolsLoaded, setProToolsLoaded] = useState(false);
  const [sfxSearch, setSfxSearch] = useState('');
  const [sfxCategory, setSfxCategory] = useState('全部');
  const [playingSfxId, setPlayingSfxId] = useState<string | null>(null);
  const [transDuration, setTransDuration] = useState(0.45);
  const [auditReport, setAuditReport] = useState<NativeAestheticAuditReport | null>(null);
  const [auditBusy, setAuditBusy] = useState(false);
  const auditionAudioRef = useRef<HTMLAudioElement | null>(null);

  const activeBrief: HeliuTasteBrief = doc.tasteBrief || HELIU_TASTE_PRESETS[0];
  const activeCanvas = doc.canvasTemplate && doc.canvasTemplate.id !== 'none' ? doc.canvasTemplate : null;

  const handleRunAudit = async () => {
    setAuditBusy(true);
    try {
      const report = await runNativeAestheticAudit(projectId, editId, scope);
      setAuditReport(report);
    } catch {
      /* ignore transient error */
    } finally {
      setAuditBusy(false);
    }
  };

  useEffect(() => {
    if (activeTab !== 'sfx' || sfxLoaded) return;
    setSfxLoaded(true);
    void listNativeSfxCatalog(projectId, editId, scope)
      .then(res => setSfxList(res?.items || []))
      .catch(() => {});
  }, [activeTab, sfxLoaded, projectId, editId, scope]);

  useEffect(() => {
    if (activeTab !== 'canvas' || canvasLoaded) return;
    setCanvasLoaded(true);
    void listNativeCanvasTemplates(projectId, editId, scope)
      .then(res => setCanvasThemes(res?.themes || []))
      .catch(() => {});
  }, [activeTab, canvasLoaded, projectId, editId, scope]);

  useEffect(() => {
    if (activeTab !== 'fx' || proToolsLoaded) return;
    setProToolsLoaded(true);
    void detectNativeProTools(projectId, editId, scope)
      .then(res => setProTools(res || null))
      .catch(() => {});
  }, [activeTab, proToolsLoaded, projectId, editId, scope]);

  useEffect(() => () => {
    auditionAudioRef.current?.pause();
    auditionAudioRef.current = null;
  }, []);

  const toggleAudition = (item: NativeSfxItem) => {
    if (playingSfxId === item.id) {
      auditionAudioRef.current?.pause();
      setPlayingSfxId(null);
      return;
    }
    auditionAudioRef.current?.pause();
    const audio = new Audio(`${mediaBaseUrl}/sfx/${encodeURIComponent(item.file)}`);
    auditionAudioRef.current = audio;
    setPlayingSfxId(item.id);
    audio.onended = () => setPlayingSfxId(curr => (curr === item.id ? null : curr));
    audio.onerror = () => setPlayingSfxId(curr => (curr === item.id ? null : curr));
    void audio.play().catch(() => setPlayingSfxId(null));
  };

  const scriptCaptions = useMemo(() => {
    const q = scriptSearch.trim().toLowerCase();
    return doc.clips
      .filter(c => c.kind === 'caption' && c.text?.trim())
      .sort((a, b) => a.start - b.start)
      .filter(c => !q || (c.text || '').toLowerCase().includes(q));
  }, [doc.clips, scriptSearch]);

  const sfxCategories = useMemo(() => {
    const cats = Array.from(new Set(sfxList.map(x => x.category).filter(Boolean)));
    return ['全部', ...cats.slice(0, 10)];
  }, [sfxList]);

  const filteredSfx = useMemo(() => {
    const q = sfxSearch.trim().toLowerCase();
    return sfxList.filter(item => {
      if (sfxCategory !== '全部' && item.category !== sfxCategory) return false;
      if (q && !item.title.toLowerCase().includes(q) && !item.category.toLowerCase().includes(q)) return false;
      return true;
    }).slice(0, 60);
  }, [sfxList, sfxCategory, sfxSearch]);

  return (
    <aside className="heliu-nle-drawer">
      {/* ChatCut-style Horizontal Top Tab Bar (Zero vertical rail bloat!) */}
      <nav className="heliu-nle-toptabs" aria-label="剪辑资源面板">
        {TOP_TABS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            className="heliu-nle-toptab"
            data-active={activeTab === key}
            onClick={() => onTabChange(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* TAB 0: DIRECTOR TASTE CONTROL PANEL (审美定调台) */}
      {activeTab === 'taste' && (
        <>
          <div className="heliu-nle-drawer-head">
            <span>导演审美定调台</span>
            <button
              type="button"
              className="heliu-nle-mini-btn"
              disabled={auditBusy}
              onClick={() => void handleRunAudit()}
            >
              {auditBusy ? '复审中…' : '审美监制体检'}
            </button>
          </div>
          <div className="heliu-nle-drawer-body heliu-taste-panel">
            <div className="heliu-taste-group">
              <div className="heliu-taste-label">导演与工作台联动四步法（先看片排序，再粗剪精剪，绝不自动导出）</div>
              <div className="heliu-taste-chips">
                <button type="button" className="heliu-taste-chip" onClick={() => onTriggerDirectorStage('sort')}>
                  ① 看片重命名排序 (01→N)
                </button>
                <button type="button" className="heliu-taste-chip" onClick={() => onTriggerDirectorStage('inspect')}>
                  ② 审片定调出方案
                </button>
                <button type="button" className="heliu-taste-chip" onClick={() => onTriggerDirectorStage('roughcut')}>
                  ③ 顺片粗剪与净口
                </button>
                <button type="button" className="heliu-taste-chip" onClick={() => onTriggerDirectorStage('package')}>
                  ④ 精剪动效与复审
                </button>
              </div>
            </div>

            {auditReport && (
              <div className="heliu-taste-audit" data-pass={auditReport.pass}>
                <div className="heliu-taste-audit-head">
                  <strong>{auditReport.pass ? '审美监制通过' : '发现审美问题'}</strong>
                  <span>{auditReport.aestheticScore} / 100 · {auditReport.grade}</span>
                </div>
                {auditReport.blockers.length > 0 && (
                  <ul className="heliu-taste-audit-list">
                    {auditReport.blockers.map((b, i) => <li key={i}>{b}</li>)}
                  </ul>
                )}
                {auditReport.blockers.length === 0 && auditReport.verifiedStrengths.length > 0 && (
                  <div className="heliu-taste-audit-ok">{auditReport.verifiedStrengths.slice(0, 2).join(' · ')}</div>
                )}
              </div>
            )}

            <div className="heliu-taste-group">
              <div className="heliu-taste-label">1. 片子气质（一键联动整套视听规范）</div>
              <div className="heliu-taste-chips">
                {HELIU_TASTE_PRESETS.map(p => (
                  <button
                    key={p.genre}
                    type="button"
                    className="heliu-taste-chip"
                    data-active={activeBrief.genre === p.genre}
                    onClick={() => onUpdateTasteBrief(p)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="heliu-taste-note">{activeBrief.rationale}</div>
            </div>

            <div className="heliu-taste-group">
              <div className="heliu-taste-label">2. 物理胶片 3D LUT（实时预览 + 硬件直出）</div>
              <div className="heliu-taste-lut-grid">
                {HELIU_LUT_OPTIONS.map(lut => (
                  <button
                    key={lut.id}
                    type="button"
                    className="heliu-taste-lut-btn"
                    data-active={activeBrief.filmLut === lut.id}
                    onClick={() => onUpdateTasteBrief({ filmLut: lut.id })}
                  >
                    <span className="heliu-taste-lut-dot" style={{ background: `linear-gradient(135deg, ${lut.swatch[0]}, ${lut.swatch[1]})` }} />
                    <span className="heliu-taste-lut-text">
                      <strong>{lut.label}</strong>
                      <small>{lut.vibe}</small>
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="heliu-taste-group">
              <div className="heliu-taste-label">3. 开源美学字体 &amp; 字幕版式</div>
              <div className="heliu-taste-chips">
                {HELIU_FONT_OPTIONS.map(f => (
                  <button
                    key={f.id}
                    type="button"
                    className="heliu-taste-chip"
                    data-active={activeBrief.typography === f.id}
                    title={f.vibe}
                    onClick={() => onUpdateTasteBrief({ typography: f.id })}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="heliu-taste-chips" style={{ marginTop: 6 }}>
                {([
                  ['cinema-minimal', '电影无框细字'],
                  ['editorial-subtle', '杂志轻透浮层'],
                  ['clean-pill', '精致胶囊条'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className="heliu-taste-chip"
                    data-active={activeBrief.captionLayout === id}
                    onClick={() => onUpdateTasteBrief({ captionLayout: id })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="heliu-taste-group">
              <div className="heliu-taste-label">4. 音乐策略（拒绝口播乱塞 BGM）</div>
              <div className="heliu-taste-chips">
                {([
                  ['none', '纯人声无配乐'],
                  ['breathe-in', '留白 15s 后渐入'],
                  ['whisper-bed', '极轻衬底 ≤10%'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className="heliu-taste-chip"
                    data-active={activeBrief.musicPolicy === id}
                    onClick={() => onUpdateTasteBrief({ musicPolicy: id })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="heliu-taste-group">
              <div className="heliu-taste-label">5. 音效克制度（经物理频谱防刺耳过滤）</div>
              <div className="heliu-taste-chips">
                {([
                  ['off', '零音效 · 纯净'],
                  ['minimal-warm', '极简暖声 ≤3 处'],
                  ['rhythmic-soft', '柔和节拍 ≤5 处'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className="heliu-taste-chip"
                    data-active={activeBrief.sfxRestraint === id}
                    onClick={() => onUpdateTasteBrief({
                      sfxRestraint: id,
                      effectBudget: {
                        ...activeBrief.effectBudget,
                        maxSfx: id === 'off' ? 0 : id === 'minimal-warm' ? 3 : 5,
                      },
                    })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="heliu-taste-group">
              <div className="heliu-taste-label">6. 人声声学修音（预览与导出实时生效）</div>
              <div className="heliu-taste-chips">
                {([
                  ['natural', '自然降噪'],
                  ['studio-close', '远麦去混响·近场声'],
                  ['broadcast', '播客暖声'],
                  ['off', '保留原声'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className="heliu-taste-chip"
                    data-active={(doc.voiceEnhance || activeBrief.voiceEnhance || 'natural') === id}
                    onClick={() => onUpdateTasteBrief({ voiceEnhance: id })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="heliu-taste-group">
              <div className="heliu-taste-label">7. 剪辑呼吸感</div>
              <div className="heliu-taste-chips">
                {([
                  ['tight-speech', '紧凑净口'],
                  ['vlog-breathing', 'Vlog 呼吸留白'],
                  ['cinema-contemplative', '电影长短交替'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className="heliu-taste-chip"
                    data-active={activeBrief.pacingStyle === id}
                    onClick={() => onUpdateTasteBrief({ pacingStyle: id })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              className="heliu-taste-apply-btn"
              onClick={() => onApplyTasteWithDirector(activeBrief)}
            >
              <Sparkles size={13} /> 按此定调让导演联动重编全片
            </button>
          </div>
        </>
      )}

      {/* TAB 0.5: XIAOYUAN CANVAS THEMES (小圆画布 12 套开源主题) */}
      {activeTab === 'canvas' && (
        <>
          <div className="heliu-nle-drawer-head">
            <span>小圆画布 ({canvasThemes.length || 12})</span>
            {activeCanvas && (
              <button
                type="button"
                className="heliu-nle-mini-btn"
                onClick={() => onApplyCanvasTemplate(null)}
              >
                关闭还原原片
              </button>
            )}
          </div>
          <div className="heliu-nle-drawer-body heliu-canvas-panel">
            <div className="heliu-taste-group">
              <div className="heliu-taste-label">画布排版模式（零延迟 Canvas 实时预览 · 导出直出同款）</div>
              <div className="heliu-taste-chips">
                <button
                  type="button"
                  className="heliu-taste-chip"
                  data-active={activeCanvas?.layout === 'window'}
                  onClick={() => {
                    const base = activeCanvas || (canvasThemes[0] ? {
                      id: canvasThemes[0].id,
                      name: canvasThemes[0].name,
                      layout: 'window' as const,
                      windowPosition: 'right' as const,
                      plate16x9: canvasThemes[0].plate16x9,
                      plate9x16: canvasThemes[0].plate9x16,
                      recommendedFont: canvasThemes[0].recommendedFont,
                      pattern: canvasThemes[0].pattern,
                      palette: canvasThemes[0].palette,
                    } : null);
                    if (base) onApplyCanvasTemplate({ ...base, layout: 'window' });
                  }}
                >
                  讲台人物小窗
                </button>
                <button
                  type="button"
                  className="heliu-taste-chip"
                  data-active={activeCanvas?.layout === 'presenter'}
                  onClick={() => {
                    const base = activeCanvas || (canvasThemes[0] ? {
                      id: canvasThemes[0].id,
                      name: canvasThemes[0].name,
                      layout: 'presenter' as const,
                      windowPosition: 'right' as const,
                      plate16x9: canvasThemes[0].plate16x9,
                      plate9x16: canvasThemes[0].plate9x16,
                      recommendedFont: canvasThemes[0].recommendedFont,
                      pattern: canvasThemes[0].pattern,
                      palette: canvasThemes[0].palette,
                    } : null);
                    if (base) onApplyCanvasTemplate({ ...base, layout: 'presenter' });
                  }}
                >
                  全屏主题包装
                </button>
                <button
                  type="button"
                  className="heliu-taste-chip"
                  data-active={!activeCanvas}
                  onClick={() => onApplyCanvasTemplate(null)}
                >
                  关闭画布
                </button>
              </div>
            </div>

            {activeCanvas && activeCanvas.layout === 'window' && (
              <>
                <div className="heliu-taste-group">
                  <div className="heliu-taste-label">人物小窗位置</div>
                  <div className="heliu-taste-chips">
                    {([
                      ['right', '右侧讲台小窗'],
                      ['left', '左侧讲台小窗'],
                      ['bottom-right', '右下紧凑小窗'],
                    ] as const).map(([pos, label]) => (
                      <button
                        key={pos}
                        type="button"
                        className="heliu-taste-chip"
                        data-active={(activeCanvas.windowPosition || 'right') === pos}
                        onClick={() => onApplyCanvasTemplate({ ...activeCanvas, windowPosition: pos })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="heliu-canvas-title-box">
                  <Input
                    size="small"
                    placeholder="可选：画布主区顶部标签（如：第 8 集 · AI 实战）"
                    value={activeCanvas.coverSubtitle || ''}
                    onChange={e => onApplyCanvasTemplate({ ...activeCanvas, coverSubtitle: e.target.value })}
                  />
                  <Input
                    size="small"
                    placeholder="可选：画布主区常驻大标题（如：从 0 搭好工作流）"
                    value={activeCanvas.coverTitle || ''}
                    onChange={e => onApplyCanvasTemplate({ ...activeCanvas, coverTitle: e.target.value })}
                  />
                </div>
              </>
            )}

            <div className="heliu-canvas-grid">
              {canvasThemes.map(theme => {
                const isSelected = activeCanvas?.id === theme.id;
                const coverUrl = mediaBaseUrl ? `${mediaBaseUrl}/xycut/${theme.coverFile}` : '';
                const applyThis = () =>
                  onApplyCanvasTemplate({
                    id: theme.id,
                    name: theme.name,
                    layout: activeCanvas?.layout || 'window',
                    windowPosition: activeCanvas?.windowPosition || 'right',
                    plate16x9: theme.plate16x9,
                    plate9x16: theme.plate9x16,
                    recommendedFont: theme.recommendedFont,
                    pattern: theme.pattern,
                    palette: theme.palette,
                    coverTitle: activeCanvas?.coverTitle,
                    coverSubtitle: activeCanvas?.coverSubtitle,
                  });
                return (
                  <div
                    key={theme.id}
                    className="heliu-canvas-card"
                    data-active={isSelected}
                  >
                    <button
                      type="button"
                      className="heliu-canvas-thumb-btn"
                      title={`${theme.name}：${theme.description}`}
                      onClick={applyThis}
                    >
                      {coverUrl ? (
                        <img src={coverUrl} alt={theme.name} loading="lazy" />
                      ) : (
                        <div className="heliu-canvas-thumb-fallback" style={{ background: theme.palette.paper }} />
                      )}
                      {isSelected && <span className="heliu-canvas-active-tag">使用中</span>}
                    </button>
                    <div className="heliu-canvas-card-meta">
                      <div className="heliu-canvas-card-title-row">
                        <span className="heliu-canvas-card-title">{theme.name}</span>
                        <span className="heliu-canvas-swatches" aria-hidden="true">
                          <i style={{ background: theme.palette.paper }} />
                          <i style={{ background: theme.palette.accent }} />
                        </span>
                      </div>
                      <div className="heliu-canvas-card-actions">
                        <button
                          type="button"
                          className="heliu-nle-mini-btn"
                          data-primary={isSelected || undefined}
                          onClick={applyThis}
                        >
                          {isSelected ? '已套用' : '套用'}
                        </button>
                        <button
                          type="button"
                          className="heliu-nle-mini-btn"
                          title="将高清画布底板存为图片素材到本工程媒体池"
                          onClick={() => onImportCanvasPlate(theme)}
                        >
                          + 底板
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="heliu-canvas-credit">
              主题源自开源项目 dayuanlog/xycut-huabu（MIT 协议）· 已内置 16:9 / 9:16 高清底板与全字库开源字体
            </div>
          </div>
        </>
      )}

      {/* TAB 1: MEDIA POOL */}
      {activeTab === 'media' && (
        <>
          <div className="heliu-nle-drawer-head">
            <span>工程素材 ({doc.media.length})</span>
            <div style={{ display: 'flex', gap: 6 }}>
              {doc.media.filter(m => m.kind === 'video' || m.kind === 'image').length >= 2 && (
                <button
                  type="button"
                  className="heliu-nle-mini-btn"
                  title="让 AI 批量看懂全部混乱素材，按文案或叙事重命名排序为 01→02→03 并标出废片"
                  onClick={() => onTriggerDirectorStage('sort')}
                >
                  <Sparkles size={11} /> AI 看片排序
                </button>
              )}
              <button type="button" className="heliu-nle-mini-btn" data-primary="true" onClick={onImportFiles}>
                <Plus size={12} /> 导入素材
              </button>
            </div>
          </div>
          <div className="heliu-nle-drawer-body">
            {doc.mediaPlan && (
              <div className="heliu-media-plan-banner">
                <div className="heliu-media-plan-head">
                  <strong>已按叙事逻辑重排素材池</strong>
                  <span>{doc.mediaPlan.usableCount} 条采用{doc.mediaPlan.rejectedCount > 0 ? ` · ${doc.mediaPlan.rejectedCount} 条废片` : ''}</span>
                </div>
                <div className="heliu-media-plan-summary">{doc.mediaPlan.storyArcSummary}</div>
                <button
                  type="button"
                  className="heliu-taste-apply-btn"
                  style={{ padding: '6px 10px', fontSize: 11.5 }}
                  onClick={onAssembleSortedMedia}
                >
                  <Film size={12} /> 按 01→{doc.mediaPlan.usableCount} 顺序一键铺上主轨
                </button>
              </div>
            )}
            {doc.media.length === 0 && (
              <div className="heliu-nle-empty">拖拽视频 / 音频 / 图片到此，或点右上角导入素材；多段混乱素材可点上方「AI 看片排序」自动重命名排好 01→N</div>
            )}
            {doc.media.map(item => {
              const pState = doc.proxyStatus?.[item.file];
              const isRejected = item.usable === false;
              const thumbUrl = item.kind === 'video' && mediaBaseUrl
                ? `${mediaBaseUrl}/thumb?path=${encodeURIComponent(item.file)}&t=44`
                : item.kind === 'image' && mediaBaseUrl
                  ? `${mediaBaseUrl}/media/${item.file.split('/').map(encodeURIComponent).join('/')}`
                  : null;
              return (
                <div key={item.file} className="heliu-nle-media-tile" data-rejected={isRejected || undefined}>
                  <div className="heliu-nle-media-thumb">
                    {thumbUrl ? (
                      <img src={thumbUrl} alt={item.label} loading="lazy" />
                    ) : (
                      <div className="heliu-nle-media-thumb-fallback" data-kind={item.kind}>
                        {item.kind === 'audio' ? <AudioLines size={18} /> : <Film size={18} />}
                      </div>
                    )}
                    {typeof item.sortOrder === 'number' && !isRejected && (
                      <span className="heliu-nle-seq-badge">{String(item.sortOrder).padStart(2, '0')}</span>
                    )}
                    {isRejected && <span className="heliu-nle-seq-badge" data-rejected="true">废片</span>}
                    {pState === 'ready' && <span className="heliu-nle-thumb-tag">代理</span>}
                    {pState === 'building' && <span className="heliu-nle-thumb-tag" data-tone="warn">转码中</span>}
                  </div>

                  <div className="heliu-nle-media-info">
                    <div className="heliu-nle-media-title" title={item.label}>{item.label}</div>
                    <div className="heliu-nle-media-meta">
                      {item.sceneTag && <span className="heliu-nle-badge" data-tone="accent">{item.sceneTag}</span>}
                      <span>{item.kind === 'video' ? '视频' : item.kind === 'audio' ? '音频' : '图片'}</span>
                      <span>·</span>
                      <span>{(item.size / 1024 / 1024).toFixed(1)} MB</span>
                    </div>
                    {item.scriptLine && (
                      <div className="heliu-nle-media-script" title={item.scriptLine}>文案：{item.scriptLine}</div>
                    )}
                    {isRejected && item.aiNote && (
                      <div className="heliu-nle-media-script" style={{ color: '#fca5a5' }}>{item.aiNote}</div>
                    )}
                    <div className="heliu-nle-media-actions">
                      <button type="button" className="heliu-nle-mini-btn" title="插入到主轨播放头" onClick={() => onAddMedia(item, 'video-main')}>
                        <Plus size={11} /> 主轨
                      </button>
                      {(item.kind === 'video' || item.kind === 'image') && (
                        <button type="button" className="heliu-nle-mini-btn" title="作为画中画插入 V2 轨" onClick={() => onAddMedia(item, 'video-pip')}>
                          <Layers size={11} /> 画中画
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* TAB 2: SCRIPT / TRANSCRIPT CUT (ChatCut Signature!) */}
      {activeTab === 'script' && (
        <>
          <div className="heliu-nle-drawer-head">
            <span>文字稿快剪 ({scriptCaptions.length} 句)</span>
            <span className="heliu-nle-badge" data-tone="accent">删字即波纹剪片</span>
          </div>
          <div className="heliu-nle-drawer-subbar">
            <Input
              size="small"
              prefix={<Search size={12} />}
              placeholder="搜索口播台词定位…"
              value={scriptSearch}
              onChange={e => setScriptSearch(e.target.value)}
              allowClear
            />
          </div>
          <div className="heliu-nle-drawer-body">
            {scriptCaptions.length === 0 && (
              <div className="heliu-nle-empty">当前工程还没有字幕/逐字稿，可让左侧 AI 导演先生成中文字幕，即可像改文档一样删减视频。</div>
            )}
            {scriptCaptions.map(cap => {
              const active = playhead >= cap.start && playhead <= cap.start + cap.duration;
              return (
                <div key={cap.id} className="heliu-nle-script-row" data-active={active}>
                  <div className="heliu-nle-script-meta">
                    <button type="button" className="heliu-nle-script-ts" onClick={() => onSeek(cap.start)}>
                      {fmtSec(cap.start)} – {fmtSec(cap.start + cap.duration)}
                    </button>
                    <button
                      type="button"
                      className="heliu-nle-script-del"
                      title="波纹删除这一句对应的视频、人声与字幕"
                      onClick={() => onRippleDeleteRange(cap.start, cap.start + cap.duration)}
                    >
                      <Scissors size={11} /> 删此句
                    </button>
                  </div>
                  <input
                    type="text"
                    className="heliu-nle-script-input"
                    value={cap.text || ''}
                    onFocus={() => onSeek(cap.start + 0.05)}
                    onChange={e => onEditCaptionText(cap.id, e.target.value)}
                  />
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* TAB 3: CAPTIONS */}
      {activeTab === 'captions' && (
        <>
          <div className="heliu-nle-drawer-head">
            <span>字幕与花字样式</span>
          </div>
          <div className="heliu-nle-drawer-body">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <Button size="small" icon={<Type size={12} />} onClick={() => onAddTextClip('caption')}>+ 加字幕</Button>
              <Button size="small" icon={<Sparkles size={12} />} onClick={() => onAddTextClip('quote')}>+ 顶部金句</Button>
            </div>
            <div className="heliu-nle-section-label">字幕外观模板（一键套用全片）</div>
            {CAPTION_STYLE_PRESETS.map(preset => (
              <div key={preset.id} className="heliu-nle-card">
                <div className="heliu-nle-card-main">
                  <div
                    className="heliu-nle-caption-preview"
                    style={{
                      color: preset.style.color,
                      background: preset.style.bgColor === 'transparent' ? 'rgba(255,255,255,0.06)' : preset.style.bgColor,
                      textShadow: preset.style.strokeColor ? `0 1px 4px ${preset.style.strokeColor}` : undefined,
                    }}
                  >
                    {preset.label}
                  </div>
                </div>
                <div className="heliu-nle-card-actions">
                  <button type="button" className="heliu-nle-mini-btn" onClick={() => onAddTextClip('caption', preset.style)}>添加</button>
                  <button type="button" className="heliu-nle-mini-btn" data-primary="true" onClick={() => onApplyCaptionStyleAll(preset.style)}>全片</button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* TAB 4: BUILT-IN CC0 SFX */}
      {activeTab === 'sfx' && (
        <>
          <div className="heliu-nle-drawer-head">
            <span>内置 CC0 音效库 ({sfxList.length})</span>
          </div>
          <div className="heliu-nle-drawer-subbar" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <Input
              size="small"
              prefix={<Search size={12} />}
              placeholder="搜索音效 (whoosh / pop / ui)…"
              value={sfxSearch}
              onChange={e => setSfxSearch(e.target.value)}
              allowClear
            />
            <div className="heliu-nle-pill-row">
              {sfxCategories.map(cat => (
                <button
                  key={cat}
                  type="button"
                  className="heliu-nle-pill"
                  data-active={sfxCategory === cat}
                  onClick={() => setSfxCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
          <div className="heliu-nle-drawer-body">
            {filteredSfx.length === 0 && (
              <div className="heliu-nle-empty">{sfxLoaded ? '没有匹配的音效' : '正在加载内置音效库…'}</div>
            )}
            {filteredSfx.map(item => (
              <div key={item.id} className="heliu-nle-card">
                <button
                  type="button"
                  className="heliu-nle-audition-btn"
                  title="试听音效"
                  onClick={() => toggleAudition(item)}
                >
                  {playingSfxId === item.id ? <Pause size={12} /> : <Play size={12} />}
                </button>
                <div className="heliu-nle-card-main">
                  <div className="heliu-nle-media-title" title={item.title}>{item.title}</div>
                  <div className="heliu-nle-media-meta">
                    <span>{item.category}</span>
                    <span>·</span>
                    <span>{item.duration.toFixed(1)}s</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="heliu-nle-mini-btn"
                  data-primary="true"
                  title="插入到当前播放头 A2 音效轨"
                  onClick={() => onImportAndAddSfx(item)}
                >
                  <Plus size={11} /> 插入
                </button>
              </div>
            ))}
          </div>
        </>
      )}

      {/* TAB 5: TRANSITIONS */}
      {activeTab === 'transitions' && (
        <>
          <div className="heliu-nle-drawer-head">
            <span>镜头转场</span>
            <span className="heliu-nle-badge" data-tone="accent">{transDuration.toFixed(2)}s</span>
          </div>
          <div className="heliu-nle-drawer-subbar">
            <div className="heliu-nle-field">
              <span>转场时长 ({transDuration.toFixed(2)} 秒)</span>
              <Slider min={0.15} max={1.2} step={0.05} value={transDuration} onChange={v => setTransDuration(v)} />
            </div>
          </div>
          <div className="heliu-nle-drawer-body">
            <div className="heliu-nle-section-label">
              {selectedClip && (selectedClip.kind === 'video' || selectedClip.kind === 'image')
                ? `作用于：${selectedClip.label}`
                : '点选任意视频镜头，点击下方即添加入场转场'}
            </div>
            {TRANSITION_CATALOG.map(tr => {
              const isCurrent = selectedClip?.transitionIn?.type === tr.type;
              return (
                <div key={tr.type} className="heliu-nle-card" data-active={isCurrent}>
                  <div className="heliu-nle-card-main">
                    <div className="heliu-nle-media-title">{tr.label}</div>
                    <div className="heliu-nle-media-meta">{tr.desc}</div>
                  </div>
                  <button
                    type="button"
                    className="heliu-nle-mini-btn"
                    data-primary={isCurrent || tr.type !== 'none'}
                    onClick={() => onApplyTransition(tr.type, tr.type === 'none' ? 0 : transDuration)}
                  >
                    {tr.type === 'none' ? <Trash2 size={11} /> : '应用'}
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* TAB 6: RENOISE FX + PRO EXTERNAL ENGINES (AE / BLENDER / CODE MOTION) */}
      {activeTab === 'fx' && (
        <>
          <div className="heliu-nle-drawer-head">
            <span>动效与专业引擎</span>
            <button
              type="button"
              className="heliu-nle-mini-btn"
              onClick={() => {
                setProToolsLoaded(false);
              }}
            >
              重新扫描
            </button>
          </div>
          <div className="heliu-nle-drawer-body">
            <div className="heliu-taste-group">
              <div className="heliu-taste-label">专业外部引擎（像 Coder 一样写脚本驱动渲染直入素材池）</div>
              <div className="heliu-nle-card">
                <div className="heliu-nle-card-main">
                  <div className="heliu-nle-media-title">内置代码动效引擎</div>
                  <div className="heliu-nle-media-meta">
                    <span className="heliu-nle-badge" data-tone="accent">已就绪</span>
                    <span>Node + VideoToolbox</span>
                  </div>
                </div>
                <button type="button" className="heliu-nle-mini-btn" data-primary="true" onClick={() => onTriggerProEngine('code-motion')}>
                  生成片头
                </button>
              </div>
              <div className="heliu-nle-card">
                <div className="heliu-nle-card-main">
                  <div className="heliu-nle-media-title">Blender 3D (bpy)</div>
                  <div className="heliu-nle-media-meta">
                    <span className="heliu-nle-badge" data-tone={proTools?.blender.installed ? 'accent' : undefined}>
                      {proTools?.blender.installed ? '已连通' : '未安装'}
                    </span>
                    <span>{proTools?.blender.version || '装至 /Applications 即可直连'}</span>
                  </div>
                </div>
                <button type="button" className="heliu-nle-mini-btn" onClick={() => onTriggerProEngine('blender')}>
                  调用
                </button>
              </div>
              <div className="heliu-nle-card">
                <div className="heliu-nle-card-main">
                  <div className="heliu-nle-media-title">After Effects (.jsx / aerender)</div>
                  <div className="heliu-nle-media-meta">
                    <span className="heliu-nle-badge" data-tone={proTools?.afterEffects.installed ? 'accent' : undefined}>
                      {proTools?.afterEffects.installed ? '已连通' : '未安装'}
                    </span>
                    <span>{proTools?.afterEffects.version || '装 AE 后自动识别 aerender'}</span>
                  </div>
                </div>
                <button type="button" className="heliu-nle-mini-btn" onClick={() => onTriggerProEngine('after-effects')}>
                  调用
                </button>
              </div>
            </div>

            <div className="heliu-nle-section-label">本机轻量 Canvas2D 动效</div>
            {RENOISE_PRESET_CATALOG.map(preset => (
              <div key={preset.key} className="heliu-nle-card">
                <div className="heliu-nle-card-main">
                  <div className="heliu-nle-media-title">{preset.label}</div>
                  <div className="heliu-nle-media-meta">
                    <span className="heliu-nle-badge" data-tone="accent">{preset.badge}</span>
                    <span>{preset.duration}s</span>
                  </div>
                </div>
                <button type="button" className="heliu-nle-mini-btn" data-primary="true" onClick={() => onAddRenoisePreset(preset)}>
                  <Plus size={11} /> 插入
                </button>
              </div>
            ))}
          </div>
        </>
      )}

      {/* TAB 7: FILM LOOKS & COLOR */}
      {activeTab === 'color' && (
        <>
          <div className="heliu-nle-drawer-head">
            <span>电影级调色预设</span>
          </div>
          <div className="heliu-nle-drawer-body">
            <div className="heliu-nle-look-grid">
              {FILM_LOOK_PRESETS.map(look => (
                <div key={look.id} className="heliu-nle-look-card">
                  <div
                    className="heliu-nle-look-swatch"
                    style={{ background: `linear-gradient(135deg, ${look.swatch[0]}, ${look.swatch[1]})` }}
                    onClick={() => onApplyFilmLook(look.grade, false)}
                  />
                  <div className="heliu-nle-look-title">{look.label}</div>
                  <div className="heliu-nle-card-actions" style={{ justifyContent: 'space-between', width: '100%' }}>
                    <button type="button" className="heliu-nle-mini-btn" onClick={() => onApplyFilmLook(look.grade, false)}>当前</button>
                    <button type="button" className="heliu-nle-mini-btn" data-primary="true" onClick={() => onApplyFilmLook(look.grade, true)}>全片</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </aside>
  );
}
