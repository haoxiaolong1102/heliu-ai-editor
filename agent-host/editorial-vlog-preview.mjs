const fail = message => Object.assign(new Error(message), { reason: 'editorial_vlog_invalid' });
const round = value => Math.round(value * 1000) / 1000;
const seconds = { type: 'number', minimum: 0, maximum: 30 };
const clipId = { type: 'string', minLength: 1, maxLength: 128 };
const reason = { type: 'string', minLength: 1, maxLength: 300 };
const percent = { type: 'number', minimum: 0, maximum: 100 };
const audioProperties = {
  start: seconds, sourceStart: { type: 'number', minimum: 0 }, duration: { type: 'number', minimum: .2, maximum: 30 },
  volume: { type: 'number', minimum: .05, maximum: .8 },
  fadeIn: { type: 'number', minimum: 0, maximum: 3 }, fadeOut: { type: 'number', minimum: 0, maximum: 3 },
};

export const vlogPreviewParameters = {
  type: 'object', additionalProperties: false,
  properties: {
    label: { type: 'string', minLength: 1, maxLength: 40 }, summary: { type: 'string', minLength: 1, maxLength: 1200 },
    shots: { type: 'array', minItems: 4, maxItems: 12, items: { type: 'object', additionalProperties: false, properties: {
      clipId, sourceStart: { type: 'number', minimum: 0 }, duration: { type: 'number', minimum: .7, maximum: 8 },
      motion: { type: 'string', enum: ['none', 'push-in', 'pull-out'] },
      reframe: { type: 'object', additionalProperties: false, properties: { x: percent, y: percent }, required: ['x', 'y'] }, reason,
    }, required: ['clipId', 'sourceStart', 'duration', 'motion', 'reason'] } },
    joins: { type: 'array', minItems: 3, maxItems: 11, items: { type: 'object', additionalProperties: false, properties: {
      incomingIndex: { type: 'integer', minimum: 2, maximum: 12 },
      type: { type: 'string', enum: ['cut', 'dissolve', 'dip', 'push-left', 'push-right'] },
      duration: { type: 'number', minimum: 0, maximum: .65 }, reason,
    }, required: ['incomingIndex', 'type', 'duration', 'reason'] } },
    titles: { type: 'array', minItems: 1, maxItems: 6, items: { type: 'object', additionalProperties: false, properties: {
      text: { type: 'string', minLength: 1, maxLength: 60 }, start: seconds,
      duration: { type: 'number', minimum: .8, maximum: 8 },
      kind: { type: 'string', enum: ['hero', 'caption', 'chapter'] }, reason,
    }, required: ['text', 'start', 'duration', 'kind', 'reason'] } },
    ambience: { type: 'array', maxItems: 8, items: { type: 'object', additionalProperties: false,
      properties: { clipId, ...audioProperties, reason },
      required: ['clipId', 'start', 'sourceStart', 'duration', 'volume', 'fadeIn', 'fadeOut', 'reason'] } },
    music: { type: 'object', additionalProperties: false, properties: audioProperties,
      required: ['start', 'sourceStart', 'duration', 'volume', 'fadeIn', 'fadeOut'] },
  },
  required: ['label', 'summary', 'shots', 'joins', 'titles', 'ambience', 'music'],
};

const finite = value => typeof value === 'number' && Number.isFinite(value);
const between = (value, minimum, maximum) => finite(value) && value >= minimum && value <= maximum;
const xml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const normalFile = file => String(file || '').replace(/^(\.\/)+/, '');
const suffix = file => {
  const value = normalFile(file);
  if (!value || /[:\\\x00-\x1f]/u.test(value) || value.startsWith('/') || value.split('/').some(part => !part || part === '.' || part === '..')) {
    throw fail('小样素材必须来自当前工程的本地文件');
  }
  const ext = /\.(mp4|webm|mov|mp3|wav|m4a|ogg)$/iu.exec(value)?.[0];
  if (!ext) throw fail('小样只支持当前工程可播放的音视频素材');
  return ext.toLowerCase();
};

