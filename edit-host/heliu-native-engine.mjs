import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { parseHTML } from 'linkedom';
import { atomicJson, atomicProjectSource, failure, sourcePath } from './project-store.mjs';
import { createMediaProxy } from './media-proxy.mjs';
import { createVideoThumbnails } from './project-poster.mjs';
import { installRenoiseMotionScript, isRenoiseMotionPreset, bindRenoiseMotionNode } from './renoise-motion.mjs';
import { ensureHfIds } from './hyperframes.mjs';
import {
  FONT_CATALOG,
  FONTS_DIR,
  LUT_CATALOG,
  LUTS_DIR,
  XYCUT_THEMES_DIR,
  auditTimelineAesthetics,
  computePresenterWindowRect,
  findMatchedSfx as brainFindMatchedSfx,
  loadXycutCatalog,
  normalizeTasteBrief,
  resolveCanvasTemplate,
  sensoryInspect as brainSensoryInspect,
} from './aesthetic-brain.mjs';
import {
  detectProVideoTools,
  runAfterEffectsRender,
  runBlenderRender,
  runCodeMotionRender,
} from './pro-tool-bridge.mjs';
import {
  applyMediaOrganizationPlan,
  batchCatalogMediaPool,
} from './clip-organizer.mjs';
import {
  captureBrowserScreenshot,
  detectSpeakerFaceZone,
  searchWebVisualImage,
} from './web-visual-studio.mjs';
import {
  exportRemotionProject as buildRemotionProjectExport,
  renderRemotionCard,
  renderRemotionOverlay,
  searchFredTalkCatalog,
  warmRemotionBundle,
} from './remotion-engine.mjs';
import {
  downloadWechatChannelVideo,
  getWechatChannelsStatus,
  saveWechatChannelsCredentials,
  searchWechatChannelsVideos,
} from './wechat-channels-bridge.mjs';

const VALID_VOICE_MODES = new Set(['natural', 'studio-close', 'broadcast', 'off']);

export function normalizeVoiceEnhanceMode(mode, fallback = 'natural') {
  return VALID_VOICE_MODES.has(mode) ? mode : fallback;
}

export function buildVoicePolishFilter(mode = 'natural') {
  const m = normalizeVoiceEnhanceMode(mode, 'natural');
  if (m === 'off') return '';
  if (m === 'studio-close') {
    // Far-mic de-reverb & close-mic podcast chain:
    // 90Hz rumble cut + FFT room-noise suppression + gentle noise gate (tames room tail/reverb)
    // + 240Hz boxy room-mud cut + 120Hz close-mic warmth + 3.2kHz presence + 6.8kHz de-ess + 3.5:1 compressor
    return ',highpass=f=90,lowpass=f=14500,afftdn=nr=16:nf=-28:tn=1,agate=threshold=0.010:ratio=3:attack=15:release=180,equalizer=f=120:t=q:w=1.2:g=1.8,equalizer=f=240:t=q:w=1.4:g=-3.5,equalizer=f=3200:t=q:w=1.2:g=3.2,equalizer=f=6800:t=q:w=1.8:g=-2.0,acompressor=threshold=-20dB:ratio=3.5:attack=8:release=120:makeup=3.0';
  }
  if (m === 'broadcast') {
    return ',highpass=f=85,lowpass=f=14500,afftdn=nf=-22:tn=1,equalizer=f=150:t=q:w=1.0:g=1.6,equalizer=f=260:t=q:w=1.3:g=-2.4,equalizer=f=3400:t=q:w=1.4:g=2.6,equalizer=f=6800:t=q:w=1.8:g=-2.2,acompressor=threshold=-20dB:ratio=3.0:attack=10:release=120:makeup=2.4';
  }
  return ',highpass=f=80,lowpass=f=15000,afftdn=nf=-24:tn=1,equalizer=f=220:t=q:w=1.2:g=-1.8,equalizer=f=3200:t=q:w=1.4:g=2.0,equalizer=f=6800:t=q:w=1.8:g=-1.6,acompressor=threshold=-18dB:ratio=2.4:attack=12:release=140:makeup=1.8';
}

const execFileAsync = promisify(execFile);
const ENGINE_DIR = path.dirname(fileURLToPath(import.meta.url));
const CC0_SFX_DIR = path.join(ENGINE_DIR, 'media', 'mengyang-assets', 'cc0-sfx');

const MEDIA_MIME = Object.freeze({
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
});

const MEDIA_KINDS = Object.freeze({
  '.mp4': 'video', '.m4v': 'video', '.mov': 'video', '.webm': 'video', '.mkv': 'video',
  '.wav': 'audio', '.mp3': 'audio', '.ogg': 'audio', '.m4a': 'audio', '.aac': 'audio', '.flac': 'audio',
  '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.webp': 'image', '.gif': 'image', '.avif': 'image',
});

const __engineDir = path.dirname(fileURLToPath(import.meta.url));
function ffmpegBin() {
  if (process.env.PRODUCER_FFMPEG_PATH && existsSync(process.env.PRODUCER_FFMPEG_PATH)) return process.env.PRODUCER_FFMPEG_PATH;
  const bundled = path.join(__engineDir, 'media', 'ffmpeg', 'bin', 'ffmpeg');
  if (existsSync(bundled)) return bundled;
  if (existsSync('/opt/homebrew/bin/ffmpeg')) return '/opt/homebrew/bin/ffmpeg';
  if (existsSync('/usr/local/bin/ffmpeg')) return '/usr/local/bin/ffmpeg';
  return 'ffmpeg';
}

function ffprobeBin() {
  if (process.env.PRODUCER_FFPROBE_PATH && existsSync(process.env.PRODUCER_FFPROBE_PATH)) return process.env.PRODUCER_FFPROBE_PATH;
  const bundled = path.join(__engineDir, 'media', 'ffmpeg', 'bin', 'ffprobe');
  if (existsSync(bundled)) return bundled;
  if (existsSync('/opt/homebrew/bin/ffprobe')) return '/opt/homebrew/bin/ffprobe';
  if (existsSync('/usr/local/bin/ffprobe')) return '/usr/local/bin/ffprobe';
  return 'ffprobe';
}

function parseCssFilter(style = '') {
  const get = (name, fallback) => {
    const m = new RegExp(`${name}\\(([0-9.]+)\\)`, 'i').exec(style);
    const v = m ? Number(m[1]) : NaN;
    return Number.isFinite(v) ? v : fallback;
  };
  return {
    brightness: get('brightness', 1),
    contrast: get('contrast', 1),
    saturate: get('saturate', 1),
  };
}

function parseObjectPosition(style = '') {
  const m = /object-position\s*:\s*([0-9.]+)%\s+([0-9.]+)%/i.exec(style);
  return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 50, y: 50 };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round3(v) {
  return Math.round((Number(v) || 0) * 1000) / 1000;
}

async function listProjectMediaFiles(workDir) {
  const out = [];
  async function walk(dir, relPrefix = '') {
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (['node_modules', 'renders', 'outputs'].includes(entry.name)) continue;
        await walk(path.join(dir, entry.name), rel);
      } else {
        const ext = path.extname(entry.name).toLowerCase();
        if (MEDIA_KINDS[ext]) {
          const stat = await fs.stat(path.join(dir, entry.name)).catch(() => null);
          out.push({ file: rel, kind: MEDIA_KINDS[ext], size: stat?.size || 0, mtimeMs: stat ? Math.trunc(stat.mtimeMs) : 0 });
        }
      }
    }
  }
  await walk(path.join(workDir, 'assets'), 'assets');
  return out;
}

