import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { App, Button, Input, Progress, Radio, Slider, Spin } from 'antd';
import { chooseDesktopExportDirectory } from '@/services/desktop-native-drop';
import {
  Captions,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Film,
  Flag,
  FolderOpen,
  Grid3X3,
  Layers,
  Magnet,
  Maximize2,
  MousePointer2,
  Pause,
  Play,
  Plus,
  Scissors,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Trash2,
  Unlink,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  assembleSortedNativeMediaPool,
  exportNativeJianyingDraft,
  getNativeEditExportStatus,
  getNativeJianyingStatus,
  importNativeCanvasPlate,
  importNativeSfx,
  loadNativeEditDocument,
  revealNativeExportFile,
  saveNativeEditDocument,
  startNativeEditExport,
  type NativeCanvasThemeItem,
  type NativeSfxItem,
} from '@/services/api/edit-projects';
import type { CapturedUserScope } from '@/lib/user-scope-guard';
import { AppModal } from '@/components/ui/product/app-modal';
import { CanvasTimeline, type TimelineTool } from './CanvasTimeline';
import { LeftToolDock, type LeftToolTab } from './LeftToolDock';
import { RightInspector } from './RightInspector';
import { evaluateTransformAt, HeliuPreviewEngine } from './preview-engine';
import {
  DEFAULT_HELIU_TRACKS,
  DEFAULT_TRANSFORM,
  HELIU_FONT_OPTIONS,
  HELIU_LUT_OPTIONS,
  HELIU_TASTE_PRESETS,
  RENOISE_PRESET_CATALOG,
  type HeliuCanvasTemplate,
  type HeliuClip,
  type HeliuExportJob,
  type HeliuGrade,
  type HeliuMediaItem,
  type HeliuTasteBrief,
  type HeliuTextStyle,
  type HeliuTimelineDoc,
  type HeliuTrack,
  type HeliuTransitionType,
} from './types';
import './heliu-nle.css';

export interface HeliuNLEHandle {
  undo: () => void;
  redo: () => void;
  setCompositionSize: (width: number, height: number) => Promise<{ width: number; height: number }>;
  openExport: () => void;
  toggleInspector: () => void;
  reloadFromDisk: () => Promise<void>;
  getSelection: () => { playheadTime: number; clipIds: string[] };
}

interface HeliuNLEWorkspaceProps {
  projectId: string;
  editId: string;
  projectTitle: string;
  mediaBaseUrl: string;
  scope: CapturedUserScope;
  onReady: (info: { revision: number; width: number; height: number }) => void;
  onRevisionChange: (revision: number) => void;
  onHistoryChange: (state: { canUndo: boolean; canRedo: boolean }) => void;
  onInspectorChange: (open: boolean) => void;
  onImportFiles: () => void;
  onPromptAssistant: (prompt: string) => void;
}

