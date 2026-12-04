import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';

export const voiceStudioName = 'mengyang-voice-studio';
const voiceNames = new Map([['dylan', 'Dylan'], ['serena', 'Serena'], ['uncle-fu', 'Uncle_Fu'], ['vivian', 'Vivian']]);
const replacement = /(?:--clip\s+|(?:替换|应用到|放入)(?:现有)?(?:旁白)?片段\s*)\b([A-Za-z][\w-]{0,63})\b/u;
const replaceOpening = /(?:替换|换掉|更换)(?:当前|现有)?开场旁白/u;
const narrationLabel = /(?:旁白|配音|narrat|voice.?over)/iu;
const spokenLabel = /(?:原声|对白|对话|口播|dialogue|original(?: audio| voice)|speech)/iu;
const reuseAsset = /--asset\s+(workspace_[a-f0-9]{64})(?=$|[\s，。！])/u;
const cueOffset = /--cue2\s+(\d{1,2}(?:\.\d{1,6})?)(?=$|[\s，。！])/u;
const instruction = '请用引号标出旁白原文，例如 用 Dylan 和 Serena 试音「把旁白写在这里。」可选 Dylan、Serena、Uncle_Fu、Vivian。替换时用一个音色，并指定开场旁白或具体旁白片段。';

export function findVoiceStudioRun({ userText, selectedSkill, skillSnapshot, workspaceContext }) {
  if (workspaceContext?.mode !== 'edit' || typeof userText !== 'string') return null;
  const named = /^(?:\s*\/mengyang-voice-studio\b|\s*(?:请)?用萌样配音工作室)\s*/iu;
  if (selectedSkill?.name !== voiceStudioName && (selectedSkill || !named.test(userText))) return null;
  const skill = selectedSkill || skillSnapshot?.skills?.find(value => value.name === voiceStudioName);
  if (!skill) return null;
  const command = userText.replace(named, '').trim();
  const quoted = [...command.matchAll(/「([^」]+)」|『([^』]+)』|“([^”]+)”|"([^"\r\n]+)"/gu)];
  const line = quoted.length === 1 ? quoted[0].slice(1).find(Boolean)?.trim() : '';
  const directives = quoted.length === 1 ? command.replace(quoted[0][0], ' ') : command;
  const voices = [...new Set([...directives.matchAll(/\b(dylan|serena|uncle[-_ ]fu|vivian)\b/giu)]
    .map(match => match[1].toLowerCase().replace(/[ _]/g, '-')))];
  const clipId = directives.match(replacement)?.[1];
  const opening = !clipId && replaceOpening.test(directives);
  const assetId = directives.match(reuseAsset)?.[1];
  const cue2 = Number(directives.match(cueOffset)?.[1]);
  const wantsEdit = /(?:替换|应用到|放入|换掉)(?:\s|现有|指定|这段|旁白|音轨|开场|片段|第一个|第二个)/u.test(directives) || /--clip\b/u.test(directives);
  if (/--asset\b/u.test(directives) && (!assetId || voices.length !== 1 || !(clipId || opening))
      || /--cue2\b/u.test(directives) && (!assetId || !Number.isFinite(cue2) || cue2 <= 0)) {
    return { skill, help: '应用试听请指定已保存的素材、单个音色和目标旁白。第二条字幕的偏移量须为正数秒。' };
  }
  if ((!assetId && !line) || line?.length > 650 || !voices.length || ((wantsEdit || opening) && (!(clipId || opening) || voices.length !== 1))) return { skill, help: instruction };
  const style = directives.match(/(?:--style\s+|风格[：:]\s*)([^。；;\n|｜]+)/u)?.[1]?.trim().slice(0, 110)
    || '自然的中文电影解说，像在讲故事。重音克制，句尾留一点悬念。';
  return { skill, line, voices, clipId, opening, style, assetId, cue2: Number.isFinite(cue2) ? cue2 : undefined };
}

function validRelative(value) {
  return typeof value === 'string' && value.length < 400 && /^[\w./-]+$/u.test(value)
    && !posix.isAbsolute(value) && value.split('/').every(part => part && part !== '..' && part !== '.');
}

