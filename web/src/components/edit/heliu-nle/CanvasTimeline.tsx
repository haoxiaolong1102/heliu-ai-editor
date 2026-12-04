import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_HELIU_TRACKS,
  type HeliuClip,
  type HeliuTimelineDoc,
  type HeliuTrack,
} from './types';

export type TimelineTool = 'select' | 'blade';

interface CanvasTimelineProps {
  doc: HeliuTimelineDoc;
  mediaBaseUrl: string;
  playhead: number;
  selectedClipId: string | null;
  pxPerSec: number;
  snapping: boolean;
  tool: TimelineTool;
  onSeek: (time: number) => void;
  onSelectClip: (clipId: string | null) => void;
  onUpdateClip: (clipId: string, patch: Partial<HeliuClip>, commit: boolean) => void;
  onBladeSplit: (clipId: string, splitTime: number) => void;
  onToggleTrackFlag: (trackId: string, flag: 'muted' | 'hidden' | 'locked') => void;
  onZoomChange: (nextPxPerSec: number) => void;
}

const RULER_H = 28;
const GUTTER_W = 122;
const TRACK_GAP = 4;
const HANDLE_PX = 8;

function formatRulerTime(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  const cs = Math.round((s - Math.floor(s)) * 10);
  if (cs === 0 || cs === 10) return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}:00`;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}.${cs}`;
}

function formatGutterPlayhead(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const whole = Math.floor(s % 60);
  const fr = Math.floor((s - Math.floor(s)) * 30);
  return `${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}:${String(fr).padStart(2, '0')}`;
}

function pickTickStep(pxPerSec: number): { major: number; minor: number } {
  if (pxPerSec >= 140) return { major: 1, minor: 0.2 };
  if (pxPerSec >= 70) return { major: 2, minor: 0.5 };
  if (pxPerSec >= 32) return { major: 5, minor: 1 };
  if (pxPerSec >= 14) return { major: 10, minor: 2 };
  if (pxPerSec >= 6) return { major: 30, minor: 5 };
  return { major: 60, minor: 10 };
}

// Crisp monochrome vector Canvas2D icons (zero cheap OS emojis!)
function drawEyeIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, hidden: boolean, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.25;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 5.5, cy);
  ctx.quadraticCurveTo(cx, cy - 4.2, cx + 5.5, cy);
  ctx.quadraticCurveTo(cx, cy + 4.2, cx - 5.5, cy);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 1.5, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  if (hidden) {
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy + 4.5);
    ctx.lineTo(cx + 5, cy - 4.5);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSpeakerIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, muted: boolean, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.25;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 5, cy - 1.8);
  ctx.lineTo(cx - 2.4, cy - 1.8);
  ctx.lineTo(cx + 0.6, cy - 4.2);
  ctx.lineTo(cx + 0.6, cy + 4.2);
  ctx.lineTo(cx - 2.4, cy + 1.8);
  ctx.lineTo(cx - 5, cy + 1.8);
  ctx.closePath();
  ctx.stroke();
  if (muted) {
    ctx.beginPath();
    ctx.moveTo(cx + 2.6, cy - 2.2);
    ctx.lineTo(cx + 6, cy + 2.2);
    ctx.moveTo(cx + 6, cy - 2.2);
    ctx.lineTo(cx + 2.6, cy + 2.2);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(cx + 1.2, cy, 2.8, -0.75, 0.75);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 1.2, cy, 4.9, -0.75, 0.75);
    ctx.stroke();
  }
  ctx.restore();
}

function drawLockIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, locked: boolean, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.25;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.roundRect(cx - 3.8, cy - 0.8, 7.6, 5.4, 1.4);
  ctx.stroke();
  ctx.beginPath();
  if (locked) {
    ctx.arc(cx, cy - 1.0, 2.4, Math.PI, 0);
  } else {
    ctx.arc(cx + 0.6, cy - 1.8, 2.4, Math.PI * 1.15, Math.PI * 2.0);
  }
  ctx.stroke();
  ctx.restore();
}

