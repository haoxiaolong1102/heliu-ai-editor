const videoTags = new Set(['video', 'img']);
const pending = new Set(['queued', 'running', 'pending', 'rendering']);
const productionMedia = /\.(mp4|mov|m4v|webm|mkv|mp3|wav|m4a|ogg|aac|flac)$/iu;
const fail = (reason, message) => Object.assign(new Error(message), { reason });
const round = number => Math.round(number * 1000) / 1000;

export function productionIntent(text) {
  const source = String(text || '');
  const making = /直接制作|给我做|做一[版条支部]|帮我.{0,6}(?:剪辑|出片)|一键(?:成片|剪辑)|完整.{0,8}(?:成片|短片)|制作.{0,8}(?:短片|成片)|剪出一[版条部]/u.test(source);
  const layers = Object.freeze({
    captions: /字幕/u, graphics: /花字|标题|章节|动效|特效/u, broll: /B[ -‑–]?roll|补画|资料画面/iu,
    dissolve: /叠化/u, music: /配乐|背景音乐/u, effects: /音效/u,
    sourceVoice: /保留(?:采访|口播|视频)?原声|(?:口播|访谈)(?:原声|声音)(?:不断|不中断)/u,
  });
  const negative = /(?:不要|不用|不必|不需要|不允许|别|禁止|无需|取消|暂(?:时)?不|等我确认(?:再|后)?|等确认后|先不)[^，。！；\n]{0,10}/gu;
  const positive = source.replace(negative, '');
  const requirements = Object.keys(layers).filter(key => layers[key].test(positive));
  const exportDeferred = /(?:暂(?:时)?不|先不|不要|无需|别|待.{0,5}确认|等.{0,5}确认)[^，。！；\n]{0,10}导出/u.test(source);
  return { full: making && requirements.length >= 2, requirements,
    exportDeferred, exportAllowed: !exportDeferred && /导出|保存.{0,8}MP4|输出.{0,8}MP4/iu.test(positive) };
}

export function asksToVerifySavedMP4(text) {
  const source = String(text || '');
  return /(?:只|仅|单独)(?:要|帮我|需要)?(?:检查|核验|复核|验证)/u.test(source)
    && /(?:已经|已|现有|已有)[^。\n]{0,18}(?:MP4|导出|成片)|(?:当前|这版)[^。\n]{0,12}MP4/iu.test(source)
    && !/(?:再|重新|重新做|接着)(?:剪|生成|渲染)|更换|添加/u.test(source);
}

export function productionTools(execute) {
  return [
    { name: 'edit_production_context', description: 'Gather a real native production brief in one call: current revision and clip IDs, source durations and measured audio, local speech transcript and silence evidence, and a labelled time map for the current visual contact sheet. Reuse its evidence for a multi-layer cut. If more than one video has speech and no automatic one is chosen, pass the relevant exact speechFiles. The suggested cuts are evidence, not a modification. For complex production call this first.', parameters: {
      type: 'object', additionalProperties: false, properties: {
        speechFiles: { type: 'array', maxItems: 2, items: { type: 'string' }, uniqueItems: true },
        language: { type: 'string', description: 'Source speech language only, e.g. en or zh. Omit for automatic recognition.' },
        includeVisuals: { type: 'boolean', description: 'Defaults to a contact sheet of distinct visible sources.' },
      } },
    },
    { name: 'edit_production_delivery', description: 'Check the current saved revision including caption overlaps, source bounds and sound; sample key composite frames when requested. When explicitly requested by the user, export the checked latest revision to native MP4 and recheck the output. Only status=complete confirms export. Call again with the same exportId for an in-progress export, not a new one.', parameters: {
      type: 'object', additionalProperties: false, properties: {
        exportMP4: { type: 'boolean' },
        exportId: { type: 'string' },
        quality: { type: 'string', enum: ['draft', 'standard', 'high'] },
        sampleTimes: { type: 'array', maxItems: 10, items: { type: 'number', minimum: 0 } },
      } },
    },
  ].map(tool => ({ ...tool, execute: (id, args, signal) => execute(tool.name, id, args, signal) }));
}

