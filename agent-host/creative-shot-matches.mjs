const failure = (reason, message) => Object.assign(new Error(message), { reason });
const round = seconds => Math.round(seconds * 1000) / 1000;

export const creativeMatchGoal = '按已确认拍摄单匹配素材';

export const creativeMatchParameters = {
  briefMatches: { type: 'array', maxItems: 30, items: { type: 'object', properties: {
    shotId: { type: 'string' }, clipId: { type: 'string' }, sourceStart: { type: 'number', minimum: 0 },
    duration: { type: 'number', minimum: .2 }, observation: { type: 'string', maxLength: 300 }, useFallback: { type: 'boolean' },
  }, required: ['shotId', 'clipId', 'sourceStart', 'duration', 'observation'], additionalProperties: false } },
  briefMissing: { type: 'array', maxItems: 30, items: { type: 'object', properties: {
    shotId: { type: 'string' }, reason: { type: 'string', maxLength: 300 },
  }, required: ['shotId', 'reason'], additionalProperties: false } },
};

export function creativeMatchPrompt(stage) {
  return `【按已确认拍摄单做初剪 · v${stage.creativeMatch.revision}】
以这份已确认的拍摄单为准：${JSON.stringify(stage.creativeMatch.brief)}
逐张看这轮的实际画面拼图。依据画面中的动作和物件匹配镜头，素材文件名与导入次序不能证明其内容。
每个拍摄项必须填写 briefMatches 或 briefMissing 一次。匹配项注明 shotId、真实 clipId、源文件的 sourceStart、duration、所见画面 observation；选择的区间必须包含至少一个实际取证帧。源时刻 = sourceStart + (样本时间 - timelineStart) × playbackRate。仅使用拍摄单里的备用镜头时标 useFallback:true。缺镜写明原因；无证据时不假装匹配、不要反复用同一源区间。
调用 editorial_plan({basisRevision:${stage.before.revision},operations:["cut"],preserveSubtitles:true,reason:"...",briefMatches:[...],briefMissing:[...]})。方案以拍摄单顺序落轨，宿主生成编排与交接，无需再调用 editorial_handoff。这一阶段仅提案。`;
}

export function compileCreativeMatch(stage, args) {
  const { brief, revision } = stage.creativeMatch;
  const evidence = stage.nativeShotcraftPreview;
  const invalid = message => failure('creative_match_invalid', message);
  const matches = args.briefMatches;
  const missing = args.briefMissing;
  if (!evidence || evidence.revision !== stage.before.revision || !Array.isArray(matches) || !Array.isArray(missing) || !matches.length) {
    throw invalid('请依据当前画面提交逐镜头匹配，至少需要一个可证实的镜头。');
  }
  const entries = new Map([...matches, ...missing].map(item => [item.shotId, item]));
  if (entries.size !== brief.shots.length || matches.length + missing.length !== entries.size || !brief.shots.every(shot => entries.has(shot.id))) {
    throw invalid('请逐一对应确认的拍摄项，每项只出现一次。');
  }
  const omitted = new Set(missing.map(item => item.shotId));
  const picture = [];
  const decisions = [];
  const limitations = [];
  const used = new Map();
  let cursor = 0;
  for (const [index, shot] of brief.shots.entries()) {
    const entry = entries.get(shot.id);
    const label = `镜头 ${String(index + 1).padStart(2, '0')} · ${shot.description}`;
    if (omitted.has(shot.id)) {
      if (!entry.reason?.trim()) throw invalid('请写清缺镜原因。');
      limitations.push(`${label}：${entry.reason}`.slice(0, 500));
      continue;
    }
    const clip = evidence.clips.find(item => item.id === entry.clipId && item.tag === 'video');
    const media = evidence.media.find(item => item.file === clip?.file);
    const sourceStart = round(entry.sourceStart), duration = round(entry.duration);
    const sourceEnd = round(sourceStart + duration);
    if (!clip || !media || clip.playbackRate !== 1 || !entry.observation?.trim() || (entry.useFallback && !shot.fallback?.trim())
      || !Number.isFinite(sourceStart) || !Number.isFinite(duration) || sourceStart < 0 || duration < .2 || sourceEnd > media.duration + .001) {
      throw invalid(`${label}的素材、备用镜头或源区间未核实。`);
    }
    const includesSample = clip.sampleTimes.some(time => {
      const sample = clip.sourceStart + time - clip.timelineStart;
      return sample + .03 >= sourceStart && sample < sourceEnd + .03;
    });
    const previous = used.get(clip.file) || [];
    if (!includesSample || previous.some(item => Math.min(item.end, sourceEnd) - Math.max(item.start, sourceStart) > .02)) {
      throw invalid(`${label}应包含实际取证帧，且不能重复使用同一源区间。`);
    }
    used.set(clip.file, [...previous, { start: sourceStart, end: sourceEnd }]);
    picture.push({ id: `brief-v${revision}-shot-${index + 1}`, file: clip.file, sourceStart, start: cursor, duration, label, fit: 'contain' });
    decisions.push({ kind: entry.useFallback ? 'broll' : 'keep', clipId: clip.id, targetTime: cursor,
      action: entry.useFallback ? `${label}（使用确认的备用镜头）` : label,
      reason: `实拍看到${entry.observation}。源 ${sourceStart.toFixed(2)}–${sourceEnd.toFixed(2)} 秒。` });
    cursor = round(cursor + duration);
  }
  const assembly = { label: `按拍摄单 v${revision} 初剪`, replaceVideoTrack: true, videoClips: picture };
  const hook = brief.hook?.trim().replace(/^(?:开场花字|开头花字|花字)\s*[:：]\s*/u, '');
  if (hook && cursor >= 1) assembly.textOverlays = [{ text: hook.slice(0, 72), start: .1, duration: Math.min(2.2, round(cursor - .1)), caption: false }];
  const plan = { basisRevision: args.basisRevision, operations: assembly.textOverlays ? ['cut', 'packaging'] : ['cut'],
    preserveSubtitles: true, assembleTimeline: true, reason: args.reason, briefRevision: revision, assembly };
  const handoff = { basisRevision: args.basisRevision, outcome: 'proposed', operationKind: 'cut', decisions,
    evidenceToolCallIds: evidence.evidenceToolCallIds,
    summary: `已按确认的拍摄单 v${revision} 核对实拍。匹配 ${picture.length}/${brief.shots.length} 镜，预计 ${cursor.toFixed(1)} 秒。`, limitations };
  return { plan, handoff };
}
