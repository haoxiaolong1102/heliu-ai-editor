import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileCreativeMatch } from './creative-shot-matches.mjs';

const stage = () => ({
  before: { revision: 8 },
  creativeMatch: { revision: 2, brief: { hook: '开饭得先等', shots: [
    { id: 'wait', description: '笼子里等开饭' },
    { id: 'eat', description: '到饭碗前' },
    { id: 'finish', description: '空碗近景', fallback: '舔碗边' },
  ] } },
  nativeShotcraftPreview: {
    revision: 8, evidenceToolCallIds: ['view', 'one', 'two'],
    clips: [
      { id: 'eating', tag: 'video', file: 'assets/a.mp4', playbackRate: 1, sourceStart: 2, timelineStart: 0, sampleTimes: [2] },
      { id: 'waiting', tag: 'video', file: 'assets/b.mp4', playbackRate: 1, sourceStart: 0, timelineStart: 4, sampleTimes: [5] },
    ],
    media: [{ file: 'assets/a.mp4', duration: 6 }, { file: 'assets/b.mp4', duration: 3 }],
  },
});
const answers = () => ({ basisRevision: 8, reason: '按画面动作匹配', briefMatches: [
  { shotId: 'eat', clipId: 'eating', sourceStart: 3, duration: 2, observation: '正在吃' },
  { shotId: 'wait', clipId: 'waiting', sourceStart: 0, duration: 2, observation: '坐在围栏内' },
], briefMissing: [{ shotId: 'finish', reason: '没有空碗' }] });

test('timeline uses the confirmed shot order, explicit missing shots, and editable hook', () => {
  const { plan, handoff } = compileCreativeMatch(stage(), answers());
  assert.equal(plan.briefRevision, 2);
  assert.deepEqual(plan.assembly.videoClips.map(clip => [clip.file, clip.start]), [['assets/b.mp4', 0], ['assets/a.mp4', 2]]);
  assert.equal(plan.assembly.textOverlays[0].caption, false);
  assert.match(handoff.limitations[0], /没有空碗/);
  assert.deepEqual(handoff.evidenceToolCallIds, ['view', 'one', 'two']);
});

test('rejects stale visual evidence, off-sample guesses, and double-counted shots', () => {
  const stale = stage(); stale.nativeShotcraftPreview.revision = 7;
  assert.throws(() => compileCreativeMatch(stale, answers()), { reason: 'creative_match_invalid' });
  const offSample = answers(); offSample.briefMatches[0].sourceStart = 0;
  assert.throws(() => compileCreativeMatch(stage(), offSample), /实际取证帧/);
  const overlap = answers(); overlap.briefMatches.push({ ...overlap.briefMatches[0], shotId: 'finish', useFallback: true }); overlap.briefMissing = [];
  assert.throws(() => compileCreativeMatch(stage(), overlap), /不能重复使用/);
  const duplicate = answers(); duplicate.briefMissing.push({ shotId: 'wait', reason: '重复' });
  assert.throws(() => compileCreativeMatch(stage(), duplicate), /只出现一次/);
});