function compactClips(clips) {
  return clips.map(({ id, label, tag, track, trackKind, timelineRole, source, start, duration, sourceStart, playbackRate, automation }) =>
    ({ id, label, tag, track, trackKind, timelineRole, source, start, duration, sourceStart, playbackRate, ...(automation ? { timeRemap: true } : {}) }));
}

function transcriptSegments(value) {
  let result = value?.resultJson;
  if (typeof result === 'string') {
    try { result = JSON.parse(result); } catch { return []; }
  }
  return (Array.isArray(result?.segments) ? result.segments : []).slice(0, 160).map(({ startMs, endMs, text, tokens }) => ({
    start: startMs / 1000, end: endMs / 1000, text: String(text || '').slice(0, 1200),
    ...(Array.isArray(tokens) ? { tokens: tokens.slice(0, 80).map(token => ({ start: token.startMs / 1000, end: token.endMs / 1000, text: token.text })) } : {}),
  }));
}

function distinctClips(clips) {
  return [...new Map(clips
    .filter(clip => clip.source && (clip.tag === 'audio' || videoTags.has(clip.tag)))
    .map(clip => [clip.source, clip])).values()];
}

async function optional(action, signal) {
  try { return await action(); }
  catch (error) {
    signal.throwIfAborted();
    if (error.reason === 'revision_conflict') throw error;
    return { error: error.reason || 'evidence_unavailable' };
  }
}

export async function runProductionContext({ args, call, signal, report }) {
  const snapshot = await call('hyperframes_context', {});
  const { revision, width, height, fps, duration } = snapshot;
  const clips = compactClips(snapshot.clips || []);
  const named = args.speechFiles || [];
  const sourceClips = distinctClips(clips);
  const usePoolSources = sourceClips.length === 0;
  const sourceByFile = new Map(sourceClips.map(clip => [clip.source, clip]));
  if (usePoolSources || named.some(file => !sourceByFile.has(file))) {
    const pool = await optional(() => call('edit_media_pool', {}), signal);
    const tags = { image: 'img', video: 'video', audio: 'audio' };
    for (const material of pool.materials || []) {
      const tag = tags[material.kind];
      if (!tag || typeof material.file !== 'string' || sourceByFile.has(material.file)) continue;
      const clip = { label: material.title || material.file, tag, source: material.file, inMediaPool: true };
      sourceByFile.set(material.file, clip);
      if (usePoolSources) sourceClips.push(clip);
    }
  }
  const files = sourceClips.slice(0, 12);
  for (const file of named) if (!sourceByFile.has(file) || !productionMedia.test(file)) {
    throw fail('production_source_not_on_timeline', '没有找到这份工程素材，请先导入素材池。');
  }
  for (const file of named) if (!files.some(clip => clip.source === file)) files.push(sourceByFile.get(file));
  report('analysis', `正在本机读取 v${revision} 的 ${files.length} 份素材`);
  const allMedia = await Promise.all(files.map(async clip => {
    if (!productionMedia.test(clip.source)) return { clip, file: clip.source };
    return { clip, file: clip.source, ...await optional(() => call('edit_media_info', { file: clip.source, sampleAudio: true }), signal) };
  }));
  if (allMedia.some(item => item.revision !== undefined && item.revision !== revision)) throw fail('revision_conflict', '核对素材时当前时间线已改变，请重新读取。');
  const speechCandidates = allMedia.filter(item => item.clip.tag === 'video' && item.hasAudio).map(item => item.file);
  const speechFiles = named.length ? named : speechCandidates.length === 1 ? speechCandidates : [];
  const pictures = files.filter(clip => !clip.inMediaPool && videoTags.has(clip.tag)).slice(0, 6);
  const points = pictures.flatMap(clip => (pictures.length <= 5 ? [0.3, 0.7] : [0.5]).map(fraction => ({
    time: round(clip.start + clip.duration * fraction), sourceTime: round(clip.sourceStart + clip.duration * fraction * clip.playbackRate),
    clipId: clip.id, label: clip.label, source: clip.source,
  }))).filter(point => Number.isFinite(point.time) && point.time >= 0 && point.time < duration);
  const frames = args.includeVisuals === false ? null : points.length
    ? optional(() => call('edit_view', { contactSheet: true, times: [...new Set(points.map(point => point.time))] }), signal)
    : readMediaPoolFrames();

  async function readMediaPoolFrames() {
    const images = [];
    for (const entry of allMedia.filter(item => item.clip.inMediaPool && videoTags.has(item.clip.tag)).slice(0, 4)) {
      if (entry.clip.tag === 'video' && !(entry.duration > 0)) continue;
      const sourceTime = entry.duration ? round(entry.duration / 2) : 0;
      const result = await optional(() => call('edit_view', { file: entry.file, times: [sourceTime] }), signal);
      if (result.revision !== undefined && result.revision !== revision) throw fail('revision_conflict', '查看素材时工程已改变。');
      if (!result.images?.length) continue;
      images.push(result.images[0]);
      points.push({ sourceTime, source: entry.file, label: entry.clip.label });
    }
    return { images, renderMode: 'source' };
  }
  const speech = await Promise.all(speechFiles.map(async file => {
    report('speech', '本机识别口播并测量可剪停顿');
    const [silences, submitted] = await Promise.all([
      optional(() => call('edit_silences', { file, minDuration: .25 }), signal),
      optional(() => call('edit_transcribe', { file, route: 'local', ...(args.language ? { language: args.language } : {}) }), signal),
    ]);
    const taskId = submitted.taskId;
    let result = submitted;
    if (taskId) {
      for (let attempt = 0; attempt < 2; attempt++) {
        result = await optional(() => call('media_transcription', { taskId, waitSeconds: 30 }), signal);
        if (!pending.has(result.status)) break;
      }
      if (!result.error && result.taskId !== taskId) throw fail('production_asr_scope', '转写回执与本轮项目的转写任务不一致。');
    }
    return { file, taskId, status: result.status, error: result.error,
      segments: transcriptSegments(result), sourcePauses: (silences.sourceIntervals || []).slice(0, 150),
      timing: '口播转写和停顿的时间是源时间。根据剪接入点重新映射字幕。低振幅只作为停顿候选。' };
  }));
  const visual = await frames;
  if (visual?.revision !== undefined && visual.revision !== revision) throw fail('revision_conflict', '查看画面时当前时间线已改变。');
  return { data: { revision, width, height, fps, duration, timelineClips: clips.slice(0, 180), totalClips: clips.length,
    media: allMedia.map(({ clip, file, hasAudio, duration, width, height, audioLevel, error }) =>
      ({ file, label: clip.label, clipId: clip.id, tag: clip.tag, ...(clip.inMediaPool && { inMediaPool: true }), hasAudio, duration, width, height, audioLevel, error })),
    speechCandidates, speech, ...(visual?.images?.length ? { visual: { order: visual.renderMode === 'source' ? '按下方素材列表顺序' : '从左到右、从上到下', mode: visual.renderMode,
      samples: visual.renderMode === 'source' ? points : points.sort((a, b) => a.time - b.time) } } : visual?.error ? { visualUnavailable: visual.error } : {}),
    ...(sourceClips.length > files.length ? { additionalSources: sourceClips.length - files.length } : {}),
  }, images: visual?.images || [] };
}

