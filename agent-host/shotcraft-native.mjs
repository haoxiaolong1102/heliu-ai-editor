import { setTimeout as delay } from 'node:timers/promises';

const thresholdDb = -58;
const minDuration = .2;
const previewLimit = 12;
const roundingTolerance = .04;
const round = value => Math.round(value * 1000) / 1000;
const parentEvidence = stage => stage.receipts.filter(receipt => receipt.ok).map(receipt => receipt.toolCallId);
const error = (reason, message) => Object.assign(new Error(message), { reason });

async function readWithRetry(runTool, name, args, signal, options) {
  const pauses = [0, 500, 1000, 2000, 4000, 6000, 8000];
  for (const pause of pauses) {
    signal?.throwIfAborted();
    if (pause) await delay(pause, undefined, { signal });
    try {
      return await runTool(name, args, options);
    } catch (cause) {
      const reason = `${cause?.reason || ''} ${cause?.message || ''}`;
      if (pause === pauses.at(-1) || !/visual_busy|analysis_busy|正在读取画面|正在分析静音/.test(reason)) throw cause;
    }
  }
}

async function composite(stage, runTool, signal, input, { includeImages = false, revision = stage.before.revision } = {}) {
  const view = await readWithRetry(runTool, 'edit_view', { ...input, contactSheet: true }, signal, { includeImages });
  if (view?.revision !== revision || view?.renderMode !== 'composite' || !view.frames?.length
    || !view.frames.every(frame => frame.file === 'index.html' && Number.isFinite(frame.time))
    || !view.contactSheet?.times?.length) {
    throw error('shotcraft_preview_unavailable', '需要从当前工程版本读取真实合成画面');
  }
  return view;
}

function ensureVideoCoverage(clips, times) {
  if (!clips.every(clip => times.some(time => time >= clip.start && time < clip.start + clip.duration))) {
    throw error('shotcraft_preview_incomplete', '当前合成拼图没有覆盖待分析的全部视频片段');
  }
}

async function previewForPlanner(stage, clips, runTool, signal) {
  // A single frame can miss the start or result of the action in a planned shot.
  const sampleFractions = clips.length <= 3 ? [.15, .5, .85] : clips.length <= 6 ? [.2, .7] : [.5];
  const inputs = stage.creativeMatch
    ? { times: clips.flatMap(clip => sampleFractions.map(fraction => round(clip.start + clip.duration * fraction))).sort((a, b) => a - b) }
    : { clipIds: clips.map(clip => clip.id) };
  const view = await composite(stage, runTool, signal, inputs, { includeImages: true });
  ensureVideoCoverage(clips, view.contactSheet.times);
  const receipt = stage.receipts.findLast(item => item.tool === 'edit_view' && item.ok);
  if (!receipt?.toolCallId || !view.images?.length) throw error('shotcraft_preview_unavailable', '未收到当前合成画面和实际取证回执');
  return { modelEvidence: { receiptId: receipt.toolCallId, revision: view.revision,
    contactSheet: view.contactSheet, frames: view.frames }, images: view.images };
}