function object(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key))) {
    throw fail('Vlog 方案包含无效字段，请使用结构化镜头和声音参数');
  }
}

function prose(value, maximum = 300) {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum || /[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(value)) {
    throw fail('请写明当前镜头对应的文字和选择理由');
  }
  return value.trim();
}

function sourceClip(snapshot, id, videoOnly = false) {
  const clip = snapshot.clips?.find(item => item.id === id);
  if (!clip?.source || !(videoOnly ? clip.tag === 'video' && clip.track === 0 : ['video', 'audio'].includes(clip.tag))
    || clip.automation || clip.playbackStart || (clip.playbackRate ?? 1) !== 1
    || !between(clip.sourceStart, 0, Number.MAX_SAFE_INTEGER) || !between(clip.duration, .2, Number.MAX_SAFE_INTEGER)) {
    throw fail('请选当前主轨的真实恒速镜头和本工程内的原声音源');
  }
  suffix(clip.source);
  return clip;
}

function sourceRange(clip, start, duration) {
  if (!finite(start) || !finite(duration) || start < clip.sourceStart - .001
    || duration < .2 || start + duration > clip.sourceStart + clip.duration + .001) {
    throw fail(`「${clip.label || clip.id}」的选段超出当前保留源区间`);
  }
}

function audioCue(cue, duration) {
  if (!between(cue.start, 0, duration) || !between(cue.duration, .2, duration) || cue.start + cue.duration > duration + .001
    || !between(cue.sourceStart, 0, Number.MAX_SAFE_INTEGER) || !between(cue.volume, .05, .8)
    || !between(cue.fadeIn, 0, 3) || !between(cue.fadeOut, 0, 3) || cue.fadeIn + cue.fadeOut > cue.duration) {
    throw fail('声音入点、音量、淡入淡出或时长超出本片范围');
  }
}

function envelope(cue) {
  const points = new Map([[0, cue.fadeIn ? 0 : cue.volume], [round(cue.duration), cue.fadeOut ? 0 : cue.volume]]);
  if (cue.fadeIn) points.set(round(cue.fadeIn), cue.volume);
  if (cue.fadeOut) points.set(round(cue.duration - cue.fadeOut), cue.volume);
  return xml(JSON.stringify({ version: 1, lanes: [{ target: 'volume', points: [...points]
    .sort(([a], [b]) => a - b).map(([t, v]) => ({ t, v })) }] }));
}

function audioHTML(id, asset, cue, track, label) {
  return `<audio id="${id}" class="clip" src="${asset}" data-start="${round(cue.start)}" data-duration="${round(cue.duration)}" data-media-start="${round(cue.sourceStart)}" data-volume="${cue.volume}" data-track-index="${track}" data-label="${xml(label)}" data-automation="${envelope(cue)}"></audio>`;
}