const requiredLayerChecks = {
  captions: { label: '可编辑字幕', present: clip => clip.trackKind === 'captions' || clip.timelineRole === 'caption' },
  graphics: { label: '独立文字或动效', present: clip => clip.trackKind === 'graphics' || clip.tag === 'div' && [30, 31, 32, 33, 34, 35].includes(clip.track) },
  broll: { label: '独立资料镜头', present: clip => videoTags.has(clip.tag) && clip.track > 0 },
  dissolve: { label: '叠化转场', present: clip => clip.visualFade > 0 || /dissolve|叠化/iu.test(clip.preset || clip.label || '') && !videoTags.has(clip.tag) },
  music: { label: '独立配乐', present: clip => clip.tag === 'audio' && (clip.track === 51 || clip.preset?.startsWith('bgm-')) },
  effects: { label: '独立音效', present: clip => clip.tag === 'audio' && (clip.track === 53 || /sfx-/u.test(clip.preset || '')) },
  sourceVoice: { label: '采访或视频原声', present: clip => ['video', 'audio'].includes(clip.tag)
    && clip.audibleSourceVideo === true },
};

export async function runProductionDelivery({ args, call, signal, report, exportAllowed, requireNewVersion, startRevision, requirements = [], onReceipt }) {
  report('validation', '正在核对时间线、字幕和素材边界');
  const snapshot = await call('hyperframes_context', {});
  const revision = snapshot.revision;
  const check = await call('edit_delivery_check', {});
  if (check.revision !== revision) throw fail('revision_conflict', '质检时当前时间线已改变。');
  const fatal = check.issues?.filter(issue => issue.level === 'error') || [];
  const missingLayers = requirements.filter(key => requiredLayerChecks[key] && !snapshot.clips.some(requiredLayerChecks[key].present))
    .map(key => requiredLayerChecks[key].label);
  const askedToExport = Boolean(args.exportId || args.exportMP4);
  if (args.exportMP4 && !exportAllowed) throw fail('production_export_not_requested', '只有用户本轮授权的内容可以导出。');
  if (askedToExport && requireNewVersion && revision <= startRevision && !args.exportId) {
    throw fail('production_assembly_required', '尚未将成片写入新的时间线版本，不能把导入状态当成成片导出。');
  }
  const sample = args.sampleTimes?.length ? await optional(() => call('edit_view', { contactSheet: true, times: args.sampleTimes }), signal) : null;
  if (sample?.revision !== undefined && sample.revision !== revision) throw fail('revision_conflict', '查看合成画面时工程已改变。');
  const { images = [], ...visualCheck } = sample || {};
  const payload = { revision, timeline: check, ...(sample ? { visualCheck } : {}) };
  if (fatal.length || missingLayers.length) return { data: { ...payload, status: 'needs_correction', missingLayers }, images };
  if (!askedToExport) return { data: { ...payload, status: 'checked' }, images };
  const quality = args.quality || 'high';
  const existing = args.exportId ? [] : await call('hyperframes_exports', {});
  const compatible = Array.isArray(existing) && existing.find(item => item.inputRevision === revision
    && item.format === 'mp4' && !item.aspectRatio && item.fps === snapshot.fps && item.quality === quality
    && (pending.has(item.status) || ['preparing', 'complete'].includes(item.status)));
  const receipt = args.exportId ? { exportId: args.exportId }
    : compatible || await call('hyperframes_export', { fps: snapshot.fps, quality });
  const submitted = receipt.result || receipt;
  if (submitted.inputRevision !== undefined && submitted.inputRevision !== revision) throw fail('revision_conflict', '导出回执不属于当前时间线版本。');
  if (typeof submitted.exportId !== 'string' || !submitted.exportId) throw fail('production_export_no_receipt', '没有收到本机导出的任务编号。');
  onReceipt?.({ revision, exportId: submitted.exportId });
  report('exporting', args.exportId ? `正在核验 v${revision} 的已有导出任务` : `本机正在渲染 v${revision}，已保存导出任务`);
  let stored;
  for (let attempt = 0; attempt < 3; attempt++) {
    const rows = await call('hyperframes_exports', { exportId: submitted.exportId, waitSeconds: 30 });
    stored = Array.isArray(rows) && rows.find(row => row.exportId === submitted.exportId && row.inputRevision === revision);
    if (!stored || ['complete', 'failed', 'cancelled'].includes(stored.status)) break;
  }
  if (!stored) return { data: { ...payload, status: 'pending', exportId: submitted.exportId }, images };
  if (stored.status !== 'complete') return { data: { ...payload, status: stored.status, exportId: submitted.exportId }, images };
  const final = await call('edit_delivery_check', { exportId: submitted.exportId });
  const passed = final.export?.status === 'checked' && !(final.issues || []).some(issue => issue.level === 'error');
  report('review', passed ? `已核验 v${revision} 的 MP4` : '已渲染 MP4，导出质检发现待处理项');
  return { data: { ...payload, status: passed ? 'complete' : 'needs_correction', exportId: submitted.exportId, output: final }, images };
}

export async function findExistingProductionExport(call) {
  const snapshot = await call('hyperframes_context', {});
  const rows = await call('hyperframes_exports', {});
  const current = Array.isArray(rows) ? rows.find(item => item.inputRevision === snapshot.revision && item.format === 'mp4'
    && (pending.has(item.status) || ['preparing', 'complete'].includes(item.status))) : null;
  if (!current) throw fail('production_export_not_found', '当前时间线没有已完成或正在生成的 MP4。');
  return { revision: snapshot.revision, exportId: current.exportId };
}
