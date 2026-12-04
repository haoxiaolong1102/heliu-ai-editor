import { selectEditorialKnowledge } from './editorial-knowledge/index.mjs';
import { renderVlogPreview, vlogPreviewParameters } from './editorial-vlog-preview.mjs';
import { validateDirectorArguments } from './codex-director-mcp.mjs';

const reject = (reason, message) => Object.assign(new Error(message), { reason });
export const vlogSoundtrack = Object.freeze({ file: 'builtin-music:local-forecast-slower', title: 'Local Forecast – Slower',
  artist: 'Kevin MacLeod', duration: 46, license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  sourceUrl: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1300011', bpm: 77,
  onsets: [0.03,0.61,1.59,2.17,3.15,3.73,4.31,4.71,5.3,6.26,6.85,7.43,7.82,8.41,9.38,9.97,11.33,13.67,14.65,17.75,18.73,19.32,20.29,20.87,21.85,22.43,23.41,23.99,24.58,24.97,25.55,26.15,27.11,27.69,28.08,28.66,29.25,30.22,30.81,31.2,31.78,32.76,33.14,33.34,34.32,34.9,35.87,36.46,37.04,37.43,38.01,38.99,39.57,40.16,41.13,41.72,42.11,42.69,43.28,43.67,44.05,44.26,45.61,45.81],
});
const params = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const tool = (name, description, parameters) => ({ name, description, parameters });
const declarations = [
  tool('vlog_context', 'Read the current engineering revision, admitted source clips and the previously rendered editable Vlog specification if revising it. This has no edit side effects.', params()),
  tool('vlog_frames', 'View 3 real frames per clip to see the action progress. Call using the group index from vlog_context. Compare beginning, middle and end before choosing source times. Returns an inline labeled contact sheet.', params({ group: { type: 'integer', minimum: 1, maximum: 3 } }, ['group'])),
  tool('vlog_media_info', 'Read source durations and dimensions, audio track presence, sampled dBFS and measured quiet ranges. These measurements do not identify speech, ambience or noise.', params()),
  tool('vlog_sound_seam', 'Measure short audio windows immediately before and after a candidate picture cut. Use actual original-file times and current clip IDs. A level jump suggests checking the seam; it does not identify the sound.', params({
    outgoingId: { type: 'string', maxLength: 256 }, outgoingEnd: { type: 'number', minimum: 0 },
    incomingId: { type: 'string', maxLength: 256 }, incomingStart: { type: 'number', minimum: 0 },
  }, ['outgoingId', 'outgoingEnd', 'incomingId', 'incomingStart'])),
  tool('vlog_knowledge', 'Read short local editing guidance for this specific question.', params({ query: { type: 'string', maxLength: 250 } }, ['query'])),
  tool('vlog_music', 'Read a locally licensed music asset and its measured onset times (source seconds). Use a few accents around real action and leave audible space for room tone.', params()),
  tool('vlog_propose', 'Render the complete editable Vlog candidate in the right panel. Pass a compact JSON string plan with the recipe returned by vlog_context. Use this real tool even when you have described a cut in chat. On revision keep the rest of the previous specification and change the requested part.',
    params({ plan: { type: 'string', minLength: 40, maxLength: 18000 } }, ['plan'])),
];

const rounded = t => Math.round(t * 1000) / 1000;
const withoutMedia = ({ id, label, start, duration, sourceStart, playbackRate }) => ({ id, label, start, duration, sourceStart, playbackRate });
const workingError = () => reject('vlog_source_unverified', '当前时间线或原素材已更新，请重新读取这个工程');
const soundEvidence = '音量是原素材中段的短抽样，单位为 dBFS。quietRanges 是低于阈值的原素材时间区间。音轨和电平只证明声音信号，无法区分人声、环境声与噪声。用画面核对可能的同期声来源，未试听的声音保留为候选。';

