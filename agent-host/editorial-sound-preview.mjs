const fail = message => Object.assign(new Error(message), { reason: 'editorial_preview_invalid' });
const round = time => Math.round(time * 1000) / 1000;
const ci = { type: 'string', minLength: 1, maxLength: 120 };
const scale = { type: 'number', minimum: .1, maximum: 1 };

export const soundPreviewParameters = { type: 'object', properties: {
  outgoingClipId: ci, incomingClipId: ci, ambienceClipId: ci,
  beforeSeconds: { type: 'number', minimum: 1, maximum: 4 },
  afterSeconds: { type: 'number', minimum: 1, maximum: 4 },
  ambientSourceAtCut: { type: 'number', minimum: .2 },
  leadSeconds: { type: 'number', minimum: .2, maximum: 1.5 },
  directVolume: scale, leadVolume: scale,
  summary: { type: 'string', minLength: 1, maxLength: 600 },
}, required: ['outgoingClipId', 'incomingClipId', 'ambienceClipId', 'beforeSeconds', 'afterSeconds',
  'ambientSourceAtCut', 'leadSeconds', 'directVolume', 'leadVolume', 'summary'], additionalProperties: false };

const extension = (source, expected) => {
  const ext = source?.match(/\.(mp4|webm|mov|mp3|wav|ogg|m4a)$/i)?.[0].toLowerCase();
  if (!ext || (expected === 'video' && !['.mp4', '.webm', '.mov'].includes(ext))) throw fail('请使用本工程内可播放的真实素材');
  return ext;
};
const contains = (span, start, end) => span.start <= start + .015 && span.end >= end - .015;
const bounded = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;

export function compileSoundPreview(snapshot, args) {
  const clip = id => snapshot.clips.find(item => item.id === id && item.source);
  const outgoing = clip(args.outgoingClipId), incoming = clip(args.incomingClipId), ambience = clip(args.ambienceClipId);
  if (!outgoing || !incoming || !ambience || outgoing.id === incoming.id || ![outgoing, incoming].every(item => item.tag === 'video' && item.track === 0)
    || ![outgoing, incoming, ambience].every(item => !item.automation && (item.playbackRate ?? 1) === 1)
    || !['video', 'audio'].includes(ambience.tag) || Math.abs(outgoing.start + outgoing.duration - incoming.start) > .015) throw fail('需要当前主轨上相邻的两段真实镜头与一段原声音源');
  const before = round(args.beforeSeconds), after = round(args.afterSeconds), lead = round(args.leadSeconds);
  const at = round(args.ambientSourceAtCut);
  if (!bounded(before, 1, 4) || !bounded(after, 1, 4) || !bounded(lead, .2, Math.min(1.5, before))
    || before > outgoing.duration || after > incoming.duration || !bounded(args.directVolume, .1, 1) || !bounded(args.leadVolume, .1, 1)
    || !contains({ start: ambience.sourceStart, end: ambience.sourceStart + ambience.duration }, at - lead, at + after)) throw fail('小样时间、音量或原声入点超出当前素材范围');
  if (typeof args.summary !== 'string' || !args.summary.trim() || args.summary.length > 600) throw fail('请写明这个切点和声音选择的理由');
  const start = round(incoming.start - before), duration = round(before + after);
  if (snapshot.clips.some(item => item.id !== outgoing.id && item.id !== incoming.id && item.start < start + duration - .015
      && item.start + item.duration > start + .015)) throw fail('此段有其它重叠片段，当前的两版比较需选原画面可独立核对的切点');
  const assets = [
    { source: outgoing.source, path: `assets/outgoing${extension(outgoing.source, 'video')}` },
    { source: incoming.source, path: `assets/incoming${extension(incoming.source, 'video')}` },
    { source: ambience.source, path: `assets/ambience${extension(ambience.source, 'audio')}` },
  ];
  const picture = `<video id="outgoing" class="clip" src="${assets[0].path}" data-start="0" data-duration="${before}" data-media-start="${round(outgoing.sourceStart + outgoing.duration - before)}" data-track-index="0" muted></video><video id="incoming" class="clip" src="${assets[1].path}" data-start="${before}" data-duration="${after}" data-media-start="${incoming.sourceStart}" data-track-index="0" muted></video>`;
  const variants = [
    { key: 'cut', label: '直切', anticipates: 0, volume: args.directVolume },
    { key: 'lead', label: '原声先入', anticipates: lead, volume: args.leadVolume },
  ].map(({ key, label, anticipates, volume }) => {
    const cueTime = round(before - anticipates);
    const cueSource = round(at - anticipates);
    const html = `${picture}<audio id="room-sound" class="clip" src="${assets[2].path}" data-start="${cueTime}" data-duration="${round(after + anticipates)}" data-media-start="${cueSource}" data-volume="${volume}" data-track-index="51"></audio>`;
    const specification = { html, css: 'video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}', script: 'const tl = gsap.timeline({paused:true});',
      width: snapshot.width, height: snapshot.height, fps: snapshot.fps, duration, assets };
    return { key, label, specification, start, duration, cueTime, cueSource, volume,
      description: `${ambience.label || '现场原声'} · ${anticipates ? `画面切换前 ${anticipates} 秒进入` : '随画面进入'} · 音量 ${Math.round(volume * 100)}%` };
  });
  return { outgoing, incoming, ambience, at, before, after, lead, start, duration, variants };
}

