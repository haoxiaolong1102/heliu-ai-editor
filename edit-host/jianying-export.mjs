import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseHTML } from 'linkedom';
import { failure, sourcePath } from './project-store.mjs';

const execute = promisify(execFile);

const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|avi)$/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;
const AUDIO_EXT = /\.(mp3|wav|m4a|ogg|oga|aac|flac|opus|aiff?)$/i;

const uuid = () => crypto.randomUUID().toUpperCase();
const toUs = seconds => Math.max(0, Math.round((Number(seconds) || 0) * 1_000_000));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function defaultJianyingDraftsRoot() {
  if (process.env.MENGYANG_JIANYING_DRAFTS_DIR) return process.env.MENGYANG_JIANYING_DRAFTS_DIR;
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Movies', 'JianyingPro', 'User Data', 'Projects', 'com.lveditor.draft');
  }
  return path.join(os.homedir(), 'AppData', 'Local', 'JianyingPro', 'User Data', 'Projects', 'com.lveditor.draft');
}

export async function detectJianyingDraftsRoot() {
  const candidate = defaultJianyingDraftsRoot();
  try {
    const stat = await fs.stat(candidate);
    if (stat.isDirectory()) return candidate;
  } catch { /* JianyingPro drafts directory not present */ }
  return null;
}

function sanitizeDraftName(name) {
  const cleaned = String(name || '萌样剪辑工程')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .trim()
    .slice(0, 64);
  return cleaned || '萌样剪辑工程';
}

function parseColorRgb(style) {
  const match = /(?:^|;)\s*color\s*:\s*([^;]+)/iu.exec(String(style || ''));
  const raw = match ? match[1].trim() : '';
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1];
    return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
  }
  const rgb = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(raw);
  if (rgb) return [clamp(Number(rgb[1]) / 255, 0, 1), clamp(Number(rgb[2]) / 255, 0, 1), clamp(Number(rgb[3]) / 255, 0, 1)];
  return [1, 1, 1];
}

function parseFontSizePx(style, fallback = 44) {
  const match = /(?:^|;)\s*font-size\s*:\s*([\d.]+)\s*px/iu.exec(String(style || ''));
  const px = match ? Number(match[1]) : fallback;
  return Number.isFinite(px) && px > 0 ? px : fallback;
}

async function probeMedia(filePath) {
  try {
    const { stdout } = await execute(process.env.PRODUCER_FFPROBE_PATH || 'ffprobe', [
      '-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath,
    ], { maxBuffer: 2 * 1024 * 1024, timeout: 15_000 });
    const info = JSON.parse(stdout || '{}');
    const streams = Array.isArray(info.streams) ? info.streams : [];
    const video = streams.find(s => s.codec_type === 'video');
    const audio = streams.find(s => s.codec_type === 'audio');
    const durSec = Number(info.format?.duration || video?.duration || audio?.duration || 0);
    return {
      durationUs: durSec > 0 ? toUs(durSec) : 5_000_000,
      width: Number(video?.width) || 1920,
      height: Number(video?.height) || 1080,
      hasAudio: Boolean(audio),
    };
  } catch {
    return { durationUs: 5_000_000, width: 1920, height: 1080, hasAudio: false };
  }
}

async function cloneOrCopy(src, dst) {
  try {
    if (process.platform === 'darwin') {
      await execute('/bin/cp', ['-c', src, dst], { timeout: 30_000 });
      return;
    }
  } catch { /* fallback to standard copy */ }
  await fs.copyFile(src, dst);
}

