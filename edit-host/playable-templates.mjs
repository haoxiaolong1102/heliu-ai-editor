import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseHTML } from 'linkedom';
import { atomicProjectSource, failure, sourcePath } from './project-store.mjs';
import { ensureHfIds } from './hyperframes.mjs';
import { runSilenceProcess } from './silence-analysis.mjs';
import { readBuiltInPreview } from './studio-product-source.mjs';
import { talkingHeadStyles } from './talking-head-styles.mjs';

const materialFolder = new URL('./media/playable-templates/', import.meta.url);
const fullFrame = 'position:absolute;inset:0;width:100%;height:100%';
const sans = '"PingFang SC","Noto Sans CJK SC",system-ui,sans-serif';
const serif = '"Songti SC","Noto Serif CJK SC",serif';

function text(label, value, lane, time, duration, style, size, motion = {}) {
  return {
    tag: 'div', label, value, lane, time, duration,
    style: `position:absolute;margin:0;white-space:pre-wrap;font-size:${size}px;${style}`,
    motion: { duration: 0.58, ease: 'power2.out', from: { y: 18, opacity: 0 }, to: { y: 0, opacity: 1 }, ...motion },
  };
}

const panel = (label, time, duration, lane, style) => ({ tag: 'div', label, lane, time, duration, style });
const shot = (file, label, tag, lane, time, duration, style, motion) => ({ file, label, tag, lane, time, duration, style, motion });
const score = (file, label, duration, volume) => ({ file, label, tag: 'audio', time: 0, duration, volume });

const palettes = {
  lunar: { ink: '#e9edf4', text: '#a6bacb', accent: '#85e1e2' },
  travel: { ink: '#342e25', text: '#675948', accent: '#8d462b' },
  night: { ink: '#fff8eb', text: '#ddd3bf', accent: '#ffd085' },
};

