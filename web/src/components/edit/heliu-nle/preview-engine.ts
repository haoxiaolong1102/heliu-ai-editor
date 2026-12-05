import { drawRenoiseClip } from './renoise-canvas';
import {
  DEFAULT_HELIU_TRACKS,
  DEFAULT_TRANSFORM,
  HELIU_FONT_OPTIONS,
  HELIU_LUT_OPTIONS,
  computePresenterWindowRect,
  type HeliuCanvasTemplate,
  type HeliuClip,
  type HeliuTimelineDoc,
  type HeliuTrack,
  type HeliuTransform,
} from './types';

const FONT = "'PingFang SC', 'Noto Sans CJK SC', 'Microsoft YaHei', Inter, system-ui, sans-serif";
const loadedFontFamilies = new Set<string>();

function encodeRelPath(rel: string): string {
  return rel.split('/').map(encodeURIComponent).join('/');
}

export function evaluateTransformAt(clip: HeliuClip, localT: number): HeliuTransform {
  const base: HeliuTransform = { ...DEFAULT_TRANSFORM, ...(clip.transform || {}) };
  const kfs = clip.keyframes;
  if (!kfs || !kfs.length) return base;
  const sorted = [...kfs].sort((a, b) => a.time - b.time);
  const lerpProp = (prop: 'x' | 'y' | 'scale' | 'rotation' | 'opacity', fallback: number): number => {
    const withProp = sorted.filter(k => typeof k[prop] === 'number');
    if (!withProp.length) return fallback;
    if (localT <= withProp[0].time) return withProp[0][prop]!;
    if (localT >= withProp[withProp.length - 1].time) return withProp[withProp.length - 1][prop]!;
    for (let i = 0; i < withProp.length - 1; i++) {
      const a = withProp[i];
      const b = withProp[i + 1];
      if (localT >= a.time && localT <= b.time) {
        const span = Math.max(0.0001, b.time - a.time);
        const u = (localT - a.time) / span;
        const ease = u * u * (3 - 2 * u);
        return a[prop]! + (b[prop]! - a[prop]!) * ease;
      }
    }
    return fallback;
  };
  return {
    x: lerpProp('x', base.x),
    y: lerpProp('y', base.y),
    scale: lerpProp('scale', base.scale),
    rotation: lerpProp('rotation', base.rotation),
    opacity: lerpProp('opacity', base.opacity),
    blendMode: base.blendMode,
  };
}

/**
 * Pro Multi-Track Double-Buffered A/B Ping-Pong Compositor (CapCut / DaVinci architecture).
 * - Maintains 2 <video> decoders (Active + Pre-Seeked Standby) per unique media file.
 * - While Slot A plays clip[i], Slot B pre-seeks & buffers clip[i+1].sourceStart BEFORE playhead reaches the cut seam.
 * - Crossing a cut boundary flips A <-> B with 0ms seek latency — eliminating cut-seam stutters across 128+ cuts!
 */
export class HeliuPreviewEngine {
  private mediaBaseUrl: string;
  private videoSlots = new Map<string, [HTMLVideoElement, HTMLVideoElement]>();
  private activeSlotBySrc = new Map<string, { clipId: string; slotIdx: 0 | 1 }>();
  private standbyTargetBySrc = new Map<string, { clipId: string; targetTime: number }>();
  private seamlessVideoEl: HTMLVideoElement | null = null;
  private seamlessKey: string | null = null;
  private seamlessReady = false;
  private proxyEpoch = 0;
  private videoHostEl: HTMLDivElement | null = null;
  private imagePool = new Map<string, HTMLImageElement>();
  private canvasPlatePool = new Map<string, HTMLImageElement>();
  private thumbFallbackPool = new Map<string, HTMLImageElement | 'loading' | 'error'>();
  private audioCtx: AudioContext | null = null;
  private sfxBuffers = new Map<string, AudioBuffer>();
  private sfxLoading = new Set<string>();
  private firedSfx = new Set<string>();
  private activeVideoSrc: string | null = null;
  private playing = false;
  private playhead = 0;
  private playbackSpeed = 1;
  private lastRafMs = 0;
  private lastRenderMs = 0;
  private lastUiEmitMs = 0;
  private rafId = 0;
  private doc: HeliuTimelineDoc | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private onPlayhead: (time: number) => void;
  private onPlayingChange: (playing: boolean) => void;
  private muted = false;
  private showSafeGrid = false;

  constructor(opts: {
    mediaBaseUrl: string;
    onPlayhead: (time: number) => void;
    onPlayingChange: (playing: boolean) => void;
  }) {
    this.mediaBaseUrl = opts.mediaBaseUrl;
    this.onPlayhead = opts.onPlayhead;
    this.onPlayingChange = opts.onPlayingChange;
    this.preloadAestheticFonts();
  }

  private preloadAestheticFonts() {
    if (!this.mediaBaseUrl || typeof FontFace === 'undefined' || !document.fonts) return;
    for (const opt of HELIU_FONT_OPTIONS) {
      if (loadedFontFamilies.has(opt.familyName)) continue;
      loadedFontFamilies.add(opt.familyName);
      const url = `${this.mediaBaseUrl}/font/${encodeURIComponent(opt.file)}`;
      try {
        const ff = new FontFace(opt.familyName, `url("${url}")`);
        void ff.load().then(loaded => {
          document.fonts.add(loaded);
          if (!this.playing && this.doc) this.renderFrame(this.playhead, false);
        }).catch(() => {
          loadedFontFamilies.delete(opt.familyName);
        });
      } catch {
        loadedFontFamilies.delete(opt.familyName);
      }
    }
  }

  private resolveActiveFontFamily(): string {
    const ct = this.doc?.canvasTemplate;
    const id = (ct && ct.id !== 'none' && ct.recommendedFont) ? ct.recommendedFont : this.doc?.tasteBrief?.typography;
    if (!id) return FONT;
    const hit = HELIU_FONT_OPTIONS.find(f => f.id === id);
    return hit ? hit.cssFamily : FONT;
  }