function buildTextMaterial(id, text, style, isCaption) {
  const rgb = parseColorRgb(style);
  const px = parseFontSizePx(style, isCaption ? 46 : 42);
  // JianyingPro text size roughly scales ~1/5 of 1080p px
  const jySize = Math.round(clamp(px / 5.2, 5, 22) * 10) / 10;
  const contentJson = JSON.stringify({
    styles: [{
      fill: { alpha: 1.0, content: { render_type: 'solid', solid: { alpha: 1.0, color: rgb } } },
      font: { id: '', path: '' },
      range: [0, text.length],
      size: jySize,
      bold: true,
      strokes: [{
        content: { solid: { alpha: 0.9, color: [0, 0, 0] } },
        width: 0.08,
      }],
    }],
    text,
  });
  return {
    id,
    type: isCaption ? 'subtitle' : 'text',
    content: contentJson,
    alignment: isCaption ? 1 : 0,
    font_size: jySize,
    text_color: '#FFFFFF',
    text_alpha: 1.0,
    background_alpha: isCaption ? 0.0 : 0.72,
    background_color: isCaption ? '' : '#0E1016',
    background_round_radius: isCaption ? 0 : 0.25,
    background_style: isCaption ? 0 : 1,
    has_shadow: true,
    shadow_alpha: 0.8,
    shadow_color: '#000000',
    shadow_distance: 4,
    shadow_smoothing: 0.4,
    line_spacing: 0.04,
    letter_spacing: 0.0,
    global_alpha: 1.0,
  };
}

function makeEmptyMaterials() {
  return {
    ai_translates: [], audio_balances: [], audio_effects: [], audio_fades: [], audio_track_indexes: [],
    audios: [], beats: [], canvases: [], chromas: [], color_curves: [], digital_humans: [], drafts: [],
    effects: [], flowers: [], green_screens: [], handwrites: [], hsl: [], images: [], log_color_wheels: [],
    loudnesses: [], manual_deformations: [], masks: [], material_animations: [], material_colors: [],
    placeholders: [], plugin_effects: [], primary_color_wheels: [], realtime_denoises: [], shapes: [],
    smart_crops: [], smart_relights: [], sound_channel_mappings: [], speeds: [], stickers: [],
    tail_leaders: [], text_templates: [], texts: [], time_marks: [], transitions: [], video_effects: [],
    video_trackings: [], videos: [], vocal_beautifys: [], vocal_separations: [],
  };
}