const templates = new Map([
  ['lunar-notes', {
    title: '月相观察',
    duration: 6,
    layers({ width, height }) {
      const portrait = height > width, k = Math.min(width / 1280, height / 720);
      const color = palettes.lunar;
      const labelStyle = `left:7%;top:${portrait ? 57 : 17}%;width:80%;font-family:${sans};font-weight:630;letter-spacing:.18em;color:${color.accent}`;
      const headline = `left:7%;top:${portrait ? 63 : 26}%;width:${portrait ? 86 : 43}%;font-family:${sans};font-weight:750;line-height:1.12;color:${color.ink}`;
      const bodyStyle = `left:7%;top:${portrait ? 82 : 59}%;width:${portrait ? 86 : 42}%;font-family:${sans};line-height:1.7;color:${color.text}`;
      return [
        panel('夜空底色', 0, 6, 0, `${fullFrame};background:#04060b`),
        shot('moon-phase.mp4', 'NASA 月相原片', 'video', 1, 0, 6,
          portrait
            ? 'position:absolute;inset:0 0 auto;width:100%;height:57%;object-fit:cover'
            : 'position:absolute;left:37%;top:0;width:63%;height:100%;object-fit:cover'),
        panel('画面暗部过渡', 0, 6, 2, `${fullFrame};pointer-events:none;background:${portrait
          ? 'linear-gradient(180deg,transparent 42%,#04060b 59%)'
          : 'linear-gradient(90deg,#04060b 32%,transparent 57%)'}`),
        text('章节编号', '月面档案   /   01', 3, 0, 6, labelStyle, 21 * k),
        text('问题标题', '月亮为何\n阴晴圆缺？', 4, 0.18, 2.92, headline, 60 * k),
        text('观察结论', '看到的是\n受光的一面', 4, 3.1, 2.9, headline, 60 * k),
        text('解释文字', '观察位置在变，\n太阳照亮月面的比例并未改变。', 5, 3.34, 2.66, bodyStyle, 25 * k),
        score('lunar-steps.mp3', '月面漫步配乐', 6, 0.43),
      ];
    },
  }],
  ['field-diary', {
    title: '旅行杂志',
    duration: 6,
    layers({ width, height }) {
      const portrait = height > width, k = Math.min(width / 1280, height / 720);
      const color = palettes.travel;
      const titleStyle = `left:7%;top:${portrait ? 61 : 34}%;width:${portrait ? 86 : 37}%;font-family:${serif};line-height:1.32;color:${color.ink};font-weight:700`;
      return [
        panel('暖纸底色', 0, 6, 0, `${fullFrame};background:#eee8d6`),
        shot('valley.jpg', '山谷实景照片', 'img', 1, 0, 6,
          portrait
            ? 'position:absolute;left:7%;top:5%;width:86%;height:45%;object-fit:cover'
            : 'position:absolute;left:44%;top:8%;width:49%;height:84%;object-fit:cover',
          { duration: 6, ease: 'none', from: { scale: 1 }, to: { scale: 1.07 } }),
        text('杂志栏眉', '山野手记   /   01', 2, 0, 6,
          `left:7%;top:${portrait ? 55 : 19}%;font-family:${sans};font-weight:650;color:${color.accent};letter-spacing:.17em`, 22 * k),
        text('片头标题', '沿着山谷\n慢慢走', 3, 0.25, 3.33, titleStyle, 64 * k),
        text('片尾标题', '下一站，\n再出发', 3, 3.58, 2.42, titleStyle, 64 * k),
        text('杂志旁白', '停下来，才看见山里的变化。', 4, 0.65, 5.35,
          `left:7%;top:${portrait ? 82 : 67}%;width:${portrait ? 86 : 34}%;font-family:${sans};line-height:1.6;color:${color.text}`, 22 * k),
        score('field-notes.mp3', '山谷小调', 6, 0.51),
      ];
    },
  }],
  ['night-film', {
    title: '城市夜幕',
    duration: 5,
    layers({ width, height }) {
      const k = Math.min(width / 1280, height / 720);
      const color = palettes.night;
      const titleStyle = `left:8%;top:42%;width:84%;text-align:center;font-family:${serif};line-height:1.1;font-weight:750;letter-spacing:.06em;color:${color.ink};text-shadow:0 3px 36px #020406`;
      return [
        shot('earth-at-night.jpg', '地球夜间灯光图', 'img', 0, 0, 5, `${fullFrame};object-fit:cover`,
          { duration: 5, ease: 'none', from: { scale: 1 }, to: { scale: 1.18 } }),
        panel('夜景暗角', 0, 5, 1, `${fullFrame};pointer-events:none;background:linear-gradient(180deg,#06070e40 0%,#05071157 48%,#050711e8 100%)`),
        text('片头索引', '城市观察   /   夜间影像', 2, 0.16, 4.84,
          `left:9%;width:82%;top:23%;text-align:center;font-family:${sans};font-weight:600;letter-spacing:.24em;color:${color.accent}`, 22 * k,
          { duration: 0.65, from: { y: -12, opacity: 0 } }),
        text('电影主标题', '城市夜幕', 3, 0.4, 2.55, titleStyle, 85 * k,
          { duration: 0.85, from: { y: 20, opacity: 0, scale: .94 }, to: { y: 0, opacity: 1, scale: 1 } }),
        text('电影副标题', '灯火是人的坐标', 3, 2.95, 2.05, titleStyle, 68 * k),
        text('片尾小字', '地球夜间灯光影像  ·  NASA / NOAA', 4, 1.05, 3.95,
          `left:7%;width:86%;bottom:14%;text-align:center;font-family:${sans};letter-spacing:.08em;color:${color.text}`, 20 * k),
        score('after-dark.mp3', '低频氛围音乐', 5, 0.55),
      ];
    },
  }],
]);

const ownFootageText = new Map([
  ['lunar-notes', { '章节编号': '影像笔记   /   01', '问题标题': '从这里开始', '观察结论': '换个角度看', '解释文字': '留下一段值得记住的画面。' }],
  ['field-diary', { '杂志栏眉': '影像手记   /   01', '片头标题': '沿途所见', '片尾标题': '下一站，\n再出发', '杂志旁白': '记录这一刻。' }],
  ['night-film', { '片头索引': '影像故事   /   01', '电影主标题': '电影片头', '电影副标题': '故事从这里开始', '片尾小字': '私人影像记录' }],
]);