function formatTimecode(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const whole = Math.floor(s % 60);
  const cs = Math.floor((s - Math.floor(s)) * 100);
  return `${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function recomputeDuration(clips: HeliuClip[], fallback = 10): number {
  let maxEnd = 0;
  for (const c of clips) {
    const end = (Number(c.start) || 0) + (Number(c.duration) || 0);
    if (end > maxEnd) maxEnd = end;
  }
  return Math.max(0.5, Math.round((maxEnd || fallback) * 1000) / 1000);
}

export const HeliuNLEWorkspace = forwardRef<HeliuNLEHandle, HeliuNLEWorkspaceProps>(function HeliuNLEWorkspace(
  {
    projectId,
    editId,
    projectTitle,
    mediaBaseUrl,
    scope,
    onReady,
    onRevisionChange,
    onHistoryChange,
    onInspectorChange,
    onImportFiles,
    onPromptAssistant,
  },
  ref,
) {
  const { message } = App.useApp();
  const [doc, setDoc] = useState<HeliuTimelineDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Studio UI states (Default to Taste Control Panel so Director Brain decisions are immediately transparent!)
  const [leftTab, setLeftTab] = useState<LeftToolTab>('taste');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [timelineHeight, setTimelineHeight] = useState(306);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [muted, setMuted] = useState(false);
  const [showSafeGrid, setShowSafeGrid] = useState(false);
  const [pxPerSec, setPxPerSec] = useState(26);
  const [snapping, setSnapping] = useState(true);
  const [tool, setTool] = useState<TimelineTool>('select');

  const handleSelectClip = useCallback((id: string | null) => {
    setSelectedClipId(id);
    if (id) setInspectorOpen(true);
  }, []);

  const startTimelineResize = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = timelineHeight;
    const onMove = (ev: PointerEvent) => {
      const next = Math.max(190, Math.min(540, startH + (startY - ev.clientY)));
      setTimelineHeight(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, [timelineHeight]);

  // Export modal state (with persistent custom export folder + filename + aspect + voice enhance!)
  const [exportOpen, setExportOpen] = useState(false);
  const [exportResolution, setExportResolution] = useState<'1080p' | '4k'>('1080p');
  const [exportAspect, setExportAspect] = useState<'auto' | '16:9' | '9:16'>('auto');
  const [exportFileName, setExportFileName] = useState('');
  const [exportOutputDir, setExportOutputDir] = useState(() => {
    try { return window.localStorage.getItem('heliu:export-dir') || ''; } catch { return ''; }
  });
  const [exportJob, setExportJob] = useState<HeliuExportJob | null>(null);
  const [jianyingDetected, setJianyingDetected] = useState(false);
  const [jianyingBusy, setJianyingBusy] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<HeliuPreviewEngine | null>(null);
  const docRef = useRef<HeliuTimelineDoc | null>(null);
  docRef.current = doc;
  const playheadRef = useRef(0);
  playheadRef.current = playhead;
  const selectedClipRef = useRef<string | null>(null);
  selectedClipRef.current = selectedClipId;

  // On-Canvas Gizmo drag ref
  const gizmoDragRef = useRef<{
    mode: 'move' | 'scale';
    clipId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origScale: number;
    rectW: number;
    rectH: number;
  } | null>(null);

  const undoStackRef = useRef<HeliuTimelineDoc[]>([]);
  const redoStackRef = useRef<HeliuTimelineDoc[]>([]);
  const saveTimerRef = useRef<number | null>(null);
  const lastOrganizedAtRef = useRef<string | null>(null);

  const emitHistory = useCallback(() => {
    onHistoryChange({
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    });
  }, [onHistoryChange]);

  const schedulePersist = useCallback(
    (nextDoc: HeliuTimelineDoc) => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(async () => {
        saveTimerRef.current = null;
        setSaving(true);
        try {
          const res = await saveNativeEditDocument(projectId, editId, nextDoc, scope);
          onRevisionChange(res.revision);
          setDoc(prev => {
            if (!prev) return prev;
            const updated = {
              ...prev,
              revision: res.revision,
              ...(res.seamlessPreview ? { seamlessPreview: res.seamlessPreview } : {}),
            };
            engineRef.current?.setDocument(updated);
            return updated;
          });
        } catch (err) {
          message.error(err instanceof Error ? err.message : '自动保存失败');
        } finally {
          setSaving(false);
        }
      }, 360);
    },
    [projectId, editId, scope, onRevisionChange, message],
  );

  const commitDoc = useCallback(
    (updater: (prev: HeliuTimelineDoc) => HeliuTimelineDoc, recordUndo = true) => {
      setDoc(prev => {
        if (!prev) return prev;
        if (recordUndo) {
          undoStackRef.current.push(prev);
          if (undoStackRef.current.length > 100) undoStackRef.current.shift();
          redoStackRef.current = [];
          emitHistory();
        }
        const raw = updater(prev);
        const nextDoc: HeliuTimelineDoc = {
          ...raw,
          duration: recomputeDuration(raw.clips, raw.duration),
        };
        engineRef.current?.setDocument(nextDoc);
        schedulePersist(nextDoc);
        return nextDoc;
      });
    },
    [emitHistory, schedulePersist],
  );

  const commitClips = useCallback(
    (updater: (prev: HeliuClip[]) => HeliuClip[], recordUndo = true) => {
      commitDoc(prev => ({ ...prev, clips: updater(prev.clips) }), recordUndo);
    },
    [commitDoc],
  );

  const handleUpdateClip = useCallback(
    (clipId: string, patch: Partial<HeliuClip>, commit: boolean) => {
      if (commit) {
        commitClips(prev => prev.map(c => (c.id === clipId ? { ...c, ...patch } : c)), true);
      } else {
        setDoc(prev => {
          if (!prev) return prev;
          const nextClips = prev.clips.map(c => (c.id === clipId ? { ...c, ...patch } : c));
          const nextDoc = { ...prev, clips: nextClips, duration: recomputeDuration(nextClips, prev.duration) };
          engineRef.current?.setDocument(nextDoc);
          return nextDoc;
        });
      }
    },
    [commitClips],
  );

  const undo = useCallback(() => {
    const prevDoc = undoStackRef.current.pop();
    if (!prevDoc || !docRef.current) return;
    redoStackRef.current.push(docRef.current);
    emitHistory();
    setDoc(prevDoc);
    engineRef.current?.setDocument(prevDoc);
    schedulePersist(prevDoc);
  }, [emitHistory, schedulePersist]);

  const redo = useCallback(() => {
    const nextDoc = redoStackRef.current.pop();
    if (!nextDoc || !docRef.current) return;
    undoStackRef.current.push(docRef.current);
    emitHistory();
    setDoc(nextDoc);
    engineRef.current?.setDocument(nextDoc);
    schedulePersist(nextDoc);
  }, [emitHistory, schedulePersist]);

  const loadFromDisk = useCallback(async () => {
    setLoadError(null);
    try {
      const loaded = (await loadNativeEditDocument(projectId, editId, scope)) as HeliuTimelineDoc;
      const hydrated: HeliuTimelineDoc = {
        ...loaded,
        tracks: loaded.tracks?.length ? loaded.tracks : DEFAULT_HELIU_TRACKS,
        markers: loaded.markers || [],
      };
      setDoc(hydrated);
      engineRef.current?.setDocument(hydrated);
      onReady({ revision: hydrated.revision, width: hydrated.width, height: hydrated.height });
      onRevisionChange(hydrated.revision);
      setLoading(false);
      const nextOrgAt = hydrated.mediaPlan?.organizedAt || null;
      if (nextOrgAt && lastOrganizedAtRef.current !== null && nextOrgAt !== lastOrganizedAtRef.current) {
        setLeftTab('media');
        message.success(`AI 场记已完成看片重命名排序（${hydrated.mediaPlan?.usableCount || 0} 条按 01→N 排好）`);
      }
      lastOrganizedAtRef.current = nextOrgAt || '';
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : '无法加载工程时间线');
      setLoading(false);
    }
  }, [projectId, editId, scope, onReady, onRevisionChange]);

  useEffect(() => {
    const engine = new HeliuPreviewEngine({
      mediaBaseUrl,
      onPlayhead: t => setPlayhead(t),
      onPlayingChange: p => setPlaying(p),
    });
    engineRef.current = engine;
    if (canvasRef.current) engine.attachCanvas(canvasRef.current);
    void loadFromDisk();
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      engine.dispose();
      engineRef.current = null;
    };
  }, [editId, mediaBaseUrl]);

  useEffect(() => {
    if (canvasRef.current && engineRef.current) {
      engineRef.current.attachCanvas(canvasRef.current);
      if (doc) engineRef.current.setDocument(doc);
    }
  }, [loading]);

  // Auto-poll proxy & Seamless Single-Stream Hardware Preview while building;
  // as soon as ready, hot-swap preview decoder with 0ms cut-seam stutter & live voice polish!
  const hasBuildingProxy = useMemo(
    () => Boolean(doc?.proxyStatus && Object.values(doc.proxyStatus).some(status => status === 'building')),
    [doc?.proxyStatus],
  );
  const hasBuildingSeamless = doc?.seamlessPreview?.status === 'building';
  useEffect(() => {
    if (!hasBuildingProxy && !hasBuildingSeamless) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const fresh = (await loadNativeEditDocument(projectId, editId, scope)) as HeliuTimelineDoc;
        if (cancelled) return;
        const prevDoc = docRef.current;
        const prevProxy = prevDoc?.proxyStatus || {};
        const newlyReadyProxy = Boolean(
          fresh?.proxyStatus && Object.entries(fresh.proxyStatus).some(
            ([file, status]) => status === 'ready' && prevProxy[file] !== 'ready',
          ),
        );
        const newlyReadySeamless = Boolean(
          fresh?.seamlessPreview?.status === 'ready'
          && (prevDoc?.seamlessPreview?.status !== 'ready' || prevDoc?.seamlessPreview?.key !== fresh.seamlessPreview.key),
        );
        const proxyChanged = JSON.stringify(prevProxy) !== JSON.stringify(fresh?.proxyStatus || {});
        const seamlessChanged = JSON.stringify(prevDoc?.seamlessPreview || null) !== JSON.stringify(fresh?.seamlessPreview || null);
        if (proxyChanged || seamlessChanged) {
          setDoc(prev => {
            if (!prev) return prev;
            const merged = {
              ...prev,
              proxyStatus: fresh.proxyStatus ?? prev.proxyStatus,
              seamlessPreview: fresh.seamlessPreview ?? prev.seamlessPreview,
            };
            if (newlyReadySeamless) engineRef.current?.setDocument(merged);
            return merged;
          });
        }
        if (newlyReadySeamless) {
          message.success('无缝流畅预览流已就绪 · 多段切镜零卡顿 + 实时人声修音已激活', 3);
        } else if (newlyReadyProxy) {
          engineRef.current?.refreshProxyMedia();
          message.success('本地高速短 GOP 代理已就绪，预览更流畅', 2.5);
        }
      } catch {
        // Ignore transient poll errors; next tick will retry
      }
    }, hasBuildingSeamless ? 2500 : 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [hasBuildingProxy, hasBuildingSeamless, projectId, editId, scope, message]);

  useEffect(() => {
    onInspectorChange(inspectorOpen);
  }, [inspectorOpen, onInspectorChange]);

  // Core NLE Operations
  const splitClipAt = useCallback(
    (clipId: string, splitTime: number) => {
      const d = docRef.current;
      if (!d) return;
      const target = d.clips.find(c => c.id === clipId);
      if (!target || splitTime <= target.start + 0.06 || splitTime >= target.start + target.duration - 0.06) return;
      const leftDur = Math.round((splitTime - target.start) * 1000) / 1000;
      const rightDur = Math.round((target.duration - leftDur) * 1000) / 1000;
      const rate = target.playbackRate || 1;
      const rightClip: HeliuClip = {
        ...target,
        id: `${target.kind}_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`,
        start: Math.round(splitTime * 1000) / 1000,
        duration: rightDur,
        sourceStart: target.sourceStart !== undefined ? Math.round((target.sourceStart + leftDur * rate) * 1000) / 1000 : undefined,
        label: `${target.label} (2)`,
        transitionIn: undefined,
      };
      commitClips(prev => prev.flatMap(c => (c.id === target.id ? [{ ...c, duration: leftDur }, rightClip] : [c])));
      setSelectedClipId(rightClip.id);
    },
    [commitClips],
  );

  const splitAtPlayhead = useCallback(() => {
    const d = docRef.current;
    if (!d) return;
    const t = playheadRef.current;
    const target =
      d.clips.find(c => c.id === selectedClipRef.current && t > c.start + 0.06 && t < c.start + c.duration - 0.06) ||
      d.clips.find(c => c.kind === 'video' && t > c.start + 0.06 && t < c.start + c.duration - 0.06);
    if (!target) {
      message.info('请把播放头停在某个片段中间再分割，或切换到「剃刀工具 (B)」点哪切哪');
      return;
    }
    splitClipAt(target.id, t);
    message.success('已切分片段');
  }, [splitClipAt, message]);

  const deleteSelected = useCallback(
    (ripple = false) => {
      const id = selectedClipRef.current;
      const d = docRef.current;
      if (!id || !d) return;
      const target = d.clips.find(c => c.id === id);
      if (!target) return;
      if (!ripple) {
        commitClips(prev => prev.filter(c => c.id !== id));
      } else {
        const gap = target.duration;
        const cutEnd = target.start + target.duration;
        commitClips(prev =>
          prev
            .filter(c => c.id !== id)
            .map(c =>
              c.trackId === target.trackId && c.start >= cutEnd - 0.02
                ? { ...c, start: Math.max(0, Math.round((c.start - gap) * 1000) / 1000) }
                : c,
            ),
        );
        message.success(`波纹删除完成，后续片段前移 ${gap.toFixed(2)}s`);
      }
      setSelectedClipId(null);
    },
    [commitClips, message],
  );

  const duplicateSelected = useCallback(() => {
    const id = selectedClipRef.current;
    const d = docRef.current;
    if (!id || !d) return;
    const target = d.clips.find(c => c.id === id);
    if (!target) return;
    const copy: HeliuClip = {
      ...target,
      id: `${target.kind}_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`,
      start: Math.round((target.start + target.duration) * 1000) / 1000,
      label: `${target.label} 副本`,
    };
    commitClips(prev => [...prev, copy]);
    setSelectedClipId(copy.id);
    message.success('已复制片段');
  }, [commitClips, message]);

  // Script-Based Ripple Cut (ChatCut signature: delete sentence -> cleanly removes video + speech + caption & closes gap!)
  const rippleDeleteRange = useCallback(
    (rangeStart: number, rangeEnd: number) => {
      const gap = Math.max(0.05, rangeEnd - rangeStart);
      commitClips(prev => {
        const next: HeliuClip[] = [];
        for (const c of prev) {
          const cStart = c.start;
          const cEnd = c.start + c.duration;
          // Completely before cut
          if (cEnd <= rangeStart + 0.01) {
            next.push(c);
            continue;
          }
          // Completely after cut -> shift left
          if (cStart >= rangeEnd - 0.01) {
            next.push({ ...c, start: Math.max(0, Math.round((cStart - gap) * 1000) / 1000) });
            continue;
          }
          // Completely inside cut -> drop
          if (cStart >= rangeStart - 0.02 && cEnd <= rangeEnd + 0.02) {
            continue;
          }
          // Spans across cut -> split into left + shifted right!
          if (cStart < rangeStart - 0.04) {
            next.push({ ...c, duration: Math.round((rangeStart - cStart) * 1000) / 1000 });
          }
          if (cEnd > rangeEnd + 0.04) {
            const rightDur = Math.round((cEnd - rangeEnd) * 1000) / 1000;
            const rate = c.playbackRate || 1;
            next.push({
              ...c,
              id: `${c.kind}_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`,
              start: Math.round(rangeStart * 1000) / 1000,
              duration: rightDur,
              sourceStart: c.sourceStart !== undefined ? Math.round((c.sourceStart + (rangeEnd - cStart) * rate) * 1000) / 1000 : undefined,
            });
          }
        }
        return next;
      });
      engineRef.current?.seek(Math.max(0, rangeStart));
      message.success(`已波纹删去该句（-${gap.toFixed(2)}s），视频与字幕自动衔接`);
    },
    [commitClips, message],
  );

  const detachAudio = useCallback(
    (clip: HeliuClip) => {
      if (clip.kind !== 'video' || !clip.src) return;
      const audioClip: HeliuClip = {
        id: `audio_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`,
        kind: 'audio',
        trackId: 'audio-speech',
        start: clip.start,
        duration: clip.duration,
        sourceStart: clip.sourceStart || 0,
        src: clip.src,
        label: `${clip.label} · 音频`,
        volume: clip.volume ?? 1,
      };
      commitClips(prev => [...prev.map(c => (c.id === clip.id ? { ...c, volume: 0, muted: true } : c)), audioClip]);
      setSelectedClipId(audioClip.id);
      message.success('已分离音视频到独立人声轨 (A1)');
    },
    [commitClips, message],
  );

  const freezeFrameAtPlayhead = useCallback(
    (clip: HeliuClip) => {
      if (clip.kind !== 'video' || !clip.src) return;
      const t = Math.max(clip.start, Math.min(clip.start + clip.duration, playheadRef.current));
      const frozenSourceT = Math.round(((clip.sourceStart || 0) + (t - clip.start) * (clip.playbackRate || 1)) * 1000) / 1000;
      const frozen: HeliuClip = {
        ...clip,
        id: `freeze_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`,
        trackId: 'video-pip',
        start: Math.round(t * 1000) / 1000,
        duration: 2.0,
        sourceStart: frozenSourceT,
        playbackRate: 0.001,
        volume: 0,
        muted: true,
        label: `${clip.label} · 定格`,
      };
      commitClips(prev => [...prev, frozen]);
      setSelectedClipId(frozen.id);
      message.success('已在画中画轨生成 2 秒定格帧');
    },
    [commitClips, message],
  );

  const toggleKeyframe = useCallback(
    (clip: HeliuClip) => {
      const localT = Math.round(Math.max(0, Math.min(clip.duration, playheadRef.current - clip.start)) * 1000) / 1000;
      const existing = clip.keyframes || [];
      const idx = existing.findIndex(k => Math.abs(k.time - localT) < 0.08);
      if (idx >= 0) {
        const nextKfs = existing.filter((_, i) => i !== idx);
        handleUpdateClip(clip.id, { keyframes: nextKfs }, true);
        message.info('已删除当前帧关键帧');
      } else {
        const cur = evaluateTransformAt(clip, localT);
        const nextKfs = [...existing, { time: localT, x: cur.x, y: cur.y, scale: cur.scale, rotation: cur.rotation, opacity: cur.opacity }];
        handleUpdateClip(clip.id, { keyframes: nextKfs }, true);
        message.success(`已在 ${localT.toFixed(2)}s 添加关键帧 ◆`);
      }
    },
    [handleUpdateClip, message],
  );

  const addMarkerAtPlayhead = useCallback(() => {
    const t = Math.round(playheadRef.current * 1000) / 1000;
    commitDoc(prev => ({
      ...prev,
      markers: [
        ...(prev.markers || []),
        { id: `mk_${crypto.randomUUID().slice(0, 8)}`, time: t, label: `标记 ${formatTimecode(t)}`, color: '#38bdf8' },
      ],
    }));
    message.success(`已在 ${formatTimecode(t)} 添加时间线标记`);
  }, [commitDoc, message]);

  const addExtraTrack = useCallback(
    (kind: 'video' | 'audio') => {
      commitDoc(prev => {
        const list = prev.tracks?.length ? [...prev.tracks] : [...DEFAULT_HELIU_TRACKS];
        const count = list.filter(t => t.kind === kind).length + 1;
        const newTrack: HeliuTrack =
          kind === 'video'
            ? { id: `video-${count}`, code: `V${count}`, label: `视频轨 ${count}`, kind: 'video', height: 48, color: 'rgba(192, 132, 252, 0.22)', borderColor: '#c084fc', textColor: '#f5e8ff' }
            : { id: `audio-${count}`, code: `A${count}`, label: `音频轨 ${count}`, kind: 'audio', height: 38, color: 'rgba(56, 189, 248, 0.20)', borderColor: '#38bdf8', textColor: '#cff0ff' };
        if (kind === 'video') {
          const vIdx = list.findIndex(t => t.kind === 'video');
          list.splice(vIdx >= 0 ? vIdx : 0, 0, newTrack);
        } else {
          list.push(newTrack);
        }
        return { ...prev, tracks: list };
      });
      message.success(kind === 'video' ? '已新增画中画视频轨' : '已新增独立音频轨');
    },
    [commitDoc, message],
  );

  const toggleTrackFlag = useCallback(
    (trackId: string, flag: 'muted' | 'hidden' | 'locked') => {
      commitDoc(prev => {
        const list = prev.tracks?.length ? prev.tracks : DEFAULT_HELIU_TRACKS;
        return {
          ...prev,
          tracks: list.map(t => (t.id === trackId ? { ...t, [flag]: !t[flag] } : t)),
        };
      });
    },
    [commitDoc],
  );

  // Global Pro NLE Keyboard Shortcuts (V / B / Space / ⌘B / ⌘D / M / ⌫ / ⇧⌫ / ⌘Z / ← →)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const lower = e.key.toLowerCase();
      if (e.code === 'Space') {
        e.preventDefault();
        engineRef.current?.togglePlay();
      } else if (!e.metaKey && !e.ctrlKey && lower === 'v') {
        setTool('select');
      } else if (!e.metaKey && !e.ctrlKey && lower === 'b') {
        setTool('blade');
      } else if (!e.metaKey && !e.ctrlKey && lower === 'm') {
        addMarkerAtPlayhead();
      } else if (!e.metaKey && !e.ctrlKey && lower === 'n') {
        setSnapping(v => !v);
      } else if ((e.metaKey || e.ctrlKey) && lower === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.metaKey || e.ctrlKey) && lower === 'b') {
        e.preventDefault();
        splitAtPlayhead();
      } else if ((e.metaKey || e.ctrlKey) && lower === 'd') {
        e.preventDefault();
        duplicateSelected();
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        if (selectedClipRef.current) {
          e.preventDefault();
          deleteSelected(e.shiftKey);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        engineRef.current?.seek(playheadRef.current - 1 / (docRef.current?.fps || 30));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        engineRef.current?.seek(playheadRef.current + 1 / (docRef.current?.fps || 30));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, splitAtPlayhead, duplicateSelected, deleteSelected, addMarkerAtPlayhead]);

  // Poll hardware export status
  useEffect(() => {
    if (!exportJob || exportJob.status !== 'running') return;
    const timer = window.setInterval(async () => {
      try {
        const next = (await getNativeEditExportStatus(projectId, editId, exportJob.jobId, scope)) as HeliuExportJob;
        setExportJob(next);
        if (next.status === 'complete') message.success('原生硬件导出完成！');
        if (next.status === 'failed') message.error(next.error || '导出失败');
      } catch { /* transient */ }
    }, 800);
    return () => window.clearInterval(timer);
  }, [exportJob, projectId, editId, scope, message]);

  const openExportModal = useCallback(() => {
    setExportOpen(true);
    void getNativeJianyingStatus(projectId, editId, scope)
      .then(res => setJianyingDetected(Boolean(res?.detected)))
      .catch(() => {});
  }, [projectId, editId, scope]);

  useImperativeHandle(
    ref,
    () => ({
      undo,
      redo,
      async setCompositionSize(width: number, height: number) {
        if (!docRef.current) return { width, height };
        const nextDoc = { ...docRef.current, width, height };
        setDoc(nextDoc);
        engineRef.current?.setDocument(nextDoc);
        const res = await saveNativeEditDocument(projectId, editId, nextDoc, scope);
        onRevisionChange(res.revision);
        return { width, height };
      },
      openExport: openExportModal,
      toggleInspector: () => setInspectorOpen(v => !v),
      reloadFromDisk: loadFromDisk,
      getSelection: () => ({
        playheadTime: playheadRef.current,
        clipIds: selectedClipRef.current ? [selectedClipRef.current] : [],
      }),
    }),
    [undo, redo, projectId, editId, scope, onRevisionChange, openExportModal, loadFromDisk],
  );

  const selectedClip = useMemo(
    () => doc?.clips.find(c => c.id === selectedClipId) || null,
    [doc, selectedClipId],
  );

  // On-Canvas Direct Transform Gizmo Handlers
  const selectedIsOnScreen = Boolean(
    selectedClip &&
      (selectedClip.kind === 'video' || selectedClip.kind === 'image' || selectedClip.kind === 'quote' || selectedClip.kind === 'caption') &&
      playhead >= selectedClip.start &&
      playhead <= selectedClip.start + selectedClip.duration,
  );

  const startGizmoDrag = (mode: 'move' | 'scale', e: React.PointerEvent) => {
    if (!selectedClip || !canvasRef.current) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const rect = canvasRef.current.getBoundingClientRect();
    const tr = { ...DEFAULT_TRANSFORM, ...(selectedClip.transform || {}) };
    gizmoDragRef.current = {
      mode,
      clipId: selectedClip.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: tr.x,
      origY: tr.y,
      origScale: tr.scale,
      rectW: Math.max(80, rect.width),
      rectH: Math.max(80, rect.height),
    };
  };

  const moveGizmoDrag = (e: React.PointerEvent) => {
    const g = gizmoDragRef.current;
    if (!g) return;
    const dxPct = ((e.clientX - g.startX) / g.rectW) * 100;
    const dyPct = ((e.clientY - g.startY) / g.rectH) * 100;
    const cur = docRef.current?.clips.find(c => c.id === g.clipId);
    if (!cur) return;
    const tr = { ...DEFAULT_TRANSFORM, ...(cur.transform || {}) };
    if (g.mode === 'move') {
      let nx = Math.round((g.origX + dxPct) * 10) / 10;
      let ny = Math.round((g.origY + dyPct) * 10) / 10;
      if (Math.abs(nx) < 1.5) nx = 0; // Center magnetic snap
      if (Math.abs(ny) < 1.5) ny = 0;
      handleUpdateClip(g.clipId, { transform: { ...tr, x: nx, y: ny } }, false);
    } else {
      const delta = (dxPct + dyPct) * 0.01;
      const ns = Math.max(0.15, Math.min(2.5, Math.round((g.origScale + delta) * 100) / 100));
      handleUpdateClip(g.clipId, { transform: { ...tr, scale: ns } }, false);
    }
  };

  const endGizmoDrag = (e: React.PointerEvent) => {
    const g = gizmoDragRef.current;
    gizmoDragRef.current = null;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch {}
    if (!g) return;
    const cur = docRef.current?.clips.find(c => c.id === g.clipId);
    if (cur?.transform) handleUpdateClip(g.clipId, { transform: cur.transform }, true);
  };

  // Left Dock Action Handlers
  const addMediaAtPlayhead = (item: HeliuMediaItem, targetTrack: 'video-main' | 'video-pip' = 'video-main') => {
    const t = Math.round(playhead * 1000) / 1000;
    const isSfx = item.file.startsWith('assets/sfx/');
    const clip: HeliuClip = {
      id: `${item.kind}_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`,
      kind: item.kind === 'audio' ? (isSfx ? 'sfx' : 'audio') : item.kind,
      trackId: item.kind === 'audio' ? (isSfx ? 'audio-sfx' : 'audio-speech') : targetTrack,
      start: t,
      duration: item.kind === 'image' ? 3 : isSfx ? 0.8 : 5,
      sourceStart: 0,
      src: item.file,
      label: item.label,
      volume: isSfx ? 0.14 : 1,
      transform: targetTrack === 'video-pip' ? { ...DEFAULT_TRANSFORM, scale: 0.48, x: 22, y: -22 } : { ...DEFAULT_TRANSFORM },
      grade: item.kind === 'video' || item.kind === 'image' ? { brightness: 1, contrast: 1, saturate: 1 } : undefined,
      reframe: item.kind === 'video' || item.kind === 'image' ? { x: 50, y: 50 } : undefined,
    };
    commitClips(prev => [...prev, clip]);
    setSelectedClipId(clip.id);
    message.success(`已将「${item.label}」加入${targetTrack === 'video-pip' ? '画中画轨 (V2)' : '时间线'}`);
  };

  const addRenoisePreset = (preset: (typeof RENOISE_PRESET_CATALOG)[number]) => {
    const clip: HeliuClip = {
      id: `rn_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`,
      kind: 'renoise',
      trackId: 'fx-renoise',
      start: Math.round(playhead * 1000) / 1000,
      duration: preset.duration,
      label: `Renoise · ${preset.label}`,
      preset: preset.key,
      accent: preset.accent,
      text: preset.text,
    };
    commitClips(prev => [...prev, clip]);
    setSelectedClipId(clip.id);
    message.success(`已添加特效「${preset.label}」`);
  };

  const addTextClip = (kind: 'caption' | 'quote', style?: HeliuTextStyle) => {
    const clip: HeliuClip = {
      id: `${kind}_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`,
      kind,
      trackId: kind === 'caption' ? 'captions' : 'graphics',
      start: Math.round(playhead * 1000) / 1000,
      duration: 2.8,
      label: kind === 'caption' ? '新字幕' : '金句强调',
      text: kind === 'caption' ? '在这里输入字幕内容' : '核心观点强调',
      accent: '#e9bd67',
      textStyle: style,
    };
    commitClips(prev => [...prev, clip]);
    setSelectedClipId(clip.id);
  };

  const applyCaptionStyleAll = (style: HeliuTextStyle) => {
    commitClips(prev => prev.map(c => (c.kind === 'caption' ? { ...c, textStyle: { ...(c.textStyle || {}), ...style } } : c)));
    message.success('已同步字幕外观样式到全片所有字幕');
  };

  const handleImportAndAddSfx = async (sfx: NativeSfxItem) => {
    try {
      const imported = await importNativeSfx(projectId, editId, sfx.id, scope);
      const clip: HeliuClip = {
        id: `sfx_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`,
        kind: 'sfx',
        trackId: 'audio-sfx',
        start: Math.round(playhead * 1000) / 1000,
        duration: Math.max(0.2, Math.round(imported.duration * 1000) / 1000),
        sourceStart: 0,
        src: imported.src,
        label: imported.label,
        volume: 0.14,
      };
      commitClips(prev => [...prev, clip]);
      setSelectedClipId(clip.id);
      message.success(`已插入音效「${imported.label}」到播放头`);
    } catch (err) {
      message.error(err instanceof Error ? err.message : '导入音效失败');
    }
  };

  const applyTransition = (type: HeliuTransitionType, duration: number) => {
    const d = docRef.current;
    if (!d) return;
    const target =
      (selectedClip?.kind === 'video' ? selectedClip : null) ||
      d.clips.find(c => c.kind === 'video' && playhead >= c.start && playhead <= c.start + c.duration);
    if (!target) {
      message.info('请先选中一段视频镜头或将播放头移到视频上');
      return;
    }
    handleUpdateClip(target.id, { transitionIn: { type, duration } }, true);
    message.success(type === 'none' ? '已移除转场' : `已为「${target.label}」添加转场`);
  };

  const applyFilmLook = (grade: HeliuGrade, applyAll: boolean) => {
    if (applyAll) {
      commitClips(prev => prev.map(c => (c.kind === 'video' || c.kind === 'image' ? { ...c, grade: { ...grade } } : c)));
      message.success('已一键同步电影调色到全片主轨');
      return;
    }
    const target =
      (selectedClip && (selectedClip.kind === 'video' || selectedClip.kind === 'image') ? selectedClip : null) ||
      doc?.clips.find(c => c.kind === 'video' && playhead >= c.start && playhead <= c.start + c.duration);
    if (!target) {
      message.info('请先选中一段视频镜头');
      return;
    }
    handleUpdateClip(target.id, { grade: { ...grade } }, true);
    message.success(`已为「${target.label}」应用滤镜`);
  };

  const handleUpdateTasteBrief = useCallback(
    (patch: Partial<HeliuTasteBrief>) => {
      commitDoc(prev => {
        const current = prev.tasteBrief || HELIU_TASTE_PRESETS[0];
        const nextBrief: HeliuTasteBrief = {
          ...current,
          ...patch,
          effectBudget: patch.effectBudget ? { ...current.effectBudget, ...patch.effectBudget } : current.effectBudget,
          updatedAt: new Date().toISOString(),
        };
        return {
          ...prev,
          tasteBrief: nextBrief,
          voiceEnhance: nextBrief.voiceEnhance || prev.voiceEnhance || 'natural',
        };
      }, true);
    },
    [commitDoc],
  );

  const handleApplyTasteWithDirector = useCallback(
    (brief: HeliuTasteBrief) => {
      const fontLabel = HELIU_FONT_OPTIONS.find(f => f.id === brief.typography)?.label || brief.typography;
      const lutLabel = HELIU_LUT_OPTIONS.find(l => l.id === brief.filmLut)?.label || brief.filmLut;
      const musicMap = { none: '纯人声无配乐', 'breathe-in': '留白15秒后渐入', 'whisper-bed': '极轻氛围衬底≤10%' } as const;
      const sfxMap = { off: '零音效', 'minimal-warm': '极简柔和暖声≤3处', 'rhythmic-soft': '柔和节拍点缀≤5处' } as const;
      const paceMap = { 'tight-speech': '紧凑净口', 'vlog-breathing': 'Vlog呼吸留白（严禁删光情绪停顿）', 'cinema-contemplative': '电影沉静长短交替' } as const;
      const layoutMap = { 'cinema-minimal': '无框电影细字幕', 'editorial-subtle': '杂志轻透浮层', 'clean-pill': '精致胶囊条' } as const;
      onPromptAssistant(
        `请按我最新的《审美定调单》联动重审并精修当前时间线：片型「${brief.label}」（genre=${brief.genre}）、物理胶片「${lutLabel}」（filmLut=${brief.filmLut}）、字体「${fontLabel}」（typography=${brief.typography}）+「${layoutMap[brief.captionLayout]}」、音乐策略「${musicMap[brief.musicPolicy]}」、音效克制度「${sfxMap[brief.sfxRestraint]}」、剪辑呼吸感「${paceMap[brief.pacingStyle]}」。请先调用 edit_set_taste_brief 锁定该定调，按需用 edit_find_matched_sfx 替换/删除任何不符合克制标准的音效或 BGM，最后必须通过 edit_aesthetic_audit 审美监制一票否决复审并汇报结果。`,
      );
    },
    [onPromptAssistant],
  );

  const handleDirectorStage = useCallback(
    (stage: 'sort' | 'inspect' | 'roughcut' | 'package') => {
      const d = docRef.current;
      const isHoriz = (d?.width || 1920) >= (d?.height || 1080);
      const aspectText = isHoriz ? '16:9 横屏（1920×1080）' : '9:16 竖屏（1080×1920）';
      const brief = d?.tasteBrief || HELIU_TASTE_PRESETS[0];
      const visualCount = (d?.media || []).filter(m => m.kind === 'video' || m.kind === 'image').length;
      if (stage === 'sort') {
        onPromptAssistant(
          `【步骤① · 看片理解、重命名与按文案排序】当前素材池共有 ${visualCount} 段混乱素材，请先调用 edit_batch_catalog_media 批量看懂每一条视频/图片的真实画面内容（如有多批请全部看完），对照我的文案或完整叙事逻辑（如装修请按：毛坯现状→拆改→水电→泥瓦→木工→油漆→软装成品对比），识别晃动/模糊废片，然后调用 edit_organize_media_pool 将所有素材重命名为「01_场景_景别、02_...」并实时重排右侧素材池顺序。先排好素材池并列出 01→N 清单给我确认，暂不直接导片。`,
        );
      } else if (stage === 'inspect') {
        onPromptAssistant(
          `【步骤② · 审片定调出方案】请先调用感官体检、停顿检测与离线转写分析当前素材（当前画幅 ${aspectText}），对照我的口播文案列出所有重说、口误、咳嗽和冗余停顿的时间点，并给出片型与画幅建议。请先停在审片方案阶段，等我确认后再动时间线。`,
        );
      } else if (stage === 'roughcut') {
        onPromptAssistant(
          `【步骤③ · 顺片粗剪与净口精剪】我确认保持「${aspectText}」画幅，按「${brief.label}」定调执行顺片粗剪与深度净口：请先调用 edit_set_taste_brief 锁定定调，严格按照重排后的 01→02→03 素材顺序落轨（绝不按原始乱序！），剔除废片、重说前句、口误、咳嗽和废气口，并生成精准标点字幕 + 调用 edit_voice_enhance 开启口播降噪暖声。先不要自动导出，剪完让我预览。`,
        );
      } else {
        onPromptAssistant(
          `【步骤④ · 精剪视觉包装与审美复审】粗剪与净口我已确认，请按当前「${brief.label}」定调为关键章节与核心观点加上高质感视觉包装：口播/测评视频请主动调用内置浏览器截屏（edit_browser_capture）抓真实官网/价格证据，并调用高颜值卡片引擎（edit_render_motion_card）制作 3～5 张对比卡/大数字卡/要点清单卡切入画面（绝不贴脸、绝不只给单调文字框）；Vlog/装修展示请保持 90% 干净硬切与胶片质感；最后执行审美监制复审（edit_aesthetic_audit）与抽帧核查。请不要自动导出，完成后由我人工点击导出。`,
        );
      }
    },
    [onPromptAssistant],
  );

  const handleAssembleSortedMedia = useCallback(async () => {
    try {
      const res = await assembleSortedNativeMediaPool(projectId, editId, scope);
      await loadFromDisk();
      message.success(`已按 01→${res.clipCount} 顺序将可用素材一键铺上 V1 主轨（总长 ${res.duration.toFixed(1)}s）`);
    } catch (err) {
      message.error(err instanceof Error ? err.message : '按排序铺上时间线失败');
    }
  }, [projectId, editId, scope, loadFromDisk, message]);

  const handleApplyCanvasTemplate = useCallback(
    (template: HeliuCanvasTemplate | null) => {
      commitDoc(prev => {
        const nextBrief = template?.recommendedFont
          ? { ...(prev.tasteBrief || HELIU_TASTE_PRESETS[0]), typography: template.recommendedFont }
          : prev.tasteBrief;
        return {
          ...prev,
          canvasTemplate: template,
          tasteBrief: nextBrief,
        };
      }, true);
    },
    [commitDoc],
  );

  const handleImportCanvasPlate = useCallback(
    async (theme: NativeCanvasThemeItem) => {
      try {
        const res = await importNativeCanvasPlate(projectId, editId, theme.id, 'auto', scope);
        setDoc(prev => {
          if (!prev) return prev;
          const nextMedia: HeliuMediaItem[] = [
            ...prev.media.filter(m => m.file !== res.src),
            { file: res.src, kind: 'image', label: res.label, size: 0 },
          ];
          const nextDoc = { ...prev, revision: res.revision, media: nextMedia };
          engineRef.current?.setDocument(nextDoc);
          return nextDoc;
        });
        onRevisionChange(res.revision);
        message.success(`已将「${theme.name}」高清底板存入本工程素材池`);
      } catch (err) {
        message.error(err instanceof Error ? err.message : '导入画布底板失败');
      }
    },
    [projectId, editId, scope, onRevisionChange, message],
  );

  const handleTriggerProEngine = useCallback(
    (engine: 'blender' | 'after-effects' | 'code-motion') => {
      if (engine === 'blender') {
        onPromptAssistant('请先调用 edit_detect_pro_tools 检测本机 Blender，若已安装请用 edit_run_blender 编写 Blender Python (bpy) 脚本无头渲染一段 3 秒高质感 3D 片头导入素材池并放到时间线开头；若未安装请告诉我如何一键安装，并先用内置代码动效引擎生成替代方案。');
      } else if (engine === 'after-effects') {
        onPromptAssistant('请先调用 edit_detect_pro_tools 检测本机 After Effects (aerender / ExtendScript)，若已安装请用 edit_run_after_effects 生成专业片头/动效并自动导入素材池；若未安装请说明检测结果并提供本地代码动效方案。');
      } else {
        onPromptAssistant('请调用 edit_run_code_motion（内置本地代码动效引擎，无需外装软件），为当前视频编写代码生成一段 3 秒高级极简黑白片头动画，自动导入素材池并插到时间线开头。');
      }
    },
    [onPromptAssistant],
  );

  const pickExportFolder = async () => {
    try {
      const dir = await chooseDesktopExportDirectory();
      if (dir) {
        setExportOutputDir(dir);
        try { window.localStorage.setItem('heliu:export-dir', dir); } catch { /* ignore */ }
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '打开文件夹选择框失败');
    }
  };

  const startExportNow = async () => {
    try {
      const job = (await startNativeEditExport(
        projectId,
        editId,
        {
          title: projectTitle || '合流原生引擎成片',
          fileName: exportFileName.trim() || undefined,
          outputDir: exportOutputDir.trim() || undefined,
          resolution: exportResolution,
          aspect: exportAspect === 'auto' ? undefined : exportAspect,
          voiceEnhance: doc?.voiceEnhance || 'natural',
        },
        scope,
      )) as HeliuExportJob;
      setExportJob(job);
    } catch (err) {
      message.error(err instanceof Error ? err.message : '启动原生硬件导出失败');
    }
  };

  const handleJianyingExport = async () => {
    setJianyingBusy(true);
    try {
      await exportNativeJianyingDraft(projectId, editId, { title: projectTitle }, scope);
      message.success('已导出到剪映草稿目录');
    } catch (err) {
      message.error(err instanceof Error ? err.message : '导出剪映草稿失败');
    } finally {
      setJianyingBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="heliu-nle-root" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Spin tip="正在启动合流自研专业剪辑引擎…" />
      </div>
    );
  }

  if (loadError || !doc) {
    return (
      <div className="heliu-nle-root" style={{ alignItems: 'center', justifyContent: 'center', gap: 12 }}>
        <p>{loadError || '工程数据不可用'}</p>
        <Button onClick={() => void loadFromDisk()}>重新加载</Button>
      </div>
    );
  }

  const readyProxyCount = Object.values(doc.proxyStatus || {}).filter(v => v === 'ready').length;
  const captionsHidden = Boolean((doc.tracks || DEFAULT_HELIU_TRACKS).find(t => t.id === 'captions')?.hidden);
  const activeTransform = selectedClip ? evaluateTransformAt(selectedClip, Math.max(0, playhead - selectedClip.start)) : DEFAULT_TRANSFORM;

  return (
    <div className="heliu-nle-root">
      <div className="heliu-nle-upper">
        {/* Left Horizontal-Tab Resource & Script Panel (ChatCut ergonomics) */}
        <LeftToolDock
          projectId={projectId}
          editId={editId}
          mediaBaseUrl={mediaBaseUrl}
          scope={scope}
          doc={doc}
          playhead={playhead}
          selectedClip={selectedClip}
          activeTab={leftTab}
          onTabChange={setLeftTab}
          onImportFiles={onImportFiles}
          onAddMedia={addMediaAtPlayhead}
          onSeek={t => engineRef.current?.seek(t)}
          onEditCaptionText={(cid, text) => handleUpdateClip(cid, { text, label: text.slice(0, 24) || '字幕' }, true)}
          onRippleDeleteRange={rippleDeleteRange}
          onAddTextClip={addTextClip}
          onApplyCaptionStyleAll={applyCaptionStyleAll}
          onImportAndAddSfx={sfx => void handleImportAndAddSfx(sfx)}
          onApplyTransition={applyTransition}
          onAddRenoisePreset={addRenoisePreset}
          onApplyFilmLook={applyFilmLook}
          onUpdateTasteBrief={handleUpdateTasteBrief}
          onApplyTasteWithDirector={handleApplyTasteWithDirector}
          onTriggerDirectorStage={handleDirectorStage}
          onApplyCanvasTemplate={handleApplyCanvasTemplate}
          onImportCanvasPlate={theme => void handleImportCanvasPlate(theme)}
          onTriggerProEngine={handleTriggerProEngine}
          onAssembleSortedMedia={() => void handleAssembleSortedMedia()}
        />

        {/* Center/Right Pro Video Monitor + Interactive On-Canvas Transform Gizmo */}
        <section className="heliu-nle-stage">
          <div className="heliu-nle-stage-head">
            <div className="heliu-nle-transport-group">
              <span className="heliu-nle-stage-title">预览</span>
              <span className="heliu-nle-stage-meta">{doc.width}×{doc.height} · {doc.fps || 30}fps</span>
              {doc.canvasTemplate && doc.canvasTemplate.id !== 'none' && (
                <button
                  type="button"
                  className="heliu-taste-stage-pill"
                  style={{ borderColor: 'rgba(56, 189, 248, 0.45)', background: 'rgba(56, 189, 248, 0.14)', color: '#bae6fd' }}
                  title="点击切换或关闭小圆画布主题"
                  onClick={() => setLeftTab('canvas')}
                >
                  画布：{doc.canvasTemplate.name} · {doc.canvasTemplate.layout === 'window' ? '人物小窗' : '全屏'}
                </button>
              )}
              {doc.tasteBrief && (
                <button
                  type="button"
                  className="heliu-taste-stage-pill"
                  title="点击查看或调整导演审美定调台"
                  onClick={() => setLeftTab('taste')}
                >
                  {doc.tasteBrief.label} · {HELIU_FONT_OPTIONS.find(f => f.id === doc.tasteBrief?.typography)?.label || '思源黑体'} · {HELIU_LUT_OPTIONS.find(l => l.id === doc.tasteBrief?.filmLut)?.label || '清透人像'}
                </button>
              )}
              {doc.seamlessPreview?.status === 'ready' ? (
                <span className="heliu-nle-proxy-dot" title="单轨无缝硬件预览流已激活：多段切镜零卡顿，且已实时包含人声降噪/远麦去混响效果；导出仍直走原始 4K 母片">
                  <i /> 无缝零卡顿{doc.voiceEnhance !== 'off' ? ' · 含实时修音' : ''}
                </span>
              ) : doc.seamlessPreview?.status === 'building' ? (
                <span className="heliu-nle-stage-meta" title="正在后台用 Apple VideoToolbox 硬件合成多段无缝预览流与实时人声降噪">
                  ⏳ 硬件预渲染无缝流…
                </span>
              ) : readyProxyCount > 0 ? (
                <span className="heliu-nle-proxy-dot" title="预览使用本地极速代理，导出直走原始 4K 母片">
                  <i /> 代理流畅
                </span>
              ) : null}
              {saving && <span className="heliu-nle-stage-meta">正在保存…</span>}
            </div>

            <div className="heliu-nle-transport-group">
              <button
                type="button"
                className="heliu-nle-icon-btn"
                title="切换预览倍速"
                onClick={() => {
                  const steps = [0.5, 1, 1.5, 2];
                  const next = steps[(steps.indexOf(playbackSpeed) + 1) % steps.length];
                  setPlaybackSpeed(next);
                  engineRef.current?.setPlaybackSpeed(next);
                }}
              >
                {playbackSpeed}×
              </button>
              <button
                type="button"
                className="heliu-nle-icon-btn"
                data-active={showSafeGrid}
                title="九宫格与安全框参考线"
                onClick={() => {
                  const next = !showSafeGrid;
                  setShowSafeGrid(next);
                  engineRef.current?.setShowSafeGrid(next);
                }}
              >
                <Grid3X3 size={14} />
              </button>
              <button
                type="button"
                className="heliu-nle-icon-btn"
                title={muted ? '取消静音' : '静音预览'}
                onClick={() => {
                  const next = !muted;
                  setMuted(next);
                  engineRef.current?.setMuted(next);
                }}
              >
                {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
              <span className="heliu-nle-sep" />
              <button
                type="button"
                className="heliu-nle-icon-btn"
                data-active={inspectorOpen}
                title="打开/收起右侧属性检查器"
                onClick={() => setInspectorOpen(v => !v)}
              >
                <SlidersHorizontal size={13} /> 属性
              </button>
            </div>
          </div>

          <div className="heliu-nle-stage-canvas-wrap">
            <div className="heliu-nle-canvas-holder">
              <canvas ref={canvasRef} className="heliu-nle-stage-canvas" />
              {selectedIsOnScreen && selectedClip && (
                <div
                  className="heliu-nle-gizmo-box"
                  style={{
                    transform: `translate(${activeTransform.x}%, ${activeTransform.y}%) scale(${activeTransform.scale}) rotate(${activeTransform.rotation}deg)`,
                  }}
                  title="拖拽直接移动位置 · 拖动四角缩放画面"
                  onPointerDown={e => startGizmoDrag('move', e)}
                  onPointerMove={moveGizmoDrag}
                  onPointerUp={endGizmoDrag}
                >
                  <span className="heliu-nle-gizmo-label">{selectedClip.label}</span>
                  <div className="heliu-nle-gizmo-handle tl" onPointerDown={e => startGizmoDrag('scale', e)} onPointerMove={moveGizmoDrag} onPointerUp={endGizmoDrag} />
                  <div className="heliu-nle-gizmo-handle tr" onPointerDown={e => startGizmoDrag('scale', e)} onPointerMove={moveGizmoDrag} onPointerUp={endGizmoDrag} />
                  <div className="heliu-nle-gizmo-handle bl" onPointerDown={e => startGizmoDrag('scale', e)} onPointerMove={moveGizmoDrag} onPointerUp={endGizmoDrag} />
                  <div className="heliu-nle-gizmo-handle br" onPointerDown={e => startGizmoDrag('scale', e)} onPointerMove={moveGizmoDrag} onPointerUp={endGizmoDrag} />
                </div>
              )}
            </div>
          </div>
        </section>

        {/* On-Demand Right 5-Tab Pro Inspector */}
        {inspectorOpen && (
          <RightInspector
            clip={selectedClip}
            playhead={playhead}
            voiceEnhance={doc.voiceEnhance || 'natural'}
            onVoiceEnhanceChange={mode => {
              commitDoc(prev => ({
                ...prev,
                voiceEnhance: mode,
                tasteBrief: prev.tasteBrief ? { ...prev.tasteBrief, voiceEnhance: mode } : prev.tasteBrief,
              }));
              message.success(
                mode === 'off'
                  ? '已关闭口播人声降噪修饰'
                  : mode === 'studio-close'
                    ? '已开启：远麦去混响 · 近场播客声（预览与导出同步生效）'
                    : mode === 'broadcast'
                      ? '已切换：播客暖声精修（预览与导出同步生效）'
                      : '已开启：自然口播降噪修饰（预览与导出同步生效）',
              );
            }}
            onClose={() => setInspectorOpen(false)}
            onUpdate={handleUpdateClip}
            onDelete={() => deleteSelected(false)}
            onApplyGradeAll={grade => applyFilmLook(grade, true)}
            onApplyCaptionStyleAll={applyCaptionStyleAll}
            onDetachAudio={detachAudio}
            onFreezeFrame={freezeFrameAtPlayhead}
            onToggleKeyframe={toggleKeyframe}
            onPromptAssistant={onPromptAssistant}
          />
        )}
      </div>

      {/* Draggable Horizontal Splitter */}
      <div
        className="heliu-nle-splitter"
        title="拖动调节预览区与时间线高度"
        onPointerDown={startTimelineResize}
      />

      {/* Bottom Pro Multi-Track Canvas 2D Timeline */}
      <section className="heliu-nle-lower" style={{ height: timelineHeight }}>
        {/* Unified ChatCut-style Single Transport + Timeline Toolbar */}
        <div className="heliu-nle-tl-toolbar">
          <div className="heliu-nle-transport-group">
            <button type="button" className="heliu-nle-icon-btn" data-active={tool === 'select'} title="选择与拖拽工具 (V)" onClick={() => setTool('select')}>
              <MousePointer2 size={14} />
            </button>
            <button type="button" className="heliu-nle-icon-btn" data-active={tool === 'blade'} title="剃刀切割工具 (B)：点哪切哪" onClick={() => setTool('blade')}>
              <Scissors size={14} />
            </button>
            <span className="heliu-nle-sep" />
            <button type="button" className="heliu-nle-icon-btn" title="在播放头位置分割 (⌘B)" onClick={splitAtPlayhead}>
              分割
            </button>
            <button type="button" className="heliu-nle-icon-btn" disabled={!selectedClipId} title="波纹删除并自动补齐空隙 (⇧⌫)" onClick={() => deleteSelected(true)}>
              波纹删
            </button>
            <button type="button" className="heliu-nle-icon-btn" disabled={!selectedClipId} title="删除选中片段 (⌫)" onClick={() => deleteSelected(false)}>
              <Trash2 size={13} />
            </button>
            <button type="button" className="heliu-nle-icon-btn" disabled={!selectedClipId} title="复制片段 (⌘D)" onClick={duplicateSelected}>
              <Copy size={13} />
            </button>
            {selectedClip?.kind === 'video' && (
              <button type="button" className="heliu-nle-icon-btn" title="分离音视频" onClick={() => detachAudio(selectedClip)}>
                <Unlink size={13} />
              </button>
            )}
            <button type="button" className="heliu-nle-icon-btn" title="在播放头打时间线标记 (M)" onClick={addMarkerAtPlayhead}>
              <Flag size={13} />
            </button>
            <span className="heliu-nle-sep" />
            <button type="button" className="heliu-nle-icon-btn" title="新增画中画视频轨" onClick={() => addExtraTrack('video')}>
              <Layers size={12} /> +轨
            </button>
          </div>

          <div className="heliu-nle-transport-group heliu-nle-transport-center">
            <button type="button" className="heliu-nle-icon-btn" title="回到开头" onClick={() => engineRef.current?.seek(0)}>
              <SkipBack size={13} />
            </button>
            <button type="button" className="heliu-nle-icon-btn" title="上一帧 (←)" onClick={() => engineRef.current?.seek(playhead - 1 / (doc.fps || 30))}>
              <ChevronLeft size={14} />
            </button>
            <button type="button" className="heliu-nle-play-btn" data-active={playing} title="播放 / 暂停 (Space)" onClick={() => engineRef.current?.togglePlay()}>
              {playing ? <Pause size={14} /> : <Play size={14} style={{ marginLeft: 1 }} />}
            </button>
            <button type="button" className="heliu-nle-icon-btn" title="下一帧 (→)" onClick={() => engineRef.current?.seek(playhead + 1 / (doc.fps || 30))}>
              <ChevronRight size={14} />
            </button>
            <button type="button" className="heliu-nle-icon-btn" title="跳到结尾" onClick={() => engineRef.current?.seek(doc.duration)}>
              <SkipForward size={13} />
            </button>
            <span className="heliu-nle-timecode">
              {formatTimecode(playhead)} <span className="heliu-nle-timecode-sep">/</span> {formatTimecode(doc.duration)}
            </span>
          </div>

          <div className="heliu-nle-transport-group">
            <button type="button" className="heliu-nle-icon-btn" data-active={snapping} title="切点与标记磁吸对齐 (N)" onClick={() => setSnapping(v => !v)}>
              <Magnet size={13} />
            </button>
            <button
              type="button"
              className="heliu-nle-icon-btn"
              title="缩放适配整条工程"
              onClick={() => setPxPerSec(Math.max(4, Math.min(80, Math.floor(760 / Math.max(10, doc.duration)))))}
            >
              <Maximize2 size={13} />
            </button>
            <button type="button" className="heliu-nle-icon-btn" title="缩小时间线" onClick={() => setPxPerSec(v => Math.max(4, Math.round(v * 0.75)))}>
              <ZoomOut size={13} />
            </button>
            <Slider style={{ width: 76, margin: '0 2px' }} min={4} max={200} value={pxPerSec} onChange={v => setPxPerSec(v)} />
            <button type="button" className="heliu-nle-icon-btn" title="放大时间线" onClick={() => setPxPerSec(v => Math.min(200, Math.round(v * 1.3)))}>
              <ZoomIn size={13} />
            </button>
            <span className="heliu-nle-sep" />
            <button
              type="button"
              className="heliu-nle-cc-pill"
              data-active={!captionsHidden}
              title="开启/隐藏字幕轨"
              onClick={() => toggleTrackFlag('captions', 'hidden')}
            >
              <Captions size={12} /> {captionsHidden ? 'CC 关闭' : 'CC 开启'}
            </button>
          </div>
        </div>
        <CanvasTimeline
          doc={doc}
          mediaBaseUrl={mediaBaseUrl}
          playhead={playhead}
          selectedClipId={selectedClipId}
          pxPerSec={pxPerSec}
          snapping={snapping}
          tool={tool}
          onSeek={t => engineRef.current?.seek(t)}
          onSelectClip={handleSelectClip}
          onUpdateClip={handleUpdateClip}
          onBladeSplit={splitClipAt}
          onToggleTrackFlag={toggleTrackFlag}
          onZoomChange={setPxPerSec}
        />
      </section>

      {/* Native VideoToolbox Hardware Export Modal */}
      <AppModal title="人工导出成片（Apple VideoToolbox 原生硬件直出）" open={exportOpen} onCancel={() => setExportOpen(false)} footer={null}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 12, color: 'var(--muted-foreground)', lineHeight: 1.55 }}>
            直接从原始 4K 母片硬件渲染（无损 PCM/MKV 零卡顿拼接 + 物理胶片 3D LUT + 口播人声降噪修饰 + -16 LUFS 响度校准）。
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 500 }}>成片文件名（可选，留空自动加时间戳）</span>
            <Input
              value={exportFileName}
              onChange={e => setExportFileName(e.target.value)}
              placeholder={`${projectTitle || '合流成片'}.mp4`}
              disabled={exportJob?.status === 'running'}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 500 }}>导出保存文件夹</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <Input
                value={exportOutputDir}
                onChange={e => setExportOutputDir(e.target.value)}
                placeholder="默认保存到工作台 deliverables 文件夹（点击右侧自选目录）"
                disabled={exportJob?.status === 'running'}
              />
              <Button
                icon={<FolderOpen size={14} />}
                disabled={exportJob?.status === 'running'}
                onClick={() => void pickExportFolder()}
              >
                选择文件夹
              </Button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 500 }}>输出画幅</span>
            <Radio.Group value={exportAspect} onChange={e => setExportAspect(e.target.value)} disabled={exportJob?.status === 'running'}>
              <Radio.Button value="auto">
                跟随工程（{doc.width >= doc.height ? '16:9 横屏' : '9:16 竖屏'}）
              </Radio.Button>
              <Radio.Button value="16:9">16:9 横屏</Radio.Button>
              <Radio.Button value="9:16">9:16 竖屏</Radio.Button>
            </Radio.Group>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 500 }}>清晰度与画质</span>
            <Radio.Group value={exportResolution} onChange={e => setExportResolution(e.target.value)} disabled={exportJob?.status === 'running'}>
              <Radio.Button value="1080p">1080p 高清（极速推荐）</Radio.Button>
              <Radio.Button value="4k">原片 4K 超清母片</Radio.Button>
            </Radio.Group>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 500 }}>口播人声降噪修饰</span>
            <Radio.Group
              value={doc.voiceEnhance || 'natural'}
              onChange={e => commitDoc(prev => ({ ...prev, voiceEnhance: e.target.value }))}
              disabled={exportJob?.status === 'running'}
            >
              <Radio.Button value="natural">自然降噪修饰（默认）</Radio.Button>
              <Radio.Button value="broadcast">播音室暖声质感</Radio.Button>
              <Radio.Button value="off">关闭</Radio.Button>
            </Radio.Group>
          </div>

          {exportJob && (
            <div style={{ padding: 12, borderRadius: 8, background: 'var(--secondary, #23232c)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
                <span>{exportJob.stage}</span>
                <span>{Math.round((exportJob.progress || 0) * 100)}%</span>
              </div>
              <Progress
                percent={Math.round((exportJob.progress || 0) * 100)}
                status={exportJob.status === 'failed' ? 'exception' : exportJob.status === 'complete' ? 'success' : 'active'}
                showInfo={false}
              />
              {exportJob.error && <p style={{ color: '#f87171', fontSize: 12, marginTop: 8 }}>{exportJob.error}</p>}
              {exportJob.status === 'complete' && exportJob.outputPath && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
                  <span style={{ fontSize: 12 }}>{(exportJob.sizeBytes / 1024 / 1024).toFixed(1)} MB · MP4</span>
                  <Button size="small" type="primary" icon={<FolderOpen size={13} />} onClick={() => void revealNativeExportFile(projectId, editId, exportJob.outputPath!, scope)}>
                    在 Finder 中打开成片
                  </Button>
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 4 }}>
            <Button icon={<Film size={14} />} loading={jianyingBusy} disabled={!jianyingDetected} onClick={() => void handleJianyingExport()}>
              导出剪映草稿
            </Button>
            <Button type="primary" icon={<Download size={14} />} loading={exportJob?.status === 'running'} onClick={() => void startExportNow()}>
              {exportJob?.status === 'complete' ? '重新硬件导出 MP4' : '开始原生硬件导出 MP4'}
            </Button>
          </div>
        </div>
      </AppModal>
    </div>
  );
});