async function prefetchRoughCut(stage, clips, runTool, reportProgress, signal) {
  reportProgress?.('collecting_evidence', '正在为初剪师准备当前时间线的合成拼图');
  const { modelEvidence, images } = await previewForPlanner(stage, clips, runTool, signal);
  const avClips = stage.before.clips.filter(clip => ['video', 'audio'].includes(clip.tag) && clip.source);
  const files = [...new Set(avClips.map(clip => clip.source.replace(/^\.\//, '')))];
  const media = [];
  reportProgress?.('collecting_evidence', `正在核验 ${files.length} 份原素材的时长和音视频流`);
  for (const file of files) {
    signal?.throwIfAborted();
    const info = await runTool('edit_media_info', { file });
    const receipt = stage.receipts.findLast(item => item.tool === 'edit_media_info' && item.ok && item.args?.file === file);
    if (!receipt?.toolCallId || info?.revision !== stage.before.revision || !Number.isFinite(info.duration)
      || info.duration <= 0 || typeof info.hasAudio !== 'boolean') {
      throw error('shotcraft_media_unverified', `未取得同一工程版本的原素材检测回执：${file}`);
    }
    media.push({ file, receiptId: receipt.toolCallId, duration: info.duration,
      hasAudio: info.hasAudio, width: info.width, height: info.height });
  }
  return { modelEvidence: { ...modelEvidence, media,
    clips: avClips.map(clip => ({ id: clip.id, label: clip.label, tag: clip.tag,
      file: clip.source.replace(/^\.\//, ''), timelineStart: clip.start, timelineEnd: round(clip.start + clip.duration),
      sourceStart: clip.sourceStart ?? clip.playbackStart ?? 0, playbackRate: clip.playbackRate ?? 1,
      sampleTimes: modelEvidence.contactSheet.times.filter(time => clip.tag === 'video' && time >= clip.start && time < clip.start + clip.duration) })),
    evidenceToolCallIds: [modelEvidence.receiptId, ...media.map(item => item.receiptId)],
    coverage: '拼图依时间线抽样，素材属性已本机核验。音轨存在仅代表含音频流，未听审原声。',
  }, images };
}

function measuredAudio(clip, data) {
  const placed = data.placements?.find(placement => placement.clipId === clip.id) || {
    sourceStart: clip.sourceStart ?? clip.playbackStart ?? 0, duration: clip.duration,
    playbackRate: clip.playbackRate ?? 1, automation: clip.automation,
  };
  if (placed.automation || data.mappingWarnings?.some(warning => warning.clipId === clip.id)
    || ![placed.sourceStart, placed.duration, placed.playbackRate].every(Number.isFinite)) {
    return { state: 'unknown', text: '音轨的时间映射未核实，不能确认成片可用的原声区间。' };
  }
  const end = Math.min(data.duration, placed.sourceStart + placed.duration * placed.playbackRate);
  if (end - placed.sourceStart <= 0) {
    return { state: 'unknown', text: '源入点和时长没有形成可分析的音轨区间。' };
  }
  let cursor = placed.sourceStart;
  const windows = [];
  for (const interval of data.sourceIntervals || []) {
    if (interval.end <= cursor || interval.start >= end) continue;
    if (interval.start - cursor > roundingTolerance) windows.push([cursor, interval.start]);
    cursor = Math.max(cursor, interval.end);
  }
  if (end - cursor > roundingTolerance) windows.push([cursor, end]);
  if (!windows.length) return { state: 'quiet', text: `当前保留源区间几乎全程低于 ${thresholdDb} dBFS。无需把此音轨当作可听现场声。` };
  const examples = windows.slice(0, 3).map(([from, to]) => `${round(from)}–${round(to)} 秒`).join('、');
  return { state: 'candidate', text: `源时码 ${examples}${windows.length > 3 ? ' 等' : ''}可作为听审候选，未被判为连续低能量。内容和听感未确认。` };
}

const preserveCaptions = /须保留字幕|保留.{0,8}字幕|字幕.{0,6}(?:别动|不改|保持不变)/u;

async function analyze(stage, clips, runTool, reportProgress, signal) {
  reportProgress?.('collecting_evidence', `正在读取 ${clips.length} 段视频的本机合成画面`);
  const view = await composite(stage, runTool, signal, { clipIds: clips.map(clip => clip.id) });
  ensureVideoCoverage(clips, view.contactSheet.times);
  const audio = new Map();
  const limitations = ['合成画面为逐段抽帧；镜头内容由导演结合实际画面判断。现场声只做低能量检测，未识别具体声源。'];
  const counts = { missing: 0, quiet: 0, candidate: 0, unknown: 0 };
  const decisions = [];
  for (const [index, clip] of clips.entries()) {
    signal?.throwIfAborted();
    const source = clip.source.replace(/^\.\//, '');
    const name = String(clip.label || source.split('/').at(-1)).slice(0, 110);
    reportProgress?.('collecting_evidence', `正在检测原声音轨 ${index + 1}/${clips.length} · ${name}`);
    let evidence = { state: 'unknown', text: '音轨检测未完成，不能把此片段的原声作为剪辑依据。' };
    try {
      if (!audio.has(source)) {
        const info = await runTool('edit_media_info', { file: source });
        if (info.revision !== stage.before.revision || typeof info.hasAudio !== 'boolean') {
          throw error('shotcraft_media_unverified', '未取得同一工程版本的音轨检测');
        }
        if (info.hasAudio) {
          const silence = await readWithRetry(runTool, 'edit_silences', { file: source, thresholdDb, minDuration }, signal);
          if (silence.revision !== stage.before.revision || !Array.isArray(silence.sourceIntervals)
            || !Number.isFinite(silence.duration) || silence.duration <= 0) {
            throw error('shotcraft_media_unverified', '未取得可用的源区间音量检测');
          }
          audio.set(source, { ...silence, placements: silence.placements ?? info.placements });
        } else audio.set(source, null);
      }
      const silence = audio.get(source);
      evidence = silence ? measuredAudio(clip, silence) : { state: 'missing', text: '本机探测确认源文件无音轨。' };
    } catch (cause) {
      signal?.throwIfAborted();
      if (cause?.reason === 'revision_conflict') throw cause;
      if (limitations.length < 13) limitations.push(`${name} 的音轨本次未能核实。`);
    }
    counts[evidence.state]++;
    decisions.push({
      kind: 'audio', clipId: clip.id, timelineStart: clip.start, timelineEnd: round(clip.start + clip.duration),
      action: `${name} · 原声检测`, reason: evidence.text,
    });
  }
  const music = stage.before.clips.find(clip => clip.tag === 'audio' && clip.source && clip.duration >= 2 && !clip.automation);
  if (music) {
    reportProgress?.('collecting_evidence', '正在检测现有独立音轨的节奏候选');
    try {
      const beats = await runTool('edit_music_beats', { clipId: music.id });
      if (beats.revision !== stage.before.revision || !Array.isArray(beats.strongHits)) {
        throw error('shotcraft_music_unverified', '未取得同一版本的节奏检测');
      }
      const hits = beats.strongHits.filter(hit => Number.isFinite(hit.sourceTime)).slice(0, 12).map(hit => round(hit.sourceTime));
      decisions.push({
        kind: 'music', clipId: music.id, timelineStart: music.start,
        action: '测量现有独立音轨的节奏候选',
        reason: `${hits.length ? `源时码瞬态 ${hits.join('、')} 秒。` : '未找到稳定的瞬态候选。'}${Number.isFinite(beats.estimatedBpm) ? ` 估算 ${beats.estimatedBpm} BPM。` : ''} 此测量不代表听审或小节位置确认。`,
      });
    } catch (cause) {
      signal?.throwIfAborted();
      if (cause?.reason === 'revision_conflict') throw cause;
      limitations.push('现有独立音轨的节奏未能核实，剪辑导演仍可选择留白。');
    }
  }
  const summary = `已抽帧核对 ${clips.length} 段视频的当前合成。原声检测：${counts.missing} 段无音轨，${counts.quiet} 段近全程低能量，${counts.candidate} 段有可听审区间${counts.unknown ? `，${counts.unknown} 段未核实` : ''}。`;
  signal?.throwIfAborted();
  const handoff = await runTool('editorial_handoff', {
    basisRevision: stage.before.revision, outcome: 'analyzed', summary, decisions,
    evidenceToolCallIds: parentEvidence(stage), speechFiles: [], limitations,
  });
  if (!handoff?.saved) throw error('shotcraft_handoff_unverified', '素材分析交接未通过实际回执核对');
  return { summary };
}

function previewTimes(plan, duration) {
  const limit = Math.max(0, duration - .04);
  const clamp = time => round(Math.max(0, Math.min(limit, time)));
  const picks = new Set([clamp(.12), clamp(duration - .12)]);
  const typicalJoin = plan.videoClips[Math.floor(plan.videoClips.length / 2)]?.start;
  const changes = [typicalJoin, ...plan.presets.map(preset => preset.start),
    ...plan.audioClips.flatMap(cue => [cue.start, cue.start + cue.duration])];
  for (const point of changes.filter(time => time > .2 && time < limit)) {
    if (picks.size > previewLimit - 2) break;
    picks.add(clamp(point - .1));
    picks.add(clamp(point + .1));
  }
  for (const shot of plan.videoClips) {
    if (picks.size >= previewLimit) break;
    picks.add(clamp(shot.start + shot.duration / 2));
  }
  return [...picks].sort((a, b) => a - b);
}

async function apply(stage, runTool, reportProgress, signal) {
  const plan = stage.approvedShotcraftAssembly;
  const presets = plan.presets ?? [];
  const audioClips = plan.audioClips ?? [];
  const packaging = presets.length || audioClips.length || plan.replaceAudioClipIds?.length;
  const reason = '按已确认的剪辑导演方案编排当前工程的镜头与声音。';
  await runTool('editorial_plan', {
    basisRevision: stage.before.revision, operations: packaging ? ['cut', 'packaging'] : ['cut'],
    assembleTimeline: true, preserveSubtitles: preserveCaptions.test(`${stage.goal || ''} ${stage.userText || ''}`), reason,
  });
  reportProgress?.('applying_cuts', '正在一次性落轨已确认的导演方案');
  signal?.throwIfAborted();
  const applied = await runTool('edit_assemble_timeline', { applyApprovedShotcraft: true });
  const duration = applied?.result?.duration;
  if (!Number.isFinite(duration) || duration <= 0 || applied.revision !== stage.before.revision + 1) {
    throw error('shotcraft_write_unverified', '未收到导演方案已写入新工程版本的真实回执');
  }
  reportProgress?.('verifying', '正在复核新版开头、镜头接缝和声音进出点的合成画面');
  await composite(stage, runTool, signal, { times: previewTimes({ ...plan, presets, audioClips }, duration) }, { revision: applied.revision });
  const decisions = plan.videoClips.slice(0, 20).map(clip => ({
    kind: 'keep', clipId: clip.id, timelineStart: clip.start, timelineEnd: round(clip.start + clip.duration),
    action: String(clip.label || clip.file).slice(0, 110), reason,
  }));
  const directCuts = Math.max(0, plan.videoClips.length - 1 - presets.length);
  const summary = `导演方案已落轨。成片 ${round(duration)} 秒，${plan.videoClips.length} 段视频、${directCuts} 处直切、${presets.length} 处转场、${audioClips.length} 段独立声音。已抽帧复核新版时间线。`;
  signal?.throwIfAborted();
  const handoff = await runTool('editorial_handoff', {
    basisRevision: applied.revision, outcome: 'edited', operationKind: 'cut', summary, decisions,
    evidenceToolCallIds: parentEvidence(stage), speechFiles: [],
    limitations: ['本次核对可编辑时间线和相应合成画面；声音内容未做人工听审。'],
  });
  if (!handoff?.saved) throw error('shotcraft_handoff_unverified', '精剪交接未通过实际回执核对');
  return { summary };
}

/** Run only the bounded native phase authorized by the editorial controller. */
export async function runShotcraftNative({ stage, runTool, reportProgress, signal }) {
  signal?.throwIfAborted();
  const clips = stage.before.clips.filter(clip => clip.tag === 'video');
  if (stage.role === 'analyze' && clips.length >= 2 && clips.length <= previewLimit && clips.every(clip => clip.source)) {
    return analyze(stage, clips, runTool, reportProgress, signal);
  }
  if (stage.role === 'direct' && clips.length >= 2 && clips.length <= previewLimit) {
    reportProgress?.('collecting_evidence', '正在为剪辑导演准备全部镜头的当前合成拼图');
    return previewForPlanner(stage, clips, runTool, signal);
  }
  if (stage.role === 'rough_cut' && stage.review && clips.length >= (stage.creativeMatch ? 1 : 2) && clips.length <= previewLimit && clips.every(clip => clip.source)) {
    return prefetchRoughCut(stage, clips, runTool, reportProgress, signal);
  }
  if (stage.role === 'fine_cut' && stage.approvedShotcraftAssembly) {
    return apply(stage, runTool, reportProgress, signal);
  }
  throw error('shotcraft_native_unsupported', '不能在当前阶段直接执行原生 Shotcraft 流程');
}