function assignTrackLanes(items) {
  // Respect explicit data-track-index first, then split any remaining overlaps into non-overlapping Jianying lanes.
  const groups = new Map();
  for (const item of items) {
    const key = Number.isFinite(item.trackIndex) ? item.trackIndex : 0;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const lanes = [];
  for (const [, list] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
    list.sort((a, b) => a.startUs - b.startUs);
    const subLanes = [];
    for (const seg of list) {
      let placed = false;
      for (const lane of subLanes) {
        const last = lane[lane.length - 1];
        if (last.startUs + last.durationUs <= seg.startUs + 1000) {
          // Clamp 1ms rounding overlap so Jianying tracks stay clean on a single lane
          if (seg.startUs < last.startUs + last.durationUs) {
            seg.startUs = last.startUs + last.durationUs;
          }
          lane.push(seg);
          placed = true;
          break;
        }
      }
      if (!placed) subLanes.push([seg]);
    }
    lanes.push(...subLanes);
  }
  return lanes;
}

export async function exportJianyingDraft(store, editId, options = {}) {
  const workDir = await fs.realpath(store.workDir(editId));
  const htmlPath = path.join(workDir, 'index.html');
  const html = await fs.readFile(htmlPath, 'utf8');
  const doc = parseHTML(html).document;
  const root = doc.querySelector('[data-composition-id="main"]') || doc.querySelector('[data-composition-id]');
  if (!root) throw failure('当前工程缺少有效时间线结构，无法导出剪映草稿', 400);

  const width = Math.max(2, Number(root.getAttribute('data-width')) || 1920);
  const height = Math.max(2, Number(root.getAttribute('data-height')) || 1080);
  const fps = Math.max(1, Number(root.getAttribute('data-fps')) || 30);

  const detectedRoot = await detectJianyingDraftsRoot();
  const useJianyingDir = options.installToJianying !== false && Boolean(detectedRoot);
  const baseOutDir = options.outputRoot
    ? path.resolve(options.outputRoot)
    : useJianyingDir
      ? detectedRoot
      : path.join(os.homedir(), 'Downloads', '萌样剪映草稿');
  await fs.mkdir(baseOutDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
  const titleBase = sanitizeDraftName(options.name || doc.querySelector('title')?.textContent || '萌样剪辑工程');
  const draftName = `${titleBase}_${stamp}`;
  const draftDir = path.join(baseOutDir, draftName);
  const resourcesDir = path.join(draftDir, 'Resources');
  await fs.mkdir(resourcesDir, { recursive: true });

  const draftId = uuid();
  const nowUs = Date.now() * 1000;
  const materials = makeEmptyMaterials();
  const copiedMedia = new Map();
  let totalCopiedBytes = 0;

  async function stageLocalFile(rawSrc) {
    if (!rawSrc || /^(?:https?:|data:|blob:|\/)/i.test(rawSrc)) return null;
    const rel = path.posix.normalize(decodeURIComponent(rawSrc.split(/[?#]/, 1)[0]).replace(/^\.\//, ''));
    if (copiedMedia.has(rel)) return copiedMedia.get(rel);
    const absSrc = sourcePath(workDir, rel);
    const stat = await fs.stat(absSrc).catch(() => null);
    if (!stat?.isFile()) return null;
    const ext = path.extname(rel) || '.bin';
    const base = sanitizeDraftName(path.basename(rel, ext)) + '_' + crypto.createHash('sha1').update(rel).digest('hex').slice(0, 6) + ext;
    const dst = path.join(resourcesDir, base);
    await cloneOrCopy(absSrc, dst);
    totalCopiedBytes += stat.size;
    const meta = await probeMedia(dst);
    const staged = { rel, dst, fileName: path.basename(rel), size: stat.size, ...meta };
    copiedMedia.set(rel, staged);
    return staged;
  }

  const videoEntries = [];
  const audioEntries = [];
  const textEntries = [];
  let maxEndUs = toUs(root.getAttribute('data-duration') || 0);

  const nodes = [...root.querySelectorAll('video[data-start], img[data-start], audio[data-start], div[data-start][id]')];
  for (const node of nodes) {
    if (node.closest('[data-hidden]')) continue;
    const startSec = Number(node.getAttribute('data-start'));
    if (!Number.isFinite(startSec) || startSec < 0) continue;
    const startUs = toUs(startSec);
    const durAttr = Number(node.getAttribute('data-duration'));
    const trackIndex = Number(node.getAttribute('data-track-index'));
    const tag = node.localName;

    if (tag === 'video' || tag === 'img') {
      const staged = await stageLocalFile(node.getAttribute('src'));
      if (!staged) continue;
      const isPhoto = tag === 'img' || IMAGE_EXT.test(staged.rel);
      const durUs = Number.isFinite(durAttr) && durAttr > 0 ? toUs(durAttr) : (isPhoto ? 4_000_000 : staged.durationUs);
      const offsetSec = Number(node.getAttribute('data-media-offset') ?? node.getAttribute('data-playback-start') ?? 0);
      const srcStartUs = isPhoto ? 0 : Math.max(0, toUs(offsetSec));
      const rate = Number(node.getAttribute('data-playback-rate')) || 1;
      const volume = node.hasAttribute('muted') ? 0 : clamp(Number(node.getAttribute('data-volume') ?? 1), 0, 2);
      const matId = uuid();
      const speedId = uuid();
      const canvasId = uuid();
      materials.videos.push({
        id: matId,
        type: isPhoto ? 'photo' : 'video',
        path: staged.dst,
        material_name: node.getAttribute('data-label') || staged.fileName,
        duration: isPhoto ? 10_800_000_000 : staged.durationUs,
        width: staged.width,
        height: staged.height,
        has_audio: !isPhoto && staged.hasAudio,
        category_id: '',
        category_name: 'local',
        check_flag: 62978047,
        crop: { lower_left_x: 0, lower_left_y: 1, lower_right_x: 1, lower_right_y: 1, upper_left_x: 0, upper_left_y: 0, upper_right_x: 1, upper_right_y: 0 },
        crop_ratio: 'free',
        crop_scale: 1.0,
        aigc_type: 'none',
      });
      materials.speeds.push({ curve_speed: null, id: speedId, mode: 0, speed: rate, type: 'speed' });
      materials.canvases.push({ album_image: '', blur: 0, color: '', id: canvasId, image: '', image_id: '', image_name: '', source_platform: 0, team_id: '', type: 'canvas_color' });
      videoEntries.push({
        trackIndex: Number.isFinite(trackIndex) ? trackIndex : 0,
        startUs,
        durationUs: durUs,
        segment: {
          id: uuid(),
          material_id: matId,
          extra_material_refs: [speedId, canvasId],
          source_timerange: { start: srcStartUs, duration: Math.round(durUs * rate) },
          target_timerange: { start: startUs, duration: durUs },
          speed: rate,
          volume,
          last_nonzero_volume: volume > 0 ? volume : 1.0,
          visible: true,
          reverse: false,
          render_index: 0,
          track_render_index: 0,
          track_attribute: 0,
          clip: { alpha: 1.0, flip: { horizontal: false, vertical: false }, rotation: 0.0, scale: { x: 1.0, y: 1.0 }, transform: { x: 0.0, y: 0.0 } },
          uniform_scale: { on: true, value: 1.0 },
          common_keyframes: [],
          keyframe_refs: [],
          enable_adjust: true,
          enable_color_curves: true,
          enable_color_match_adjust: false,
          enable_color_wheels: true,
          enable_lut: true,
          enable_smart_color_adjust: false,
          cartoon: false,
          is_placeholder: false,
          is_tone_modify: false,
          intensifies_audio: false,
        },
      });
      maxEndUs = Math.max(maxEndUs, startUs + durUs);
    } else if (tag === 'audio') {
      const staged = await stageLocalFile(node.getAttribute('src'));
      if (!staged) continue;
      const durUs = Number.isFinite(durAttr) && durAttr > 0 ? toUs(durAttr) : staged.durationUs;
      const offsetSec = Number(node.getAttribute('data-media-offset') ?? node.getAttribute('data-playback-start') ?? 0);
      const srcStartUs = Math.max(0, toUs(offsetSec));
      const rate = Number(node.getAttribute('data-playback-rate')) || 1;
      const volume = node.hasAttribute('muted') ? 0 : clamp(Number(node.getAttribute('data-volume') ?? 1), 0, 2);
      const matId = uuid();
      const speedId = uuid();
      materials.audios.push({
        id: matId,
        type: 'extract_music',
        path: staged.dst,
        name: node.getAttribute('data-label') || staged.fileName,
        duration: staged.durationUs,
        category_id: '',
        category_name: 'local',
        check_flag: 1,
        local_material_id: matId,
        music_id: matId,
        source_platform: 0,
      });
      materials.speeds.push({ curve_speed: null, id: speedId, mode: 0, speed: rate, type: 'speed' });
      audioEntries.push({
        trackIndex: Number.isFinite(trackIndex) ? trackIndex : 0,
        startUs,
        durationUs: durUs,
        segment: {
          id: uuid(),
          material_id: matId,
          extra_material_refs: [speedId],
          source_timerange: { start: srcStartUs, duration: Math.round(durUs * rate) },
          target_timerange: { start: startUs, duration: durUs },
          speed: rate,
          volume,
          last_nonzero_volume: volume > 0 ? volume : 1.0,
          visible: true,
          reverse: false,
          render_index: 0,
          track_render_index: 0,
          track_attribute: 0,
          common_keyframes: [],
          keyframe_refs: [],
          cartoon: false,
          is_placeholder: false,
          is_tone_modify: false,
          intensifies_audio: false,
        },
      });
      maxEndUs = Math.max(maxEndUs, startUs + durUs);
    } else if (tag === 'div') {
      const text = String(node.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const durUs = Number.isFinite(durAttr) && durAttr > 0 ? toUs(durAttr) : 3_000_000;
      const style = node.getAttribute('style') || '';
      const isCaption = node.getAttribute('data-track-kind') === 'captions'
        || node.getAttribute('data-timeline-role') === 'caption'
        || /^(?:text_)?caption[_-]/i.test(node.id || '');
      const matId = uuid();
      materials.texts.push(buildTextMaterial(matId, text, style, isCaption));
      textEntries.push({
        trackIndex: Number.isFinite(trackIndex) ? trackIndex : (isCaption ? 1 : 0),
        startUs,
        durationUs: durUs,
        segment: {
          id: uuid(),
          material_id: matId,
          extra_material_refs: [],
          source_timerange: null,
          target_timerange: { start: startUs, duration: durUs },
          speed: 1.0,
          volume: 1.0,
          visible: true,
          reverse: false,
          render_index: isCaption ? 15000 : 14000,
          track_render_index: 0,
          track_attribute: 0,
          clip: {
            alpha: 1.0,
            flip: { horizontal: false, vertical: false },
            rotation: 0.0,
            scale: { x: 1.0, y: 1.0 },
            transform: isCaption ? { x: 0.0, y: -0.78 } : { x: -0.32, y: -0.52 },
          },
          uniform_scale: { on: true, value: 1.0 },
          common_keyframes: [],
          keyframe_refs: [],
          cartoon: false,
          is_placeholder: false,
        },
      });
      maxEndUs = Math.max(maxEndUs, startUs + durUs);
    }
  }

  const tracks = [];
  for (const [idx, lane] of assignTrackLanes(videoEntries).entries()) {
    tracks.push({ attribute: 0, flag: 0, id: uuid(), is_default_name: idx === 0, name: idx === 0 ? '' : `视频轨 ${idx + 1}`, segments: lane.map(x => x.segment), type: 'video' });
  }
  for (const [idx, lane] of assignTrackLanes(textEntries).entries()) {
    tracks.push({ attribute: 0, flag: 0, id: uuid(), is_default_name: true, name: `文字轨 ${idx + 1}`, segments: lane.map(x => x.segment), type: 'text' });
  }
  for (const [idx, lane] of assignTrackLanes(audioEntries).entries()) {
    tracks.push({ attribute: 0, flag: 0, id: uuid(), is_default_name: true, name: `音频轨 ${idx + 1}`, segments: lane.map(x => x.segment), type: 'audio' });
  }

  const draftContent = {
    canvas_config: { height, ratio: 'original', width },
    color_space: 0,
    config: {
      adjust_max_index: 1, attachment_info: [], combination_max_index: 1, export_range: null,
      extract_audio_last_index: 1, lyrics_recognition_id: '', lyrics_sync: true, maintrack_adsorb: true,
      material_save_mode: 0, multi_language_current: 'none', original_sound_last_index: 1,
      record_audio_last_index: 1, sticker_max_index: 1, subtitle_recognition_id: '', subtitle_sync: true,
      system_font_list: [], video_mute: false, zoom_info_params: null,
    },
    cover: null,
    create_time: Math.floor(nowUs / 1_000_000),
    duration: maxEndUs,
    extra_info: null,
    fps,
    free_render_index_mode_on: false,
    group_container: null,
    id: draftId,
    keyframe_graph_list: [],
    keyframes: { adjusts: [], audios: [], effects: [], filters: [], handwrites: [], stickers: [], texts: [], videos: [] },
    last_modified_platform: { app_id: 3704, app_source: 'lv', app_version: '6.0.0', os: process.platform === 'darwin' ? 'mac' : 'windows' },
    materials,
    mutable_config: null,
    name: draftName,
    new_version: '110.0.0',
    platform: { app_id: 3704, app_source: 'lv', app_version: '6.0.0', os: process.platform === 'darwin' ? 'mac' : 'windows' },
    relationships: [],
    render_index_track_mode_on: true,
    retouch_cover: null,
    source: 'default',
    static_cover_image_path: '',
    time_marks: null,
    tracks,
    update_time: Math.floor(nowUs / 1_000_000),
    version: 360000,
  };

  const draftMeta = {
    draft_cloud_capcut_purchase_info: '',
    draft_cloud_last_action_download: false,
    draft_cloud_materials: [],
    draft_cloud_purchase_info: '',
    draft_cloud_template_id: '',
    draft_cloud_tutorial_info: '',
    draft_cloud_videocut_purchase_info: '',
    draft_cover: '',
    draft_fold_path: draftDir,
    draft_id: draftId,
    draft_is_ai_shorts: false,
    draft_is_invisible: false,
    draft_materials: [
      { type: 0, value: [...copiedMedia.values()].map(m => ({ create_time: Math.floor(nowUs / 1_000_000), duration: m.durationUs, extra_info: m.fileName, file_Path: m.dst, height: m.height, id: uuid(), import_time: Math.floor(nowUs / 1_000_000), metetype: AUDIO_EXT.test(m.rel) ? 'music' : IMAGE_EXT.test(m.rel) ? 'photo' : 'video', width: m.width })) },
    ],
    draft_materials_copied_info: [],
    draft_name: draftName,
    draft_new_version: '',
    draft_root_path: baseOutDir,
    draft_timeline_materials_size: totalCopiedBytes,
    draft_type: '',
    tm_draft_create: nowUs,
    tm_draft_modified: nowUs,
    tm_draft_removed: 0,
    tm_duration: maxEndUs,
  };

  const serialized = JSON.stringify(draftContent, null, 2);
  await fs.writeFile(path.join(draftDir, 'draft_info.json'), serialized, 'utf8');
  await fs.writeFile(path.join(draftDir, 'draft_content.json'), serialized, 'utf8');
  await fs.writeFile(path.join(draftDir, 'draft_meta_info.json'), JSON.stringify(draftMeta, null, 2), 'utf8');
  await fs.writeFile(path.join(draftDir, 'draft_agency_config.json'), JSON.stringify({ is_auto_agency_enabled: false, is_auto_agency_popup: false, is_single_agency_mode: false, marterials: null, use_converter: false, video_resolution: 720 }), 'utf8');
  await fs.writeFile(path.join(draftDir, 'draft_virtual_store.json'), JSON.stringify({ draft_materials: [], draft_virtual_store: [] }), 'utf8');

  // Register into JianyingPro root_meta_info.json if exporting directly into JianyingPro's drafts root
  let registeredInJianying = false;
  if (useJianyingDir) {
    const rootMetaPath = path.join(baseOutDir, 'root_meta_info.json');
    try {
      const existingRaw = await fs.readFile(rootMetaPath, 'utf8');
      const rootMeta = JSON.parse(existingRaw);
      if (Array.isArray(rootMeta.all_draft_store)) {
        await fs.writeFile(rootMetaPath + '.mengyang.bak', existingRaw, 'utf8').catch(() => {});
        rootMeta.all_draft_store.unshift({
          draft_cloud_last_action_download: false,
          draft_cloud_purchase_info: '',
          draft_cloud_template_id: '',
          draft_cloud_tutorial_info: '',
          draft_cloud_videocut_purchase_info: '',
          draft_cover: '',
          draft_fold_path: draftDir,
          draft_id: draftId,
          draft_is_ai_shorts: false,
          draft_is_invisible: false,
          draft_json_file: path.join(draftDir, 'draft_info.json'),
          draft_name: draftName,
          draft_new_version: '',
          draft_root_path: baseOutDir,
          draft_timeline_materials_size: totalCopiedBytes,
          draft_type: '',
          tm_draft_cloud_completed: '',
          tm_draft_cloud_modified: 0,
          tm_draft_create: nowUs,
          tm_draft_modified: nowUs,
          tm_draft_removed: 0,
          tm_duration: maxEndUs,
        });
        rootMeta.draft_ids = Math.max(Number(rootMeta.draft_ids) || 0, rootMeta.all_draft_store.length);
        const tmpPath = `${rootMetaPath}.tmp.${process.pid}`;
        await fs.writeFile(tmpPath, JSON.stringify(rootMeta), 'utf8');
        await fs.rename(tmpPath, rootMetaPath);
        registeredInJianying = true;
      }
    } catch { /* Non-fatal: draft folder itself is still valid on disk */ }
  }

  return {
    ok: true,
    draftName,
    draftDir,
    registeredInJianying,
    summary: {
      videoClips: videoEntries.length,
      audioClips: audioEntries.length,
      textClips: textEntries.length,
      mediaFiles: copiedMedia.size,
      durationSeconds: Math.round((maxEndUs / 1_000_000) * 100) / 100,
    },
  };
}