/** Compile a bounded editorial plan into authored source. The model never supplies markup or JavaScript. */
export function compileVlogPreview(snapshot, args, { musicAsset } = {}) {
  object(args, Object.keys(vlogPreviewParameters.properties));
  const label = prose(args.label, 40), summary = prose(args.summary, 1200);
  if (!Number.isSafeInteger(snapshot.revision) || ![snapshot.width, snapshot.height, snapshot.fps].every(value => Number.isSafeInteger(value) && value > 0)
    || snapshot.width * snapshot.height > 4_194_304 || snapshot.fps > 60) throw fail('当前工程的画幅或帧率无法制作本机小样');
  const originals = snapshot.clips.filter(clip => clip.tag === 'video' && clip.track === 0);
  if (!Array.isArray(args.shots) || args.shots.length < 4 || args.shots.length > 12
    || !Array.isArray(args.joins) || args.joins.length !== args.shots.length - 1
    || new Set(args.shots.map(shot => shot?.clipId)).size !== args.shots.length
    || originals.length === 8 && (args.shots.length !== 8 || originals.some(clip => !args.shots.some(shot => shot?.clipId === clip.id)))) {
    throw fail('请为当前镜头给出唯一的成片顺序；八段素材的首版需要使用全部八段');
  }
  let duration = 0;
  const shots = args.shots.map((shot, index) => {
    object(shot, ['clipId', 'sourceStart', 'duration', 'motion', 'reframe', 'reason']);
    const clip = sourceClip(snapshot, shot.clipId, true);
    if (!between(shot.duration, .7, 8) || !['none', 'push-in', 'pull-out'].includes(shot.motion)) throw fail('镜头时长或运镜方式无效');
    if (shot.reframe !== undefined) {
      object(shot.reframe, ['x', 'y']);
      if (!between(shot.reframe.x, 0, 100) || !between(shot.reframe.y, 0, 100)) throw fail('镜头构图需要填写 0 到 100 的横向和纵向百分比');
    }
    sourceRange(clip, shot.sourceStart, shot.duration);
    const current = { ...shot, reason: prose(shot.reason), clip, start: round(duration), index };
    duration = round(duration + shot.duration);
    return current;
  });
  if (duration < 24 || duration > 29) throw fail('这版 Vlog 的总时长需要在 24 到 29 秒之间');
  const joins = new Map();
  for (const join of args.joins) {
    object(join, ['incomingIndex', 'type', 'duration', 'reason']);
    if (!Number.isInteger(join.incomingIndex) || join.incomingIndex < 2 || join.incomingIndex > shots.length || joins.has(join.incomingIndex)
      || !['cut', 'dissolve', 'dip', 'push-left', 'push-right'].includes(join.type)
      || (join.type === 'cut' ? join.duration !== 0 : !between(join.duration, .15, .65))) throw fail('请为每个接缝填写一项有效的切接决定');
    const incoming = shots[join.incomingIndex - 1], outgoing = shots[join.incomingIndex - 2];
    if (join.duration > Math.min(incoming.duration, outgoing.duration) / 2) throw fail('转场时长超出相邻镜头的可用范围');
    if (['dissolve', 'push-left', 'push-right'].includes(join.type)) sourceRange(outgoing.clip, outgoing.sourceStart, outgoing.duration + join.duration);
    joins.set(join.incomingIndex, { ...join, reason: prose(join.reason) });
  }
  if (!Array.isArray(args.titles) || !args.titles.length || args.titles.length > 6) throw fail('请为成片选择少量有用的标题文字');
  const titles = args.titles.map(title => {
    object(title, ['text', 'start', 'duration', 'kind', 'reason']);
    if (!between(title.start, 0, duration) || !between(title.duration, .8, 8) || title.start + title.duration > duration + .001
      || !['hero', 'caption', 'chapter'].includes(title.kind)) throw fail('文字出现时间或文字样式无效');
    return { ...title, text: prose(title.text, 60), reason: prose(title.reason) };
  });
  if (titles.some((title, index) => titles.some((other, j) => j < index && title.start < other.start + other.duration && title.start + title.duration > other.start))) {
    throw fail('这版的标题时间相互重叠，请为文字保留清楚的阅读时段');
  }
  if (!musicAsset || musicAsset.file !== 'builtin-music:local-forecast-slower' || musicAsset.license !== 'CC BY 4.0'
    || musicAsset.artist !== 'Kevin MacLeod' || !between(musicAsset.duration, 29, 600) || !/^https:\/\//u.test(musicAsset.sourceUrl || '')) {
    throw fail('缺少已核实的本机配乐及授权资料');
  }
  object(args.music, Object.keys(audioProperties));
  audioCue(args.music, duration);
  if (args.music.sourceStart + args.music.duration > musicAsset.duration + .001) throw fail('配乐选段超出已核实的本机文件');
  if (!Array.isArray(args.ambience) || args.ambience.length > 8) throw fail('现场声编排数量无效');
  const ambience = args.ambience.map(cue => {
    object(cue, ['clipId', ...Object.keys(audioProperties), 'reason']);
    const clip = sourceClip(snapshot, cue.clipId);
    audioCue(cue, duration);
    sourceRange(clip, cue.sourceStart, cue.duration);
    return { ...cue, reason: prose(cue.reason), clip };
  });
  const assets = [], markup = [], script = ['const tl=gsap.timeline({paused:true});'];
  for (const shot of shots) {
    const file = `assets/vlog-shot-${shot.index + 1}${suffix(shot.clip.source)}`;
    assets.push({ source: normalFile(shot.clip.source), path: file });
    const next = joins.get(shot.index + 2), enter = joins.get(shot.index + 1);
    const extension = next && ['dissolve', 'push-left', 'push-right'].includes(next.type) ? next.duration : 0;
    shot.renderDuration = round(shot.duration + extension);
    const id = `vlog-shot-${shot.index + 1}`;
    const position = shot.reframe ? `;object-position:${round(shot.reframe.x)}% ${round(shot.reframe.y)}%` : '';
    markup.push(`<video id="${id}" class="clip" src="${file}" data-start="${shot.start}" data-duration="${round(shot.duration + extension)}" data-media-start="${round(shot.sourceStart)}" data-track-index="${shot.index % 2}" data-label="${xml(shot.clip.label || shot.clip.id)}" style="z-index:${shot.index + 1}${position}" muted playsinline></video>`);
    if (shot.motion !== 'none') script.push(`tl.fromTo("#${id}",{scale:${shot.motion === 'push-in' ? 1 : 1.055}},{scale:${shot.motion === 'push-in' ? 1.055 : 1},duration:${round(shot.duration + extension)},ease:"none"},${shot.start});`);
    if (enter?.type === 'dissolve') script.push(`tl.fromTo("#${id}",{opacity:0},{opacity:1,duration:${enter.duration},ease:"none"},${shot.start});`);
    if (enter?.type === 'dip') {
      const previousId = `vlog-shot-${shot.index}`;
      script.push(`tl.to("#${previousId}",{opacity:0,duration:${enter.duration / 2},ease:"power1.in"},${round(shot.start - enter.duration / 2)});`);
      script.push(`tl.fromTo("#${id}",{opacity:0},{opacity:1,duration:${enter.duration / 2},ease:"power1.out"},${shot.start});`);
    }
    if (['push-left', 'push-right'].includes(enter?.type)) {
      const direction = enter.type === 'push-left' ? 1 : -1;
      script.push(`tl.fromTo("#${id}",{xPercent:${100 * direction}},{xPercent:0,duration:${enter.duration},ease:"power2.inOut"},${shot.start});`);
      script.push(`tl.to("#vlog-shot-${shot.index}",{xPercent:${-100 * direction},duration:${enter.duration},ease:"power2.inOut"},${shot.start});`);
    }
  }
  for (const [index, title] of titles.entries()) {
    const id = `vlog-title-${index + 1}`;
    markup.push(`<section id="${id}" class="clip vlog-title ${title.kind}" data-start="${round(title.start)}" data-duration="${round(title.duration)}" data-track-index="20" data-track-kind="graphics" data-label="${xml(title.text)}"><div id="${id}-copy" class="vlog-copy" data-var-text="${id}">${xml(title.text)}</div></section>`);
    script.push(`tl.fromTo("#${id}-copy",{y:20,opacity:0},{y:0,opacity:1,duration:.38,ease:"power3.out"},${round(title.start)});`);
    script.push(`tl.to("#${id}-copy",{y:-8,opacity:0,duration:.22,ease:"power1.in"},${round(title.start + title.duration - .22)});`);
  }
  for (const [index, cue] of ambience.entries()) {
    const file = `assets/vlog-ambience-${index + 1}${suffix(cue.clip.source)}`;
    assets.push({ source: normalFile(cue.clip.source), path: file });
    markup.push(audioHTML(`vlog-ambience-${index + 1}`, file, cue, 52, `${cue.clip.label || cue.clip.id} · ${cue.reason}`));
  }
  assets.push({ source: musicAsset.file, path: 'assets/vlog-score.mp3' });
  markup.push(audioHTML('vlog-music', 'assets/vlog-score.mp3', args.music, 51, `${musicAsset.title} · ${musicAsset.artist}`));
  const credit = `${musicAsset.title}\nKevin MacLeod · CC BY 4.0\nincompetech.com · 剪辑节选`;
  markup.push(`<section id="vlog-music-credit" class="clip vlog-credit" data-start="${round(duration - 2.8)}" data-duration="2.8" data-track-index="21" data-track-kind="graphics" data-label="音乐授权"><div id="vlog-credit-copy">${xml(credit)}</div></section>`);
  script.push(`tl.fromTo("#vlog-credit-copy",{opacity:0},{opacity:1,duration:.3,ease:"none"},${round(duration - 2.8)});`);
  const unit = Math.min(snapshot.width / 1280, snapshot.height / 720);
  const css = `:root{background:#101211;color:#fff7e9}video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transform-origin:50% 50%}
    .vlog-title{position:absolute;left:0;bottom:13%;width:100%;height:26%;display:flex;align-items:center;padding:0 8%;box-sizing:border-box;z-index:30;pointer-events:none;background:linear-gradient(90deg,rgba(4,9,10,.63),rgba(4,9,10,.08));font-family:system-ui,sans-serif}
    .vlog-copy{width:100%;white-space:pre-line;overflow-wrap:anywhere;font-weight:600;font-size:${Math.max(18, round(36 * unit))}px;line-height:1.3;text-shadow:0 2px 12px rgba(0,0,0,.8)}
    .hero{bottom:24%;height:31%}.hero .vlog-copy{font-weight:800;font-size:${Math.max(24, round(70 * unit))}px;letter-spacing:-.035em;line-height:1.15}
    .chapter{bottom:36%;height:21%}.chapter .vlog-copy{font-weight:650;font-size:${Math.max(20, round(48 * unit))}px}
    .vlog-credit{position:absolute;left:8%;bottom:4%;width:84%;padding:4px 8px;box-sizing:border-box;z-index:31;white-space:pre-line;background:rgba(4,9,10,.72);color:#f5f4eb;font-family:system-ui,sans-serif;font-size:${Math.max(9, round(22 * unit))}px;line-height:1.35}`;
  const specification = { html: markup.join('\n'), css, script: script.join('\n'), duration,
    width: snapshot.width, height: snapshot.height, fps: snapshot.fps, assets };
  return { specification, label, summary, shots, joins: [...joins.values()], titles, ambience,
    music: { ...args.music, ...musicAsset }, duration, musicCredit: `${musicAsset.title} — ${musicAsset.artist}; ${musicAsset.license}; ${musicAsset.sourceUrl}; 节选并混音` };
}