function requireRevision(value) {
  if (!Number.isSafeInteger(value?.revision) || value.revision < 0) throw new Error('没有取得当前时间线版本。');
  return value.revision;
}

function verifyTarget(timeline, id, opening) {
  if (!Array.isArray(timeline.clips)) throw new Error('无法读取当前时间线片段。');
  const voices = timeline.clips.filter(clip => clip.tag === 'audio' && narrationLabel.test(clip.label || ''));
  const candidates = opening ? voices.toSorted((a, b) => a.start - b.start) : voices.filter(clip => clip.id === id);
  const [target, other] = candidates;
  if (opening && other && Math.abs(target.start - other.start) < .001) throw new Error('开场有并列旁白，请指定一个片段。');
  if (target?.tag !== 'audio' || typeof target.id !== 'string' || !target.id
      || typeof target.source !== 'string' || !target.source.startsWith('assets/') || !Number.isFinite(target.start) || target.start < 0
      || !Number.isFinite(target.duration) || target.duration < 0.4 || target.duration > 90 || !Number.isSafeInteger(target.track) || target.track < 0) {
    throw new Error('指定片段不是可替换的现有旁白，已保留原时间线。');
  }
  return target;
}

function parseVoiceReceipt(result, output, voice) {
  const lines = typeof result?.output === 'string' ? result.output.trim().split(/\r?\n/u) : [];
  if (result?.state !== 'completed' || result.exitCode !== 0) {
    const detail = lines.filter(line => !/(?:api[_-]?key|bearer\s|token[=:]|secret[=:]|password|credentials|authorization)/iu.test(line)).at(-1)?.slice(0, 330);
    throw new Error(detail || '本机配音工具执行失败，请展开执行记录检查。');
  }
  let sample;
  try { sample = JSON.parse(lines.at(-1)); } catch { throw new Error('配音工具没有返回可验证的音频回执。'); }
  if (sample?.voice !== voice || sample.output !== output || !Number.isFinite(sample.seconds) || sample.seconds < .2 || sample.seconds > 150) {
    throw new Error('配音文件与本轮请求不一致，已保留现有时间线。');
  }
  return sample;
}

async function synthesize(route, tool, target) {
  const source = await tool('workspace_skill', { name: voiceStudioName });
  if (source?.contentHash !== route.skill.contentHash || !validRelative(source.path)) throw new Error('技能副本与已启用版本不一致。');
  const outputPrefix = `voice/${randomUUID()}`;
  const samples = [];
  for (const voice of route.voices) {
    const output = `${outputPrefix}-${voice}.wav`;
    const args = ['--voice', voice, '--text', route.line, '--output', output, '--style', route.style];
    if (target) args.push('--seconds', String(target.duration));
    const result = await tool('workspace_run', { runtime: 'node', script: `${source.path}/scripts/voice.mjs`, args, timeoutSeconds: 120 });
    const sample = parseVoiceReceipt(result, output, voice);
    const title = `${voiceNames.get(voice)} · ${target ? '新版旁白' : '旁白试听'} · ${route.line.slice(0, 16)}`;
    const published = await tool('workspace_publish', { path: output, title });
    if (typeof published?.assetId !== 'string' || !published.assetId) throw new Error('旁白文件未进入当前素材库。');
    samples.push({ voice, title, assetId: published.assetId, seconds: sample.seconds });
  }
  return samples;
}

async function loadSavedAudition(tool, { assetId, voices: [voice] }) {
  const saved = await tool('media_read', { assetId, frames: false });
  const titlePrefix = `${voiceNames.get(voice)} · 旁白试听 · `;
  const seconds = saved?.info?.durationMs / 1000;
  if (saved?.assetId !== assetId || saved.kind !== 'audio' || typeof saved.title !== 'string'
      || !saved.title.startsWith(titlePrefix) || !Number.isFinite(seconds) || seconds < .2 || seconds > 90) {
    throw new Error('素材库中的音频和指定的试听不一致，已保留原旁白。');
  }
  return { voice, assetId, seconds, title: saved.title };
}