const roundTime = value => Math.round(value * 1000) / 1000;

async function readOwnFootage(dir, clips, sourceClipId, maxDuration) {
  if (typeof sourceClipId !== 'string' || !sourceClipId.trim() || sourceClipId.length > 256) {
    throw failure('template_source_invalid', '请选择当前工程里的视频片段');
  }
  const clip = clips.find(node => node.id === sourceClipId || node.getAttribute('data-hf-id') === sourceClipId);
  if (clip?.tagName !== 'VIDEO') throw failure('template_source_missing', '找不到选中的视频片段，请重新选择', 404);
  const source = clip.getAttribute('src')?.replace(/^\.\//, '');
  if (!source || !/\.(mp4|mov|m4v|webm|mkv)$/i.test(source)) {
    throw failure('template_source_invalid', '请选择工程中已导入的常见格式视频');
  }
  const file = sourcePath(dir, source);
  if (!(await fs.stat(file).catch(() => null))?.isFile()) {
    throw failure('template_source_missing', '视频文件已移走，请重新导入', 404);
  }

  const automation = clip.getAttribute('data-automation');
  if (automation) {
    try {
      const lanes = JSON.parse(automation)?.lanes;
      if (!Array.isArray(lanes) || lanes.some(lane => lane?.target === 'rate')) {
        throw new Error('rate automation');
      }
    } catch { throw failure('template_source_rate', '该片段带曲线变速，请改选一段固定速度的视频来套用', 409); }
  }
  const inPoint = [clip.getAttribute('data-playback-start'), clip.getAttribute('data-media-start')]
    .filter(value => value !== null && value.trim() !== '').map(Number).find(value => Number.isFinite(value) && value >= 0) ?? 0;
  const rawRate = Number.parseFloat(clip.getAttribute('data-playback-rate') ?? '');
  const rate = Number.isFinite(rawRate) && rawRate > 0 ? Math.min(10, Math.max(.1, rawRate)) : 1;
  const timing = readTiming(clip);
  if (!timing || timing.end <= timing.start) throw failure('template_source_invalid', '视频片段的时间范围无效，请重新选择');

  let info;
  try {
    const ffmpeg = process.env.PRODUCER_FFMPEG_PATH;
    const ffprobe = process.env.PRODUCER_FFPROBE_PATH || (ffmpeg && path.isAbsolute(ffmpeg)
      ? path.join(path.dirname(ffmpeg), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe') : 'ffprobe');
    info = JSON.parse(await runSilenceProcess(ffprobe, [
      '-v', 'error', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm',
      '-show_entries', 'stream=codec_type,duration:format=duration', '-of', 'json', file,
    ], { timeoutMs: 12000 }));
  } catch { throw failure('template_source_unreadable', '无法读取该视频的画面与声音，请检查素材后重试。', 422); }
  const video = info.streams?.find(stream => stream.codec_type === 'video');
  const mediaEnd = [video?.duration, info.format?.duration].map(Number).find(value => Number.isFinite(value) && value > 0);
  if (!video || !Number.isFinite(mediaEnd) || mediaEnd <= 0) {
    throw failure('template_source_unreadable', '无法确认该视频的有效时长，请换一段素材。', 422);
  }
  const duration = Math.floor(Math.min(maxDuration, timing.end - timing.start, (mediaEnd - inPoint) / rate) * 1000 + 1e-6) / 1000;
  if (duration < 1) throw failure('template_source_too_short', '剪后可用视频不足 1 秒，请延长片段或换一段视频', 422);

  const volume = clip.getAttribute('data-volume');
  const hasAudio = info.streams.some(stream => stream.codec_type === 'audio');
  const audible = hasAudio && !clip.hasAttribute('muted') && clip.getAttribute('data-has-audio') !== 'false'
    && (volume === null || Number(volume) !== 0);
  const provenance = Object.fromEntries(['data-beeftv-asset-id', 'data-beeftv-resource-id', 'data-beeftv-resource-sha256']
    .filter(name => clip.hasAttribute(name)).map(name => [name, clip.getAttribute(name)]));
  return { source, inPoint, rate, duration, hasAudio, audible, volume,
    label: clip.getAttribute('data-label') || '我的视频', provenance };
}

function readTiming(node) {
  const offset = node.getAttribute('data-start');
  const length = node.getAttribute('data-duration'), end = node.getAttribute('data-end');
  if (offset === null || (length === null && end === null)) return null;
  const start = Number(offset), duration = length === null ? Number(end) - start : Number(length);
  if (!Number.isFinite(start) || !Number.isFinite(duration) || start < 0 || duration < 0) return null;
  return { start, end: start + duration };
}

function placement(root, clips, requested, duration, append) {
  if (clips.length === 0) return 0;
  const ranges = clips.map(readTiming);
  const clock = Number(root.getAttribute('data-duration'));
  if (!Number.isFinite(clock) || clock < 0) throw failure('template_timeline_invalid', '无法确认当前时间线时长，请重新打开工程后再试', 409);
  const end = Math.max(clock, ...ranges.map(item => item?.end ?? 0));
  if (append) return Math.ceil(end * 1000) / 1000;
  const start = roundTime(Math.min(end, Math.max(0, requested)));
  const overlaps = ranges.some(range => !range || (start < range.end && start + duration > range.start));
  return overlaps ? Math.ceil(end * 1000) / 1000 : start;
}

function timelineTracks(clips, layers) {
  const audio = new Set();
  const visual = new Set();
  for (const clip of clips) {
    const lane = Number(clip.getAttribute('data-track-index') || 0);
    if (Number.isSafeInteger(lane) && lane >= 0) (clip.tagName === 'AUDIO' ? audio : visual).add(lane);
  }
  const maxLane = Math.max(0, ...layers.filter(layer => layer.tag !== 'audio').map(layer => layer.lane));
  const lanes = [];
  // Keep video and audio separate even when the current project has custom track order.
  for (let i = 0; lanes.length <= maxLane; i++) {
    if (!audio.has(i)) { lanes.push(i); visual.add(i); }
  }
  const audioTrack = [...audio].find(lane => !visual.has(lane)) ?? Math.max(...visual) + 1;
  return { lanes, audioTrack };
}

function appendMaterialMeta(document, source, label) {
  if ([...document.querySelectorAll('meta[name="beeftv-asset-name"]')].some(node => node.getAttribute('content') === source)) return;
  const meta = document.createElement('meta');
  meta.setAttribute('name', 'beeftv-asset-name');
  meta.setAttribute('content', source);
  meta.setAttribute('data-label', label + path.extname(source));
  document.head.appendChild(meta);
}

function speechCues(script, start, end) {
  if (!Array.isArray(script) || script.length > 4000) {
    throw failure('template_script_invalid', '口播字幕时间信息无效', 422);
  }
  const cues = script.flatMap(item => {
    if (!Number.isFinite(item?.start) || !Number.isFinite(item?.end) || typeof item.text !== 'string') return [];
    const cueStart = roundTime(Math.max(start, item.start));
    const cueEnd = roundTime(Math.min(end, item.end));
    const value = Array.from(item.text.replace(/[\u0000-\u001f\s]+/g, ' ').trim()).slice(0, 128).join('');
    return value && cueEnd - cueStart >= 0.12 ? [{ start: cueStart, end: cueEnd, value }] : [];
  }).sort((a, b) => a.start - b.start);
  return cues.flatMap((cue, index) => {
    const cueEnd = Math.min(cue.end, cues[index + 1]?.start ?? Infinity);
    return cueEnd - cue.start >= 0.12 ? [{ ...cue, end: cueEnd }] : [];
  });
}

function emphasisCues(cues, period, end) {
  let next = -Infinity;
  return cues.flatMap(cue => {
    if (cue.start < next || end - cue.start < .7) return [];
    const phrase = cue.value.split(/[，。！？、；：,.!?;:]/).find(value => Array.from(value.trim()).length >= 4) || cue.value;
    const words = Array.from(phrase.trim());
    if (words.length < 2) return [];
    next = cue.start + period;
    const excerpt = words.slice(0, 16).join('');
    const title = words.length > 16 && /\s/.test(excerpt)
      ? excerpt.slice(0, excerpt.lastIndexOf(' ')).trim() || excerpt : excerpt;
    const holdUntil = Math.max(cue.start + 1.15, Math.min(cue.end, cue.start + 2.25));
    return [{ start: cue.start, end: roundTime(Math.min(end, holdUntil)), value: title }];
  });
}

function packagingTracks(root) {
  const clips = [...root.children].filter(node => node.hasAttribute('data-start'));
  const trackIndexes = clips.map(node => Number(node.getAttribute('data-track-index'))).filter(Number.isFinite);
  const zIndexes = clips.map(node => Number(node.style.zIndex)).filter(Number.isFinite);
  return { track: Math.max(0, ...trackIndexes) + 1, depth: Math.max(1, ...zIndexes) + 1 };
}

/** Materializes editable layers inside the caller's current revision transaction. */
export async function addTalkingHeadPackaging({ document, root, dir, templateId, script = [], start, end, cutPoints = [] }) {
  const recipe = talkingHeadStyles.get(templateId);
  if (!recipe) throw failure('template_not_found', '找不到这套口播模板', 404);
  const duration = Number(root.getAttribute('data-duration'));
  if (![start, end, duration].every(Number.isFinite) || !(end > start) || start < 0 || end > duration + .001) {
    throw failure('template_time_invalid', '口播模板超出当前时间线范围', 409);
  }
  if (!Array.isArray(cutPoints) || cutPoints.length > 4000) {
    throw failure('template_cutpoints_invalid', '切点信息无效', 422);
  }
  const result = { clipIds: [], captionCount: 0, emphasisCount: 0, transitionCount: 0, soundCount: 0 };
  if (!recipe.caption) return result;

  const cues = speechCues(script, start, end);
  const { track, depth } = packagingTracks(root);
  const width = Number(root.getAttribute('data-width'));
  const height = Number(root.getAttribute('data-height'));
  const fontScale = Math.min((width || 1280) / 1080, (height || 720) / 720);
  const portrait = height > width;
  const caption = recipe.caption;
  const captionSize = Math.round(36 * fontScale);
  const captionStyle = `position:absolute;box-sizing:border-box;left:7%;width:86%;bottom:8%;padding:.25em .45em;font-family:${caption.family};font-size:${captionSize}px;font-weight:700;line-height:1.25;text-align:center;white-space:pre-wrap;overflow-wrap:anywhere;color:${caption.text};background:${caption.backdrop};${caption.border || ''}`;
  const instanceId = `template_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;
  function addLayer({ label, type, start: layerStart, end: layerEnd, lane, style, value, motion, src, volume }) {
    const id = `${instanceId}_${result.clipIds.length}`;
    const node = document.createElement(src ? 'audio' : 'div');
    const layerDuration = roundTime(layerEnd - layerStart);
    const attributes = {
      id, class: 'clip', 'data-label': label, 'data-beeftv-template-id': templateId,
      'data-start': roundTime(layerStart), 'data-duration': layerDuration,
      'data-track-index': track + lane, 'data-track-kind': type,
      ...(src ? { src, 'data-volume': volume } : { style: `${style};z-index:${depth + lane}` }),
      ...(value ? { 'data-beeftv-template-text': 'true' } : {}),
      ...(motion ? { 'data-hf-studio-motion': JSON.stringify({ ...motion, start: roundTime(layerStart), duration: Math.min(motion.duration, layerDuration) }) } : {}),
    };
    for (const [key, entry] of Object.entries(attributes)) node.setAttribute(key, String(entry));
    if (value) node.textContent = value;
    root.appendChild(node);
    result.clipIds.push(id);
  }
  for (const cue of cues) {
    addLayer({ ...cue, label: '口播字幕', type: 'captions', lane: 0, style: captionStyle });
    result.captionCount++;
  }
  if (!recipe.emphasis) return result;
  const emphasis = emphasisCues(cues, recipe.period, end);
  const emphasisSize = Math.round((portrait ? 68 : 58) * fontScale);
  const emphasisStyle = `position:absolute;box-sizing:border-box;font-family:${recipe.family};font-size:${emphasisSize}px;line-height:1.02;overflow-wrap:anywhere;${recipe.emphasis}`;
  for (const cue of emphasis) {
    addLayer({ ...cue, label: `${recipe.title} · 花字`, type: 'graphics', lane: 1, style: emphasisStyle, motion: recipe.emphasisMotion });
    result.emphasisCount++;
  }

  const beats = [];
  for (const time of cutPoints.filter(time => Number.isFinite(time) && time >= start + .5 && time <= end - .35).sort((a, b) => a - b)) {
    if (!beats.length || time - beats.at(-1) >= recipe.period * .7) beats.push(roundTime(time));
  }
  // A continuous take can still use an animated graphic at a topic entrance.
  // Keep that overlay separate from the footage and leave the source cuts alone.
  if (!beats.length) {
    for (const cue of emphasis) {
      if (cue.start >= start + .65 && cue.start <= end - .35) beats.push(cue.start);
    }
    const entrance = Math.max(start + .12, emphasis[0]?.start ?? end);
    if (!beats.length && entrance <= end - .35) beats.push(roundTime(entrance));
  }
  for (const time of beats) {
    const transitionEnd = roundTime(Math.min(end, time + recipe.transitionMotion.duration));
    addLayer({ label: recipe.transitionTitle, type: 'graphics', start: time, end: transitionEnd, lane: 2,
      style: `position:absolute;inset:0;pointer-events:none;${recipe.transition}`, motion: recipe.transitionMotion });
    result.transitionCount++;
  }
  const soundTimes = [...new Set([emphasis[0]?.start, ...beats].filter(time => time !== undefined))]
    .sort((a, b) => a - b).filter((time, index, all) => !index || time - all[index - 1] >= .55);
  if (!soundTimes.length) return result;

  const { bytes } = await readBuiltInPreview('preset-audio', recipe.sound);
  const soundLength = (bytes.length - 44) / (44100 * 2);
  const source = await writeTemplateAsset(dir, recipe.sound + '.wav', bytes);
  const sound = '卡点音效 · ' + recipe.title;
  appendMaterialMeta(document, source, sound);
  for (const time of soundTimes) {
    addLayer({ label: sound, type: 'audio', start: time, end: roundTime(Math.min(end, time + soundLength)), lane: 3, src: source, volume: .19 });
    result.soundCount++;
  }
  return result;
}

async function writeTemplateAsset(dir, name, content) {
  const digest = crypto.createHash('sha256').update(content).digest('hex');
  const source = `assets/templates/${path.parse(name).name}-${digest.slice(0, 12)}${path.extname(name)}`;
  const file = sourcePath(dir, source);
  await fs.mkdir(path.dirname(file), { recursive: true });
  try { await fs.writeFile(file, content, { flag: 'wx' }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex') !== digest) {
      throw failure('template_asset_conflict', '同名模板素材已在这个工程内修改，无法复用。', 409);
    }
  }
  return source;
}

/** Called inside the normal Studio revision transaction. Footage resolves from an existing clip in this project. */
export async function applyPlayableTemplate(store, owned, editId, input) {
  const template = templates.get(input?.templateId);
  if (!template) throw failure('template_not_found', '找不到这套内置模板', 404);
  if (!Number.isFinite(input.start) || input.start < 0) throw failure('template_time_invalid', '未读到有效的播放位置，请重试');
  const dir = store.workDir(editId);
  const { document } = parseHTML(await fs.readFile(sourcePath(dir, 'index.html'), 'utf8'));
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  if (!root) throw failure('template_composition_missing', '找不到工程的主画面', 409);
  const clips = [...root.children].filter(node => node.classList.contains('clip') || node.hasAttribute('data-start'));
  const width = clips.length ? Number(root.getAttribute('data-width')) : 1280;
  const height = clips.length ? Number(root.getAttribute('data-height')) : 720;
  if (!(width > 0 && height > 0 && width <= 8192 && height <= 8192)) throw failure('template_size_invalid', '当前工程画幅不可用', 409);

  const footage = input.sourceClipId === undefined ? null : await readOwnFootage(dir, clips, input.sourceClipId, template.duration);
  const duration = footage?.duration ?? template.duration;
  const start = placement(root, clips, input.start, duration, Boolean(footage));
  const scale = duration / template.duration;
  const ownText = ownFootageText.get(input.templateId);
  const layers = template.layers({ width, height }).map(layer => {
    if (!footage) return layer;
    const time = roundTime(layer.time * scale);
    const timing = { time, duration: roundTime(roundTime((layer.time + layer.duration) * scale) - time) };
    const motion = layer.motion ? { ...layer.motion, duration: roundTime(layer.motion.duration * scale) } : undefined;
    if (layer.tag === 'video' || layer.tag === 'img') return { ...layer, ...timing, file: undefined, tag: 'video', label: footage.label, motion, footage };
    if (layer.tag === 'audio') return { ...layer, ...timing, volume: footage.audible ? Math.min(layer.volume, 0.12) : layer.volume };
    return { ...layer, ...timing, value: ownText?.[layer.label] ?? layer.value, motion };
  });
  const { lanes, audioTrack } = timelineTracks(clips, layers);
  const clipIds = [];
  const instanceId = `template_${crypto.randomUUID().slice(0, 12).replaceAll('-', '')}`;
  const window = await owned.history.beginWindow({ kind: 'person', name: 'You' }, `套用模板：${template.title}`);
  try {
    if (clips.length === 0) {
      root.setAttribute('data-width', String(width));
      root.setAttribute('data-height', String(height));
    }
    for (const [index, layer] of layers.entries()) {
      const id = `${instanceId}_${index}`;
      const layerStart = roundTime(start + layer.time);
      const isAudio = layer.tag === 'audio';
      const node = document.createElement(layer.tag);
      for (const [key, value] of Object.entries({
        id, class: 'clip',
        'data-label': layer.label,
        'data-beeftv-template-id': input.templateId,
        'data-start': layerStart,
        'data-duration': layer.duration,
        'data-track-index': isAudio ? audioTrack : lanes[layer.lane],
        ...(isAudio ? { 'data-track-kind': 'audio', 'data-volume': layer.volume } : { style: `${layer.style};z-index:${layer.lane + 1}` }),
      })) node.setAttribute(key, String(value));
      if (layer.tag === 'video') {
        node.setAttribute('playsinline', '');
        node.setAttribute('data-has-audio', String(layer.footage?.hasAudio ?? false));
        if (!layer.footage?.audible) node.setAttribute('muted', '');
        if (layer.footage) {
          const { source, inPoint, rate, volume, provenance } = layer.footage;
          for (const [key, value] of Object.entries({ src: source, 'data-media-start': inPoint, 'data-playback-rate': rate, ...provenance })) {
            node.setAttribute(key, String(value));
          }
          if (volume !== null) node.setAttribute('data-volume', volume);
        }
      }
      if (layer.file) {
        const content = await fs.readFile(new URL(layer.file, materialFolder));
        const source = await writeTemplateAsset(dir, layer.file, content);
        node.setAttribute('src', source);
        appendMaterialMeta(document, source, layer.label);
      }
      if (layer.value) {
        node.setAttribute('data-track-kind', 'graphics');
        node.setAttribute('data-beeftv-template-text', 'true');
        node.textContent = layer.value;
      }
      if (layer.motion) node.setAttribute('data-hf-studio-motion', JSON.stringify({ start: layerStart, ...layer.motion }));
      root.appendChild(node);
      clipIds.push(id);
    }
    const end = roundTime(start + duration);
    root.setAttribute('data-duration', String(Math.max(end, clips.length ? Number(root.getAttribute('data-duration')) : 0)));
    await atomicProjectSource(store, editId, 'index.html', ensureHfIds(document.toString()));
    return { templateId: input.templateId, clipIds, start, duration };
  } finally { await window.close(); }
}