export function createVlogDirectorTools({ stage, native, reportProgress, signal }) {
  const before = stage.before;
  const clips = before.clips.filter(clip => clip.tag === 'video' && clip.track === 0 && clip.source);
  if (clips.length < 4 || clips.length > 12 || clips.some(clip => clip.automation || (clip.playbackRate ?? 1) !== 1)) {
    throw reject('vlog_source_unsupported', '导演需要主轨上 4 到 12 段原速实拍镜头');
  }
  const groups = Array.from({ length: Math.ceil(clips.length / 4) }, (_, index) => clips.slice(index * 4, (index + 1) * 4));
  const previous = stage.priorProposal?.plan?.vlogSpec;
  const sheets = new Map();
  let media;
  let readContext = false;
  let readMusic = false;
  let completed;
  return { tools: declarations, async runTool(name, args) {
    signal.throwIfAborted();
    switch (name) {
      case 'vlog_context': {
        readContext = true;
        return { revision: before.revision, originalDuration: before.duration, fps: before.fps, aspect: `${before.width}:${before.height}`,
          shots: clips.map(withoutMedia), frameGroups: groups.map((group, index) => ({ group: index + 1, clipIds: group.map(clip => clip.id) })),
          previousVlog: previous ?? null,
          rules: [
            '按本轮主题确定叙事。说明什么画面开场、哪个变化推动故事、结尾要留什么情绪。八段素材的首版每段用一次，总时长 24 到 29 秒。',
            '每段的理由要指出抽帧中可见的主体、关键动作或画面变化，并解释为什么从该源时间切入、何时切走。运镜服务于动作或视线。竖屏裁切会截掉主体时，填写 reframe 的 x、y 百分比定位裁切。',
            '每个接缝说明动作、空间、时间或声音如何衔接。能顺着动作或视线连起来时可直接切，硬切 duration=0，其余转场 0.15 到 0.65 秒。叠化或推移需要前镜头保留源尾余量。',
            '说明为什么选择每段同期声、它对应的源区间，以及该保留在动作前、动作后还是音乐下。对声场变化大或对叙事重要的接缝，用 vlog_sound_seam 查两边的局部音量，再决定淡化、留白和配乐入退。标题错开，声音淡入与淡出之和不得超过该段。',
            soundEvidence,
            'JSON 例子展示字段形状。按当前真实素材重新选取每个数值。',
          ].join('\n'),
          planExample: { label: '短片名', summary: '开场动作、故事变化、片尾留白与配乐的入退',
            shots: [{ clipId: clips[0].id, sourceStart: clips[0].sourceStart, duration: 3.2, motion: 'none',
              reframe: { x: 65, y: 50 }, reason: '动作主体在画面右侧。切入从手碰杯开始，留到杯沿离开桌面' }],
            joins: [{ incomingIndex: 2, type: 'cut', duration: 0, reason: '前镜手向右移，下一镜同方向接住动作' }],
            titles: [{ text: '片头', start: .6, duration: 2.7, kind: 'hero', reason: '建立主题' }],
            ambience: [{ clipId: '有声的真实镜头ID', start: 0, sourceStart: 0, duration: 2, volume: .6, fadeIn: .15, fadeOut: .25, reason: '同期声提前进入下一镜，延续空间感。按画面与电平选取，具体声音试听确认' }],
            music: { start: 1, sourceStart: 0, duration: 24, volume: .29, fadeIn: .45, fadeOut: 1.1 } } };
      }
      case 'vlog_frames': {
        const group = groups[args.group - 1];
        if (!group) throw reject('vlog_frame_group_invalid', '请选择现有的画面组');
        if (sheets.has(args.group)) return sheets.get(args.group);
        reportProgress('collecting_evidence', `Codex 正在看第 ${args.group} 组镜头的动作起落`);
        const samples = group.flatMap(clip => [.16, .50, .83].map(fraction => ({ clipId: clip.id,
          timelineTime: rounded(clip.start + clip.duration * fraction), sourceTime: rounded(clip.sourceStart + clip.duration * fraction) })));
        const frameView = await native('edit_view', { times: samples.map(item => item.timelineTime), contactSheet: true }, { includeImages: true });
        const times = frameView.contactSheet?.times;
        if (frameView.revision !== before.revision || !['composite', 'source-fallback'].includes(frameView.renderMode)
          || !frameView.images?.length || times?.length !== samples.length
          || !samples.every((item, i) => Math.abs(times[i] - item.timelineTime) < .025)) throw workingError();
        const evidence = { revision: before.revision, renderMode: frameView.renderMode, samples,
          order: '从左到右、从上到下，每段对应开始、中间、结束三个取样位置。' };
        const result = { content: [{ type: 'text', text: JSON.stringify(evidence) }, ...frameView.images], structuredContent: evidence };
        sheets.set(args.group, result);
        return result;
      }
      case 'vlog_media_info': {
        if (media) return media;
        reportProgress('collecting_evidence', '萌样正在测量原素材的音量和低音量区间');
        const files = new Map();
        for (const clip of clips) {
          const file = clip.source.replace(/^\.\//u, '');
          if (files.has(file)) continue;
          const info = await native('edit_media_info', { file, sampleAudio: true });
          if (info.revision !== before.revision || !(info.duration > 0) || typeof info.hasAudio !== 'boolean') throw workingError();
          let quietRanges = [];
          if (info.hasAudio) {
            const silence = await native('edit_silences', { file, thresholdDb: -55, minDuration: .2 });
            if (silence.revision !== before.revision || !Array.isArray(silence.sourceIntervals)) throw workingError();
            quietRanges = silence.sourceIntervals.map(({ start, end }) => [start, end]);
          }
          files.set(file, { duration: info.duration, width: info.width, height: info.height, hasAudio: info.hasAudio,
            audioLevel: info.hasAudio ? info.audioLevel ?? null : null, quietRanges });
        }
        media = { revision: before.revision, silenceThresholdDb: -55, soundEvidence, sources: clips.map(clip => ({ clipId: clip.id, label: clip.label,
          ...files.get(clip.source.replace(/^\.\//u, '')) })) };
        return media;
      }
      case 'vlog_sound_seam': {
        const outgoing = clips.find(clip => clip.id === args.outgoingId);
        const incoming = clips.find(clip => clip.id === args.incomingId);
        const within = (clip, time) => clip && time >= clip.sourceStart && time <= clip.sourceStart + clip.duration + .001;
        if (!within(outgoing, args.outgoingEnd) || !within(incoming, args.incomingStart)) {
          throw reject('vlog_seam_outside_source', '接缝两边都应选用当前镜头内真实的原素材时间');
        }
        const read = async (clip, sourceTime) => {
          const info = await native('edit_media_info', { file: clip.source.replace(/^\.\//u, ''), audioSampleTimes: [sourceTime] });
          if (info.revision !== before.revision) throw workingError();
          return { clipId: clip.id, sourceTime, hasAudio: info.hasAudio, level: info.audioLevels?.[0]?.level ?? null };
        };
        const from = await read(outgoing, rounded(Math.max(outgoing.sourceStart, args.outgoingEnd - .16)));
        const to = await read(incoming, rounded(Math.min(incoming.sourceStart + incoming.duration, args.incomingStart + .16)));
        return { from, to, deltaDb: from.level && to.level ? Math.round((to.level.meanDb - from.level.meanDb) * 10) / 10 : null,
          note: '这是原声测量，最终音量还取决于时间线混音。声音来源需要用画面或试听确认。' };
      }
      case 'vlog_knowledge': return { methods: selectEditorialKnowledge({ stage: 'direct', query: args.query, limit: 4 }) };
      case 'vlog_music': {
        readMusic = true;
        return { ...vlogSoundtrack, onsetNote: '瞬态为实际波形检测值，含切分音。77 BPM 来自作者原始标注，切点按动作和实测瞬态。音乐和环境声使用独立音轨。' };
      }
      case 'vlog_propose': {
        if (completed) throw reject('vlog_already_prepared', '本轮已有一条可播放版本');
        if (!readContext || !readMusic || !media || (!previous && sheets.size !== groups.length)) {
          throw reject('vlog_evidence_required', '请先读取工程、两组动作画面、素材音轨和配乐，再提交成片');
        }
        let plan;
        try { plan = JSON.parse(args.plan); }
        catch { throw reject('vlog_plan_invalid', '请把完整 plan 对象用 JSON.stringify 传入工具'); }
        if (!validateDirectorArguments(plan, vlogPreviewParameters)) throw reject('vlog_plan_invalid', '请按示例补齐镜头、逐个接缝、花字、环境声和配乐的字段及数值范围');
        await renderVlogPreview({ stage, args: plan, runTool: native, musicAsset: vlogSoundtrack, signal,
          reportProgress: note => reportProgress('collecting_evidence', note) });
        completed = stage.plan?.scenePreviews?.[0];
        if (!completed?.candidateId || stage.handoff?.outcome !== 'proposed') throw reject('vlog_preview_missing', '尚未生成可播放的 Vlog');
        return { saved: true, label: completed.label, duration: completed.duration, candidateId: completed.candidateId,
          note: '整条 Vlog 已渲染到右侧审阅，本轮工作结束。' };
      }
      default: throw reject('vlog_tool_not_allowed', '此操作不属于导演审阅工具');
    }
  } };
}