export async function renderVlogPreview({ stage, args, runTool, musicAsset, reportProgress, signal }) {
  const film = compileVlogPreview(stage.before, args, { musicAsset });
  const sources = [...new Map([...film.shots.map(shot => shot.clip), ...film.ambience.map(cue => cue.clip)]
    .map(clip => [normalFile(clip.source), clip])).values()];
  for (const clip of sources) {
    signal?.throwIfAborted();
    const file = normalFile(clip.source);
    reportProgress?.(`正在核对「${clip.label || clip.id}」的真实素材`);
    const info = await runTool('edit_media_info', { file });
    if (info.revision !== stage.before.revision || !finite(info.duration) || info.duration <= 0 || typeof info.hasAudio !== 'boolean') {
      throw fail('无法核对当前版本的素材时长和音轨');
    }
    const uses = [...film.shots.filter(shot => normalFile(shot.clip.source) === file), ...film.ambience.filter(cue => normalFile(cue.clip.source) === file)];
    if (uses.some(use => use.sourceStart + (use.renderDuration ?? use.duration) > info.duration + .001)) throw fail('当前源文件时长不足以执行选段');
    const audioUses = film.ambience.filter(cue => normalFile(cue.clip.source) === file);
    if (audioUses.length) {
      if (!info.hasAudio) throw fail('选择的现场声素材没有音轨');
      const silence = await runTool('edit_silences', { file, thresholdDb: -60, minDuration: .15 });
      if (silence.revision !== stage.before.revision || !Array.isArray(silence.sourceIntervals)
        || silence.mappingWarnings?.length || audioUses.some(cue => silence.sourceIntervals.some(interval =>
          interval.start <= cue.sourceStart + .015 && interval.end >= cue.sourceStart + cue.duration - .015))) {
        throw fail('选择的现场声区间尚未测到可用声音');
      }
    }
  }
  const specKey = JSON.stringify(film.specification);
  let preview = stage.priorProposal?.plan?.scenePreviews?.find(item => item.key === 'vlog' && item.specKey === specKey && item.baseRevision === stage.before.revision);
  if (!preview) {
    signal?.throwIfAborted();
    reportProgress?.('正在制作整片的文字、镜头运动、转场与分轨声音');
    const created = await runTool('hyperframes_candidate', film.specification);
    const checked = await runTool('hyperframes_check', { candidateId: created.candidateId, command: 'check' });
    if (!checked.ok || checked.report?.browserSkipped !== false || !checked.imageFiles?.length || checked.sourceHash !== created.sourceHash) {
      throw fail('整片未通过实际 HyperFrames 浏览器检查');
    }
    reportProgress?.('正在本机渲染可播放的整片小样');
    const result = await runTool('hyperframes_preview', { candidateId: created.candidateId });
    if (!/^candidate_[a-f0-9]{32}$/u.test(result.candidateId) || result.candidateId !== created.candidateId
      || result.baseRevision !== stage.before.revision || result.sourceHash !== checked.sourceHash || result.hasAudio !== true
      || !/^[a-f0-9]{64}$/u.test(result.previewHash) || Math.abs(result.duration - film.duration) > .09) throw fail('整片没有返回来源一致的真实音视频小样');
    preview = { key: 'vlog', mode: 'vlog', candidateId: result.candidateId, label: film.label, duration: film.duration,
      description: `${film.summary}\n配乐 ${film.musicCredit}`, start: 0, sourceHash: result.sourceHash,
      baseRevision: result.baseRevision, previewHash: result.previewHash, specKey };
  }
  preview = { ...preview, label: film.label, description: `${film.summary}\n配乐 ${film.musicCredit}` };
  stage.plan = { basisRevision: stage.before.revision, scenePreviews: [preview], vlogSpec: structuredClone(args),
    musicCredit: film.musicCredit, replaceTimeline: true };
  stage.handoff = { basisRevision: stage.before.revision, outcome: 'proposed', summary: film.summary,
    evidenceToolCallIds: stage.receipts.filter(receipt => receipt.ok).map(receipt => receipt.toolCallId),
    decisions: [...film.shots.map(shot => ({ kind: 'reorder', clipId: shot.clip.id, timelineStart: shot.start,
      timelineEnd: round(shot.start + shot.duration), action: `${shot.clip.label || shot.clip.id} · 源 ${shot.sourceStart}–${round(shot.sourceStart + shot.duration)} 秒`, reason: shot.reason })),
    ...film.joins.map(join => ({ kind: 'transition', clipId: film.shots[join.incomingIndex - 1].clip.id,
      targetTime: film.shots[join.incomingIndex - 1].start, action: join.type === 'cut' ? '直接切' : `${join.type} · ${join.duration} 秒`, reason: join.reason })),
    ...film.titles.map(title => ({ kind: 'graphic', timelineStart: title.start, timelineEnd: round(title.start + title.duration), action: title.text, reason: title.reason })),
    ...film.ambience.map(cue => ({ kind: 'audio', clipId: cue.clip.id, timelineStart: cue.start, timelineEnd: round(cue.start + cue.duration), action: '分轨现场声', reason: cue.reason })),
    { kind: 'music', timelineStart: args.music.start, timelineEnd: round(args.music.start + args.music.duration), action: film.music.title, reason: film.musicCredit }],
    limitations: ['配乐已节选并混音，片尾保留授权署名。已核对现场声音轨与低音量区间，具体声源和噪声仍需试听确认。',
      '这份整片小样等待你审阅；确认后由工作台一次应用同一份可编辑 HyperFrames 场景。'] };
  return [preview];
}