function seconds3(value) { return Math.round(value * 1000) / 1000; }

function arrangeAudition(timeline, target, seconds, cue2) {
  const originalEnd = target.start + target.duration;
  let maxEnd = timeline.duration;
  for (const clip of timeline.clips) {
    if (clip.id === target.id || clip.tag !== 'audio' || !Number.isFinite(clip.start) || !Number.isFinite(clip.duration)) continue;
    if (clip.track !== target.track && !narrationLabel.test(clip.label || '') && !spokenLabel.test(clip.label || '')) continue;
    if (clip.start >= originalEnd - .001) maxEnd = Math.min(maxEnd, clip.start);
    else if (clip.start + clip.duration > originalEnd + .001) maxEnd = Math.min(maxEnd, originalEnd);
  }
  if (!Number.isFinite(maxEnd) || target.start + seconds > maxEnd + .001) throw new Error('试听音频会盖住后面的旁白或原声，本轮没有替换。');
  const duration = seconds3(seconds);
  if (cue2 === undefined) return { duration, captions: [] };
  const near = timeline.clips.filter(clip => (clip.trackKind === 'captions' || clip.timelineRole === 'caption')
    && clip.start >= target.start - .06 && clip.start < originalEnd).toSorted((a, b) => a.start - b.start);
  if (near.length !== 2 || !near.every(clip => clip.id && /旁白|配音|narrat|voice.?over/iu.test(clip.label || ''))
    || near[0].track !== near[1].track || Math.abs(near[0].start - target.start) > .06 || cue2 < .2 || duration - cue2 < .2) {
    throw new Error('找不到同轨的两条旁白字幕，或偏移超出新语音时长，本轮没有替换。');
  }
  const [first, second] = near;
  const secondStart = seconds3(target.start + cue2);
  if (timeline.clips.some(clip => clip.track === first.track && clip.id !== first.id && clip.id !== second.id
    && clip.start >= originalEnd && clip.start < target.start + duration)) throw new Error('新的字幕时段会与后面的字幕重叠，本轮没有替换。');
  return { duration, captions: [
    { id: first.id, start: first.start, duration: seconds3(secondStart - first.start) },
    { id: second.id, start: secondStart, duration: seconds3(target.start + duration - secondStart) },
  ] };
}

function fitAutomation(raw, oldDuration, newDuration) {
  if (typeof raw !== 'string' || !raw || raw.length > 24_000) return null;
  if (Math.abs(newDuration - oldDuration) < .0005) return raw;
  try {
    const envelope = JSON.parse(raw);
    for (const lane of envelope.lanes) {
      for (const point of lane.points) {
        if (!Number.isFinite(point.t) || point.t < 0 || point.t > oldDuration + .001) return null;
        point.t = Math.min(point.t * newDuration / oldDuration, newDuration);
      }
    }
    return JSON.stringify(envelope);
  } catch { return null; }
}

async function removeTemporaryImport(tool, imported, media, target, originalDuration) {
  const current = await tool('hyperframes_context', {});
  const staged = current.clips?.find(clip => clip.id === media.clipId);
  if (!staged && current.clips?.some(clip => clip.id === target.id)) return true;
  if (current.revision !== imported.revision || staged?.tag !== 'audio' || staged.source !== media.file
    || !current.clips?.some(clip => clip.id === target.id)) return false;
  await tool('edit_remove_element', { file: 'index.html', target: { id: media.clipId } });
  if (Number.isFinite(originalDuration) && current.duration > originalDuration) {
    await tool('edit_patch_element', { file: 'index.html', target: { id: 'main' }, operations: [
      { type: 'attribute', property: 'data-duration', value: String(originalDuration) },
    ] });
  }
  return true;
}