  private getCanvasPlateImage(relPlate: string): HTMLImageElement | null {
    if (!this.mediaBaseUrl || !relPlate) return null;
    const existing = this.canvasPlatePool.get(relPlate);
    if (existing) return existing;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!this.playing && this.doc) this.renderFrame(this.playhead, false);
    };
    img.src = `${this.mediaBaseUrl}/xycut/${relPlate}`;
    this.canvasPlatePool.set(relPlate, img);
    return img;
  }

  attachCanvas(canvas: HTMLCanvasElement | null) {
    this.canvas = canvas;
    if (canvas && this.doc) this.renderFrame(this.playhead, true);
  }

  setDocument(doc: HeliuTimelineDoc) {
    this.doc = doc;
    this.syncSeamlessStreamSource(doc);
    const firstVideo = doc.clips.find(c => c.kind === 'video' && c.src);
    if (firstVideo?.src && !this.isSeamlessActive()) this.getVideoSlots(firstVideo.src);
    this.renderFrame(this.playhead, true);
  }

  private isSeamlessActive(): boolean {
    return Boolean(
      this.seamlessVideoEl
      && this.seamlessReady
      && this.doc?.seamlessPreview?.status === 'ready'
      && this.doc.seamlessPreview.key
      && this.doc.seamlessPreview.key === this.seamlessKey,
    );
  }

  private syncSeamlessStreamSource(doc: HeliuTimelineDoc) {
    const sp = doc.seamlessPreview;
    if (sp?.status === 'ready' && sp.key && this.mediaBaseUrl) {
      if (this.seamlessKey === sp.key && this.seamlessVideoEl) return;
      this.seamlessKey = sp.key;
      this.seamlessReady = false;
      if (!this.seamlessVideoEl) {
        const v = document.createElement('video');
        v.crossOrigin = 'anonymous';
        v.preload = 'auto';
        v.playsInline = true;
        v.muted = true;
        v.style.cssText = 'width:4px;height:4px;display:block;';
        this.ensureVideoHost().appendChild(v);
        v.addEventListener('loadedmetadata', () => {
          this.seamlessReady = true;
          this.syncMediaAt(this.playhead, true);
          if (!this.playing) this.renderFrame(this.playhead, false);
        });
        v.addEventListener('loadeddata', () => {
          this.seamlessReady = true;
          if (!this.playing) this.renderFrame(this.playhead, false);
        });
        v.addEventListener('canplay', () => {
          this.seamlessReady = true;
          if (!this.playing) this.renderFrame(this.playhead, false);
        });
        v.addEventListener('seeked', () => {
          if (!this.playing) this.renderFrame(this.playhead, false);
        });
        this.seamlessVideoEl = v;
      }
      this.seamlessVideoEl.pause();
      this.seamlessVideoEl.src = `${this.mediaBaseUrl}/preview-stream/${sp.key}`;
      this.seamlessVideoEl.load();
    } else if (this.seamlessVideoEl) {
      this.seamlessReady = false;
      if (!this.seamlessVideoEl.paused) this.seamlessVideoEl.pause();
      this.seamlessVideoEl.muted = true;
    }
  }

  /** Hot-swap video decoders onto newly finished short-GOP hardware proxy without losing playhead */
  refreshProxyMedia() {
    this.proxyEpoch += 1;
    const wasPlaying = this.playing;
    if (wasPlaying) this.pause();
    for (const [relPath, slots] of this.videoSlots.entries()) {
      const nextUrl = this.mediaUrl(relPath);
      for (const v of slots) {
        v.pause();
        v.src = nextUrl;
        v.load();
      }
    }
    this.standbyTargetBySrc.clear();
    this.renderFrame(this.playhead, true);
    if (wasPlaying) this.play();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.seamlessVideoEl) this.seamlessVideoEl.muted = muted;
    for (const slots of this.videoSlots.values()) {
      slots[0].muted = muted;
      slots[1].muted = muted;
    }
  }

  setPlaybackSpeed(speed: number) {
    this.playbackSpeed = Math.max(0.25, Math.min(4, speed));
  }

  setShowSafeGrid(show: boolean) {
    this.showSafeGrid = show;
    this.renderFrame(this.playhead, false);
  }

  getPlayhead(): number {
    return this.playhead;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  private mediaUrl(relPath: string): string {
    const base = `${this.mediaBaseUrl}/media/${encodeRelPath(relPath)}`;
    return this.proxyEpoch > 0 ? `${base}?p=${this.proxyEpoch}` : base;
  }

  private getTracks(): Map<string, HeliuTrack> {
    const list = this.doc?.tracks?.length ? this.doc.tracks : DEFAULT_HELIU_TRACKS;
    return new Map(list.map(t => [t.id, t]));
  }

  private ensureVideoHost(): HTMLDivElement {
    if (this.videoHostEl && this.videoHostEl.isConnected) return this.videoHostEl;
    const host = document.createElement('div');
    host.dataset.heliuVideoHost = '1';
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:-9999px;top:0;width:4px;height:4px;opacity:0.01;pointer-events:none;overflow:hidden;';
    document.body.appendChild(host);
    this.videoHostEl = host;
    return host;
  }

  private createVideoEl(relPath: string, slotIdx: 0 | 1): HTMLVideoElement {
    const v = document.createElement('video');
    v.crossOrigin = 'anonymous';
    v.preload = 'auto';
    v.playsInline = true;
    v.muted = true;
    v.style.cssText = 'width:4px;height:4px;display:block;';
    this.ensureVideoHost().appendChild(v);
    v.addEventListener('loadedmetadata', () => {
      const active = this.activeSlotBySrc.get(relPath);
      if (!active || active.slotIdx === slotIdx) {
        this.syncMediaAt(this.playhead, true);
        if (!this.playing) this.renderFrame(this.playhead, false);
      } else {
        const standby = this.standbyTargetBySrc.get(relPath);
        if (standby) {
          try { v.currentTime = standby.targetTime; } catch { /* ignore */ }
        }
      }
    });
    v.addEventListener('loadeddata', () => {
      if (!this.playing) {
        this.renderFrame(this.playhead, false);
        requestAnimationFrame(() => {
          if (!this.playing) this.renderFrame(this.playhead, false);
        });
      }
    });
    v.addEventListener('canplay', () => {
      if (!this.playing) {
        this.renderFrame(this.playhead, false);
        requestAnimationFrame(() => {
          if (!this.playing) this.renderFrame(this.playhead, false);
        });
      }
    });
    v.addEventListener('seeked', () => {
      if (!this.playing) {
        this.renderFrame(this.playhead, false);
        requestAnimationFrame(() => {
          if (!this.playing) this.renderFrame(this.playhead, false);
        });
      }
    });
    v.src = this.mediaUrl(relPath);
    v.load();
    return v;
  }

  private getVideoSlots(relPath: string): [HTMLVideoElement, HTMLVideoElement] {
    const existing = this.videoSlots.get(relPath);
    if (existing) return existing;
    const pair: [HTMLVideoElement, HTMLVideoElement] = [
      this.createVideoEl(relPath, 0),
      this.createVideoEl(relPath, 1),
    ];
    this.videoSlots.set(relPath, pair);
    return pair;
  }

  private getActiveVideoForClip(relPath: string, clipId?: string): HTMLVideoElement {
    const slots = this.getVideoSlots(relPath);
    const active = this.activeSlotBySrc.get(relPath);
    if (active && (!clipId || active.clipId === clipId)) return slots[active.slotIdx];
    return slots[active?.slotIdx ?? 0];
  }

  private isProxyReady(relPath: string): boolean {
    const st = this.doc?.proxyStatus?.[relPath];
    return st !== 'building';
  }

  private preseekNextClip(currentClip: HeliuClip) {
    if (!this.doc || !currentClip.src || !this.isProxyReady(currentClip.src)) return;
    const endT = currentClip.start + currentClip.duration;
    let nextClip: HeliuClip | null = null;
    for (const c of this.doc.clips) {
      if (c.kind !== 'video' || c.trackId !== currentClip.trackId || c.id === currentClip.id || !c.src) continue;
      if (c.start >= endT - 0.06) {
        if (!nextClip || c.start < nextClip.start) nextClip = c;
      }
    }
    if (!nextClip || !nextClip.src) return;
    const slots = this.getVideoSlots(nextClip.src);
    const active = this.activeSlotBySrc.get(nextClip.src);
    const standbyIdx: 0 | 1 = active ? (active.slotIdx === 0 ? 1 : 0) : 1;
    const standbyV = slots[standbyIdx];
    const targetTime = Math.max(0, nextClip.sourceStart || 0);
    const prev = this.standbyTargetBySrc.get(nextClip.src);
    if (prev && prev.clipId === nextClip.id && Math.abs(prev.targetTime - targetTime) < 0.02) {
      return;
    }
    this.standbyTargetBySrc.set(nextClip.src, { clipId: nextClip.id, targetTime });
    if (!standbyV.paused) standbyV.pause();
    standbyV.muted = true;
    if (standbyV.readyState >= 1) {
      try { standbyV.currentTime = targetTime; } catch { /* wait metadata */ }
    }
  }

  private getThumbFallback(relPath: string, sourceSec: number): HTMLImageElement | null {
    if (!this.mediaBaseUrl) return null;
    const bucket = Math.max(0, Math.round(sourceSec / 2) * 2);
    const key = `${relPath}|${bucket}`;
    const hit = this.thumbFallbackPool.get(key);
    if (hit instanceof HTMLImageElement) return hit;
    if (hit === 'loading' || hit === 'error') return null;
    if (this.thumbFallbackPool.size > 80) {
      const oldest = this.thumbFallbackPool.keys().next().value;
      if (oldest) this.thumbFallbackPool.delete(oldest);
    }
    this.thumbFallbackPool.set(key, 'loading');
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      this.thumbFallbackPool.set(key, img);
      if (!this.playing) this.renderFrame(this.playhead, false);
    };
    img.onerror = () => this.thumbFallbackPool.set(key, 'error');
    img.src = `${this.mediaBaseUrl}/thumb?path=${encodeURIComponent(relPath)}&t=${bucket}`;
    return null;
  }

  private getImage(relPath: string): HTMLImageElement {
    const existing = this.imagePool.get(relPath);
    if (existing) return existing;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!this.playing) this.renderFrame(this.playhead, false);
    };
    img.src = this.mediaUrl(relPath);
    this.imagePool.set(relPath, img);
    return img;
  }

  private preloadSfx(relPath: string) {
    if (this.sfxBuffers.has(relPath) || this.sfxLoading.has(relPath)) return;
    this.sfxLoading.add(relPath);
    if (!this.audioCtx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.audioCtx = new AC();
    }
    if (!this.audioCtx) return;
    void fetch(this.mediaUrl(relPath))
      .then(r => (r.ok ? r.arrayBuffer() : null))
      .then(buf => (buf && this.audioCtx ? this.audioCtx.decodeAudioData(buf) : null))
      .then(decoded => {
        if (decoded) this.sfxBuffers.set(relPath, decoded);
      })
      .catch(() => {})
      .finally(() => this.sfxLoading.delete(relPath));
  }

  private triggerSfx(clip: HeliuClip) {
    if (this.muted || clip.muted || !clip.src || !this.audioCtx) return;
    const buf = this.sfxBuffers.get(clip.src);
    if (!buf) {
      this.preloadSfx(clip.src);
      return;
    }
    try {
      if (this.audioCtx.state === 'suspended') void this.audioCtx.resume();
      const src = this.audioCtx.createBufferSource();
      const lpf = this.audioCtx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 4200; // Soften high-frequency harshness on all SFX!
      const gain = this.audioCtx.createGain();
      src.buffer = buf;
      gain.gain.value = Math.max(0, Math.min(0.18, clip.volume ?? 0.14));
      src.connect(lpf);
      lpf.connect(gain);
      gain.connect(this.audioCtx.destination);
      src.start();
    } catch { /* ignore */ }
  }

  seek(timeSec: number) {
    const maxDur = this.doc?.duration || 10;
    const clamped = Math.max(0, Math.min(maxDur, timeSec));
    this.playhead = clamped;
    this.firedSfx.clear();
    this.onPlayhead(clamped);
    this.syncMediaAt(clamped, true);
    this.renderFrame(clamped, false);
  }

  play() {
    if (!this.doc) return;
    if (this.playhead >= this.doc.duration - 0.04) this.playhead = 0;
    this.playing = true;
    this.firedSfx.clear();
    this.lastRafMs = performance.now();
    this.onPlayingChange(true);
    for (const c of this.doc.clips) {
      if (c.kind === 'sfx' && c.src) this.preloadSfx(c.src);
    }
    this.syncMediaAt(this.playhead, true);
    cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(this.tick);
  }

  pause() {
    this.playing = false;
    cancelAnimationFrame(this.rafId);
    if (this.seamlessVideoEl && !this.seamlessVideoEl.paused) {
      this.seamlessVideoEl.pause();
    }
    for (const slots of this.videoSlots.values()) {
      if (!slots[0].paused) slots[0].pause();
      if (!slots[1].paused) slots[1].pause();
    }
    this.onPlayingChange(false);
    this.renderFrame(this.playhead, false);
  }

  togglePlay() {
    if (this.playing) this.pause();
    else this.play();
  }

  private activeVideoLayersAt(t: number): HeliuClip[] {
    if (!this.doc) return [];
    const tracks = this.getTracks();
    const layers = this.doc.clips.filter(c => {
      if (c.kind !== 'video' && c.kind !== 'image') return false;
      if (t < c.start || t >= c.start + c.duration) return false;
      if (tracks.get(c.trackId)?.hidden) return false;
      return true;
    });
    // Render video-main bottom-most, then PiP tracks above it
    layers.sort((a, b) => (a.trackId === 'video-main' ? -1 : b.trackId === 'video-main' ? 1 : a.trackId.localeCompare(b.trackId)));
    return layers;
  }

  private syncMediaAt(t: number, forceSeek: boolean) {
    if (!this.doc) return;
    const tracks = this.getTracks();
    const layers = this.activeVideoLayersAt(t);
    const seamlessActive = this.isSeamlessActive();

    if (seamlessActive && this.seamlessVideoEl) {
      const sv = this.seamlessVideoEl;
      const mainTrackMuted = Boolean(tracks.get('video-main')?.muted) || Boolean(tracks.get('audio-speech')?.muted);
      sv.muted = !this.playing || this.muted || mainTrackMuted;
      sv.volume = 1;
      const rate = Math.max(0.25, Math.min(4, this.playbackSpeed));
      if (Math.abs(sv.playbackRate - rate) > 0.01) sv.playbackRate = rate;
      const drift = Math.abs((sv.currentTime || 0) - t);
      if (sv.readyState >= 1 && (forceSeek || drift > (this.playing ? 0.24 : 0.03))) {
        try { sv.currentTime = Math.max(0, t); } catch { /* wait metadata */ }
      }
      if (this.playing && sv.paused && sv.readyState >= 2) {
        void sv.play().catch(() => {});
      } else if (!this.playing && !sv.paused) {
        sv.pause();
      }
      // Pause any per-clip video-main decoders so they consume 0 CPU/RAM while seamless stream is active!
      const pipSrcs = new Set(layers.filter(l => l.trackId !== 'video-main' && l.kind === 'video' && l.src).map(l => l.src!));
      for (const [src, slots] of this.videoSlots.entries()) {
        if (!pipSrcs.has(src)) {
          if (!slots[0].paused) slots[0].pause();
          if (!slots[1].paused) slots[1].pause();
          slots[0].muted = true;
          slots[1].muted = true;
        }
      }
    }

    const activeLayers = seamlessActive ? layers.filter(l => l.trackId !== 'video-main') : layers;
    const primary = activeLayers.find(c => c.kind === 'video') || null;
    const targetSrc = primary?.src || null;

    if (!seamlessActive && this.activeVideoSrc && this.activeVideoSrc !== targetSrc) {
      const oldSlots = this.videoSlots.get(this.activeVideoSrc);
      if (oldSlots) {
        if (!oldSlots[0].paused) oldSlots[0].pause();
        if (!oldSlots[1].paused) oldSlots[1].pause();
      }
    }
    this.activeVideoSrc = targetSrc;

    for (const layer of activeLayers) {
      if (layer.kind !== 'video' || !layer.src) continue;
      const slots = this.getVideoSlots(layer.src);
      let active = this.activeSlotBySrc.get(layer.src);
      let justSwappedFromPreseek = false;

      if (!active) {
        active = { clipId: layer.id, slotIdx: 0 };
        this.activeSlotBySrc.set(layer.src, active);
      } else if (active.clipId !== layer.id) {
        // Cut seam crossed! Check if standby slot was ALREADY pre-seeked to this exact clip!
        const standbyIdx: 0 | 1 = active.slotIdx === 0 ? 1 : 0;
        const standby = this.standbyTargetBySrc.get(layer.src);
        const oldV = slots[active.slotIdx];
        if (!oldV.paused) oldV.pause();
        oldV.muted = true;
        if (standby && standby.clipId === layer.id && slots[standbyIdx].readyState >= 2) {
          // ZERO-LATENCY PING-PONG FLIP! Standby is already decoded at the cut point!
          active = { clipId: layer.id, slotIdx: standbyIdx };
          this.activeSlotBySrc.set(layer.src, active);
          this.standbyTargetBySrc.delete(layer.src);
          justSwappedFromPreseek = true;
        } else {
          active = { clipId: layer.id, slotIdx: active.slotIdx };
          this.activeSlotBySrc.set(layer.src, active);
        }
      }

      const v = slots[active.slotIdx];
      const standbyV = slots[active.slotIdx === 0 ? 1 : 0];
      if (!standbyV.paused) standbyV.pause();
      standbyV.muted = true;

      const rate = (layer.playbackRate || 1) * this.playbackSpeed;
      const localT = t - layer.start;
      const desiredTime = Math.max(0, (layer.sourceStart || 0) + localT * (layer.playbackRate || 1));
      const drift = Math.abs((v.currentTime || 0) - desiredTime);

      const speechClip = this.doc.clips.find(
        c => c.kind === 'audio' && c.src === layer.src && t >= c.start && t < c.start + c.duration,
      );
      const audioTrackMuted = speechClip ? tracks.get(speechClip.trackId)?.muted : tracks.get(layer.trackId)?.muted;
      let vol = speechClip ? (speechClip.muted ? 0 : (speechClip.volume ?? 1)) : (layer.muted ? 0 : (layer.volume ?? 1));
      // Smooth fade-in / fade-out envelope (plus 12ms micro-ramp at cut boundaries to prevent audio clicks!)
      const fadeIn = Math.max(0.012, speechClip?.fadeIn || layer.fadeIn || 0);
      const fadeOut = Math.max(0.012, speechClip?.fadeOut || layer.fadeOut || 0);
      if (fadeIn > 0 && localT < fadeIn) vol *= Math.max(0, localT / fadeIn);
      if (fadeOut > 0 && layer.duration - localT < fadeOut) vol *= Math.max(0, (layer.duration - localT) / fadeOut);

      v.muted = !this.playing || this.muted || Boolean(audioTrackMuted) || vol <= 0.001;
      v.volume = Math.max(0, Math.min(1, vol));
      if (Math.abs(v.playbackRate - rate) > 0.01) v.playbackRate = Math.max(0.25, Math.min(4, rate));
      // If we just flipped to a pre-seeked standby slot within 0.25s, DO NOT re-seek — play instantaneously!
      const driftLimit = justSwappedFromPreseek ? 0.28 : (this.playing ? 0.18 : 0.03);
      if (v.readyState >= 1 && ((forceSeek && !justSwappedFromPreseek) || drift > driftLimit)) {
        try { v.currentTime = desiredTime; } catch { /* wait metadata */ }
      }
      if (this.playing && v.paused && v.readyState >= 2) {
        void v.play().catch(() => {});
      } else if (!this.playing && !v.paused) {
        v.pause();
      }

      // Immediately pre-seek the standby slot to the NEXT clip so the next cut seam is 0ms too!
      this.preseekNextClip(layer);
    }

    if (this.playing) {
      for (const c of this.doc.clips) {
        if (c.kind === 'sfx' && !tracks.get(c.trackId)?.muted && t >= c.start && t <= c.start + 0.12 && !this.firedSfx.has(c.id)) {
          this.firedSfx.add(c.id);
          this.triggerSfx(c);
        }
      }
    }
  }

  private tick = (nowMs: number) => {
    if (!this.playing || !this.doc) return;
    const dt = Math.min(0.1, Math.max(0, (nowMs - this.lastRafMs) / 1000)) * this.playbackSpeed;
    this.lastRafMs = nowMs;

    // Prefer hardware audio clock: single Seamless Stream first (0ms cut-seam drift!), else active video slot!
    let advancedByClock = false;
    if (this.isSeamlessActive() && this.seamlessVideoEl) {
      const sv = this.seamlessVideoEl;
      if (!sv.paused && sv.readyState >= 2 && Number.isFinite(sv.currentTime) && sv.currentTime >= this.playhead - 0.04) {
        this.playhead = sv.currentTime;
        advancedByClock = true;
      }
    } else {
      const primary = this.activeVideoLayersAt(this.playhead).find(c => c.kind === 'video' && c.src);
      if (primary?.src) {
        const v = this.getActiveVideoForClip(primary.src, primary.id);
        if (!v.paused && v.readyState >= 2 && Number.isFinite(v.currentTime)) {
          const rate = primary.playbackRate || 1;
          const mappedT = primary.start + (v.currentTime - (primary.sourceStart || 0)) / rate;
          if (mappedT >= primary.start - 0.02 && mappedT <= primary.start + primary.duration + 0.08 && mappedT >= this.playhead - 0.03) {
            this.playhead = mappedT;
            advancedByClock = true;
          }
        }
      }
    }
    if (!advancedByClock) {
      this.playhead += dt;
    }

    if (this.playhead >= this.doc.duration) {
      this.playhead = this.doc.duration;
      this.onPlayhead(this.playhead);
      this.pause();
      return;
    }
    this.syncMediaAt(this.playhead, false);
    // Cap Canvas 2D paint to 30fps (33ms) so 60/120Hz MacBook displays never waste GPU cycles
    if (nowMs - this.lastRenderMs >= 31) {
      this.lastRenderMs = nowMs;
      this.renderFrame(this.playhead, false);
    }
    // Throttle React timeline/UI state updates to ~10Hz (100ms) to eliminate full-tree React re-render storms!
    if (nowMs - this.lastUiEmitMs >= 96) {
      this.lastUiEmitMs = nowMs;
      this.onPlayhead(this.playhead);
    }
    this.rafId = requestAnimationFrame(this.tick);
  };

  renderFrame(t: number, syncMedia: boolean) {
    if (syncMedia) this.syncMediaAt(t, true);
    const canvas = this.canvas;
    const doc = this.doc;
    if (!canvas || !doc) return;

    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(doc.width, doc.height, 1));
    const W = Math.max(16, Math.round(doc.width * scale));
    const H = Math.max(16, Math.round(doc.height * scale));
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const ct: HeliuCanvasTemplate | null =
      doc.canvasTemplate && doc.canvasTemplate.id && doc.canvasTemplate.id !== 'none'
        ? doc.canvasTemplate
        : null;
    const isWindowMode = Boolean(ct && ct.layout === 'window');
    const winRect = isWindowMode && ct ? computePresenterWindowRect(W, H, ct.windowPosition || 'right') : null;

    if (isWindowMode && ct) {
      ctx.fillStyle = ct.palette.paper || '#10141f';
      ctx.fillRect(0, 0, W, H);
      const plateRel = H > W ? ct.plate9x16 : ct.plate16x9;
      const plateImg = this.getCanvasPlateImage(plateRel);
      if (plateImg && plateImg.complete && plateImg.naturalWidth > 0) {
        ctx.drawImage(plateImg, 0, 0, W, H);
      }
      if (winRect) {
        ctx.save();
        ctx.shadowColor = ct.palette.dark ? 'rgba(0, 0, 0, 0.55)' : 'rgba(18, 28, 42, 0.22)';
        ctx.shadowBlur = Math.max(14, Math.round(Math.min(W, H) * 0.03));
        ctx.shadowOffsetY = Math.max(6, Math.round(Math.min(W, H) * 0.012));
        ctx.fillStyle = ct.palette.dark ? '#0a0d14' : '#18202c';
        ctx.beginPath();
        ctx.roundRect(winRect.x, winRect.y, winRect.w, winRect.h, winRect.radius);
        ctx.fill();
        ctx.restore();
      }
    } else {
      ctx.fillStyle = '#090b10';
      ctx.fillRect(0, 0, W, H);
    }

    const tracks = this.getTracks();

    // Determine target draw viewport for video layers (full canvas vs Presenter Window PiP)
    const vW = winRect ? winRect.w : W;
    const vH = winRect ? winRect.h : H;

    ctx.save();
    if (winRect) {
      ctx.beginPath();
      ctx.roundRect(winRect.x, winRect.y, winRect.w, winRect.h, winRect.radius);
      ctx.clip();
      ctx.translate(winRect.x, winRect.y);
    }

    // 1. Multi-track Video / PiP layers with Transform + Crop + Color Grade + Transitions
    const seamlessActiveWithPip = Boolean(
      this.isSeamlessActive()
      && this.seamlessVideoEl
      && this.seamlessVideoEl.readyState >= 2
      && this.seamlessVideoEl.videoWidth > 0
      && this.doc?.seamlessPreview?.includesPip,
    );
    const layers = this.activeVideoLayersAt(t);
    for (const clip of layers) {
      if (!clip.src) continue;
      // V2 video-pip layers are already hardware-composited with true VP9 alpha inside the seamless preview stream!
      if (seamlessActiveWithPip && clip.trackId === 'video-pip') continue;
      const localT = t - clip.start;
      const tr = evaluateTransformAt(clip, localT);
      const trans = clip.transitionIn;
      const transDur = trans && trans.type !== 'none' ? Math.max(0.05, trans.duration || 0.4) : 0;
      const inTrans = transDur > 0 && localT < transDur;
      const tp = inTrans ? Math.min(1, Math.max(0, localT / transDur)) : 1;

      let extraAlpha = 1;
      let extraX = 0;
      let extraScale = 1;
      if (inTrans && trans) {
        if (trans.type === 'dissolve') extraAlpha = tp;
        if (trans.type === 'fade-black') extraAlpha = tp;
        if (trans.type === 'slide-left') extraX = (1 - tp) * vW * 0.45;
        if (trans.type === 'zoom-in') { extraScale = 1.24 - 0.24 * tp; extraAlpha = Math.min(1, tp * 1.6); }
      }

      ctx.save();
      ctx.globalCompositeOperation = tr.blendMode || 'source-over';
      ctx.globalAlpha = Math.max(0, Math.min(1, tr.opacity * extraAlpha));

      // Apply crop clipping rect if set
      const crop = clip.crop;
      if (crop && (crop.top || crop.right || crop.bottom || crop.left)) {
        const cx = (crop.left / 100) * vW;
        const cy = (crop.top / 100) * vH;
        const cw = Math.max(4, vW * (1 - (crop.left + crop.right) / 100));
        const ch = Math.max(4, vH * (1 - (crop.top + crop.bottom) / 100));
        ctx.beginPath();
        ctx.rect(cx, cy, cw, ch);
        ctx.clip();
      }

      // Apply transform around target viewport center
      const tx = vW / 2 + (tr.x / 100) * vW + extraX;
      const ty = vH / 2 + (tr.y / 100) * vH;
      ctx.translate(tx, ty);
      if (tr.rotation) ctx.rotate((tr.rotation * Math.PI) / 180);
      const sc = tr.scale * extraScale;
      if (sc !== 1) ctx.scale(sc, sc);
      ctx.translate(-vW / 2, -vH / 2);

      // Color grade filter + global physical Film LUT preview
      const b = clip.grade?.brightness ?? 1;
      const c = clip.grade?.contrast ?? 1;
      const s = clip.grade?.saturate ?? 1;
      const lutOpt = HELIU_LUT_OPTIONS.find(l => l.id === doc.tasteBrief?.filmLut);
      const filterParts: string[] = [];
      if (b !== 1 || c !== 1 || s !== 1) filterParts.push(`brightness(${b}) contrast(${c}) saturate(${s})`);
      if (lutOpt?.previewFilter) filterParts.push(lutOpt.previewFilter);
      if (filterParts.length) ctx.filter = filterParts.join(' ');

      if (clip.kind === 'video') {
        const useSeamless = clip.trackId === 'video-main' && this.isSeamlessActive() && this.seamlessVideoEl && this.seamlessVideoEl.readyState >= 2 && this.seamlessVideoEl.videoWidth > 0;
        if (useSeamless && this.seamlessVideoEl) {
          this.drawMediaCover(ctx, this.seamlessVideoEl, this.seamlessVideoEl.videoWidth, this.seamlessVideoEl.videoHeight, vW, vH, false);
        } else {
          const v = this.getActiveVideoForClip(clip.src, clip.id);
          const desiredSourceSec = Math.max(0, (clip.sourceStart || 0) + localT * (clip.playbackRate || 1));
          if (v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            this.drawMediaCover(ctx, v, v.videoWidth, v.videoHeight, vW, vH, clip.fit === 'contain', clip.reframe);
          } else if (clip.trackId !== 'video-pip' && !/\.webm$/i.test(clip.src)) {
            // Instant cached JPEG poster fallback for opaque main clips only (NEVER draw opaque black JPEG over transparent .webm overlays!)
            const fallback = this.getThumbFallback(clip.src, desiredSourceSec);
            if (fallback && fallback.naturalWidth > 0 && fallback.naturalHeight > 0) {
              this.drawMediaCover(ctx, fallback, fallback.naturalWidth, fallback.naturalHeight, vW, vH, clip.fit === 'contain', clip.reframe);
            }
          }
        }
      } else {
        const img = this.getImage(clip.src);
        if (img.complete && img.naturalWidth > 0) {
          this.drawMediaCover(ctx, img, img.naturalWidth, img.naturalHeight, vW, vH, clip.fit === 'contain', clip.reframe);
        }
      }
      ctx.filter = 'none';

      // Film LUT split-tone tint preview (warm highlights / cool film shadows)
      if (lutOpt?.tintOverlay?.color) {
        ctx.globalCompositeOperation = 'soft-light';
        ctx.fillStyle = lutOpt.tintOverlay.color;
        ctx.fillRect(0, 0, vW, vH);
      }
      if (lutOpt?.tintOverlay?.shadowColor) {
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = lutOpt.tintOverlay.shadowColor;
        ctx.fillRect(0, 0, vW, vH);
      }

      // Warm / cool temperature tint
      const temp = clip.grade?.temperature || 0;
      if (Math.abs(temp) > 0.01) {
        ctx.globalCompositeOperation = 'soft-light';
        ctx.fillStyle = temp > 0 ? `rgba(255, 168, 76, ${Math.min(0.45, temp * 0.45)})` : `rgba(80, 175, 255, ${Math.min(0.45, -temp * 0.45)})`;
        ctx.fillRect(0, 0, vW, vH);
      }

      // Vignette overlay
      const vig = clip.grade?.vignette || 0;
      if (vig > 0.01) {
        ctx.globalCompositeOperation = 'source-over';
        const grad = ctx.createRadialGradient(vW / 2, vH / 2, Math.min(vW, vH) * 0.25, vW / 2, vH / 2, Math.max(vW, vH) * 0.72);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, vig * 0.85)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, vW, vH);
      }
      ctx.restore();

      // Transition flash / light-leak / glitch overlays
      if (inTrans && trans) {
        const peak = Math.sin(Math.PI * tp);
        if (trans.type === 'fade-white') {
          ctx.save();
          ctx.fillStyle = `rgba(255,255,255,${peak * 0.85})`;
          ctx.fillRect(0, 0, vW, vH);
          ctx.restore();
        } else if (trans.type === 'light-leak') {
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          const lg = ctx.createRadialGradient(vW * (0.2 + tp * 0.7), vH * 0.25, 0, vW * 0.5, vH * 0.4, Math.max(vW, vH) * 0.75);
          lg.addColorStop(0, `rgba(255, 224, 150, ${peak * 0.7})`);
          lg.addColorStop(0.5, `rgba(255, 130, 50, ${peak * 0.4})`);
          lg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = lg;
          ctx.fillRect(0, 0, vW, vH);
          ctx.restore();
        } else if (trans.type === 'glitch') {
          ctx.save();
          for (let g = 0; g < 6; g++) {
            ctx.fillStyle = g % 2 === 0 ? `rgba(127, 245, 214, ${peak * 0.35})` : `rgba(255, 51, 102, ${peak * 0.35})`;
            ctx.fillRect(0, ((g * 0.17 + tp * 0.3) % 1) * vH, vW, vH * 0.04);
          }
          ctx.restore();
        }
      }
    }
    ctx.restore();

    // 1b. Draw Xiaoyuan Canvas Presenter Window border / full-frame theme accent & cover titles
    if (ct) {
      this.drawCanvasTemplateChrome(ctx, ct, winRect, W, H);
    }

    // 2. Renoise FX & Motion layers (with active bundled open-source font + Apple Vision faceSafeZone!)
    const activeFontFamily = this.resolveActiveFontFamily();
    for (const clip of doc.clips) {
      if (clip.kind === 'renoise' && !tracks.get(clip.trackId)?.hidden && t >= clip.start && t <= clip.start + clip.duration) {
        drawRenoiseClip(ctx, clip, t - clip.start, W, H, doc.fps || 30, {
          fontFamily: activeFontFamily,
          faceSafeZone: doc.faceSafeZone,
        });
      }
    }

    // 3. Top editorial quote cards (with live transform offset!)
    for (const clip of doc.clips) {
      if (clip.kind === 'quote' && !tracks.get(clip.trackId)?.hidden && t >= clip.start && t <= clip.start + clip.duration) {
        this.drawStyledQuote(ctx, clip, t - clip.start, W, H);
      }
    }

    // 4. Bottom styled documentary captions
    for (const clip of doc.clips) {
      if (clip.kind === 'caption' && !tracks.get(clip.trackId)?.hidden && t >= clip.start && t <= clip.start + clip.duration) {
        this.drawStyledCaption(ctx, clip, t - clip.start, W, H);
      }
    }

    // 5. Optional 3x3 Rule-of-Thirds & Safe-Area Grid
    if (this.showSafeGrid) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = 1;
      for (const f of [1 / 3, 2 / 3]) {
        ctx.beginPath(); ctx.moveTo(W * f, 0); ctx.lineTo(W * f, H); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, H * f); ctx.lineTo(W, H * f); ctx.stroke();
      }
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = 'rgba(212, 240, 117, 0.45)';
      ctx.strokeRect(W * 0.06, H * 0.08, W * 0.88, H * 0.82);
      ctx.restore();
    }
  }

  private drawCanvasTemplateChrome(
    ctx: CanvasRenderingContext2D,
    ct: HeliuCanvasTemplate,
    winRect: { x: number; y: number; w: number; h: number; radius: number } | null,
    W: number,
    H: number,
  ) {
    const shortSide = Math.min(W, H);
    const activeFont = this.resolveActiveFontFamily();
    ctx.save();
    if (winRect) {
      // Presenter Window framed border (authentic Xiaoyuan Canvas look!)
      ctx.beginPath();
      ctx.roundRect(winRect.x, winRect.y, winRect.w, winRect.h, winRect.radius);
      ctx.strokeStyle = ct.palette.accent || '#ead079';
      ctx.lineWidth = Math.max(2.5, Math.round(shortSide * 0.0045));
      if (ct.pattern === 'chalkboard-wood') {
        ctx.setLineDash([Math.round(shortSide * 0.016), Math.round(shortSide * 0.01)]);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Optional persistent title / subtitle inside main canvas area
      if (ct.coverTitle || ct.coverSubtitle) {
        const isLandscape = W >= H;
        const mainX = isLandscape && ct.windowPosition === 'left' ? Math.round(W * 0.425) : Math.round(W * 0.068);
        const maxTitleW = isLandscape ? Math.round(W * 0.50) : Math.round(W * 0.84);
        const titleY = Math.round(H * (isLandscape ? 0.28 : 0.14));
        if (ct.coverSubtitle) {
          const subPx = Math.round(shortSide * 0.028);
          ctx.font = `600 ${subPx}px ${activeFont}`;
          const sw = Math.min(maxTitleW, ctx.measureText(ct.coverSubtitle).width);
          const padX = Math.round(subPx * 0.7);
          const padY = Math.round(subPx * 0.34);
          ctx.fillStyle = ct.palette.accent;
          ctx.beginPath();
          ctx.roundRect(mainX, titleY - subPx * 2.1, sw + padX * 2, subPx + padY * 2, 999);
          ctx.fill();
          ctx.fillStyle = ct.palette.dark ? '#0c1220' : '#ffffff';
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'left';
          ctx.fillText(ct.coverSubtitle, mainX + padX, titleY - subPx * 2.1 + (subPx + padY * 2) / 2, maxTitleW);
        }
        if (ct.coverTitle) {
          const titlePx = Math.round(shortSide * 0.072);
          ctx.font = `700 ${titlePx}px ${activeFont}`;
          ctx.fillStyle = ct.palette.ink;
          ctx.textBaseline = 'top';
          ctx.textAlign = 'left';
          ctx.fillText(ct.coverTitle, mainX, titleY, maxTitleW);
          ctx.fillStyle = ct.palette.accent;
          ctx.fillRect(mainX, titleY + Math.round(titlePx * 1.26), Math.round(shortSide * 0.22), Math.max(3, Math.round(shortSide * 0.006)));
        }
      }
    } else {
      // Full-screen presenter mode: refined subtle themed corner ticks
      const margin = Math.round(shortSide * 0.03);
      const arm = Math.round(shortSide * 0.036);
      ctx.strokeStyle = ct.palette.accent || '#ead079';
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = Math.max(2, Math.round(shortSide * 0.003));
      const corners: Array<[number, number, number, number]> = [
        [margin, margin, 1, 1],
        [W - margin, margin, -1, 1],
        [margin, H - margin, 1, -1],
        [W - margin, H - margin, -1, -1],
      ];
      ctx.beginPath();
      for (const [cx, cy, dx, dy] of corners) {
        ctx.moveTo(cx, cy + dy * arm);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx + dx * arm, cy);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawStyledQuote(ctx: CanvasRenderingContext2D, clip: HeliuClip, localT: number, W: number, H: number) {
    const text = clip.text?.trim();
    if (!text) return;
    const tr = evaluateTransformAt(clip, localT);
    const fade = Math.min(1, localT / 0.22, (Math.max(0.1, clip.duration) - localT) / 0.26);
    const shortSide = Math.min(W, H);
    const ct = this.doc?.canvasTemplate && this.doc.canvasTemplate.id !== 'none' ? this.doc.canvasTemplate : null;
    const isWindow = Boolean(ct && ct.layout === 'window');
    const isLightCanvas = Boolean(isWindow && ct && !ct.palette.dark);
    const px = Math.round(shortSide * 0.072 * (clip.textStyle?.fontSize || 1) * tr.scale);
    const defaultXFrac = isWindow && W >= H && ct?.windowPosition === 'left' ? 0.425 : (isWindow ? 0.068 : 0.052);
    const defaultYFrac = isWindow ? (ct?.coverTitle ? 50 : 28) : 13;
    const x = Math.round(W * defaultXFrac + (tr.x / 100) * W);
    const yRule = Math.round(H * ((clip.textStyle?.yPercent ?? defaultYFrac) / 100) + (tr.y / 100) * H);
    const accent = clip.accent || ct?.palette.accent || '#e9bd67';

    const activeFont = this.resolveActiveFontFamily();
    const isCinemaMinimal = this.doc?.tasteBrief?.captionLayout === 'cinema-minimal';
    ctx.save();
    ctx.globalAlpha = Math.max(0, fade * tr.opacity);
    ctx.font = `${isCinemaMinimal && !isWindow ? 500 : 700} ${px}px ${activeFont}`;
    const maxW = isWindow && W >= H ? W * 0.50 : W * 0.65;
    const tw = Math.min(maxW, ctx.measureText(text).width);
    const ruleW = Math.min(maxW, Math.max(shortSide * 0.18, tw * 1.04));
    ctx.fillStyle = accent;
    ctx.fillRect(x, yRule, ruleW, Math.max(3, Math.round(px * 0.07)));
    ctx.textBaseline = 'top';
    if (!isLightCanvas) {
      ctx.shadowColor = 'rgba(7, 18, 34, 0.85)';
      ctx.shadowBlur = px * 0.28;
      ctx.shadowOffsetY = px * 0.06;
    }
    ctx.fillStyle = clip.textStyle?.color || (isWindow && ct ? ct.palette.ink : '#f6f8fc');
    ctx.fillText(text, x, yRule + Math.round(px * 0.2), maxW);
    ctx.restore();
  }

  private drawStyledCaption(ctx: CanvasRenderingContext2D, clip: HeliuClip, localT: number, W: number, H: number) {
    const text = clip.text?.trim();
    if (!text) return;
    const tr = evaluateTransformAt(clip, localT);
    const fadeIn = localT < 0.01 && clip.start < 0.05 ? 1 : Math.min(1, (localT + 0.03) / 0.08);
    const fadeOut = Math.min(1, (Math.max(0.1, clip.duration) - localT + 0.02) / 0.08);
    const fade = Math.max(0.15, Math.min(1, fadeIn, fadeOut));
    const shortSide = Math.min(W, H);
    const activeFont = this.resolveActiveFontFamily();
    const ct = this.doc?.canvasTemplate && this.doc.canvasTemplate.id !== 'none' ? this.doc.canvasTemplate : null;
    const isWindow = Boolean(ct && ct.layout === 'window');
    const isLightCanvas = Boolean(isWindow && ct && !ct.palette.dark);
    const layout = this.doc?.tasteBrief?.captionLayout || 'editorial-subtle';
    const isCinemaMinimal = layout === 'cinema-minimal' && !isWindow;
    const isEditorial = layout === 'editorial-subtle';
    const baseRatio = isCinemaMinimal ? 0.035 : 0.042;
    const px = Math.round(shortSide * baseRatio * (clip.textStyle?.fontSize || 1) * tr.scale);
    const padX = Math.round(px * 0.44);
    const padY = Math.round(px * 0.24);

    ctx.save();
    ctx.globalAlpha = Math.max(0, fade * tr.opacity);
    ctx.font = `${isCinemaMinimal ? 400 : 500} ${px}px ${activeFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const maxW = W * 0.84;
    const measured = Math.min(maxW, ctx.measureText(text).width);
    const boxW = measured + padX * 2;
    const boxH = px * 1.24 + padY * 2;
    const cx = W / 2 + (tr.x / 100) * W;
    const defaultY = isCinemaMinimal ? 91.5 : 90.2;
    const cy = H * ((clip.textStyle?.yPercent ?? defaultY) / 100) + (tr.y / 100) * H;
    const defaultBg = isWindow && ct
      ? (isLightCanvas ? 'rgba(255, 255, 255, 0.86)' : 'rgba(10, 16, 26, 0.72)')
      : isCinemaMinimal
        ? 'transparent'
        : isEditorial
          ? 'rgba(12, 16, 24, 0.62)'
          : 'rgba(7, 26, 48, 0.86)';
    const bgColor = clip.textStyle?.bgColor ?? defaultBg;

    if (bgColor && bgColor !== 'transparent') {
      ctx.fillStyle = bgColor;
      ctx.beginPath();
      ctx.roundRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH, Math.max(6, px * 0.2));
      ctx.fill();
      if (isWindow && ct) {
        ctx.strokeStyle = ct.palette.accent;
        ctx.globalAlpha = Math.max(0, fade * tr.opacity * 0.45);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.globalAlpha = Math.max(0, fade * tr.opacity);
      }
    } else if (!isLightCanvas) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
      ctx.shadowBlur = Math.max(6, px * 0.35);
      ctx.shadowOffsetY = 2;
    }
    if (clip.textStyle?.strokeColor) {
      ctx.strokeStyle = clip.textStyle.strokeColor;
      ctx.lineWidth = Math.max(3, px * 0.14);
      ctx.lineJoin = 'round';
      ctx.strokeText(text, cx, cy + 1, maxW);
    } else if (isCinemaMinimal) {
      ctx.strokeStyle = 'rgba(8, 10, 14, 0.65)';
      ctx.lineWidth = Math.max(1.5, px * 0.06);
      ctx.lineJoin = 'round';
      ctx.strokeText(text, cx, cy + 1, maxW);
    }
    ctx.fillStyle = clip.textStyle?.color || (isWindow && ct ? ct.palette.ink : '#fcfaf6');
    ctx.fillText(text, cx, cy + 1, maxW);
    ctx.restore();
  }

  private drawMediaCover(
    ctx: CanvasRenderingContext2D,
    source: CanvasImageSource,
    sw: number,
    sh: number,
    dw: number,
    dh: number,
    contain: boolean,
    reframe?: { x: number; y: number },
  ) {
    const scale = contain ? Math.min(dw / sw, dh / sh) : Math.max(dw / sw, dh / sh);
    const rw = sw * scale;
    const rh = sh * scale;
    const fx = (reframe?.x ?? 50) / 100;
    const fy = (reframe?.y ?? 50) / 100;
    const dx = (dw - rw) * fx;
    const dy = (dh - rh) * fy;
    ctx.drawImage(source, dx, dy, rw, rh);
  }

  dispose() {
    this.pause();
    if (this.seamlessVideoEl) {
      this.seamlessVideoEl.pause();
      this.seamlessVideoEl.removeAttribute('src');
      this.seamlessVideoEl.load();
      this.seamlessVideoEl.remove();
      this.seamlessVideoEl = null;
      this.seamlessKey = null;
      this.seamlessReady = false;
    }
    for (const slots of this.videoSlots.values()) {
      for (const v of slots) {
        v.pause();
        v.removeAttribute('src');
        v.load();
        v.remove();
      }
    }
    this.videoSlots.clear();
    this.activeSlotBySrc.clear();
    this.standbyTargetBySrc.clear();
    if (this.videoHostEl) {
      this.videoHostEl.remove();
      this.videoHostEl = null;
    }
    this.imagePool.clear();
    this.canvasPlatePool.clear();
    this.thumbFallbackPool.clear();
    this.sfxBuffers.clear();
    void this.audioCtx?.close().catch(() => {});
    this.audioCtx = null;
  }
}