export async function renderSoundPreviews({ stage, args, runTool, reportProgress, signal }) {
  const { outgoing, incoming, ambience, at, before, after, lead, start, variants } = compileSoundPreview(stage.before, args);
  const sources = [...new Set([outgoing.source, incoming.source, ambience.source])];
  const audio = new Map();
  for (const file of sources) {
    const info = await runTool('edit_media_info', { file });
    if (info.revision !== stage.before.revision || typeof info.hasAudio !== 'boolean') throw fail('无法核对当前版本的真实音轨');
    audio.set(file, info.hasAudio ? await runTool('edit_silences', { file, thresholdDb: -60, minDuration: .15 }) : null);
  }
  const bed = audio.get(ambience.source);
  if (!Array.isArray(bed?.sourceIntervals) || bed.revision !== stage.before.revision || bed.sourceIntervals.some(part => contains(part, at - lead, at + after))) {
    throw fail('所选环境声在拟用区间未测到可用声音，请核对声音素材或修改原声入点');
  }
  for (const [clip, begin, end] of [[outgoing, outgoing.sourceStart + outgoing.duration - before, outgoing.sourceStart + outgoing.duration],
    [incoming, incoming.sourceStart, incoming.sourceStart + after]]) {
    const probe = audio.get(clip.source);
    if (probe && (probe.revision !== stage.before.revision || !probe.sourceIntervals?.some(part => contains(part, begin, end)))) {
      throw fail('此处画面有可用原声。为防止确认后在正式时间线上叠音，请选能独立核对声音的片段');
    }
  }
  const previews = [];
  const previous = stage.priorProposal?.plan?.scenePreviews || [];
  for (const draft of variants) {
    signal?.throwIfAborted();
    const { specification, ...presentation } = draft;
    const specKey = JSON.stringify(specification);
    const reuse = previous.find(item => item.specKey === specKey && item.key === draft.key);
    if (reuse) { previews.push({ ...reuse, ...presentation }); continue; }
    reportProgress?.(`正在检查和渲染「${draft.label}」小样`);
    const created = await runTool('hyperframes_candidate', specification);
    const checked = await runTool('hyperframes_check', { candidateId: created.candidateId, command: 'check' });
    if (!checked.ok || checked.report?.browserSkipped !== false || !checked.imageFiles?.length || checked.sourceHash !== created.sourceHash) {
      throw fail(`${draft.label}未通过实际浏览器检查`);
    }
    const result = await runTool('hyperframes_preview', { candidateId: created.candidateId });
    if (!/^candidate_[a-f0-9]{32}$/u.test(result.candidateId) || result.candidateId !== created.candidateId
      || result.baseRevision !== stage.before.revision || result.sourceHash !== checked.sourceHash || result.hasAudio !== true
      || !result.previewHash || Math.abs(result.duration - draft.duration) > .09) throw fail(`${draft.label}缺少可播放的当前版本音视频`);
    previews.push({ ...presentation, candidateId: result.candidateId, sourceHash: result.sourceHash,
      baseRevision: result.baseRevision, previewHash: result.previewHash, specKey });
  }
  stage.plan = { basisRevision: stage.before.revision, scenePreviews: previews, soundSpec: structuredClone(args) };
  stage.handoff = { basisRevision: stage.before.revision, outcome: 'proposed', summary: args.summary.trim(),
    evidenceToolCallIds: stage.receipts.filter(receipt => receipt.ok).map(receipt => receipt.toolCallId),
    decisions: [{ kind: 'transition', action: '固定同一画面切点', reason: '两版使用相同的画面和源区间，便于比较声音',
      timelineStart: start, targetTime: incoming.start, timelineEnd: start + before + after },
    ...previews.map(item => ({ kind: 'audio', action: item.label, reason: item.description, targetTime: round(start + item.cueTime) }))],
    limitations: ['这两版是独立试听小样。选择确认后，把对应可编辑场景放在该时段的上层轨道。'],
  };
  return previews;
}