export async function runVoiceStudio({ route, tool }) {
  if (route.help) return route.help;
  const context = route.clipId || route.opening ? await tool('hyperframes_context', {}) : null;
  const target = context ? verifyTarget(context, route.clipId, route.opening) : null;
  const samples = route.assetId ? [await loadSavedAudition(tool, route)] : await synthesize(route, tool, target);
  if (!target) return `${samples.map(item => `「${item.title}」${item.seconds.toFixed(2)} 秒`).join('，')}。试听已进入萌样的全局资产，原时间线未改动。`;

  const latest = await tool('hyperframes_context', {});
  if (requireRevision(latest) !== requireRevision(context)) throw new Error('试听已保存。生成期间时间线发生改动，本轮没有替换旁白。');
  const current = verifyTarget(latest, target.id);
  if (JSON.stringify(current) !== JSON.stringify(target)) throw new Error('当前旁白已改变，本轮没有替换。');

  const [sample] = samples;
  const { duration, captions } = route.assetId ? arrangeAudition(latest, target, sample.seconds, route.cue2)
    : { duration: seconds3(Math.min(sample.seconds, target.duration)), captions: [] };
  const imported = await tool('hyperframes_import_asset', { assetId: sample.assetId });
  const media = imported?.result || imported;
  if (!media?.clipId || media.clipId === target.id || !validRelative(media.file) || !media.file.startsWith('assets/library/')) {
    throw new Error('配音导入没有返回可验证的本地素材，未替换原旁白。');
  }
  const canSetTrack = [51, 52, 53].includes(target.track);
  let updated;
  try {
    updated = await tool('edit_assemble_timeline', {
      label: `替换旁白 · ${voiceNames.get(sample.voice)}`,
      replaceAudioClipIds: [target.id, media.clipId],
      audioClips: [{ file: media.file, start: target.start, sourceStart: 0, duration,
        trackIndex: canSetTrack ? target.track : 51, label: `${target.label} · ${voiceNames.get(sample.voice)}` }],
    });
  } catch (error) {
    const removed = await removeTemporaryImport(tool, imported, media, target, context.duration).catch(() => false);
    throw new Error(`${error.message}${removed ? '临时导入已收起，原旁白仍在。' : '请查看时间线末尾是否还留有临时导入。'}`);
  }
  const assembly = updated?.result || updated;
  const replaceId = assembly?.clipIds?.[0];
  if (typeof replaceId !== 'string' || !assembly.removedAudioClipIds?.includes(target.id) || !assembly.removedAudioClipIds?.includes(media.clipId)) {
    throw new Error('时间线没有返回完整替换回执，请核对当前旁白。');
  }
  const options = [];
  if (!canSetTrack) options.push({ type: 'attribute', property: 'data-track-index', value: String(target.track) });
  const automation = fitAutomation(target.automation, target.duration, duration);
  if (automation) options.push({ type: 'attribute', property: 'data-automation', value: automation });
  if (options.length) await tool('edit_patch_element', { file: 'index.html', target: { id: replaceId }, operations: options });
  for (const caption of captions) {
    await tool('edit_patch_element', { file: 'index.html', target: { id: caption.id }, operations: [
      { type: 'attribute', property: 'data-start', value: String(caption.start) },
      { type: 'attribute', property: 'data-duration', value: String(caption.duration) },
    ] });
  }
  const final = await tool('hyperframes_context', {});
  const verified = final.clips?.find(clip => clip.id === replaceId);
  if (!verified || verified.source !== media.file || verified.track !== target.track
    || Math.abs(verified.start - target.start) > .001 || Math.abs(verified.duration - duration) > .001
    || final.clips.some(clip => clip.id === target.id || clip.id === media.clipId)
    || captions.some(caption => !final.clips.some(clip => clip.id === caption.id
      && Math.abs(clip.start - caption.start) < .001 && Math.abs(clip.duration - caption.duration) < .001))) {
    throw new Error('已生成旁白，但无法验证替换结果，请检查当前时间线。');
  }
  return `已把「${target.label}」换成 ${voiceNames.get(sample.voice)}，位置 ${target.start.toFixed(2)} 秒，时长 ${duration.toFixed(2)} 秒。${captions.length ? '两条旁白字幕已同步。' : ''}`;
}