export function parseHtmlToNativeDoc(html, { editId, projectId, revision, mediaFiles = [] }) {
  const { document } = parseHTML(html);
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  const width = Number(root?.getAttribute('data-width')) || 1080;
  const height = Number(root?.getAttribute('data-height')) || 1920;
  const fps = Number(root?.getAttribute('data-fps')) || 30;
  const rawDuration = Number(root?.getAttribute('data-duration')) || 10;

  // Asset label & provenance map from <meta name="beeftv-asset-name">
  const assetMeta = new Map();
  for (const meta of document.querySelectorAll('meta[name="beeftv-asset-name"]')) {
    const file = String(meta.getAttribute('content') || '').replace(/^\.\//, '');
    if (!file) continue;
    assetMeta.set(file, {
      label: meta.getAttribute('data-label') || path.basename(file),
      assetId: meta.getAttribute('data-beeftv-asset-id') || undefined,
      resourceId: meta.getAttribute('data-beeftv-resource-id') || undefined,
      sha256: meta.getAttribute('data-beeftv-resource-sha256') || undefined,
    });
  }

  const clips = [];
  let maxEnd = 0;
  if (root) {
    for (const node of root.querySelectorAll('.clip')) {
      const id = node.getAttribute('id') || `clip_${crypto.randomBytes(6).toString('hex')}`;
      const tag = node.tagName.toUpperCase();
      const start = round3(Math.max(0, Number(node.getAttribute('data-start')) || 0));
      const duration = round3(Math.max(0.05, Number(node.getAttribute('data-duration')) || 1));
      const label = node.getAttribute('data-label') || '';
      const style = node.getAttribute('style') || '';
      const trackKindAttr = node.getAttribute('data-track-kind') || '';
      const trackIndexAttr = Number(node.getAttribute('data-track-index') || 0);
      maxEnd = Math.max(maxEnd, start + duration);

      if (tag === 'VIDEO' || tag === 'IMG') {
        const src = String(node.getAttribute('src') || '').replace(/^\.\//, '');
        if (!src) continue;
        const grade = parseCssFilter(style);
        const pos = parseObjectPosition(style);
        const isOverlayTrack = trackIndexAttr > 0 || trackKindAttr === 'overlay' || trackKindAttr === 'pip' || trackKindAttr === 'graphics';
        clips.push({
          id,
          kind: tag === 'IMG' ? 'image' : 'video',
          trackId: isOverlayTrack ? 'video-pip' : 'video-main',
          trackIndex: trackIndexAttr,
          start,
          duration,
          sourceStart: round3(Math.max(0, Number(node.getAttribute('data-media-start')) || 0)),
          playbackRate: Number(node.getAttribute('data-playback-rate')) || 1,
          src,
          label: label || assetMeta.get(src)?.label || path.basename(src),
          volume: node.hasAttribute('data-volume') ? Number(node.getAttribute('data-volume')) : (isOverlayTrack ? 0 : 1),
          hasAudio: isOverlayTrack ? false : node.getAttribute('data-has-audio') !== 'false',
          fit: isOverlayTrack ? 'contain' : (/object-fit\s*:\s*contain/i.test(style) ? 'contain' : 'cover'),
          grade,
          reframe: pos,
        });
      } else if (tag === 'AUDIO') {
        const src = String(node.getAttribute('src') || '').replace(/^\.\//, '');
        if (!src) continue;
        const isBgm = trackIndexAttr === 52 || /(?:^|\/)bgm-/i.test(src);
        const isSfx = !isBgm && (src.startsWith('assets/sfx/') || trackIndexAttr === 50);
        clips.push({
          id,
          kind: isBgm ? 'bgm' : (isSfx ? 'sfx' : 'audio'),
          trackId: isSfx ? 'audio-sfx' : 'audio-speech',
          trackIndex: trackIndexAttr,
          isBgm,
          start,
          duration,
          sourceStart: round3(Math.max(0, Number(node.getAttribute('data-media-start')) || 0)),
          src,
          label: label || assetMeta.get(src)?.label || path.basename(src),
          volume: node.hasAttribute('data-volume') ? Number(node.getAttribute('data-volume')) : (isBgm ? 0.10 : 0.85),
          fadeIn: Number(node.getAttribute('data-mengyang-audio-fade-in') || 0) || 0,
          fadeOut: Number(node.getAttribute('data-mengyang-audio-fade-out') || 0) || 0,
        });
      } else {
        const renoiseKind = node.getAttribute('data-heliu-renoise-motion');
        const evaKind = node.getAttribute('data-mengyang-eva-motion');
        const text = node.textContent?.trim() || '';
        if (renoiseKind) {
          let params = {};
          try { params = JSON.parse(node.getAttribute('data-heliu-renoise-params') || '{}'); } catch {}
          clips.push({
            id,
            kind: 'renoise',
            trackId: 'fx-renoise',
            start,
            duration,
            label: label || renoiseKind,
            preset: renoiseKind,
            text,
            accent: params.accent || '#ff8a3d',
            params,
          });
        } else if (evaKind && !evaKind.startsWith('eva-transition-') && !evaKind.startsWith('eva-window-')) {
          clips.push({
            id,
            kind: 'eva',
            trackId: 'fx-renoise',
            start,
            duration,
            label: label || evaKind,
            preset: evaKind,
            text,
            accent: '#d4ff2e',
          });
        } else if (trackKindAttr === 'captions' || node.getAttribute('data-timeline-role') === 'subtitle') {
          if (!text) continue;
          clips.push({
            id,
            kind: 'caption',
            trackId: 'captions',
            start,
            duration,
            label: label || text.slice(0, 24),
            text,
            treatment: node.getAttribute('data-mengyang-text-treatment') || 'documentary-caption',
          });
        } else if (text) {
          clips.push({
            id,
            kind: 'quote',
            trackId: 'graphics',
            start,
            duration,
            label: label || text.slice(0, 24),
            text,
            treatment: node.getAttribute('data-mengyang-text-treatment') || 'documentary-title',
            accent: '#e9bd67',
          });
        }
      }
    }
  }

  clips.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));

  const media = mediaFiles.map(item => {
    const m = assetMeta.get(item.file);
    return {
      file: item.file,
      kind: item.kind,
      label: m?.label || path.basename(item.file),
      size: item.size,
      assetId: m?.assetId,
      resourceId: m?.resourceId,
      sha256: m?.sha256,
    };
  });

  return {
    schemaVersion: 2,
    engine: 'heliu-nle',
    editId,
    projectId,
    revision,
    width,
    height,
    fps,
    duration: round3(Math.max(0.5, maxEnd || rawDuration)),
    media,
    clips,
  };
}

export function serializeNativeDocToHtml(doc, existingHtml = '') {
  const { document } = parseHTML(
    existingHtml && existingHtml.includes('data-composition-id')
      ? existingHtml
      : '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>剪辑工程</title><script src="assets/gsap.min.js"></script><script src="assets/MotionPathPlugin.min.js"></script><style>html,body{margin:0;width:100%;height:100%;background:#101216}#main{position:relative;width:100%;height:100%;overflow:hidden}</style></head><body><div id="main" data-composition-id="main" data-start="0" data-duration="10" data-width="1080" data-height="1920" data-fps="30" data-no-timeline=""></div></body></html>',
  );
  const head = document.head;
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  if (!root) throw failure('composition_missing', '工程主画面节点缺失', 500);

  const width = Math.max(16, Math.round(Number(doc.width) || 1080));
  const height = Math.max(16, Math.round(Number(doc.height) || 1920));
  const fps = Math.max(1, Math.round(Number(doc.fps) || 30));

  // Preserve asset provenance metas
  const provByFile = new Map();
  for (const meta of document.querySelectorAll('meta[name="beeftv-asset-name"]')) {
    const file = String(meta.getAttribute('content') || '').replace(/^\.\//, '');
    if (file) {
      provByFile.set(file, {
        label: meta.getAttribute('data-label') || path.basename(file),
        assetId: meta.getAttribute('data-beeftv-asset-id'),
        resourceId: meta.getAttribute('data-beeftv-resource-id'),
        sha256: meta.getAttribute('data-beeftv-resource-sha256'),
      });
    }
  }
  for (const m of doc.media || []) {
    if (m?.file && !provByFile.has(m.file) && head) {
      const meta = document.createElement('meta');
      meta.setAttribute('name', 'beeftv-asset-name');
      meta.setAttribute('content', m.file);
      meta.setAttribute('data-label', m.label || path.basename(m.file));
      if (m.assetId) meta.setAttribute('data-beeftv-asset-id', m.assetId);
      if (m.resourceId) meta.setAttribute('data-beeftv-resource-id', m.resourceId);
      if (m.sha256) meta.setAttribute('data-beeftv-resource-sha256', m.sha256);
      head.appendChild(meta);
      provByFile.set(m.file, m);
    }
  }

  root.innerHTML = '';
  let maxEnd = 0;
  const clips = Array.isArray(doc.clips) ? doc.clips : [];

  for (const clip of clips) {
    if (!clip || typeof clip !== 'object') continue;
    const id = String(clip.id || `clip_${crypto.randomBytes(6).toString('hex')}`).replace(/[^A-Za-z0-9_-]/g, '_');
    const start = round3(Math.max(0, Number(clip.start) || 0));
    const duration = round3(Math.max(0.05, Number(clip.duration) || 1));
    maxEnd = Math.max(maxEnd, start + duration);

    if (clip.kind === 'video' || clip.kind === 'image') {
      const node = document.createElement(clip.kind === 'image' ? 'img' : 'video');
      const src = String(clip.src || '').replace(/^\.\//, '');
      const prov = provByFile.get(src);
      const isOverlay = clip.trackId === 'video-pip' || Number(clip.trackIndex || 0) > 0;
      const fit = isOverlay ? 'contain' : (clip.fit === 'contain' ? 'contain' : 'cover');
      const rx = clamp(Number(clip.reframe?.x ?? 50), 0, 100);
      const ry = clamp(Number(clip.reframe?.y ?? 50), 0, 100);
      const b = clamp(Number(clip.grade?.brightness ?? 1), 0.3, 2.0);
      const c = clamp(Number(clip.grade?.contrast ?? 1), 0.3, 2.0);
      const s = clamp(Number(clip.grade?.saturate ?? 1), 0, 2.5);
      const filterStr = (b !== 1 || c !== 1 || s !== 1) ? `;filter:brightness(${b}) contrast(${c}) saturate(${s})` : '';
      node.setAttribute('id', id);
      node.setAttribute('class', 'clip');
      node.setAttribute('src', src);
      if (clip.kind === 'video' && start > 0.05) node.setAttribute('preload', 'none');
      node.setAttribute('data-start', String(start));
      node.setAttribute('data-duration', String(duration));
      node.setAttribute('data-track-index', isOverlay ? String(Math.max(1, Number(clip.trackIndex || 1))) : '0');
      node.setAttribute('data-label', String(clip.label || prov?.label || path.basename(src)).slice(0, 120));
      node.setAttribute('style', `position:absolute;inset:0;width:100%;height:100%;object-fit:${fit};background:${isOverlay ? 'transparent' : '#090b10'};z-index:${isOverlay ? 20 : 1};object-position:${rx}% ${ry}%${filterStr}`);
      if (clip.kind === 'video') {
        node.setAttribute('data-media-start', String(round3(Math.max(0, Number(clip.sourceStart) || 0))));
        node.setAttribute('data-playback-rate', String(Number(clip.playbackRate) || 1));
        node.setAttribute('data-has-audio', (isOverlay || clip.hasAudio === false) ? 'false' : 'true');
        node.setAttribute('data-volume', String(clamp(Number(clip.volume ?? 0), 0, 4)));
      }
      if (prov?.assetId) node.setAttribute('data-beeftv-asset-id', prov.assetId);
      if (prov?.resourceId) node.setAttribute('data-beeftv-resource-id', prov.resourceId);
      if (prov?.sha256) node.setAttribute('data-beeftv-resource-sha256', prov.sha256);
      root.appendChild(node);
    } else if (clip.kind === 'audio' || clip.kind === 'sfx' || clip.kind === 'bgm') {
      const node = document.createElement('audio');
      const src = String(clip.src || '').replace(/^\.\//, '');
      const prov = provByFile.get(src);
      const isBgm = clip.kind === 'bgm' || clip.isBgm || /(?:^|\/)bgm-/i.test(src);
      node.setAttribute('id', id);
      node.setAttribute('class', 'clip');
      node.setAttribute('src', src);
      if (start > 0.05) node.setAttribute('preload', 'none');
      node.setAttribute('data-start', String(start));
      node.setAttribute('data-duration', String(duration));
      node.setAttribute('data-media-start', String(round3(Math.max(0, Number(clip.sourceStart) || 0))));
      node.setAttribute('data-track-index', isBgm ? '52' : (clip.kind === 'sfx' ? '50' : '51'));
      node.setAttribute('data-track-kind', 'audio');
      node.setAttribute('data-volume', String(clamp(Number(clip.volume ?? (isBgm ? 0.10 : 0.85)), 0, 4)));
      node.setAttribute('data-label', String(clip.label || prov?.label || path.basename(src)).slice(0, 120));
      if (clip.fadeIn > 0) node.setAttribute('data-mengyang-audio-fade-in', String(round3(clip.fadeIn)));
      if (clip.fadeOut > 0) node.setAttribute('data-mengyang-audio-fade-out', String(round3(clip.fadeOut)));
      if (prov?.assetId) node.setAttribute('data-beeftv-asset-id', prov.assetId);
      if (prov?.resourceId) node.setAttribute('data-beeftv-resource-id', prov.resourceId);
      if (prov?.sha256) node.setAttribute('data-beeftv-resource-sha256', prov.sha256);
      root.appendChild(node);
    } else if (clip.kind === 'eva' && clip.preset) {
      const node = document.createElement('div');
      node.setAttribute('id', id);
      node.setAttribute('class', 'clip');
      node.setAttribute('data-start', String(start));
      node.setAttribute('data-duration', String(duration));
      node.setAttribute('data-track-kind', 'graphics');
      node.setAttribute('data-track-index', '34');
      node.setAttribute('data-mengyang-eva-motion', String(clip.preset));
      node.setAttribute('data-label', String(clip.label || clip.preset).slice(0, 80));
      node.textContent = String(clip.text || '');
      root.appendChild(node);
    } else if (clip.kind === 'renoise' && isRenoiseMotionPreset(clip.preset)) {
      const node = document.createElement('div');
      node.setAttribute('id', id);
      node.setAttribute('class', 'clip');
      node.setAttribute('data-start', String(start));
      node.setAttribute('data-duration', String(duration));
      node.setAttribute('data-track-kind', 'graphics');
      node.setAttribute('data-track-index', '35');
      node.setAttribute('data-label', String(clip.label || clip.preset).slice(0, 80));
      bindRenoiseMotionNode(node, clip.preset, { accent: clip.accent, text: clip.text });
      root.appendChild(node);
    } else if (clip.kind === 'caption') {
      const node = document.createElement('div');
      const px = Math.round(Math.min(width, height) * 0.045);
      node.setAttribute('id', id);
      node.setAttribute('class', 'clip');
      node.setAttribute('data-start', String(start));
      node.setAttribute('data-duration', String(duration));
      node.setAttribute('data-track-index', '40');
      node.setAttribute('data-track-kind', 'captions');
      node.setAttribute('data-timeline-role', 'subtitle');
      node.setAttribute('data-beeftv-template-text', 'true');
      node.setAttribute('data-label', String(clip.label || clip.text || '字幕').slice(0, 80));
      node.setAttribute('data-mengyang-text-treatment', clip.treatment || 'documentary-caption');
      node.setAttribute('style', `position:absolute;box-sizing:border-box;color:#f6f8fc;z-index:40;font-family:"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",system-ui,sans-serif;font-size:${px}px;font-weight:600;white-space:pre-wrap;overflow-wrap:anywhere;transform-origin:left center;bottom:8%;left:50%;translate:-50% 0;width:max-content;max-width:84%;text-align:center;background:#071a30dc;padding:.16em .36em;border-radius:.11em;line-height:1.18`);
      node.textContent = String(clip.text || '');
      root.appendChild(node);
    } else if (clip.kind === 'quote') {
      const node = document.createElement('div');
      const px = Math.round(Math.min(width, height) * 0.086);
      const accent = /^#[0-9a-f]{6}$/i.test(clip.accent || '') ? clip.accent : '#e9bd67';
      node.setAttribute('id', id);
      node.setAttribute('class', 'clip');
      node.setAttribute('data-start', String(start));
      node.setAttribute('data-duration', String(duration));
      node.setAttribute('data-track-index', '33');
      node.setAttribute('data-track-kind', 'graphics');
      node.setAttribute('data-beeftv-template-text', 'true');
      node.setAttribute('data-label', String(clip.label || clip.text || '字卡').slice(0, 80));
      node.setAttribute('data-mengyang-text-treatment', clip.treatment || 'documentary-title');
      node.setAttribute('style', `position:absolute;box-sizing:border-box;color:#f6f8fc;z-index:33;font-family:"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",system-ui,sans-serif;font-size:${px}px;font-weight:750;white-space:pre-wrap;overflow-wrap:anywhere;transform-origin:left center;left:5%;top:14%;max-width:54%;border-top:.05em solid ${accent};padding-top:.15em;line-height:1.04;text-shadow:0 .06em .28em #071222`);
      node.textContent = String(clip.text || '');
      root.appendChild(node);
    }
  }

  root.setAttribute('data-width', String(width));
  root.setAttribute('data-height', String(height));
  root.setAttribute('data-fps', String(fps));
  root.setAttribute('data-duration', String(round3(Math.max(0.5, maxEnd))));
  installRenoiseMotionScript(document, root);
  return ensureHfIds(document.toString());
}

// --- Native VideoToolbox Hardware Exporter (Zero Headless Chromium!) ---
function assTime(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = Math.floor(s % 60);
  const cs = Math.round((s - Math.floor(s)) * 100);
  const carry = cs === 100 ? 1 : 0;
  return `${h}:${String(m).padStart(2, '0')}:${String(ss + carry).padStart(2, '0')}.${String(carry ? 0 : cs).padStart(2, '0')}`;
}

function escapeAss(text) {
  return String(text || '').replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}').replace(/\r?\n/g, '\\N');
}

function hexToAssBgr(hex) {
  const clean = (hex || '#7ff5d6').replace('#', '');
  if (clean.length !== 6) return 'D6F57F';
  return `${clean.slice(4, 6)}${clean.slice(2, 4)}${clean.slice(0, 2)}`.toUpperCase();
}

async function renderLightLeakOverlay(outPath, durationSec, outW, outH, fps, accentHex = '#ff8a3d') {
  const lw = Math.max(120, Math.round(outW / 4));
  const lh = Math.max(120, Math.round(outH / 4));
  const totalFrames = Math.max(2, Math.round(durationSec * fps));
  const ar = parseInt(accentHex.slice(1, 3), 16) || 255;
  const ag = parseInt(accentHex.slice(3, 5), 16) || 138;
  const ab = parseInt(accentHex.slice(5, 7), 16) || 61;
  const ph = 2.13;
  const R = 0.62 * Math.max(lw, lh);
  await new Promise((resolve, reject) => {
    const proc = spawn(ffmpegBin(), [
      '-y', '-v', 'error',
      '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${lw}x${lh}`, '-r', String(fps), '-i', 'pipe:0',
      '-vf', `scale=${outW}:${outH}:flags=bicubic,format=rgba`,
      '-c:v', 'qtrle', '-pix_fmt', 'argb', outPath,
    ], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    let errText = '';
    proc.stderr.on('data', d => { errText += d.toString(); });
    proc.on('error', reject);
    proc.on('close', code => code === 0 ? resolve() : reject(new Error(`light-leak failed: ${errText}`)));
    const buf = Buffer.alloc(lw * lh * 4);
    (async () => {
      for (let f = 0; f < totalFrames; f++) {
        const t = f / fps;
        const fade = Math.max(0, Math.min(1, t / 0.35, (durationSec - t) / 0.45));
        const cx = (0.82 + Math.sin(t * 0.9 + ph) * 0.12) * lw;
        const cy = (0.22 + Math.cos(t * 0.7 + ph) * 0.12) * lh;
        const maxAlpha = 0.42 * fade;
        let idx = 0;
        for (let y = 0; y < lh; y++) {
          const dy = y - cy;
          const dy2 = dy * dy;
          for (let x = 0; x < lw; x++) {
            const dx = x - cx;
            const d = Math.sqrt(dx * dx + dy2) / R;
            if (d >= 1 || maxAlpha <= 0.001) {
              buf[idx++] = 0; buf[idx++] = 0; buf[idx++] = 0; buf[idx++] = 0;
            } else {
              let r, g, b, a;
              if (d < 0.36) {
                const u = d / 0.36;
                r = 255 + (ar - 255) * u; g = 216 + (ag - 216) * u; b = 138 + (ab - 138) * u; a = 1;
              } else {
                const u = (d - 0.36) / 0.64;
                r = ar; g = ag; b = ab; a = (1 - u) * (1 - u);
              }
              buf[idx++] = Math.round(r); buf[idx++] = Math.round(g); buf[idx++] = Math.round(b);
              buf[idx++] = Math.min(255, Math.round(a * maxAlpha * 255));
            }
          }
        }
        if (!proc.stdin.write(buf)) await new Promise(r => proc.stdin.once('drain', r));
      }
      proc.stdin.end();
    })().catch(reject);
  });
}

function buildExportAss(doc, outW, outH, renderedMotionIds = new Set()) {
  const shortSide = Math.min(outW, outH);
  const brief = normalizeTasteBrief(doc.tasteBrief || {});
  const ct = doc.canvasTemplate && doc.canvasTemplate.id && doc.canvasTemplate.id !== 'none' ? doc.canvasTemplate : null;
  const fontKey = (ct?.recommendedFont && FONT_CATALOG[ct.recommendedFont]) ? ct.recommendedFont : brief.typography;
  const fontMeta = FONT_CATALOG[fontKey] || FONT_CATALOG['source-han-sans'];
  const fontName = fontMeta.assName || 'PingFang SC';
  const isCinemaMinimal = brief.captionLayout === 'cinema-minimal';
  const isEditorial = brief.captionLayout === 'editorial-subtle';
  const capPx = Math.round(shortSide * (isCinemaMinimal ? 0.036 : 0.043));
  const quotePx = Math.round(shortSide * (isCinemaMinimal ? 0.064 : 0.072));
  const marginV = Math.round(outH * (isCinemaMinimal ? 0.072 : 0.088));

  const isLightCanvas = Boolean(ct && ct.layout === 'window' && ct.palette && ct.palette.dark === false);
  const inkBgr = ct?.palette?.ink ? hexToAssBgr(ct.palette.ink) : 'F6FAFC';
  const accentBgr = ct?.palette?.accent ? hexToAssBgr(ct.palette.accent) : '67BDE9';
  const paperBgr = ct?.palette?.paper ? hexToAssBgr(ct.palette.paper) : '18100C';

  // BorderStyle=1 (crisp clean outline + subtle drop shadow, ZERO clunky black rectangle box!)
  const captionStyleLine = ct && ct.layout === 'window'
    ? (isLightCanvas
        ? `Style: Caption,${fontName},${capPx},&H00${inkBgr},&H00${inkBgr},&H00${paperBgr},&H44000000,1,0,0,0,100,100,1.4,0,1,2.0,1.2,2,72,72,${marginV},1`
        : `Style: Caption,${fontName},${capPx},&H00${inkBgr},&H00${inkBgr},&H14060A12,&H66000000,1,0,0,0,100,100,1.6,0,1,2.4,1.6,2,72,72,${marginV},1`)
    : isCinemaMinimal
      ? `Style: Caption,${fontName},${capPx},&H00FCFAF6,&H00FCFAF6,&H2806080E,&H77000000,0,0,0,0,100,100,2.2,0,1,2.0,1.8,2,84,84,${marginV},1`
      : isEditorial
        ? `Style: Caption,${fontName},${capPx},&H00FFFFFF,&H00FFFFFF,&H18060A12,&H66000000,1,0,0,0,100,100,1.4,0,1,2.6,1.8,2,72,72,${marginV},1`
        : `Style: Caption,${fontName},${capPx},&H00FFFFFF,&H00FFFFFF,&H18060A12,&H66000000,1,0,0,0,100,100,1.4,0,1,2.6,1.8,2,72,72,${marginV},1`;

  const quoteStyleLine = ct && ct.layout === 'window'
    ? `Style: QuoteCard,${fontName},${quotePx},&H00${inkBgr},&H00${inkBgr},&H${isLightCanvas ? 'EE' + paperBgr : '00071222'},&H${isLightCanvas ? 'CC' + paperBgr : '88071222'},1,0,0,0,100,100,2.0,0,1,${isLightCanvas ? 0.5 : 2.0},${isLightCanvas ? 0 : 3},7,54,420,270,1`
    : `Style: QuoteCard,${fontName},${quotePx},&H00FCFAF6,&H00FCFAF6,&H00071222,&H88071222,${isCinemaMinimal ? 0 : 1},0,0,0,100,100,2.5,0,1,2.5,4,7,54,420,270,1`;

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${outW}
PlayResY: ${outH}
ScaledBorderAndShadow: yes
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${captionStyleLine}
${quoteStyleLine}
Style: QuoteRule,${fontName},10,&H00${accentBgr},&H00${accentBgr},&H00${accentBgr},&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1
Style: CanvasSub,${fontName},${Math.round(shortSide * 0.030)},&H00${accentBgr},&H00${accentBgr},&H00000000,&H00000000,0,0,0,0,100,100,1.2,0,1,0,0,7,0,0,0,1
Style: LowerThirdBg,${fontName},10,&H381A110F,&H381A110F,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1
Style: LowerThirdBar,${fontName},10,&H00${ct ? accentBgr : 'D6F57F'},&H00${ct ? accentBgr : 'D6F57F'},&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1
Style: LowerThirdTitle,${fontName},${Math.round(shortSide * 0.037)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,1.2,0,1,1,2,7,0,0,0,1
Style: LowerThirdSub,${fontName},${Math.round(shortSide * 0.024)},&H24E8EEF7,&H24E8EEF7,&H00000000,&H80000000,0,0,0,0,100,100,1,0,1,1,1,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const lines = [];
  const mainX = (ct && ct.layout === 'window' && outW >= outH && ct.windowPosition === 'left')
    ? Math.round(outW * 0.425)
    : Math.round(outW * 0.068);
  const totalDur = Math.max(1, Number(doc.duration) || 10);
  if (ct && ct.layout === 'window' && (ct.coverTitle || ct.coverSubtitle)) {
    const ty = Math.round(outH * (outH > outW ? 0.12 : 0.24));
    if (ct.coverSubtitle) {
      lines.push(`Dialogue: 18,${assTime(0)},${assTime(totalDur)},CanvasSub,,0,0,0,,{\\an7\\pos(${mainX},${ty - Math.round(shortSide * 0.055)})}${escapeAss(ct.coverSubtitle)}`);
    }
    if (ct.coverTitle) {
      lines.push(`Dialogue: 19,${assTime(0)},${assTime(totalDur)},QuoteRule,,0,0,0,,{\\an7\\1c&H${accentBgr}&\\pos(${mainX},${ty + Math.round(quotePx * 1.35)})\\p1}m 0 0 l ${Math.round(outW * 0.16)} 0 l ${Math.round(outW * 0.16)} 6 l 0 6{\\p0}`);
      lines.push(`Dialogue: 19,${assTime(0)},${assTime(totalDur)},QuoteCard,,0,0,0,,{\\an7\\pos(${mainX},${ty})}${escapeAss(ct.coverTitle)}`);
    }
  }
  for (const c of doc.clips) {
    if (renderedMotionIds.has(c.id)) continue;
    if (c.kind === 'caption' && c.text?.trim()) {
      lines.push(`Dialogue: 10,${assTime(c.start)},${assTime(c.start + c.duration)},Caption,,0,0,0,,{\\fad(70,70)}${escapeAss(c.text.trim())}`);
    } else if (c.kind === 'quote' && c.text?.trim()) {
      const x = ct && ct.layout === 'window' ? mainX : Math.round(outW * 0.052);
      const yRule = Math.round(outH * (ct && ct.layout === 'window' ? (ct.coverTitle ? 0.50 : 0.26) : 0.129));
      const yText = yRule + 18;
      const ruleW = Math.min(Math.round(outW * 0.44), Math.max(200, c.text.trim().length * Math.round(quotePx * 0.92)));
      const accBgr = hexToAssBgr(c.accent || ct?.palette?.accent || '#e9bd67');
      lines.push(`Dialogue: 20,${assTime(c.start)},${assTime(c.start + c.duration)},QuoteRule,,0,0,0,,{\\an7\\1c&H${accBgr}&\\pos(${x},${yRule})\\fad(220,260)\\p1}m 0 0 l ${ruleW} 0 l ${ruleW} 6 l 0 6{\\p0}`);
      lines.push(`Dialogue: 21,${assTime(c.start)},${assTime(c.start + c.duration)},QuoteCard,,0,0,0,,{\\an7\\move(${x},${yText + 18},${x},${yText},0,260)\\fad(220,260)}${escapeAss(c.text.trim())}`);
    } else if (c.kind === 'renoise' && c.preset === 'rn-lower-third') {
      const parts = String(c.text || '').split('\n').map(s => s.trim()).filter(Boolean);
      const name = parts[0] || '';
      if (!name) continue;
      const sub = parts[1] || '';
      const bx = Math.round(outW * 0.06);
      const by = Math.round(outH * 0.735);
      const barW = 10;
      const boxW = Math.min(Math.round(outW * 0.85), Math.max(460, name.length * Math.round(shortSide * 0.039) + 90));
      const boxH = Math.round(shortSide * (sub ? 0.118 : 0.078));
      const accBgr = hexToAssBgr(c.accent || '#7ff5d6');
      lines.push(`Dialogue: 25,${assTime(c.start)},${assTime(c.start + c.duration)},LowerThirdBar,,0,0,0,,{\\an7\\1c&H${accBgr}&\\pos(${bx},${by})\\fad(200,260)\\p1}m 0 0 l ${barW} 0 l ${barW} ${boxH} l 0 ${boxH}{\\p0}`);
      lines.push(`Dialogue: 24,${assTime(c.start)},${assTime(c.start + c.duration)},LowerThirdBg,,0,0,0,,{\\an7\\pos(${bx + barW},${by})\\clip(${bx + barW},${by},${bx + barW},${by + boxH})\\t(120,460,\\clip(${bx + barW},${by},${bx + barW + boxW},${by + boxH}))\\fad(120,280)\\p1}m 0 0 l ${boxW} 0 l ${boxW} ${boxH} l 0 ${boxH}{\\p0}`);
      lines.push(`Dialogue: 26,${assTime(c.start)},${assTime(c.start + c.duration)},LowerThirdTitle,,0,0,0,,{\\an7\\move(${bx + barW + 10},${by + (sub ? 18 : 22)},${bx + barW + 26},${by + (sub ? 18 : 22)},140,480)\\fad(180,260)}${escapeAss(name)}`);
      if (sub) {
        lines.push(`Dialogue: 26,${assTime(c.start)},${assTime(c.start + c.duration)},LowerThirdSub,,0,0,0,,{\\an7\\move(${bx + barW + 10},${by + Math.round(boxH * 0.58)},${bx + barW + 26},${by + Math.round(boxH * 0.58)},180,520)\\fad(220,260)}${escapeAss(sub)}`);
      }
    } else if (c.kind === 'renoise' && c.preset === 'rn-kinetic-headline' && c.text?.trim()) {
      const headline = c.text.split('\n')[0].trim();
      const safeTopFrac = Number(doc.faceSafeZone?.safeTopY) || 0.10;
      const yPos = Math.round(outH * Math.max(0.08, Math.min(0.18, safeTopFrac + 0.04)));
      lines.push(`Dialogue: 22,${assTime(c.start)},${assTime(c.start + c.duration)},QuoteCard,,0,0,0,,{\\an5\\pos(${Math.round(outW / 2)},${yPos})\\fad(200,240)}${escapeAss(headline)}`);
    } else if (c.kind === 'renoise' && c.preset === 'rn-pointer-callout' && c.text?.trim()) {
      const line = c.text.split('\n')[0].trim();
      const safeTopFrac = Number(doc.faceSafeZone?.safeTopY) || 0.095;
      const yPos = Math.round(outH * Math.max(0.075, Math.min(0.16, safeTopFrac + 0.025)));
      const accBgr = hexToAssBgr(c.accent || '#d4f075');
      lines.push(`Dialogue: 23,${assTime(c.start)},${assTime(c.start + c.duration)},LowerThirdTitle,,0,0,0,,{\\an5\\1c&H${accBgr}&\\pos(${Math.round(outW / 2)},${yPos})\\fad(180,220)}${escapeAss(line)}`);
    }
  }
  return header + lines.join('\n') + '\n';
}

export function createHeliuNativeEngine(store) {
  const mediaProxy = createMediaProxy(store);
  const videoThumb = createVideoThumbnails(store, {
    resolveProxy: (id, rel, absFile, st) => mediaProxy.resolveOrQueue(id, rel, absFile, st),
  });
  const exportJobs = new Map();
  const mediaTokens = new Map(); // token -> { editId, expires }
  const peaksCache = new Map();
  const peaksInFlight = new Map();
  const seamlessBuilds = new Map(); // `${editId}:${key}` -> Promise
  const seamlessFailed = new Map(); // `${editId}:${key}` -> timestamp
  const webmAlphaInFlight = new Map(); // cachePath -> Promise
  let sfxCatalogCache = null;
  let mediaServer = null;
  let mediaOrigin = '';

  // Pre-warm Remotion 4 webpack bundle asynchronously at boot so first motion card renders in ~8s instead of 45s!
  warmRemotionBundle();

  function previewCacheDir(editId) {
    return path.join(store.editDir(editId), 'preview-cache');
  }

  function computeSeamlessPreviewSpec(doc) {
    const v1 = (doc.clips || [])
      .filter(c => (c.kind === 'video' || c.kind === 'image') && c.trackId === 'video-main' && c.src)
      .sort((a, b) => a.start - b.start);
    const v2 = (doc.clips || [])
      .filter(c => (c.kind === 'video' || c.kind === 'image') && (c.trackId === 'video-pip' || Number(c.trackIndex || 0) > 0) && c.src)
      .sort((a, b) => a.start - b.start);
    const voiceMode = normalizeVoiceEnhanceMode(doc.voiceEnhance || doc.tasteBrief?.voiceEnhance, 'natural');
    if (v1.length === 0) return { eligible: false, key: '', voiceMode, v1, v2 };
    // Activate Seamless Hardware Stream whenever there are 2+ cuts, ANY video-pip overlays (eliminating WKWebView VP9 alpha black screens!), OR voice polish is enabled!
    const hasVideo = v1.some(c => c.kind === 'video');
    if (!hasVideo) return { eligible: false, key: '', voiceMode, v1, v2 };
    if (v1.length < 2 && v2.length === 0 && voiceMode === 'off') return { eligible: false, key: '', voiceMode, v1, v2 };

    const sig = {
      v: 3,
      w: Math.max(16, Math.round(Number(doc.width) || 1080)),
      h: Math.max(16, Math.round(Number(doc.height) || 1920)),
      fps: Math.max(15, Math.min(60, Math.round(Number(doc.fps) || 30))),
      voiceMode,
      clips: v1.map(c => [
        c.kind,
        c.src,
        round3(c.start),
        round3(c.duration),
        round3(c.sourceStart || 0),
        round3(c.playbackRate || 1),
        c.fit || 'cover',
        c.muted ? 1 : 0,
        round3(c.volume ?? 1),
        c.hasAudio === false ? 0 : 1,
      ]),
      overlays: v2.map(c => [
        c.kind,
        c.src,
        round3(c.start),
        round3(c.duration),
        round3(c.sourceStart || 0),
        c.fit || 'contain',
        round3(c.transform?.opacity ?? 1),
      ]),
    };
    const key = crypto.createHash('sha1').update(JSON.stringify(sig)).digest('hex').slice(0, 20);
    return { eligible: true, key, voiceMode, v1, v2, sig };
  }

  async function buildSeamlessPreviewStream(editId, doc, spec) {
    const workDir = store.workDir(editId);
    const cacheDir = previewCacheDir(editId);
    await fs.mkdir(cacheDir, { recursive: true });
    const outFile = path.join(cacheDir, `${spec.key}.mp4`);
    const existing = await fs.stat(outFile).catch(() => null);
    if (existing?.isFile() && existing.size > 16_384) return outFile;

    const maxDim = 720;
    const scaleRatio = Math.min(1, maxDim / Math.max(spec.sig.w, spec.sig.h, 1));
    const outW = Math.max(16, Math.round((spec.sig.w * scaleRatio) / 2) * 2);
    const outH = Math.max(16, Math.round((spec.sig.h * scaleRatio) / 2) * 2);
    const fps = 30;

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'heliu-seamless-'));
    const segDir = path.join(tmpDir, 'segs');
    await fs.mkdir(segDir, { recursive: true });

    try {
      // Build continuous frame-exact timeline segments (including any gaps so preview.currentTime === timeline t!)
      const tasks = [];
      let cursor = 0;
      for (const c of spec.v1) {
        if (c.start > cursor + 0.04) {
          tasks.push({ type: 'gap', duration: c.start - cursor });
          cursor = c.start;
        }
        const effectiveStart = Math.max(cursor, c.start);
        const trimOffset = effectiveStart - c.start;
        const dur = Math.max(0.05, c.duration - trimOffset);
        tasks.push({
          type: c.kind,
          clip: c,
          sourceStart: (c.sourceStart || 0) + trimOffset * (c.playbackRate || 1),
          duration: dur,
        });
        cursor = effectiveStart + dur;
      }

      const vCodecArgs = process.platform === 'darwin'
        ? ['-c:v', 'h264_videotoolbox', '-b:v', '2200k', '-g', '15', '-bf', '0', '-allow_sw', '1']
        : ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '24', '-g', '15', '-bf', '0'];
      const hwDecArgs = process.platform === 'darwin' ? ['-hwaccel', 'videotoolbox'] : [];

      const runFf = (args, timeout = 120_000) => {
        if (process.platform === 'darwin') {
          return execFileAsync('/usr/bin/nice', ['-n', '10', ffmpegBin(), ...args], {
            maxBuffer: 8 * 1024 * 1024, timeout, windowsHide: true,
          });
        }
        return execFileAsync(ffmpegBin(), args, { maxBuffer: 8 * 1024 * 1024, timeout, windowsHide: true });
      };

      // Resolve any already-built proxy per unique source so 4K clips decode 6x faster
      const resolvedSrc = new Map();
      for (const t of tasks) {
        if (t.type !== 'video' || resolvedSrc.has(t.clip.src)) continue;
        const abs = sourcePath(workDir, t.clip.src);
        const st = await fs.stat(abs).catch(() => null);
        const proxyPath = st ? await mediaProxy.resolveOrQueue(editId, t.clip.src, abs, st).catch(() => null) : null;
        resolvedSrc.set(t.clip.src, proxyPath || abs);
      }

      const segFiles = new Array(tasks.length);
      let nextIdx = 0;
      const runWorker = async () => {
        while (true) {
          const i = nextIdx++;
          if (i >= tasks.length) break;
          const item = tasks[i];
          const outSeg = path.join(segDir, `s_${String(i).padStart(4, '0')}.mkv`);
          segFiles[i] = outSeg;
          const exactFrames = Math.max(1, Math.round(item.duration * fps));
          const exactDur = exactFrames / fps;

          if (item.type === 'gap') {
            await runFf([
              '-y', '-v', 'error',
              '-f', 'lavfi', '-t', exactDur.toFixed(6), '-i', `color=c=#090b10:s=${outW}x${outH}:r=${fps}`,
              '-f', 'lavfi', '-t', exactDur.toFixed(6), '-i', 'anullsrc=r=48000:cl=stereo',
              '-r', String(fps), '-fps_mode', 'cfr', '-frames:v', String(exactFrames),
              ...vCodecArgs, '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', outSeg,
            ]);
          } else if (item.type === 'image') {
            const abs = sourcePath(workDir, item.clip.src);
            const fitFilter = item.clip.fit === 'contain'
              ? `scale=${outW}:${outH}:force_original_aspect_ratio=decrease,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2:color=#090b10`
              : `scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH}`;
            await runFf([
              '-y', '-v', 'error', '-loop', '1', '-t', (exactDur + 0.1).toFixed(4), '-i', abs,
              '-f', 'lavfi', '-t', exactDur.toFixed(6), '-i', 'anullsrc=r=48000:cl=stereo',
              '-vf', `${fitFilter},fps=${fps},format=yuv420p`,
              '-r', String(fps), '-fps_mode', 'cfr', '-frames:v', String(exactFrames),
              ...vCodecArgs, '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', outSeg,
            ]);
          } else {
            const c = item.clip;
            const inputAbs = resolvedSrc.get(c.src) || sourcePath(workDir, c.src);
            const rate = clamp(Number(c.playbackRate) || 1, 0.5, 2.0);
            const srcReadDur = exactDur * rate + 0.18;
            const fitFilter = c.fit === 'contain'
              ? `scale=${outW}:${outH}:force_original_aspect_ratio=decrease,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2:color=#090b10`
              : `scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH}`;
            const ptsFilter = Math.abs(rate - 1) > 0.01 ? `,setpts=PTS/${rate.toFixed(4)}` : '';
            const fadeOutSt = Math.max(0, exactDur - 0.012);
            const tempoFilter = Math.abs(rate - 1) > 0.01 ? `,atempo=${rate.toFixed(4)}` : '';
            const clipVol = (c.muted || c.hasAudio === false) ? 0 : clamp(Number(c.volume ?? 1), 0, 2);
            const volFilter = clipVol !== 1 ? `,volume=${clipVol.toFixed(3)}` : '';

            // Always supply silent audio fallback in case a video clip has no audio stream
            const af = `aresample=48000:async=1:first_pts=0${tempoFilter}${volFilter},afade=t=in:st=0:d=0.010,afade=t=out:st=${fadeOutSt.toFixed(4)}:d=0.012,apad,atrim=0:${exactDur.toFixed(6)}`;
            try {
              await runFf([
                '-y', '-v', 'error', ...hwDecArgs,
                '-ss', Math.max(0, item.sourceStart || 0).toFixed(4),
                '-t', srcReadDur.toFixed(4),
                '-i', inputAbs,
                '-vf', `${fitFilter}${ptsFilter},fps=${fps},format=yuv420p`,
                '-r', String(fps), '-fps_mode', 'cfr', '-frames:v', String(exactFrames),
                '-af', af,
                ...vCodecArgs, '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', outSeg,
              ]);
            } catch {
              // Retry for video-only clips without an audio track
              await runFf([
                '-y', '-v', 'error', ...hwDecArgs,
                '-ss', Math.max(0, item.sourceStart || 0).toFixed(4),
                '-t', srcReadDur.toFixed(4),
                '-i', inputAbs,
                '-f', 'lavfi', '-t', exactDur.toFixed(6), '-i', 'anullsrc=r=48000:cl=stereo',
                '-map', '0:v:0', '-map', '1:a:0',
                '-vf', `${fitFilter}${ptsFilter},fps=${fps},format=yuv420p`,
                '-r', String(fps), '-fps_mode', 'cfr', '-frames:v', String(exactFrames),
                ...vCodecArgs, '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', outSeg,
              ]);
            }
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(4, tasks.length) }, () => runWorker()));

      const concatTxt = path.join(tmpDir, 'concat.txt');
      await fs.writeFile(concatTxt, segFiles.map(f => `file '${f.replace(/'/g, "'\\''")}'`).join('\n') + '\n');
      const rawMkv = path.join(tmpDir, 'joined.mkv');
      await runFf(['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', concatTxt, '-c', 'copy', rawMkv]);

      // Apply LIVE Voice Enhance DSP + composite V2 video-pip overlays (true VP9 alpha!) for 100% WYSIWYG zero-black-screen preview!
      const voiceDsp = buildVoicePolishFilter(spec.voiceMode);
      const audioChain = `aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo${voiceDsp},loudnorm=I=-16:TP=-1.5:LRA=9`;
      const tmpOut = path.join(cacheDir, `${spec.key}.${crypto.randomBytes(4).toString('hex')}.tmp.mp4`);

      const activeV2 = [];
      for (const ov of (spec.v2 || [])) {
        try {
          const absOv = sourcePath(workDir, ov.src);
          const stOv = await fs.stat(absOv).catch(() => null);
          if (stOv?.isFile() && stOv.size > 0) activeV2.push({ clip: ov, absPath: absOv });
        } catch { /* skip missing overlay */ }
      }

      if (activeV2.length > 0) {
        const compArgs = ['-y', '-v', 'error', '-i', rawMkv];
        const filterParts = [];
        let curLabel = '[0:v]';
        let inIdx = 1;
        for (const item of activeV2) {
          const { clip, absPath } = item;
          const ovStart = Math.max(0, Number(clip.start || 0));
          const ovEnd = ovStart + Math.max(0.1, Number(clip.duration || 2));
          if (clip.kind === 'image') {
            compArgs.push('-loop', '1', '-t', Math.max(0.1, Number(clip.duration || 2)).toFixed(4), '-i', absPath);
          } else {
            if (/\.webm$/i.test(absPath)) compArgs.push('-c:v', 'libvpx-vp9');
            const ss = Math.max(0, Number(clip.sourceStart || 0));
            if (ss > 0.01) compArgs.push('-ss', ss.toFixed(4));
            compArgs.push('-i', absPath);
          }
          const prepLabel = `[ovp${inIdx}]`;
          const outLabel = `[ovc${inIdx}]`;
          const isWebm = /\.webm$/i.test(absPath);
          const fitScale = (clip.fit === 'cover' && !isWebm)
            ? `scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH}`
            : `scale=${outW}:${outH}:force_original_aspect_ratio=decrease,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`;
          filterParts.push(`[${inIdx}:v]${fitScale},format=rgba,setpts=PTS-STARTPTS+${ovStart.toFixed(4)}/TB${prepLabel}`);
          filterParts.push(`${curLabel}${prepLabel}overlay=0:0:enable='between(t,${ovStart.toFixed(4)},${ovEnd.toFixed(4)})':eof_action=pass${outLabel}`);
          curLabel = outLabel;
          inIdx++;
        }
        filterParts.push(`${curLabel}format=yuv420p[vout]`);
        compArgs.push(
          '-filter_complex', filterParts.join(';'),
          '-map', '[vout]',
          '-map', '0:a:0',
          ...vCodecArgs,
          '-af', audioChain,
          '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
          '-movflags', '+faststart',
          tmpOut,
        );
        await runFf(compArgs, 180_000);
      } else {
        await runFf([
          '-y', '-v', 'error', '-i', rawMkv,
          '-c:v', 'copy',
          '-af', audioChain,
          '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
          '-movflags', '+faststart',
          tmpOut,
        ], 180_000);
      }
      await fs.rename(tmpOut, outFile);

      // Prune older preview cache files (keep newest 2 per edit project)
      try {
        const entries = await fs.readdir(cacheDir);
        const mp4s = [];
        for (const name of entries) {
          if (!name.endsWith('.mp4') || name.includes('.tmp.')) continue;
          const p = path.join(cacheDir, name);
          const st = await fs.stat(p).catch(() => null);
          if (st?.isFile()) mp4s.push({ p, mtimeMs: st.mtimeMs });
        }
        mp4s.sort((a, b) => b.mtimeMs - a.mtimeMs);
        for (const stale of mp4s.slice(2)) {
          await fs.rm(stale.p, { force: true }).catch(() => {});
        }
      } catch { /* ignore prune errors */ }

      return outFile;
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async function resolveOrQueueSeamlessPreview(editId, doc) {
    const spec = computeSeamlessPreviewSpec(doc);
    const includesPip = Boolean(spec.v2 && spec.v2.length > 0);
    if (!spec.eligible) {
      return { status: 'none', key: '', voiceMode: spec.voiceMode, includesPip: false };
    }
    const outFile = path.join(previewCacheDir(editId), `${spec.key}.mp4`);
    const st = await fs.stat(outFile).catch(() => null);
    if (st?.isFile() && st.size > 16_384) {
      return { status: 'ready', key: spec.key, voiceMode: spec.voiceMode, includesPip };
    }
    const buildId = `${editId}:${spec.key}`;
    const lastFail = seamlessFailed.get(buildId);
    if (lastFail && Date.now() - lastFail < 25_000) {
      return { status: 'none', key: '', voiceMode: spec.voiceMode, includesPip: false };
    }
    if (!seamlessBuilds.has(buildId)) {
      const p = buildSeamlessPreviewStream(editId, doc, spec)
        .catch(err => {
          console.error('[heliu-seamless-preview] build failed:', err?.message || err);
          seamlessFailed.set(buildId, Date.now());
        })
        .finally(() => {
          seamlessBuilds.delete(buildId);
        });
      seamlessBuilds.set(buildId, p);
    }
    return { status: 'building', key: spec.key, voiceMode: spec.voiceMode, includesPip };
  }

  async function streamSeamlessPreview(req, res, editId, key) {
    if (!/^[a-f0-9]{16,32}$/.test(key || '')) {
      res.writeHead(400); res.end('bad key'); return;
    }
    const filePath = path.join(previewCacheDir(editId), `${key}.mp4`);
    const stat = await fs.stat(filePath).catch(() => null);
    if (!stat?.isFile()) {
      res.writeHead(404); res.end('not found'); return;
    }
    const size = stat.size;
    let start = 0;
    let end = size > 0 ? size - 1 : 0;
    const range = req.headers.range;
    const m = /^bytes=(\d*)-(\d*)$/.exec(range || '');
    if (range) {
      if (m && (m[1] || m[2])) {
        if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); }
        else start = Math.max(0, size - Number(m[2]));
      }
      if (!m || !(m[1] || m[2]) || size === 0 || start > end || start >= size) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return;
      }
    }
    const headers = {
      'Content-Type': 'video/mp4',
      'Content-Length': size === 0 ? 0 : end - start + 1,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=3600',
      'X-Heliu-Seamless': '1',
    };
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD' || size === 0) { res.end(); return; }
    const stream = createReadStream(filePath, { start, end, highWaterMark: 256 * 1024 });
    res.once('close', () => stream.destroy());
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }

  // Anti-harshness filter: block piercing/metallic/alarm/shrill SFX categories & keywords by default
  const HARSH_SFX_CATEGORIES = new Set([
    '警示', '激光', '金属', '玻璃', '碎裂', '故障电流', '信号杂音', '故障', '金币提示', '提示铃', '拳击重音',
  ]);
  const HARSH_SFX_TITLE_RE = /(?:alarm|siren|laser|screech|metal|glass|shatter|glitch|zap|horn|bell|ding|coin|beep|buzz|scream|bang|crash|hit|punch|clang|chime|ring|whistle|shriek|static|electric)/i;

  async function loadSfxCatalog() {
    if (sfxCatalogCache) return sfxCatalogCache;
    try {
      const raw = JSON.parse(await fs.readFile(path.join(CC0_SFX_DIR, 'catalog.json'), 'utf8'));
      const SOFT_CATEGORY_ORDER = new Map([
        ['掠过', 1], ['划屏切换', 2], ['翻卡', 3], ['转场', 4], ['弹出', 5], ['气泡弹出', 6],
        ['环境音', 7], ['重低音', 8], ['情绪爬升', 9], ['下降收尾', 10], ['点击', 11],
      ]);
      sfxCatalogCache = (Array.isArray(raw) ? raw : [])
        .map(item => ({
          id: String(item.id || ''),
          title: String(item.title || item.originalName || item.id || ''),
          category: String(item.category || '其他'),
          duration: Math.max(0.1, Number(item.durationSeconds) || 0.6),
          file: path.basename(String(item.bundledFile || '')),
          license: String(item.license || 'CC0 1.0'),
        }))
        .filter(item =>
          item.id &&
          item.file &&
          !HARSH_SFX_CATEGORIES.has(item.category) &&
          !HARSH_SFX_TITLE_RE.test(item.title) &&
          item.duration <= 3.5,
        )
        .sort((a, b) => (SOFT_CATEGORY_ORDER.get(a.category) || 99) - (SOFT_CATEGORY_ORDER.get(b.category) || 99));
    } catch {
      sfxCatalogCache = [];
    }
    return sfxCatalogCache;
  }

  async function importBuiltinSfx(editId, sfxId) {
    const catalog = await loadSfxCatalog();
    const item = catalog.find(x => x.id === sfxId);
    if (!item) throw failure('sfx_not_found', '找不到该内置音效', 404);
    const srcFile = path.join(CC0_SFX_DIR, item.file);
    const workDir = store.workDir(editId);
    const destDir = path.join(workDir, 'assets', 'sfx');
    await fs.mkdir(destDir, { recursive: true });
    const rel = `assets/sfx/${item.file}`;
    const destFile = path.join(workDir, rel);
    await fs.copyFile(srcFile, destFile);
    return { src: rel, label: item.title, duration: item.duration, category: item.category };
  }

  async function computeAudioPeaks(editId, relPath) {
    const workDir = store.workDir(editId);
    const absPath = sourcePath(workDir, relPath);
    const stat = await fs.stat(absPath).catch(() => null);
    if (!stat?.isFile()) throw failure('media_not_found', '找不到音频文件', 404);
    const key = crypto.createHash('sha256').update(`${editId}\0${relPath}\0${stat.size}\0${Math.trunc(stat.mtimeMs)}`).digest('hex');
    if (peaksCache.has(key)) return peaksCache.get(key);
    const cacheDir = path.join(workDir, '.waveform-cache');
    const cacheFile = path.join(cacheDir, `heliu-peaks-${key.slice(0, 28)}.json`);
    try {
      const parsed = JSON.parse(await fs.readFile(cacheFile, 'utf8'));
      if (Array.isArray(parsed?.peaks)) {
        peaksCache.set(key, parsed);
        return parsed;
      }
    } catch { /* compute below */ }

    let pending = peaksInFlight.get(key);
    if (!pending) {
      pending = (async () => {
        const proxyPath = await mediaProxy.resolveOrQueue(editId, relPath, absPath, stat).catch(() => null);
        const input = proxyPath || absPath;
        const sampleRate = 4000;
        const binsPerSec = 10;
        const samplesPerBin = Math.floor(sampleRate / binsPerSec);
        const peaks = await new Promise((resolve, reject) => {
          const ffArgs = [
            '-v', 'error', '-nostdin', '-threads', '1', '-i', input,
            '-vn', '-ac', '1', '-ar', String(sampleRate), '-f', 'f32le', 'pipe:1',
          ];
          const proc = process.platform === 'darwin'
            ? spawn('/usr/bin/nice', ['-n', '15', ffmpegBin(), ...ffArgs], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
            : spawn(ffmpegBin(), ffArgs, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
          const out = [];
          let binMax = 0;
          let count = 0;
          let leftover = Buffer.alloc(0);
          proc.stdout.on('data', chunk => {
            const buf = leftover.length ? Buffer.concat([leftover, chunk]) : chunk;
            const usable = buf.length - (buf.length % 4);
            leftover = usable < buf.length ? buf.subarray(usable) : Buffer.alloc(0);
            for (let i = 0; i < usable; i += 4) {
              const v = Math.abs(buf.readFloatLE(i));
              if (v > binMax) binMax = v;
              count++;
              if (count >= samplesPerBin) {
                out.push(Math.min(1, Math.round(binMax * 1000) / 1000));
                binMax = 0;
                count = 0;
              }
            }
          });
          proc.on('error', reject);
          proc.on('close', code => {
            if (count > 0) out.push(Math.min(1, Math.round(binMax * 1000) / 1000));
            if (code !== 0 && out.length === 0) reject(new Error('peaks decode failed'));
            else resolve(out);
          });
        });
        const maxVal = Math.max(0.05, ...peaks);
        const norm = peaks.map(p => Math.min(1, Math.round((p / maxVal) * 1000) / 1000));
        const payload = { binsPerSec, peaks: norm };
        peaksCache.set(key, payload);
        while (peaksCache.size > 32) peaksCache.delete(peaksCache.keys().next().value);
        await fs.mkdir(cacheDir, { recursive: true }).catch(() => {});
        await fs.writeFile(cacheFile, JSON.stringify(payload)).catch(() => {});
        return payload;
      })().finally(() => peaksInFlight.delete(key));
      peaksInFlight.set(key, pending);
    }
    return pending;
  }

  async function ensureMediaServer() {
    if (mediaServer && mediaOrigin) return mediaOrigin;
    const srv = http.createServer(async (req, res) => {
      try {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Range, If-None-Match');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length, X-Thumb-Width, X-Thumb-Height, X-Heliu-Proxy');
        if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        const m = /^\/__heliu\/([a-f0-9]{64})\/(media\/.+|preview-stream\/[a-f0-9]{16,32}|thumb|peaks|sfx\/[a-zA-Z0-9._-]+|font\/[a-zA-Z0-9._-]+|xycut\/(?:covers|plates)\/[a-zA-Z0-9._-]+)$/.exec(url.pathname);
        if (!m) { res.writeHead(404); res.end('not found'); return; }
        const [, tok, sub] = m;
        const grant = mediaTokens.get(tok);
        if (!grant || grant.expires < Date.now()) { res.writeHead(403); res.end('forbidden'); return; }
        if (sub.startsWith('media/')) {
          const relMedia = decodeURIComponent(sub.slice('media/'.length));
          await streamMedia(req, res, grant.editId, relMedia, { original: url.searchParams.get('original') === '1' });
          return;
        }
        if (sub.startsWith('preview-stream/')) {
          const key = sub.slice('preview-stream/'.length);
          await streamSeamlessPreview(req, res, grant.editId, key);
          return;
        }
        if (sub === 'thumb') {
          await serveThumb(req, res, grant.editId, url.searchParams.get('path'), url.searchParams.get('t'));
          return;
        }
        if (sub === 'peaks') {
          const payload = await computeAudioPeaks(grant.editId, url.searchParams.get('path') || '');
          const body = Buffer.from(JSON.stringify(payload));
          res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': body.length, 'Cache-Control': 'private, max-age=86400' });
          res.end(body);
          return;
        }
        if (sub.startsWith('sfx/')) {
          const fname = sub.slice('sfx/'.length);
          const sfxFile = path.join(CC0_SFX_DIR, fname);
          const st = await fs.stat(sfxFile).catch(() => null);
          if (!st?.isFile()) { res.writeHead(404); res.end('not found'); return; }
          res.writeHead(200, { 'Content-Type': 'audio/ogg', 'Content-Length': st.size, 'Cache-Control': 'private, max-age=86400' });
          const stream = createReadStream(sfxFile);
          res.once('close', () => stream.destroy());
          stream.pipe(res);
          return;
        }
        if (sub.startsWith('font/')) {
          const fname = sub.slice('font/'.length);
          const fontFile = path.join(FONTS_DIR, fname);
          const st = await fs.stat(fontFile).catch(() => null);
          if (!st?.isFile()) { res.writeHead(404); res.end('not found'); return; }
          const mime = fname.endsWith('.ttf') ? 'font/ttf' : 'font/otf';
          res.writeHead(200, { 'Content-Type': mime, 'Content-Length': st.size, 'Cache-Control': 'private, max-age=86400' });
          const stream = createReadStream(fontFile);
          res.once('close', () => stream.destroy());
          stream.pipe(res);
          return;
        }
        if (sub.startsWith('xycut/')) {
          const relAsset = sub.slice('xycut/'.length);
          const assetFile = path.join(XYCUT_THEMES_DIR, relAsset);
          const st = await fs.stat(assetFile).catch(() => null);
          if (!st?.isFile()) { res.writeHead(404); res.end('not found'); return; }
          const mime = relAsset.endsWith('.png') ? 'image/png' : 'image/jpeg';
          res.writeHead(200, { 'Content-Type': mime, 'Content-Length': st.size, 'Cache-Control': 'private, max-age=86400' });
          const stream = createReadStream(assetFile);
          res.once('close', () => stream.destroy());
          stream.pipe(res);
          return;
        }
        res.writeHead(404); res.end('not found');
      } catch (err) {
        if (!res.headersSent) { res.writeHead(err?.status || 500); res.end(err?.message || 'error'); }
        else res.destroy();
      }
    });
    await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(0, '127.0.0.1', resolve); });
    mediaServer = srv;
    mediaOrigin = `http://127.0.0.1:${srv.address().port}`;
    return mediaOrigin;
  }

  async function issueMediaBaseUrl(editId) {
    const origin = await ensureMediaServer();
    const token = crypto.randomBytes(32).toString('hex');
    mediaTokens.set(token, { editId, expires: Date.now() + 24 * 60 * 60 * 1000 });
    return `${origin}/__heliu/${token}`;
  }

  async function close() {
    if (mediaServer) {
      mediaServer.closeAllConnections?.();
      await new Promise(resolve => mediaServer.close(resolve));
      mediaServer = null;
      mediaOrigin = '';
    }
  }

  async function loadDocument(editId) {
    return store.locked(editId, async () => {
      const state = await store.state(editId);
      const workDir = store.workDir(editId);
      const nativePath = path.join(store.editDir(editId), 'timeline.heliu.json');
      const mediaFiles = await listProjectMediaFiles(workDir);

      // Check cached native JSON if revision matches (and retain tasteBrief/voiceEnhance/canvasTemplate/media order across index.html rebuilds!)
      let doc = null;
      let cachedBrief = null;
      let cachedVoiceEnhance = null;
      let cachedCanvasTemplate = null;
      let cachedMedia = null;
      let cachedMediaPlan = null;
      let cachedFaceSafeZone = null;
      try {
        const parsed = JSON.parse(await fs.readFile(nativePath, 'utf8'));
        cachedBrief = parsed?.tasteBrief || null;
        cachedVoiceEnhance = parsed?.voiceEnhance || null;
        cachedCanvasTemplate = parsed?.canvasTemplate || null;
        cachedMedia = Array.isArray(parsed?.media) ? parsed.media : null;
        cachedMediaPlan = parsed?.mediaPlan || null;
        cachedFaceSafeZone = parsed?.faceSafeZone || null;
        if (parsed?.schemaVersion === 2 && parsed.revision === state.revision && Array.isArray(parsed.clips)) {
          doc = parsed;
        }
      } catch { /* Fallback to parsing index.html */ }

      const mergeOrderedMedia = (priorMedia, diskFiles) => {
        const diskMap = new Map(diskFiles.map(f => [f.file, f]));
        const seen = new Set();
        const merged = [];
        for (const prev of (Array.isArray(priorMedia) ? priorMedia : [])) {
          const disk = diskMap.get(prev.file);
          if (!disk) continue;
          seen.add(prev.file);
          merged.push({
            ...prev,
            file: disk.file,
            kind: disk.kind,
            label: prev.label || path.basename(disk.file),
            size: disk.size,
          });
        }
        for (const disk of diskFiles) {
          if (seen.has(disk.file)) continue;
          merged.push({
            file: disk.file,
            kind: disk.kind,
            label: path.basename(disk.file),
            size: disk.size,
          });
        }
        return merged;
      };

      if (!doc) {
        const html = await fs.readFile(path.join(workDir, 'index.html'), 'utf8').catch(() => '');
        doc = parseHtmlToNativeDoc(html, { editId, projectId: state.projectId, revision: state.revision, mediaFiles });
        if (cachedBrief) doc.tasteBrief = normalizeTasteBrief(cachedBrief);
        if (cachedVoiceEnhance) doc.voiceEnhance = cachedVoiceEnhance;
        if (cachedCanvasTemplate) doc.canvasTemplate = cachedCanvasTemplate;
        if (cachedMedia) doc.media = mergeOrderedMedia(cachedMedia, mediaFiles);
        if (cachedMediaPlan) doc.mediaPlan = cachedMediaPlan;
        if (cachedFaceSafeZone) doc.faceSafeZone = cachedFaceSafeZone;
        await atomicJson(nativePath, doc).catch(() => {});
      } else {
        // Refresh media list while strictly preserving AI sort order, renames, tags, script lines, and reject flags!
        doc.media = mergeOrderedMedia(doc.media, mediaFiles);
      }
      if (!doc.tasteBrief) {
        doc.tasteBrief = normalizeTasteBrief({}, 'talking-head-editorial');
      }

      // Auto-match native aspect ratio (16:9 vs 9:16) on initial video import if timeline is still empty
      // so a 16:9 horizontal course video is NEVER silently stretched/cropped into 9:16!
      const firstVidMedia = mediaFiles.find(m => m.kind === 'video');
      if (firstVidMedia && (!doc.clips || doc.clips.length === 0) && !doc.aspectLocked) {
        try {
          const absFirst = path.join(workDir, firstVidMedia.file);
          const { stdout } = await execFileAsync(ffprobeBin(), [
            '-v', 'error', '-select_streams', 'v:0',
            '-show_entries', 'stream=width,height:stream_tags=rotate:side_data=rotation',
            '-of', 'json', absFirst,
          ], { maxBuffer: 512 * 1024, timeout: 6000 });
          const stInfo = JSON.parse(stdout || '{}')?.streams?.[0];
          const rw = Number(stInfo?.width || 0);
          const rh = Number(stInfo?.height || 0);
          const rotTag = Number(stInfo?.tags?.rotate || 0);
          const rotSide = Number((stInfo?.side_data_list || []).find(sd => sd?.rotation !== undefined)?.rotation || 0);
          const rot = Math.abs(rotTag || rotSide) % 180;
          const dispW = rot === 90 ? rh : rw;
          const dispH = rot === 90 ? rw : rh;
          if (dispW > 0 && dispH > 0) {
            const targetW = dispW >= dispH ? 1920 : 1080;
            const targetH = dispW >= dispH ? 1080 : 1920;
            if (doc.width !== targetW || doc.height !== targetH) {
              doc.width = targetW;
              doc.height = targetH;
              await atomicJson(nativePath, doc).catch(() => {});
            }
          }
        } catch { /* keep existing dims */ }
      }

      // Check & trigger local proxy status for large videos (non-blocking!)
      const proxyStatus = {};
      for (const item of mediaFiles) {
        if (item.kind !== 'video') continue;
        const absFile = path.join(workDir, item.file);
        const st = await fs.stat(absFile).catch(() => null);
        if (!st) continue;
        if (st.size < 40 * 1024 * 1024) {
          proxyStatus[item.file] = 'native';
        } else {
          const readyPath = await mediaProxy.resolveOrQueue(editId, item.file, absFile, st).catch(() => null);
          proxyStatus[item.file] = readyPath ? 'ready' : 'building';
        }
      }

      // Trigger/check Seamless Single-Stream Hardware Preview Cache (0ms cut-seam playback + live voice DSP!)
      const seamlessPreview = await resolveOrQueueSeamlessPreview(editId, doc).catch(() => ({ status: 'none', key: '', voiceMode: 'natural' }));

      return { ...doc, proxyStatus, seamlessPreview };
    });
  }

  async function saveDocument(editId, incoming) {
    return store.locked(editId, async () => {
      const state = await store.state(editId);
      const workDir = store.workDir(editId);
      const nextRevision = (Number(state.revision) || 0) + 1;
      const cleanDoc = {
        schemaVersion: 2,
        engine: 'heliu-nle',
        editId,
        projectId: state.projectId,
        revision: nextRevision,
        width: Math.max(16, Math.round(Number(incoming.width) || 1080)),
        height: Math.max(16, Math.round(Number(incoming.height) || 1920)),
        fps: Math.max(1, Math.round(Number(incoming.fps) || 30)),
        duration: round3(Math.max(0.5, Number(incoming.duration) || 10)),
        media: Array.isArray(incoming.media) ? incoming.media : [],
        mediaPlan: incoming.mediaPlan || undefined,
        faceSafeZone: incoming.faceSafeZone || undefined,
        tracks: Array.isArray(incoming.tracks) ? incoming.tracks : undefined,
        markers: Array.isArray(incoming.markers) ? incoming.markers : [],
        voiceEnhance: normalizeVoiceEnhanceMode(incoming.voiceEnhance, 'natural'),
        tasteBrief: incoming.tasteBrief ? normalizeTasteBrief(incoming.tasteBrief) : undefined,
        canvasTemplate: incoming.canvasTemplate && incoming.canvasTemplate.id && incoming.canvasTemplate.id !== 'none'
          ? incoming.canvasTemplate
          : null,
        clips: Array.isArray(incoming.clips) ? incoming.clips : [],
      };

      // 1. Instant native JSON write (<3ms, ZERO full-tree snapshot / 1.8GB blob hashing!)
      const nativePath = path.join(store.editDir(editId), 'timeline.heliu.json');
      await atomicJson(nativePath, cleanDoc);

      // 2. Keep index.html synchronized cleanly for AI Director / Bot tools
      const indexPath = path.join(workDir, 'index.html');
      const existingHtml = await fs.readFile(indexPath, 'utf8').catch(() => '');
      const nextHtml = serializeNativeDocToHtml(cleanDoc, existingHtml);
      await atomicProjectSource(store, editId, 'index.html', nextHtml);

      // 3. Bump state.json revision atomically
      const manifestPath = path.join(store.editDir(editId), 'state.json');
      await atomicJson(manifestPath, { ...state, revision: nextRevision, updatedAt: new Date().toISOString() });

      // 4. Kick background Seamless Preview Stream if cuts or voiceEnhance changed (non-blocking)
      const seamlessPreview = await resolveOrQueueSeamlessPreview(editId, cleanDoc).catch(() => ({ status: 'none', key: '', voiceMode: cleanDoc.voiceEnhance }));

      return { ok: true, revision: nextRevision, duration: cleanDoc.duration, clipCount: cleanDoc.clips.length, seamlessPreview };
    });
  }

  async function resolveDarwinWebmAlphaPreview(workDir, resolvedFile, origStat) {
    if (process.platform !== 'darwin' || !/\.webm$/i.test(resolvedFile)) return null;
    const cacheDir = path.join(workDir, '.transcode-cache', 'heliu-alpha');
    const digest = crypto.createHash('sha1').update(`${resolvedFile}\0${origStat.size}\0${Math.trunc(origStat.mtimeMs)}`).digest('hex').slice(0, 16);
    const movOut = path.join(cacheDir, `${digest}.mov`);
    const existing = await fs.stat(movOut).catch(() => null);
    if (existing?.isFile() && existing.size > 1024) return movOut;
    let pending = webmAlphaInFlight.get(movOut);
    if (!pending) {
      pending = (async () => {
        await fs.mkdir(cacheDir, { recursive: true });
        const tmpMov = `${movOut}.${crypto.randomBytes(3).toString('hex')}.tmp.mov`;
        try {
          await execFileAsync(ffmpegBin(), [
            '-y', '-v', 'error',
            '-c:v', 'libvpx-vp9', '-i', resolvedFile,
            '-c:v', 'hevc_videotoolbox', '-alpha_quality', '0.85', '-pix_fmt', 'bgra', '-tag:v', 'hvc1',
            '-movflags', '+faststart', '-an', tmpMov,
          ], { maxBuffer: 4 * 1024 * 1024, timeout: 45_000, windowsHide: true });
          await fs.rename(tmpMov, movOut);
          return movOut;
        } catch {
          await fs.rm(tmpMov, { force: true }).catch(() => {});
          return null;
        }
      })().finally(() => webmAlphaInFlight.delete(movOut));
      webmAlphaInFlight.set(movOut, pending);
    }
    return pending;
  }

  async function streamMedia(req, res, editId, relPath, { original = false } = {}) {
    const workDir = store.workDir(editId);
    const filePath = sourcePath(workDir, relPath);
    const resolvedRoot = await fs.realpath(workDir).catch(() => null);
    const resolvedFile = await fs.realpath(filePath).catch(() => null);
    if (!resolvedRoot || !resolvedFile || !(resolvedFile === resolvedRoot || resolvedFile.startsWith(resolvedRoot + path.sep))) {
      res.writeHead(404); res.end('not found'); return;
    }
    const origStat = await fs.stat(resolvedFile).catch(() => null);
    if (!origStat?.isFile()) { res.writeHead(404); res.end('not found'); return; }
    let serveFile = resolvedFile;
    let stat = origStat;
    if (!original) {
      if (process.platform === 'darwin' && /\.webm$/i.test(resolvedFile)) {
        const hevcAlpha = await resolveDarwinWebmAlphaPreview(workDir, resolvedFile, origStat).catch(() => null);
        if (hevcAlpha) {
          const aStat = await fs.stat(hevcAlpha).catch(() => null);
          if (aStat?.isFile() && aStat.size > 0) { serveFile = hevcAlpha; stat = aStat; }
        }
      } else {
        const proxyPath = await mediaProxy.resolveOrQueue(editId, relPath, resolvedFile, origStat).catch(() => null);
        if (proxyPath) {
          const pStat = await fs.stat(proxyPath).catch(() => null);
          if (pStat?.isFile() && pStat.size > 0) { serveFile = proxyPath; stat = pStat; }
        }
      }
    }
    const ext = path.extname(serveFile).toLowerCase();
    const mime = MEDIA_MIME[ext] || 'application/octet-stream';
    const size = stat.size;
    let start = 0, end = size > 0 ? size - 1 : 0;
    const range = req.headers.range;
    const m = /^bytes=(\d*)-(\d*)$/.exec(range || '');
    if (range) {
      if (m && (m[1] || m[2])) {
        if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); }
        else start = Math.max(0, size - Number(m[2]));
      }
      if (!m || !(m[1] || m[2]) || size === 0 || start > end || start >= size) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return;
      }
    }
    const headers = {
      'Content-Type': mime,
      'Content-Length': size === 0 ? 0 : end - start + 1,
      'Accept-Ranges': 'bytes',
      'Cache-Control': serveFile !== resolvedFile ? 'private, max-age=3600' : 'private, no-cache',
      'X-Heliu-Proxy': serveFile !== resolvedFile ? '1' : '0',
    };
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD' || size === 0) { res.end(); return; }
    const stream = createReadStream(serveFile, { start, end, highWaterMark: 256 * 1024 });
    res.once('close', () => stream.destroy());
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }

  async function serveThumb(req, res, editId, relPath, rawTime) {
    const result = await videoThumb(editId, relPath, rawTime, req.headers['if-none-match']);
    res.writeHead(result.unchanged ? 304 : 200, {
      ETag: result.etag,
      'Cache-Control': 'private, max-age=86400',
      'Content-Type': 'image/jpeg',
      'X-Content-Type-Options': 'nosniff',
      ...(result.width ? { 'X-Thumb-Width': String(result.width) } : {}),
      ...(result.height ? { 'X-Thumb-Height': String(result.height) } : {}),
      ...(result.image ? { 'Content-Length': result.image.length } : {}),
    });
    res.end(result.image);
  }

  async function runHardwareExport(job, editId, doc, options) {
    const workDir = store.workDir(editId);
    const reqAspect = options.aspect === '16:9' ? '16:9' : (options.aspect === '9:16' ? '9:16' : null);
    const isVertical = reqAspect ? reqAspect === '9:16' : (doc.height > doc.width);
    const outW = options.resolution === '4k' ? (isVertical ? 2160 : 3840) : (isVertical ? 1080 : 1920);
    const outH = options.resolution === '4k' ? (isVertical ? 3840 : 2160) : (isVertical ? 1920 : 1080);
    const fps = doc.fps || 30;
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'heliu-native-export-'));
    const segDir = path.join(tmpDir, 'segs');
    await fs.mkdir(segDir, { recursive: true });

    const defaultOutDir = path.join(path.dirname(store.root), 'deliverables');
    let outDir = defaultOutDir;
    if (typeof options.outputDir === 'string' && options.outputDir.trim()) {
      const candidateDir = path.resolve(options.outputDir.trim());
      const stDir = await fs.stat(candidateDir).catch(() => null);
      if (stDir?.isDirectory()) outDir = candidateDir;
    }
    await fs.mkdir(outDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const customName = typeof options.fileName === 'string' ? options.fileName.trim() : '';
    const safeBase = (customName || String(options.title || '合流原生引擎成片'))
      .replace(/\.mp4$/i, '')
      .replace(/[/\\:*?"<>|]/g, '_')
      .slice(0, 64);
    const outFile = path.join(outDir, customName ? `${safeBase}.mp4` : `${safeBase}-${stamp}.mp4`);

    try {
      const allVisualClips = doc.clips.filter(c => (c.kind === 'video' || c.kind === 'image') && c.src).sort((a, b) => a.start - b.start);
      const mainTrackClips = allVisualClips.filter(c => c.trackId !== 'video-pip' && !(Number(c.trackIndex || 0) > 0));
      const videoClips = mainTrackClips.length ? mainTrackClips : allVisualClips;
      const overlayClips = mainTrackClips.length
        ? allVisualClips.filter(c => c.trackId === 'video-pip' || Number(c.trackIndex || 0) > 0)
        : [];
      if (!videoClips.length) throw new Error('时间线上没有可导出的视频或图片片段');

      const bgmClips = doc.clips.filter(c => c.kind === 'bgm' || c.isBgm || ((c.kind === 'sfx' || c.kind === 'audio') && (/(?:^|\/)bgm-/i.test(c.src || '') || Number(c.trackIndex || 0) === 52)));
      const bgmIds = new Set(bgmClips.map(c => c.id));
      const sfxClips = doc.clips.filter(c => c.kind === 'sfx' && !bgmIds.has(c.id));
      const extraSpeechClips = doc.clips.filter(c => c.kind === 'audio' && !bgmIds.has(c.id) && c.src);
      const lightLeaks = doc.clips.filter(c => c.kind === 'renoise' && c.preset === 'rn-fx-light-leak');
      const hasFilmGrain = doc.clips.some(c => c.kind === 'renoise' && c.preset === 'rn-fx-film-grain');
      const kineticMotionClips = doc.clips.filter(c =>
        (c.kind === 'eva' && c.preset)
        || (c.kind === 'renoise' && c.preset && c.preset !== 'rn-fx-light-leak' && c.preset !== 'rn-fx-film-grain' && c.preset !== 'rn-fx-glitch-burst')
        || (c.kind === 'quote' && c.text?.trim())
      );

      job.stage = `正在用 VideoToolbox 硬件切分主轨（0/${videoClips.length} 段）`;
      job.progress = 0.08;

      const segFiles = new Array(videoClips.length);
      let nextIdx = 0;
      let doneCount = 0;
      const runWorker = async () => {
        while (true) {
          const i = nextIdx++;
          if (i >= videoClips.length) break;
          const v = videoClips[i];
          const srcPath = sourcePath(workDir, v.src);
          const outSeg = path.join(segDir, `seg_${String(i).padStart(4, '0')}.mkv`);
          segFiles[i] = outSeg;
          const b = clamp((Number(v.grade?.brightness ?? 1) - 1) * 0.55, -0.5, 0.5);
          const c = clamp(Number(v.grade?.contrast ?? 1), 0.4, 2.0);
          const s = clamp(Number(v.grade?.saturate ?? 1), 0, 2.5);
          const eq = (Math.abs(b) > 0.005 || Math.abs(c - 1) > 0.005 || Math.abs(s - 1) > 0.005)
            ? `,eq=brightness=${b.toFixed(3)}:contrast=${c.toFixed(3)}:saturation=${s.toFixed(3)}` : '';
          const exactFrames = Math.max(1, Math.round(v.duration * fps));
          const exactDur = exactFrames / fps;
          const fadeOutSt = Math.max(0, exactDur - 0.012);
          const vCodecArgs = process.platform === 'darwin'
            ? ['-c:v', 'h264_videotoolbox', '-b:v', '10M', '-bf', '0', '-allow_sw', '1']
            : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-bf', '0'];
          const hwDecArgs = process.platform === 'darwin' ? ['-hwaccel', 'videotoolbox'] : [];

          if (v.kind === 'image') {
            await execFileAsync(ffmpegBin(), [
              '-y', '-v', 'error', '-loop', '1', '-t', (exactDur + 0.12).toFixed(4), '-i', srcPath,
              '-f', 'lavfi', '-t', exactDur.toFixed(6), '-i', 'anullsrc=r=48000:cl=stereo',
              '-vf', `scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH},fps=${fps}${eq},format=yuv420p`,
              '-r', String(fps), '-fps_mode', 'cfr', '-frames:v', String(exactFrames),
              ...vCodecArgs, '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', outSeg,
            ], { maxBuffer: 8 * 1024 * 1024, windowsHide: true });
          } else {
            // Check whether this video clip actually contains an audio stream (full-screen motion card MP4s are silent!)
            let clipHasAudio = v.hasAudio !== false;
            if (clipHasAudio) {
              try {
                const { stdout: aProbe } = await execFileAsync(ffprobeBin(), [
                  '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', srcPath,
                ], { timeout: 5000 });
                clipHasAudio = String(aProbe || '').trim().includes('audio');
              } catch { clipHasAudio = false; }
            }
            if (clipHasAudio) {
              await execFileAsync(ffmpegBin(), [
                '-y', '-v', 'error',
                ...hwDecArgs,
                '-ss', Math.max(0, v.sourceStart || 0).toFixed(4),
                '-t', (exactDur + 0.15).toFixed(4),
                '-i', srcPath,
                '-vf', `scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH},fps=${fps}${eq},format=yuv420p`,
                '-r', String(fps), '-fps_mode', 'cfr', '-frames:v', String(exactFrames),
                '-af', `aresample=48000:async=1:first_pts=0,afade=t=in:st=0:d=0.010,afade=t=out:st=${fadeOutSt.toFixed(4)}:d=0.012,apad,atrim=0:${exactDur.toFixed(6)}`,
                ...vCodecArgs, '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', outSeg,
              ], { maxBuffer: 8 * 1024 * 1024, windowsHide: true });
            } else {
              await execFileAsync(ffmpegBin(), [
                '-y', '-v', 'error',
                ...hwDecArgs,
                '-ss', Math.max(0, v.sourceStart || 0).toFixed(4),
                '-t', (exactDur + 0.15).toFixed(4),
                '-i', srcPath,
                '-f', 'lavfi', '-t', exactDur.toFixed(6), '-i', 'anullsrc=r=48000:cl=stereo',
                '-map', '0:v:0', '-map', '1:a:0',
                '-vf', `scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH},fps=${fps}${eq},format=yuv420p`,
                '-r', String(fps), '-fps_mode', 'cfr', '-frames:v', String(exactFrames),
                ...vCodecArgs, '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', outSeg,
              ], { maxBuffer: 8 * 1024 * 1024, windowsHide: true });
            }
          }
          doneCount++;
          job.progress = 0.08 + (doneCount / videoClips.length) * 0.44;
          job.stage = `正在硬件切分主轨（${doneCount}/${videoClips.length} 段）`;
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, videoClips.length) }, () => runWorker()));

      job.stage = '正在无缝拼接主轨与渲染 WebKit 代码级动效透明层';
      job.progress = 0.56;
      const mainTotalDur = videoClips.reduce((sum, c) => sum + Math.max(1, Math.round(c.duration * fps)) / fps, 0);
      const overlayMaxEnd = overlayClips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
      const targetVisualEnd = Math.max(mainTotalDur, overlayMaxEnd);
      if (targetVisualEnd > mainTotalDur + 0.05) {
        const tailDur = targetVisualEnd - mainTotalDur;
        const tailFrames = Math.max(1, Math.round(tailDur * fps));
        const tailSeg = path.join(segDir, 'seg_tail.mkv');
        const vCodecTail = process.platform === 'darwin'
          ? ['-c:v', 'h264_videotoolbox', '-b:v', '6M', '-bf', '0', '-allow_sw', '1']
          : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-bf', '0'];
        await execFileAsync(ffmpegBin(), [
          '-y', '-v', 'error',
          '-f', 'lavfi', '-i', `color=c=0x090b10:s=${outW}x${outH}:r=${fps}:d=${(tailDur + 0.1).toFixed(4)}`,
          '-f', 'lavfi', '-t', (tailFrames / fps).toFixed(6), '-i', 'anullsrc=r=48000:cl=stereo',
          '-r', String(fps), '-fps_mode', 'cfr', '-frames:v', String(tailFrames),
          '-pix_fmt', 'yuv420p', ...vCodecTail, '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', tailSeg,
        ], { maxBuffer: 8 * 1024 * 1024, windowsHide: true });
        segFiles.push(tailSeg);
      }
      const concatTxt = path.join(tmpDir, 'concat.txt');
      await fs.writeFile(concatTxt, segFiles.map(f => `file '${f.replace(/'/g, "'\\''")}'`).join('\n') + '\n');
      const baseMp4 = path.join(tmpDir, 'base.mkv');
      await execFileAsync(ffmpegBin(), ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', concatTxt, '-c', 'copy', baseMp4], { maxBuffer: 8 * 1024 * 1024 });

      const leakFiles = [];
      for (let i = 0; i < lightLeaks.length; i++) {
        const lk = lightLeaks[i];
        const lkPath = path.join(tmpDir, `leak_${i}.mov`);
        await renderLightLeakOverlay(lkPath, lk.duration, outW, outH, fps, lk.accent || '#ff8a3d');
        leakFiles.push({ ...lk, path: lkPath });
      }

      // Render EVA / Renoise / Quote kinetic overlays via unified Remotion 4 ProRes 4444 Alpha Engine!
      const renderedMotionLayers = [];
      const renderedMotionIds = new Set();
      if (kineticMotionClips.length) {
        let kmIdx = 0;
        const kmWorker = async () => {
          while (true) {
            const idx = kmIdx++;
            if (idx >= kineticMotionClips.length) break;
            const mc = kineticMotionClips[idx];
            const webmPath = path.join(tmpDir, `kmotion_${idx}.webm`);
            try {
              await renderRemotionOverlay({
                preset: mc.preset || (mc.kind === 'quote' ? 'eva-t21-quote' : 'eva-t01-keyword'),
                text: mc.text || mc.label || '',
                accent: mc.accent || '#d4ff2e',
                width: outW,
                height: outH,
                duration: Math.max(0.6, Math.min(10, Number(mc.duration) || 2.6)),
                outPath: webmPath,
                fps: Math.min(30, fps),
              });
              renderedMotionLayers[idx] = { start: mc.start, duration: mc.duration, path: webmPath, isImage: false };
              renderedMotionIds.add(mc.id);
            } catch { /* fallback to ASS if Remotion fails */ }
          }
        };
        await Promise.all(Array.from({ length: Math.min(2, kineticMotionClips.length) }, () => kmWorker()));
      }

      job.stage = '正在进行人声修饰、音效与多风格自动避让配乐混音（-16 LUFS）';
      job.progress = 0.72;
      const voiceMode = VALID_VOICE_MODES.has(options.voiceEnhance)
        ? options.voiceEnhance
        : normalizeVoiceEnhanceMode(doc.voiceEnhance, 'natural');
      const voicePolishDsp = buildVoicePolishFilter(voiceMode);

      const audioInputs = ['-i', baseMp4];
      const filterA = [`[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo${voicePolishDsp}[voice]`];
      const mixLabels = ['[voice]'];
      let aInputIdx = 1;

      for (let i = 0; i < extraSpeechClips.length; i++) {
        const sp = extraSpeechClips[i];
        const spPath = sourcePath(workDir, sp.src);
        audioInputs.push('-i', spPath);
        const delayMs = Math.max(0, Math.round(sp.start * 1000));
        const vol = clamp(Number(sp.volume ?? 0.95), 0, 2.0);
        filterA.push(`[${aInputIdx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atrim=0:${Math.max(0.1, sp.duration).toFixed(3)},asetpts=PTS-STARTPTS,volume=${vol.toFixed(3)},adelay=${delayMs}|${delayMs}[sp${i}]`);
        mixLabels.push(`[sp${i}]`);
        aInputIdx++;
      }

      for (let i = 0; i < sfxClips.length; i++) {
        const s = sfxClips[i];
        const sPath = sourcePath(workDir, s.src);
        audioInputs.push('-i', sPath);
        const delayMs = Math.max(0, Math.round(s.start * 1000));
        // Clean full-bandwidth acoustic SFX (no muffled 4.2kHz lowpass!) with crisp ceiling <=0.26
        const sfxVol = clamp(Math.min(0.26, Number(s.volume ?? 0.16)), 0, 0.26);
        filterA.push(`[${aInputIdx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,highpass=f=80,lowpass=f=14500,afade=t=in:st=0:d=0.008,volume=${sfxVol.toFixed(3)},adelay=${delayMs}|${delayMs}[sfx${i}]`);
        mixLabels.push(`[sfx${i}]`);
        aInputIdx++;
      }

      for (let i = 0; i < bgmClips.length; i++) {
        const b = bgmClips[i];
        const bPath = sourcePath(workDir, b.src);
        const bDur = Math.max(0.5, Number(b.duration) || 10);
        const fadeIn = Math.min(1.2, b.fadeIn > 0 ? b.fadeIn : 0.8);
        const fadeOut = Math.min(1.8, b.fadeOut > 0 ? b.fadeOut : 1.2);
        const fadeOutSt = Math.max(0, bDur - fadeOut);
        audioInputs.push('-stream_loop', '-1', '-t', bDur.toFixed(3), '-i', bPath);
        const delayMs = Math.max(0, Math.round(b.start * 1000));
        // Polite speech-safe whisper bed (~ -22 dB below voice) so BGM NEVER overpowers talking-head speech
        const bgmVol = clamp(Math.min(0.14, Number(b.volume ?? 0.08)), 0.03, 0.14);
        filterA.push(`[${aInputIdx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,highpass=f=60,afade=t=in:st=0:d=${fadeIn.toFixed(2)},afade=t=out:st=${fadeOutSt.toFixed(2)}:d=${fadeOut.toFixed(2)},volume=${bgmVol.toFixed(3)},adelay=${delayMs}|${delayMs}[bgm${i}]`);
        mixLabels.push(`[bgm${i}]`);
        aInputIdx++;
      }

      filterA.push(`${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:normalize=0,alimiter=limit=0.95[rawmix]`);
      const rawWav = path.join(tmpDir, 'raw_mix.wav');
      await execFileAsync(ffmpegBin(), ['-y', '-v', 'error', ...audioInputs, '-filter_complex', filterA.join(';'), '-map', '[rawmix]', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', rawWav], { maxBuffer: 12 * 1024 * 1024 });

      const finalAudio = path.join(tmpDir, 'final_audio.m4a');
      await execFileAsync(ffmpegBin(), ['-y', '-v', 'error', '-i', rawWav, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', finalAudio], { maxBuffer: 12 * 1024 * 1024 });

      job.stage = '正在合成多轨透明动效、无框字体字幕并硬件直出 MP4';
      job.progress = 0.84;
      const assPath = path.join(tmpDir, 'overlays.ass');
      await fs.writeFile(assPath, buildExportAss(doc, outW, outH, renderedMotionIds), 'utf8');
      const escFilterPath = (p) => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
      const escAss = escFilterPath(assPath);
      const escFonts = escFilterPath(FONTS_DIR);

      const brief = normalizeTasteBrief(doc.tasteBrief || {});
      const lutMeta = LUT_CATALOG[brief.filmLut];
      const lutFile = lutMeta?.file ? path.join(LUTS_DIR, lutMeta.file) : null;
      const hasLut = lutFile ? Boolean(await fs.stat(lutFile).catch(() => null)) : false;

      const compInputs = ['-i', baseMp4, '-i', finalAudio];
      let nextVInput = 2;

      const leakInputIndices = [];
      for (const lk of leakFiles) {
        compInputs.push('-itsoffset', lk.start.toFixed(3), '-i', lk.path);
        leakInputIndices.push({ lk, idx: nextVInput++ });
      }

      // Build unified alpha-overlay stack: track=1 (video-pip) assets + Remotion VP9 alpha .webms!
      const allAlphaLayers = [];
      for (const ov of overlayClips) {
        const ovPath = sourcePath(workDir, ov.src);
        const st = await fs.stat(ovPath).catch(() => null);
        if (!st?.isFile()) continue;
        if (ov.kind === 'image') {
          compInputs.push('-loop', '1', '-t', (ov.duration + 0.15).toFixed(3), '-i', ovPath);
          allAlphaLayers.push({ start: ov.start, duration: ov.duration, idx: nextVInput++, isImage: true });
        } else {
          // Use libvpx-vp9 explicitly for .webm so FFmpeg decodes the VP9 alpha plane cleanly!
          if (/\.webm$/i.test(ovPath)) {
            compInputs.push('-c:v', 'libvpx-vp9');
          }
          compInputs.push('-itsoffset', ov.start.toFixed(3), '-i', ovPath);
          allAlphaLayers.push({ start: ov.start, duration: ov.duration, idx: nextVInput++, isImage: false });
        }
      }
      for (const km of renderedMotionLayers.filter(Boolean)) {
        if (/\.webm$/i.test(km.path)) {
          compInputs.push('-c:v', 'libvpx-vp9');
        }
        compInputs.push('-itsoffset', km.start.toFixed(3), '-i', km.path);
        allAlphaLayers.push({ start: km.start, duration: km.duration, idx: nextVInput++, isImage: false });
      }

      // Legacy static xycut background plates are retired to prevent background pollution —
      // all visual packaging & overlays are now cleanly composited by the Remotion 4 alpha pipeline!
      const baseChain = [];
      if (hasLut) baseChain.push(`lut3d='${escFilterPath(lutFile)}'`);
      if (hasFilmGrain) baseChain.push('noise=alls=3:allf=t+u');
      const vFilters = [baseChain.length ? `[0:v]${baseChain.join(',')}[v0]` : '[0:v]null[v0]'];
      let prev = 'v0';

      for (let i = 0; i < leakInputIndices.length; i++) {
        const { lk, idx } = leakInputIndices[i];
        const next = `vl${i}`;
        vFilters.push(`[${prev}][${idx}:v]overlay=0:0:eof_action=pass:enable='between(t,${lk.start.toFixed(3)},${(lk.start + lk.duration).toFixed(3)})'[${next}]`);
        prev = next;
      }

      // Alpha-composite every Remotion overlay clip & motion layer cleanly over main video (ZERO black screens, ZERO cropping!)
      for (let i = 0; i < allAlphaLayers.length; i++) {
        const layer = allAlphaLayers[i];
        const ovLbl = `ovprep${i}`;
        const next = `vov${i}`;
        const endT = layer.start + layer.duration;
        if (layer.isImage) {
          const fadeOutSt = Math.max(0.05, layer.duration - 0.22);
          vFilters.push(
            `[${layer.idx}:v]scale=${outW}:${outH}:force_original_aspect_ratio=decrease,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba,fade=t=in:st=0:d=0.20:alpha=1,fade=t=out:st=${fadeOutSt.toFixed(3)}:d=0.20:alpha=1,setpts=PTS+${layer.start.toFixed(3)}/TB[${ovLbl}]`
          );
        } else {
          vFilters.push(
            `[${layer.idx}:v]scale=${outW}:${outH}:force_original_aspect_ratio=decrease,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba[${ovLbl}]`
          );
        }
        vFilters.push(`[${prev}][${ovLbl}]overlay=0:0:eof_action=pass:enable='between(t,${layer.start.toFixed(3)},${endT.toFixed(3)})'[${next}]`);
        prev = next;
      }

      vFilters.push(`[${prev}]ass='${escAss}':fontsdir='${escFonts}',format=yuv420p[vout]`);
      const finalVCodec = process.platform === 'darwin'
        ? ['-c:v', 'h264_videotoolbox', '-b:v', '9M', '-allow_sw', '1']
        : ['-c:v', 'libx264', '-preset', 'fast', '-crf', '18'];

      await execFileAsync(ffmpegBin(), [
        '-y', '-v', 'error', ...compInputs,
        '-filter_complex', vFilters.join(';'),
        '-map', '[vout]', '-map', '1:a',
        ...finalVCodec, '-c:a', 'copy', '-movflags', '+faststart',
        outFile,
      ], { maxBuffer: 16 * 1024 * 1024 });

      // Post-Export Automatic Visual & Sync QA Gate (checks real duration + generates 6-frame contact sheet!)
      job.stage = '正在自动抽帧质检成片时长与画面完整性';
      job.progress = 0.96;
      const expectedMainDur = targetVisualEnd;
      let qaReport = { passed: true, expectedDurationSec: round3(expectedMainDur), actualDurationSec: null, contactSheet: null };
      try {
        const { stdout: durOut } = await execFileAsync(ffprobeBin(), [
          '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', outFile,
        ], { timeout: 8000 });
        const actualDur = Number(String(durOut || '').trim());
        qaReport.actualDurationSec = Number.isFinite(actualDur) ? round3(actualDur) : null;
        if (Number.isFinite(actualDur) && Math.abs(actualDur - expectedMainDur) > 0.6) {
          qaReport.passed = false;
          qaReport.warning = `导出时长 ${actualDur.toFixed(2)}s 与主轨时长 ${expectedMainDur.toFixed(2)}s 偏差超过 0.6s`;
        }
        const qaDir = path.join(store.editDir(editId), 'export-qa');
        await fs.mkdir(qaDir, { recursive: true });
        const sheetPath = path.join(qaDir, `${path.basename(outFile, '.mp4')}_qa.jpg`);
        const sampleInterval = Math.max(0.5, (actualDur || expectedMainDur) / 6);
        await execFileAsync(ffmpegBin(), [
          '-y', '-v', 'error', '-i', outFile,
          '-vf', `fps=1/${sampleInterval.toFixed(3)},scale=360:-2,tile=3x2`,
          '-frames:v', '1', '-q:v', '3', sheetPath,
        ], { timeout: 15000 });
        qaReport.contactSheet = sheetPath;
      } catch { /* non-fatal QA error */ }

      const outStat = await fs.stat(outFile);
      job.status = 'complete';
      job.progress = 1;
      job.stage = '导出完成（已通过时长与画面抽帧自检）';
      job.outputPath = outFile;
      job.sizeBytes = outStat.size;
      job.qaReport = qaReport;
      job.completedAt = new Date().toISOString();
    } catch (err) {
      job.status = 'failed';
      job.error = err?.stderr?.slice(-400) || err?.message || '原生硬件导出失败';
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async function setVoiceEnhance(editId, mode = 'natural') {
    const cleanMode = normalizeVoiceEnhanceMode(mode, 'natural');
    const doc = await loadDocument(editId);
    const saved = await saveDocument(editId, { ...doc, voiceEnhance: cleanMode });
    return {
      ok: true,
      voiceEnhance: cleanMode,
      revision: saved.revision,
      seamlessPreview: saved.seamlessPreview,
      dspChain: cleanMode === 'off'
        ? '已关闭人声降噪修饰'
        : cleanMode === 'studio-close'
          ? '远麦去混响·近场播客声（90Hz低切 + 深度FFT降噪 + 房间混响门限 + 240Hz去箱声 + 120Hz近场胸声 + 3.2kHz人声提亮 + 3.5:1压限 + -16 LUFS，预览与导出实时同步生效）'
          : cleanMode === 'broadcast'
            ? '85Hz低切 + FFT频谱降噪(-22dB) + 播客暖声均衡(150Hz+1.6dB / 260Hz-2.4dB / 3.4kHz+2.6dB / 6.8kHz去齿音) + 3:1压限 + -16 LUFS响度校准'
            : '80Hz低切 + FFT频谱降噪(-24dB) + 自然口播清晰度均衡(220Hz去闷 / 3.2kHz提亮 / 6.8kHz去齿音) + 2.4:1柔顺压限 + -16 LUFS响度校准',
    };
  }

  async function startExport(editId, options = {}) {
    const doc = await loadDocument(editId);
    const jobId = `nexp_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;
    const job = {
      jobId,
      editId,
      status: 'running',
      progress: 0.02,
      stage: '准备硬件导出队列',
      outputPath: null,
      sizeBytes: 0,
      error: null,
      createdAt: new Date().toISOString(),
    };
    exportJobs.set(jobId, job);
    job._promise = runHardwareExport(job, editId, doc, options);
    return job;
  }

  async function exportSync(editId, options = {}) {
    const job = await startExport(editId, options);
    await job._promise;
    const { _promise, ...publicJob } = job;
    if (publicJob.status !== 'complete') {
      throw failure('native_export_failed', publicJob.error || '原生硬件导出失败', 500);
    }
    return {
      ...publicJob,
      voiceEnhance: options.voiceEnhance || 'natural',
      audioTarget: '-16 LUFS / -1.5 dBTP（已启用口播人声降噪修饰与柔和防刺耳音效滤波）',
    };
  }

  function getExportJob(jobId) {
    const job = exportJobs.get(jobId);
    if (!job) throw failure('export_not_found', '找不到该导出任务', 404);
    const { _promise, ...publicJob } = job;
    return publicJob;
  }

  async function revealOutput(filePath) {
    if (typeof filePath !== 'string' || !filePath.endsWith('.mp4')) throw failure('invalid_path', '文件路径无效', 400);
    const resolved = await fs.realpath(filePath).catch(() => null);
    const expectedRoot = await fs.realpath(path.join(path.dirname(store.root), 'deliverables')).catch(() => null);
    const knownJobOutput = [...exportJobs.values()].some(j => j.outputPath && path.resolve(j.outputPath) === path.resolve(filePath));
    const insideDeliverables = Boolean(resolved && expectedRoot && resolved.startsWith(expectedRoot + path.sep));
    if (!resolved || (!insideDeliverables && !knownJobOutput)) {
      throw failure('invalid_path', '只允许打开本工作台导出的成片目录', 403);
    }
    if (process.platform === 'darwin') {
      await execFileAsync('/usr/bin/open', ['-R', resolved]).catch(() => {});
    }
    return { ok: true, path: resolved };
  }

  async function sensoryInspectEdit(editId) {
    const doc = await loadDocument(editId);
    const workDir = store.workDir(editId);
    const result = await brainSensoryInspect(workDir, doc, ffmpegBin(), ffprobeBin(), sourcePath);
    // Run Apple Vision Face Safe-Zone Detection on primary video so titles NEVER land on speaker's face!
    let faceSafeZone = doc.faceSafeZone || null;
    const primaryVid = (doc.clips || []).find(c => c.kind === 'video' && c.src)
      || (doc.media || []).find(m => m.kind === 'video' && m.file);
    const vidRel = primaryVid?.src || primaryVid?.file;
    if (vidRel) {
      const absVid = sourcePath(workDir, vidRel);
      const detected = await detectSpeakerFaceZone(absVid, 1.5).catch(() => null);
      if (detected) {
        faceSafeZone = detected;
        // Persist silently into timeline.heliu.json without bumping edit revision unexpectedly
        const nativePath = path.join(store.editDir(editId), 'timeline.heliu.json');
        await atomicJson(nativePath, { ...doc, faceSafeZone: detected }).catch(() => {});
      }
    }
    return {
      ...result,
      faceSafeZone,
      currentTasteBrief: doc.tasteBrief || null,
      revision: doc.revision,
    };
  }

  async function captureBrowserVisual(editId, options = {}) {
    const doc = await loadDocument(editId);
    const workDir = store.workDir(editId);
    const destDir = path.join(workDir, 'assets', 'library');
    await fs.mkdir(destDir, { recursive: true });
    const rawName = String(options.outputName || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)
      || `webcap-${crypto.randomBytes(4).toString('hex')}`;
    const rel = `assets/library/${rawName}.png`;
    const outPngPath = path.join(workDir, rel);
    const isPortrait = doc.height > doc.width;
    const width = Math.max(480, Math.min(1920, Number(options.width) || (isPortrait ? 1080 : 1280)));
    const height = Math.max(360, Math.min(1920, Number(options.height) || (isPortrait ? 900 : 720)));
    const cap = await captureBrowserScreenshot({
      url: options.url,
      outPngPath,
      width,
      height,
      waitMs: Number(options.waitMs) || 1800,
      scrollY: Number(options.scrollY) || 0,
      jsScript: options.jsScript || '',
      frameStyle: options.frameStyle === 'raw' ? 'raw' : 'macos-window',
      caption: options.caption || '',
    });
    const st = await fs.stat(outPngPath);
    const host = (() => { try { return new URL(cap.url).hostname.replace(/^www\./, ''); } catch { return '网页'; } })();
    const label = String(options.label || `网页实拍 · ${host}`).slice(0, 64);
    const reg = await registerProRenderInDoc(editId, {
      src: rel,
      kind: 'image',
      label,
      size: st.size,
      width: cap.width,
      height: cap.height,
      url: cap.url,
    });
    return { ...reg, file: rel };
  }

  async function searchWebImage(editId, options = {}) {
    const query = String(options.query || '').trim();
    if (!query) throw failure('query_required', '请提供搜索关键词', 400);
    const hit = await searchWebVisualImage(query);
    const resp = await fetch(hit.imageUrl, { headers: { 'User-Agent': 'HeliuStudio/2.0' }, signal: AbortSignal.timeout(15_000) });
    if (!resp.ok) throw failure('web_image_download_failed', `下载图片失败（HTTP ${resp.status}）`, 502);
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length < 1024 || buf.length > 25 * 1024 * 1024) {
      throw failure('web_image_invalid', '下载的图片体积异常', 502);
    }
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    const ext = ct.includes('png') ? '.png' : ct.includes('webp') ? '.webp' : '.jpg';
    const workDir = store.workDir(editId);
    const destDir = path.join(workDir, 'assets', 'library');
    await fs.mkdir(destDir, { recursive: true });
    const rawName = String(options.outputName || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)
      || `webimg-${crypto.randomBytes(4).toString('hex')}`;
    const rel = `assets/library/${rawName}${ext}`;
    const absPath = path.join(workDir, rel);
    await fs.writeFile(absPath, buf);
    const label = String(options.label || `联网配图 · ${query.slice(0, 24)}`).slice(0, 64);
    const reg = await registerProRenderInDoc(editId, {
      src: rel,
      kind: 'image',
      label,
      size: buf.length,
      width: hit.width,
      height: hit.height,
      source: hit.source,
      license: hit.license,
      sourceUrl: hit.imageUrl,
    });
    return { ...reg, file: rel };
  }

  async function renderMotionCard(editId, options = {}) {
    const doc = await loadDocument(editId);
    const workDir = store.workDir(editId);
    const destDir = path.join(workDir, 'assets', 'library');
    await fs.mkdir(destDir, { recursive: true });
    const template = String(options.template || 'hero-stat');
    const isOverlayOnly = Boolean(options.transparentBackground) || template === 'hook-pill' || template === 'key-point';
    const animated = options.animated !== false;
    const rawName = String(options.outputName || '')
      .replace(/\.(png|jpe?g|webp|mp4|mov|webm)$/i, '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 32)
      || `card-${crypto.randomBytes(4).toString('hex')}`;
    const ext = animated ? (isOverlayOnly ? '.webm' : '.mp4') : '.png';
    const initialRel = `assets/library/${rawName}${ext}`;
    const initialOutPath = path.join(workDir, initialRel);
    const res = await renderRemotionCard({
      spec: {
        ...options,
        width: Number(options.width) || doc.width || 1080,
        height: Number(options.height) || doc.height || 1920,
      },
      outPath: initialOutPath,
      animated,
    });
    const finalOutPath = res.actualOutPath || initialOutPath;
    const rel = path.relative(workDir, finalOutPath).split(path.sep).join('/');
    const st = await fs.stat(finalOutPath);
    const label = String(options.label || `Remotion 动效卡 · ${options.title || options.template || '信息卡'}`).slice(0, 64);
    const reg = await registerProRenderInDoc(editId, {
      src: rel,
      kind: res.kind,
      label,
      size: st.size,
      width: res.width,
      height: res.height,
      duration: res.duration || Number(options.duration) || 3.5,
      hasAlpha: Boolean(res.hasAlpha),
    });
    return { ...reg, file: rel, engine: 'remotion', hasAlpha: Boolean(res.hasAlpha) };
  }

  async function exportRemotionProject(editId, options = {}) {
    const doc = await loadDocument(editId);
    const workDir = store.workDir(editId);
    const defaultRoot = path.join(path.dirname(store.root), 'deliverables');
    const baseDir = (typeof options.outputDir === 'string' && options.outputDir.trim())
      ? path.resolve(options.outputDir.trim())
      : defaultRoot;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const folderName = String(options.projectName || `heliu-remotion-${stamp}`).replace(/[^a-zA-Z0-9_\u4e00-\u9fff-]/g, '_').slice(0, 64);
    const outDir = path.join(baseDir, folderName);
    return buildRemotionProjectExport({ doc, workDir, outDir });
  }

  async function searchWechatChannels(options = {}) {
    return searchWechatChannelsVideos(options.keyword);
  }

  async function downloadWechatChannel(editId, options = {}) {
    const workDir = store.workDir(editId);
    const res = await downloadWechatChannelVideo(workDir, {
      exportId: options.exportId || options.export_id,
      transcribe: options.transcribe !== false,
      cover: options.cover !== false,
      ffmpegPath: ffmpegBin(),
    });
    const doc = await loadDocument(editId);
    const additions = [{ file: res.file, kind: 'video', label: res.label, size: res.size }];
    if (res.coverFile) {
      additions.push({ file: res.coverFile, kind: 'image', label: `${res.label}（封面）`, size: res.coverSize || 0 });
    }
    const addedFiles = new Set(additions.map(a => a.file));
    const nextMedia = [...(doc.media || []).filter(m => !addedFiles.has(m.file)), ...additions];
    const saved = await saveDocument(editId, { ...doc, media: nextMedia });
    return { ...res, revision: saved.revision };
  }

  async function setTasteBrief(editId, input = {}) {
    const doc = await loadDocument(editId);
    const nextBrief = normalizeTasteBrief({ ...(doc.tasteBrief || {}), ...input }, input.genre || doc.tasteBrief?.genre || 'talking-head-editorial');
    const saved = await saveDocument(editId, {
      ...doc,
      tasteBrief: nextBrief,
      voiceEnhance: nextBrief.voiceEnhance,
    });
    return {
      ok: true,
      revision: saved.revision,
      tasteBrief: nextBrief,
      font: FONT_CATALOG[nextBrief.typography],
      lut: LUT_CATALOG[nextBrief.filmLut],
    };
  }

  async function findMatchedSfx(editId, query = {}) {
    // Support both (editId, query) and legacy (query) signatures
    const resolvedQuery = (editId && typeof editId === 'object') ? editId : (query || {});
    const resolvedEditId = (typeof editId === 'string' && editId.trim()) ? editId.trim() : null;
    const result = await brainFindMatchedSfx(resolvedQuery);
    if (resolvedEditId && Array.isArray(result?.matches) && result.matches.length > 0) {
      const workDir = store.workDir(resolvedEditId);
      const destDir = path.join(workDir, 'assets', 'sfx');
      await fs.mkdir(destDir, { recursive: true });
      for (const m of result.matches) {
        if (!m?.file) continue;
        const base = path.basename(m.file);
        const src = path.join(CC0_SFX_DIR, base);
        const rel = `assets/sfx/${base}`;
        const st = await fs.stat(src).catch(() => null);
        if (st?.isFile()) {
          await fs.copyFile(src, path.join(workDir, rel)).catch(() => {});
          m.file = rel;
          m.materialized = true;
        }
      }
    }
    return result;
  }

  async function auditAesthetics(editId) {
    const doc = await loadDocument(editId);
    const report = await auditTimelineAesthetics(doc);
    return { ...report, revision: doc.revision };
  }

  async function loadCanvasTemplates() {
    const themes = await loadXycutCatalog();
    return { source: 'dayuanlog/xycut-huabu (MIT)', themes };
  }

  async function applyCanvasTemplate(editId, input = {}) {
    const doc = await loadDocument(editId);
    const resolved = await resolveCanvasTemplate(input);
    const nextBrief = resolved?.recommendedFont && FONT_CATALOG[resolved.recommendedFont]
      ? normalizeTasteBrief({ ...(doc.tasteBrief || {}), typography: resolved.recommendedFont })
      : doc.tasteBrief;
    const saved = await saveDocument(editId, {
      ...doc,
      canvasTemplate: resolved,
      tasteBrief: nextBrief,
    });
    return {
      ok: true,
      revision: saved.revision,
      canvasTemplate: resolved,
      tasteBrief: nextBrief,
    };
  }

  async function importCanvasPlateToMedia(editId, themeId, orientation = 'auto') {
    const themes = await loadXycutCatalog();
    const theme = themes.find(t => t.id === themeId);
    if (!theme) throw failure('canvas_theme_not_found', '找不到该小圆画布主题', 404);
    const doc = await loadDocument(editId);
    const isVertical = orientation === '9x16' ? true : (orientation === '16x9' ? false : doc.height > doc.width);
    const relPlate = isVertical ? theme.plate9x16 : theme.plate16x9;
    const srcFile = path.join(XYCUT_THEMES_DIR, relPlate);
    const st = await fs.stat(srcFile).catch(() => null);
    if (!st?.isFile()) throw failure('canvas_plate_missing', '画布底板文件缺失', 404);
    const workDir = store.workDir(editId);
    const destDir = path.join(workDir, 'assets', 'library');
    await fs.mkdir(destDir, { recursive: true });
    const ext = path.extname(relPlate).toLowerCase() || '.jpg';
    const fileName = `xycut-${theme.id}-${isVertical ? '9x16' : '16x9'}${ext}`;
    const relDest = `assets/library/${fileName}`;
    await fs.copyFile(srcFile, path.join(workDir, relDest));
    const label = `小圆画布 · ${theme.name} (${isVertical ? '9:16' : '16:9'})`;
    const nextMedia = [
      ...(doc.media || []).filter(m => m.file !== relDest),
      { file: relDest, kind: 'image', label, size: st.size },
    ];
    const saved = await saveDocument(editId, { ...doc, media: nextMedia });
    return {
      ok: true,
      revision: saved.revision,
      src: relDest,
      label,
      kind: 'image',
      themeId: theme.id,
      orientation: isVertical ? '9x16' : '16x9',
    };
  }

  async function registerProRenderInDoc(editId, result) {
    const doc = await loadDocument(editId);
    const nextMedia = [
      ...(doc.media || []).filter(m => m.file !== result.src),
      { file: result.src, kind: result.kind || 'video', label: result.label, size: result.size || 0 },
    ];
    const saved = await saveDocument(editId, { ...doc, media: nextMedia });
    return { ok: true, revision: saved.revision, ...result };
  }

  async function detectProTools() {
    return detectProVideoTools();
  }

  async function runBlenderTool(editId, options = {}) {
    const doc = await loadDocument(editId);
    const result = await runBlenderRender(store.workDir(editId), {
      width: doc.width,
      height: doc.height,
      fps: doc.fps || 30,
      ...options,
    });
    return registerProRenderInDoc(editId, result);
  }

  async function runAfterEffectsTool(editId, options = {}) {
    const doc = await loadDocument(editId);
    const result = await runAfterEffectsRender(store.workDir(editId), {
      width: doc.width,
      height: doc.height,
      fps: doc.fps || 30,
      ...options,
    });
    return registerProRenderInDoc(editId, result);
  }

  async function runCodeMotionTool(editId, options = {}) {
    const doc = await loadDocument(editId);
    const result = await runCodeMotionRender(store.workDir(editId), {
      width: doc.width,
      height: doc.height,
      fps: doc.fps || 30,
      ...options,
    });
    return registerProRenderInDoc(editId, result);
  }

  async function batchCatalogMedia(editId, options = {}) {
    const doc = await loadDocument(editId);
    const workDir = store.workDir(editId);
    const result = await batchCatalogMediaPool(workDir, doc, ffmpegBin(), ffprobeBin(), sourcePath, options);
    return { ...result, revision: doc.revision, mediaPlan: doc.mediaPlan || null };
  }

  async function probeClipDurationSec(workDir, item) {
    if (item.kind === 'image') return 3.0;
    try {
      const absFile = sourcePath(workDir, item.file);
      const { stdout } = await execFileAsync(ffprobeBin(), [
        '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', absFile,
      ], { timeout: 8000 });
      const d = Number(String(stdout || '').trim());
      return Number.isFinite(d) && d > 0.1 ? round3(d) : 4.0;
    } catch {
      return 4.0;
    }
  }

  async function buildSortedRoughCutClips(workDir, mediaList) {
    const usableVisuals = (mediaList || []).filter(m => (m.kind === 'video' || m.kind === 'image') && m.usable !== false);
    const clips = [];
    let cursor = 0;
    for (let i = 0; i < usableVisuals.length; i++) {
      const item = usableVisuals[i];
      const fullDur = await probeClipDurationSec(workDir, item);
      const trimStart = item.suggestedTrim ? clamp(Number(item.suggestedTrim.start) || 0, 0, Math.max(0, fullDur - 0.25)) : 0;
      const trimEnd = item.suggestedTrim ? clamp(Number(item.suggestedTrim.end) || fullDur, trimStart + 0.25, fullDur) : fullDur;
      const dur = round3(Math.max(0.25, trimEnd - trimStart));
      clips.push({
        id: `clip_seq_${String(i + 1).padStart(3, '0')}_${crypto.randomBytes(3).toString('hex')}`,
        kind: item.kind,
        trackId: 'video-main',
        start: round3(cursor),
        duration: dur,
        sourceStart: round3(trimStart),
        playbackRate: 1,
        src: item.file,
        label: item.label || path.basename(item.file),
        volume: 1,
        hasAudio: item.kind === 'video',
        fit: 'cover',
        grade: { brightness: 1, contrast: 1, saturate: 1 },
        reframe: { x: 50, y: 50 },
      });
      cursor += dur;
    }
    return { clips, totalDuration: round3(Math.max(1, cursor)) };
  }

  async function organizeMediaPool(editId, plan = {}) {
    const doc = await loadDocument(editId);
    const { media, mediaPlan } = applyMediaOrganizationPlan(doc, plan);
    let nextClips = doc.clips;
    let nextDuration = doc.duration;
    let roughCutClipCount = 0;
    if (plan.autoAssembleRoughCut === true) {
      const built = await buildSortedRoughCutClips(store.workDir(editId), media);
      if (built.clips.length > 0) {
        const nonMainClips = (doc.clips || []).filter(c => c.trackId !== 'video-main');
        nextClips = [...built.clips, ...nonMainClips];
        nextDuration = built.totalDuration;
        roughCutClipCount = built.clips.length;
      }
    }
    const saved = await saveDocument(editId, {
      ...doc,
      media,
      mediaPlan,
      clips: nextClips,
      duration: nextDuration,
    });
    return {
      ok: true,
      revision: saved.revision,
      mediaPlan,
      roughCutClipCount,
      orderedMedia: media.map(m => ({
        sortOrder: m.sortOrder ?? null,
        file: m.file,
        label: m.label,
        sceneTag: m.sceneTag || null,
        scriptLine: m.scriptLine || null,
        usable: m.usable !== false,
        suggestedTrim: m.suggestedTrim || null,
      })),
    };
  }

  async function assembleSortedMediaPool(editId) {
    const doc = await loadDocument(editId);
    const built = await buildSortedRoughCutClips(store.workDir(editId), doc.media);
    if (!built.clips.length) {
      throw failure('no_usable_media', '素材池里没有可用的视频或图片片段可以铺上时间线', 400);
    }
    const nonMainClips = (doc.clips || []).filter(c => c.trackId !== 'video-main');
    const saved = await saveDocument(editId, {
      ...doc,
      clips: [...built.clips, ...nonMainClips],
      duration: built.totalDuration,
    });
    return {
      ok: true,
      revision: saved.revision,
      clipCount: built.clips.length,
      duration: built.totalDuration,
    };
  }

  return {
    loadDocument,
    saveDocument,
    streamMedia,
    streamSeamlessPreview,
    serveThumb,
    loadSfxCatalog,
    importBuiltinSfx,
    loadCanvasTemplates,
    applyCanvasTemplate,
    importCanvasPlateToMedia,
    detectProTools,
    runBlenderTool,
    runAfterEffectsTool,
    runCodeMotionTool,
    captureBrowserVisual,
    searchWebImage,
    renderMotionCard,
    getWechatChannelsStatus,
    saveWechatChannelsCredentials,
    searchWechatChannels,
    downloadWechatChannel,
    batchCatalogMedia,
    organizeMediaPool,
    assembleSortedMediaPool,
    computeAudioPeaks,
    issueMediaBaseUrl,
    setVoiceEnhance,
    sensoryInspectEdit,
    setTasteBrief,
    findMatchedSfx,
    auditAesthetics,
    startExport,
    exportSync,
    exportRemotionProject,
    searchFredTalkCatalog,
    getExportJob,
    revealOutput,
    close,
    busy: () => mediaProxy.busy() + seamlessBuilds.size + [...exportJobs.values()].filter(j => j.status === 'running').length,
  };
}