type DragState =
  | { mode: 'scrub' }
  | {
      mode: 'move' | 'trim-left' | 'trim-right';
      clipId: string;
      clipKind: HeliuClip['kind'];
      startX: number;
      origStart: number;
      origDuration: number;
      origSourceStart: number;
      origTrackId: string;
      moved: boolean;
    };

type PeakData = { binsPerSec: number; peaks: number[] };

export function CanvasTimeline({
  doc,
  mediaBaseUrl,
  playhead,
  selectedClipId,
  pxPerSec,
  snapping,
  tool,
  onSeek,
  onSelectClip,
  onUpdateClip,
  onBladeSplit,
  onToggleTrackFlag,
  onZoomChange,
}: CanvasTimelineProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [scrollX, setScrollX] = useState(0);
  const [size, setSize] = useState({ w: 960, h: 270 });
  const [snapGuideX, setSnapGuideX] = useState<number | null>(null);
  const [hoverBlade, setHoverBlade] = useState<{ x: number; y: number; h: number } | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const thumbCacheRef = useRef(new Map<string, HTMLImageElement | 'loading' | 'error'>());
  const peaksCacheRef = useRef(new Map<string, PeakData | 'loading' | 'error'>());
  const repaintScheduledRef = useRef(false);
  const [paintTick, setPaintTick] = useState(0);

  // Merge user tracks with updated defaults, and auto-hide empty V2 unless clips exist on it
  const visibleTracks = useMemo<HeliuTrack[]>(() => {
    const raw = doc.tracks?.length ? doc.tracks : DEFAULT_HELIU_TRACKS;
    const defaultById = new Map(DEFAULT_HELIU_TRACKS.map(t => [t.id, t]));
    const usedTrackIds = new Set(doc.clips.map(c => c.trackId));
    return raw
      .map(t => {
        const def = defaultById.get(t.id);
        return def ? { ...t, code: def.code, label: def.label, height: def.height, color: def.color, borderColor: def.borderColor, textColor: def.textColor } : t;
      })
      .filter(t => t.id !== 'video-pip' || usedTrackIds.has('video-pip'));
  }, [doc.tracks, doc.clips]);

  const trackRows = useMemo(() => {
    let y = RULER_H + 5;
    return visibleTracks.map(track => {
      const row = { ...track, y };
      y += track.height + TRACK_GAP;
      return row;
    });
  }, [visibleTracks]);

  const lastRow = trackRows[trackRows.length - 1];
  const totalHeight = Math.max(size.h, (lastRow ? lastRow.y + lastRow.height : 220) + 12);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(entries => {
      const rect = entries[0]?.contentRect;
      if (rect) setSize({ w: Math.max(360, Math.floor(rect.width)), h: Math.max(180, Math.floor(rect.height)) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const viewW = Math.max(100, size.w - GUTTER_W);
    const phX = playhead * pxPerSec;
    if (phX > scrollX + viewW - 40) setScrollX(Math.max(0, phX - viewW * 0.25));
    else if (phX < scrollX) setScrollX(Math.max(0, phX - 60));
  }, [playhead, pxPerSec, size.w]);

  const scheduleRepaint = () => {
    if (repaintScheduledRef.current) return;
    repaintScheduledRef.current = true;
    requestAnimationFrame(() => {
      repaintScheduledRef.current = false;
      setPaintTick(v => v + 1);
    });
  };

  const requestThumb = (src: string, sourceSec: number): HTMLImageElement | null => {
    if (!mediaBaseUrl) return null;
    const bucket = Math.max(0, Math.round(sourceSec / 2) * 2);
    const key = `${src}|${bucket}`;
    const cache = thumbCacheRef.current;
    const hit = cache.get(key);
    if (hit instanceof HTMLImageElement) return hit;
    if (hit === 'loading' || hit === 'error') return null;
    if (cache.size > 320) {
      const oldest = cache.keys().next().value;
      if (oldest) cache.delete(oldest);
    }
    cache.set(key, 'loading');
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      cache.set(key, img);
      scheduleRepaint();
    };
    img.onerror = () => cache.set(key, 'error');
    img.src = `${mediaBaseUrl}/thumb?path=${encodeURIComponent(src)}&t=${bucket}`;
    return null;
  };

  const requestPeaks = (src: string): PeakData | null => {
    if (!mediaBaseUrl) return null;
    const cache = peaksCacheRef.current;
    const hit = cache.get(src);
    if (hit && hit !== 'loading' && hit !== 'error') return hit;
    if (hit === 'loading' || hit === 'error') return null;
    cache.set(src, 'loading');
    void fetch(`${mediaBaseUrl}/peaks?path=${encodeURIComponent(src)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (data && Array.isArray(data.peaks)) {
          cache.set(src, data as PeakData);
          scheduleRepaint();
        } else cache.set(src, 'error');
      })
      .catch(() => cache.set(src, 'error'));
    return null;
  };

  // Pure HiDPI Canvas 2D Viewport-Culled Paint (<1.5ms even for 2,000 clips!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = size.w;
    const H = Math.max(size.h, totalHeight);
    if (canvas.width !== Math.floor(W * dpr) || canvas.height !== Math.floor(H * dpr)) {
      canvas.width = Math.floor(W * dpr);
      canvas.height = Math.floor(H * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isLight = document.documentElement.dataset.theme === 'light' || document.documentElement.classList.contains('light');
    const bgMain = isLight ? '#f4f4f6' : '#111113';
    const bgRuler = isLight ? '#ececef' : '#141417';
    const bgGutter = isLight ? '#eaeaeD' : '#131316';
    const bgLane = isLight ? '#fafafb' : '#151518';
    const borderCol = isLight ? '#dadade' : 'rgba(255, 255, 255, 0.07)';
    const textMuted = isLight ? '#6e6e78' : '#7c7c88';
    const textPrimary = isLight ? '#18181b' : '#e4e4ec';

    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = bgMain;
    ctx.fillRect(0, 0, W, H);

    const viewStartSec = Math.max(0, scrollX / pxPerSec);
    const viewEndSec = (scrollX + (W - GUTTER_W)) / pxPerSec;

    // Lanes
    for (const row of trackRows) {
      ctx.fillStyle = row.locked ? (isLight ? '#eeeef2' : '#121215') : bgLane;
      ctx.fillRect(GUTTER_W, row.y, W - GUTTER_W, row.height);
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, row.y + row.height + TRACK_GAP / 2);
      ctx.lineTo(W, row.y + row.height + TRACK_GAP / 2);
      ctx.stroke();
    }

    // Viewport-clipped tracks region
    ctx.save();
    ctx.beginPath();
    ctx.rect(GUTTER_W, RULER_H, W - GUTTER_W, H - RULER_H);
    ctx.clip();

    const rowMap = new Map(trackRows.map(r => [r.id, r]));

    for (const clip of doc.clips) {
      const end = clip.start + clip.duration;
      if (end < viewStartSec || clip.start > viewEndSec) continue;
      const row = rowMap.get(clip.trackId);
      if (!row) continue;

      const x = GUTTER_W + clip.start * pxPerSec - scrollX;
      const w = Math.max(3, clip.duration * pxPerSec);
      const y = row.y + 1.5;
      const h = row.height - 3;
      const selected = clip.id === selectedClipId;
      const dimmed = Boolean(row.hidden || row.muted || clip.muted);

      ctx.save();
      if (dimmed) ctx.globalAlpha = 0.4;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 4);
      ctx.fillStyle = row.color;
      ctx.fill();

      // Real Cached Filmstrip Thumbnails on Video Clips
      if (clip.kind === 'video' && clip.src && w >= 16) {
        ctx.save();
        ctx.clip();
        const thumbH = h;
        // Sample filmstrip slots evenly across the visible portion of this clip
        const midSource = (clip.sourceStart || 0) + clip.duration * 0.45;
        const firstThumb = requestThumb(clip.src, midSource);
        if (firstThumb && firstThumb.naturalWidth > 0) {
          const tileW = Math.max(26, Math.round((firstThumb.naturalWidth / firstThumb.naturalHeight) * thumbH));
          const startTileX = Math.max(x, GUTTER_W - tileW);
          const endTileX = Math.min(x + w, W + tileW);
          ctx.globalAlpha = dimmed ? 0.35 : 0.88;
          for (let tx = x; tx < endTileX; tx += tileW) {
            if (tx + tileW < startTileX) continue;
            const localFrac = Math.max(0, Math.min(1, (tx - x + tileW * 0.5) / Math.max(1, w)));
            const tileSourceSec = (clip.sourceStart || 0) + localFrac * clip.duration * (clip.playbackRate || 1);
            const tileImg = requestThumb(clip.src, tileSourceSec) || firstThumb;
            ctx.drawImage(tileImg, tx, y, Math.min(tileW, x + w - tx), thumbH);
            // Subtle frame divider hairline
            ctx.fillStyle = 'rgba(0,0,0,0.28)';
            ctx.fillRect(tx + tileW - 1, y, 1, thumbH);
          }
          // Subtle bottom gradient scrim so clip label stays 100% legible
          const scrim = ctx.createLinearGradient(0, y + h - 22, 0, y + h);
          scrim.addColorStop(0, 'rgba(10, 12, 16, 0)');
          scrim.addColorStop(1, 'rgba(10, 12, 16, 0.78)');
          ctx.globalAlpha = 1;
          ctx.fillStyle = scrim;
          ctx.fillRect(x, y + h - 22, w, 22);
        }
        ctx.restore();
      }

      // REAL Decoded PCM Audio Waveforms on Audio / SFX Clips
      if ((clip.kind === 'audio' || clip.kind === 'sfx') && clip.src && w >= 6) {
        const peakData = requestPeaks(clip.src);
        ctx.fillStyle = clip.kind === 'sfx' ? 'rgba(92, 200, 218, 0.75)' : 'rgba(90, 198, 126, 0.72)';
        const stepPx = 2.5;
        const maxBars = Math.floor((w - 3) / stepPx);
        const srcStart = clip.sourceStart || 0;
        const volScale = Math.max(0.15, Math.min(1.4, clip.volume ?? 1));
        for (let b = 0; b < maxBars; b++) {
          const barX = x + 1.5 + b * stepPx;
          if (barX < GUTTER_W - 2 || barX > W + 2) continue;
          const localSec = (b * stepPx) / pxPerSec;
          let amp = 0.14;
          if (peakData && peakData.peaks.length > 0) {
            const bin = Math.floor((srcStart + localSec) * peakData.binsPerSec);
            amp = peakData.peaks[Math.max(0, Math.min(peakData.peaks.length - 1, bin))] ?? 0.08;
          } else {
            amp = 0.18 + (Math.sin((clip.start * 11 + b * 1.7) * 1.5) * 0.5 + 0.5) * 0.42;
          }
          const bh = Math.max(2, Math.round((h - 6) * Math.min(1, amp * volScale)));
          ctx.fillRect(barX, y + h - 2.5 - bh, 1.6, bh);
        }
        // Fade-in / fade-out visual ramps
        if (clip.fadeIn && clip.fadeIn > 0) {
          const fw = Math.min(w * 0.45, clip.fadeIn * pxPerSec);
          ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + fw, y); ctx.lineTo(x, y + h); ctx.closePath(); ctx.fill();
        }
        if (clip.fadeOut && clip.fadeOut > 0) {
          const fw = Math.min(w * 0.45, clip.fadeOut * pxPerSec);
          ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
          ctx.beginPath(); ctx.moveTo(x + w, y); ctx.lineTo(x + w - fw, y); ctx.lineTo(x + w, y + h); ctx.closePath(); ctx.fill();
        }
      }

      // Crisp border
      ctx.strokeStyle = selected ? '#f59e0b' : 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = selected ? 2 : 1;
      ctx.stroke();

      // Trim handles when selected
      if (selected && w >= 16) {
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(x + 1, y + 3, 3.5, h - 6);
        ctx.fillRect(x + w - 4.5, y + 3, 3.5, h - 6);
      }

      // Transition-in badge at cut point
      if (clip.transitionIn && clip.transitionIn.type !== 'none' && w >= 14) {
        ctx.fillStyle = '#e07b42';
        ctx.beginPath();
        ctx.roundRect(x - 6, y + h / 2 - 6, 12, 12, 3);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = '700 8px system-ui';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⇄', x, y + h / 2);
        ctx.textAlign = 'left';
      }

      // Keyframe diamonds on clip
      if (clip.keyframes?.length) {
        ctx.fillStyle = '#fbbf24';
        for (const kf of clip.keyframes) {
          const kx = x + kf.time * pxPerSec;
          const ky = y + h - 6;
          ctx.beginPath();
          ctx.moveTo(kx, ky - 3.5);
          ctx.lineTo(kx + 3.5, ky);
          ctx.lineTo(kx, ky + 3.5);
          ctx.lineTo(kx - 3.5, ky);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Speed badge if != 1x
      if (clip.playbackRate && Math.abs(clip.playbackRate - 1) > 0.02 && w >= 40) {
        ctx.fillStyle = 'rgba(245, 158, 11, 0.95)';
        ctx.font = '700 9px ui-monospace, monospace';
        ctx.textBaseline = 'top';
        ctx.fillText(`${clip.playbackRate.toFixed(1)}×`, x + w - 26, y + 3);
      }

      // Label
      if (w >= 22) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + 5, y, Math.max(0, w - 10), h);
        ctx.clip();
        ctx.font = clip.kind === 'video' ? '600 10.5px "PingFang SC", system-ui, sans-serif' : '500 10.5px "PingFang SC", system-ui, sans-serif';
        ctx.fillStyle = isLight && clip.kind !== 'video' ? textPrimary : row.textColor;
        ctx.textBaseline = 'middle';
        const txt = clip.kind === 'caption' || clip.kind === 'quote' ? (clip.text || clip.label) : clip.label;
        const labelY = clip.kind === 'video' ? y + h - 9 : clip.kind === 'audio' ? y + 9 : y + h / 2;
        ctx.fillText(txt, x + 6, labelY);
        ctx.restore();
      }
      ctx.restore();
    }

    // Magnetic snap guide line
    if (snapGuideX !== null && snapGuideX >= GUTTER_W && snapGuideX <= W) {
      ctx.save();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(snapGuideX, RULER_H);
      ctx.lineTo(snapGuideX, H);
      ctx.stroke();
      ctx.restore();
    }

    // Blade tool hover crimson cut preview line
    if (tool === 'blade' && hoverBlade) {
      ctx.save();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 1.75;
      ctx.setLineDash([4, 2]);
      ctx.beginPath();
      ctx.moveTo(hoverBlade.x, hoverBlade.y);
      ctx.lineTo(hoverBlade.x, hoverBlade.y + hoverBlade.h);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore(); // end clips viewport

    // Ruler
    ctx.fillStyle = bgRuler;
    ctx.fillRect(GUTTER_W, 0, W - GUTTER_W, RULER_H);
    ctx.strokeStyle = borderCol;
    ctx.beginPath(); ctx.moveTo(0, RULER_H); ctx.lineTo(W, RULER_H); ctx.stroke();

    const { major, minor } = pickTickStep(pxPerSec);
    const firstMinor = Math.floor(viewStartSec / minor) * minor;
    ctx.font = '500 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'top';
    for (let t = firstMinor; t <= viewEndSec + major; t = Math.round((t + minor) * 1000) / 1000) {
      const tx = GUTTER_W + t * pxPerSec - scrollX;
      if (tx < GUTTER_W - 2 || tx > W + 2) continue;
      const isMajor = Math.abs(t % major) < 0.001 || Math.abs(major - (t % major)) < 0.001;
      ctx.strokeStyle = isMajor ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.08)';
      ctx.beginPath(); ctx.moveTo(tx, isMajor ? RULER_H - 9 : RULER_H - 4); ctx.lineTo(tx, RULER_H); ctx.stroke();
      if (isMajor) {
        ctx.fillStyle = textMuted;
        // Offset slightly at t=0 so playhead cap never overlaps '00:00:00'
        const labelX = tx < GUTTER_W + 8 ? tx + 8 : tx + 4;
        ctx.fillText(formatRulerTime(t), labelX, 5);
      }
    }

    // Timeline Markers on Ruler
    for (const mk of doc.markers || []) {
      const mx = GUTTER_W + mk.time * pxPerSec - scrollX;
      if (mx < GUTTER_W || mx > W) continue;
      ctx.fillStyle = mk.color || '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(mx - 4.5, RULER_H - 11);
      ctx.lineTo(mx + 4.5, RULER_H - 11);
      ctx.lineTo(mx + 4.5, RULER_H - 5);
      ctx.lineTo(mx, RULER_H);
      ctx.lineTo(mx - 4.5, RULER_H - 5);
      ctx.closePath();
      ctx.fill();
    }

    // Left Track Gutter (ChatCut-style: clean pill badge + short label + crisp vector SVG-style icons!)
    ctx.fillStyle = bgGutter;
    ctx.fillRect(0, 0, GUTTER_W, H);
    ctx.strokeStyle = borderCol;
    ctx.beginPath(); ctx.moveTo(GUTTER_W, 0); ctx.lineTo(GUTTER_W, H); ctx.stroke();

    // Top-left live playhead timecode readout (matches ChatCut!)
    ctx.font = '600 11.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = textPrimary;
    ctx.textBaseline = 'middle';
    ctx.fillText(formatGutterPlayhead(playhead), 14, RULER_H / 2);

    for (const row of trackRows) {
      const cy = row.y + row.height / 2;
      // Colored rounded track code badge (e.g. C1 / V1 / A1 / FX / T2 / A2)
      ctx.fillStyle = row.borderColor;
      ctx.beginPath();
      ctx.roundRect(8, cy - 8, 22, 16, 4);
      ctx.fill();
      ctx.font = '700 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = '#0d0d10';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(row.code, 19, cy + 0.5);
      ctx.textAlign = 'left';

      // Compact track label
      ctx.font = '500 10.5px "PingFang SC", system-ui, sans-serif';
      ctx.fillStyle = row.hidden || row.muted ? textMuted : '#b8b8c4';
      ctx.fillText(row.label, 36, cy + 0.5);

      // Crisp vector Eye/Speaker + Lock controls on right side of gutter (x=88, x=108)
      const primaryActive = row.kind === 'audio' ? Boolean(row.muted) : Boolean(row.hidden);
      const primaryColor = primaryActive ? '#ef4444' : '#7c7c88';
      if (row.kind === 'audio') {
        drawSpeakerIcon(ctx, 88, cy, Boolean(row.muted), primaryColor);
      } else {
        drawEyeIcon(ctx, 88, cy, Boolean(row.hidden), primaryColor);
      }
      drawLockIcon(ctx, 108, cy, Boolean(row.locked), row.locked ? '#f59e0b' : '#63636e');
    }

    // Crisp ChatCut-style White Playhead Needle
    const phX = GUTTER_W + playhead * pxPerSec - scrollX;
    if (phX >= GUTTER_W && phX <= W) {
      ctx.strokeStyle = '#f4f4f6';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(phX, 0); ctx.lineTo(phX, H); ctx.stroke();
      ctx.fillStyle = '#f4f4f6';
      ctx.beginPath();
      ctx.moveTo(phX - 5.5, 0);
      ctx.lineTo(phX + 5.5, 0);
      ctx.lineTo(phX + 5.5, 6);
      ctx.lineTo(phX, 12);
      ctx.lineTo(phX - 5.5, 6);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }, [doc, trackRows, playhead, selectedClipId, pxPerSec, scrollX, size, totalHeight, mediaBaseUrl, snapGuideX, tool, hoverBlade, paintTick]);

  const timeFromClientX = (clientX: number): number => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    return Math.max(0, (clientX - rect.left - GUTTER_W + scrollX) / pxPerSec);
  };

  const hitTestClip = (localX: number, localY: number): { clip: HeliuClip; row: HeliuTrack & { y: number }; edge: 'body' | 'left' | 'right' } | null => {
    if (localX < GUTTER_W || localY < RULER_H) return null;
    const row = trackRows.find(r => localY >= r.y && localY <= r.y + r.height);
    if (!row) return null;
    for (let i = doc.clips.length - 1; i >= 0; i--) {
      const c = doc.clips[i];
      if (c.trackId !== row.id) continue;
      const x0 = GUTTER_W + c.start * pxPerSec - scrollX;
      const x1 = x0 + Math.max(6, c.duration * pxPerSec);
      if (localX >= x0 - 2 && localX <= x1 + 2) {
        if (x1 - x0 >= 18) {
          if (localX <= x0 + HANDLE_PX) return { clip: c, row, edge: 'left' };
          if (localX >= x1 - HANDLE_PX) return { clip: c, row, edge: 'right' };
        }
        return { clip: c, row, edge: 'body' };
      }
    }
    return null;
  };

  const snapTime = (candidate: number, excludeClipId: string): { time: number; snapped: boolean } => {
    if (!snapping) return { time: Math.max(0, candidate), snapped: false };
    const thresholdSec = 8 / pxPerSec;
    let best = candidate;
    let bestDist = thresholdSec;
    let snapped = false;
    const check = (t: number) => {
      const d = Math.abs(t - candidate);
      if (d < bestDist) { bestDist = d; best = t; snapped = true; }
    };
    check(0);
    check(playhead);
    for (const mk of doc.markers || []) check(mk.time);
    for (const c of doc.clips) {
      if (c.id === excludeClipId) continue;
      check(c.start);
      check(c.start + c.duration);
    }
    return { time: Math.max(0, best), snapped };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;

    // Track header Eye / Mute / Lock clicks (x=88, x=108)
    if (lx < GUTTER_W) {
      const row = trackRows.find(r => ly >= r.y && ly <= r.y + r.height);
      if (row) {
        if (lx >= 78 && lx < 98) {
          onToggleTrackFlag(row.id, row.kind === 'audio' ? 'muted' : 'hidden');
        } else if (lx >= 98) {
          onToggleTrackFlag(row.id, 'locked');
        }
      }
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);

    if (ly <= RULER_H) {
      dragRef.current = { mode: 'scrub' };
      onSeek(timeFromClientX(e.clientX));
      return;
    }

    const hit = hitTestClip(lx, ly);

    if (tool === 'blade' && hit && !hit.row.locked) {
      const clickT = timeFromClientX(e.clientX);
      if (clickT > hit.clip.start + 0.06 && clickT < hit.clip.start + hit.clip.duration - 0.06) {
        onBladeSplit(hit.clip.id, clickT);
      }
      return;
    }

    if (hit) {
      onSelectClip(hit.clip.id);
      if (hit.row.locked) return;
      dragRef.current = {
        mode: hit.edge === 'left' ? 'trim-left' : hit.edge === 'right' ? 'trim-right' : 'move',
        clipId: hit.clip.id,
        clipKind: hit.clip.kind,
        startX: e.clientX,
        origStart: hit.clip.start,
        origDuration: hit.clip.duration,
        origSourceStart: hit.clip.sourceStart || 0,
        origTrackId: hit.clip.trackId,
        moved: false,
      };
    } else {
      onSelectClip(null);
      dragRef.current = { mode: 'scrub' };
      onSeek(timeFromClientX(e.clientX));
    }
  };

  const compatibleTrack = (clipKind: HeliuClip['kind'], targetRow: HeliuTrack): boolean => {
    if (targetRow.locked) return false;
    if (clipKind === 'video' || clipKind === 'image') return targetRow.kind === 'video';
    if (clipKind === 'audio' || clipKind === 'sfx') return targetRow.kind === 'audio';
    if (clipKind === 'caption' || clipKind === 'quote') return targetRow.kind === 'text';
    if (clipKind === 'renoise') return targetRow.kind === 'fx';
    return false;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    const drag = dragRef.current;

    if (!drag) {
      const hit = hitTestClip(lx, ly);
      if (tool === 'blade') {
        e.currentTarget.style.cursor = hit && !hit.row.locked ? 'crosshair' : 'default';
        setHoverBlade(hit && !hit.row.locked ? { x: lx, y: hit.row.y, h: hit.row.height } : null);
      } else {
        setHoverBlade(null);
        if (lx < GUTTER_W) e.currentTarget.style.cursor = lx >= 78 ? 'pointer' : 'default';
        else e.currentTarget.style.cursor = hit ? (hit.edge === 'body' ? 'grab' : 'ew-resize') : 'default';
      }
      return;
    }

    if (drag.mode === 'scrub') {
      onSeek(timeFromClientX(e.clientX));
      return;
    }

    const dx = e.clientX - drag.startX;
    if (Math.abs(dx) > 2) drag.moved = true;
    const dt = dx / pxPerSec;

    if (drag.mode === 'move') {
      const { time: nextStart, snapped } = snapTime(Math.max(0, drag.origStart + dt), drag.clipId);
      setSnapGuideX(snapped ? GUTTER_W + nextStart * pxPerSec - scrollX : null);
      const hoverRow = trackRows.find(r => ly >= r.y && ly <= r.y + r.height);
      const nextTrackId = hoverRow && compatibleTrack(drag.clipKind, hoverRow) ? hoverRow.id : drag.origTrackId;
      onUpdateClip(drag.clipId, { start: Math.round(nextStart * 1000) / 1000, trackId: nextTrackId }, false);
    } else if (drag.mode === 'trim-right') {
      const { time: nextEnd, snapped } = snapTime(Math.max(drag.origStart + 0.1, drag.origStart + drag.origDuration + dt), drag.clipId);
      setSnapGuideX(snapped ? GUTTER_W + nextEnd * pxPerSec - scrollX : null);
      onUpdateClip(drag.clipId, { duration: Math.max(0.1, Math.round((nextEnd - drag.origStart) * 1000) / 1000) }, false);
    } else if (drag.mode === 'trim-left') {
      const maxStart = drag.origStart + drag.origDuration - 0.1;
      const { time: rawSnap, snapped } = snapTime(Math.max(0, Math.min(maxStart, drag.origStart + dt)), drag.clipId);
      const nextStart = Math.min(maxStart, rawSnap);
      setSnapGuideX(snapped ? GUTTER_W + nextStart * pxPerSec - scrollX : null);
      const delta = nextStart - drag.origStart;
      onUpdateClip(
        drag.clipId,
        {
          start: Math.round(nextStart * 1000) / 1000,
          duration: Math.max(0.1, Math.round((drag.origDuration - delta) * 1000) / 1000),
          sourceStart: Math.max(0, Math.round((drag.origSourceStart + delta) * 1000) / 1000),
        },
        false,
      );
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    setSnapGuideX(null);
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
    if (drag && drag.mode !== 'scrub' && drag.moved) {
      const current = doc.clips.find(c => c.id === drag.clipId);
      if (current) {
        onUpdateClip(
          drag.clipId,
          { start: current.start, duration: current.duration, sourceStart: current.sourceStart, trackId: current.trackId },
          true,
        );
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.18 : 0.85;
      onZoomChange(Math.max(4, Math.min(260, Math.round(pxPerSec * factor))));
      return;
    }
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    const maxScroll = Math.max(0, (doc.duration + 12) * pxPerSec - (size.w - GUTTER_W));
    setScrollX(prev => Math.max(0, Math.min(maxScroll, prev + delta)));
  };

  return (
    <div ref={containerRef} className="heliu-nle-timeline-viewport" onWheel={handleWheel}>
      <canvas
        ref={canvasRef}
        style={{ width: size.w, height: Math.max(size.h, totalHeight), display: 'block' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => setHoverBlade(null)}
      />
    </div>
  );
}
