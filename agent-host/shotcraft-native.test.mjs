import test from 'node:test';
import assert from 'node:assert/strict';
import { runShotcraftNative } from './shotcraft-native.mjs';

const picture = [
  { id: 'street', label: '街口', tag: 'video', source: 'assets/street.mp4', start: 0, sourceStart: 2, duration: 4 },
  { id: 'window', label: '玻璃窗', tag: 'video', source: 'assets/window.mp4', start: 4, sourceStart: 3, duration: 4 },
  { id: 'cup', label: '杯子', tag: 'video', source: 'assets/cup.mp4', start: 8, sourceStart: 0, duration: 2 },
  { id: 'rain', label: '雨天', tag: 'video', source: 'assets/rain.mp4', start: 10, sourceStart: 0, duration: 2 },
];
const track = { id: 'song', tag: 'audio', source: 'assets/song.mp3', start: 12, duration: 30 };
const sheet = (revision, times) => ({ revision, renderMode: 'composite', contactSheet: { times },
  frames: [{ file: 'index.html', time: times[0] }] });

function setup(role, responses) {
  const calls = [];
  const stage = { role, before: { revision: 9, clips: [...picture, track] }, receipts: [] };
  const runTool = async (name, args, options) => {
    const toolCallId = `call_${calls.length}`;
    calls.push({ name, args, options });
    const data = await responses(name, args, options);
    stage.receipts.push({ ok: true, toolCallId, tool: name, args, data });
    return data;
  };
  return { calls, stage, runTool };
}

test('analyze binds native frames, silence and music to current clips and keeps uncertain sound explicit', async () => {
  const { calls, stage, runTool } = setup('analyze', (name, args) => {
    switch (name) {
      case 'edit_view': return sheet(9, [2, 6, 9, 11]);
      case 'edit_media_info': return { revision: 9, hasAudio: args.file !== picture[2].source };
      case 'edit_silences':
        assert.equal(args.thresholdDb, -58);
        assert.equal(args.minDuration, .2);
        if (args.file === picture[3].source) throw new Error('audio unavailable');
        return { revision: 9, duration: 12, sourceIntervals: args.file === picture[0].source
          ? [{ start: 0, end: 12 }] : [{ start: 0, end: 3.8 }, { start: 5.4, end: 12 }] };
      case 'edit_music_beats': return { revision: 9, estimatedBpm: 94, strongHits: [{ sourceTime: 1.24 }] };
      case 'editorial_handoff': return { saved: true };
      default: assert.fail(name);
    }
  });
  const result = await runShotcraftNative({ stage, runTool });
  assert.match(result.summary, /1 段无音轨，1 段近全程低能量，1 段有可听审区间，1 段未核实/);
  const { args } = calls.at(-1);
  assert.deepEqual(args.speechFiles, []);
  assert.deepEqual(args.decisions.map(item => item.clipId), ['street', 'window', 'cup', 'rain', 'song']);
  assert.match(args.decisions[1].reason, /3.8–5.4 秒/);
  assert.match(args.decisions[3].reason, /未完成/);
  assert.match(args.decisions[4].reason, /1.24 秒/);
  assert.equal(args.evidenceToolCallIds.length, calls.length - 2);
});

test('director receives actual current-revision evidence and refuses a partial preview', async () => {
  const image = { type: 'image', mimeType: 'image/jpeg', data: 'fixture' };
  const source = setup('direct', (name, args, options) => {
    assert.equal(name, 'edit_view');
    assert.deepEqual(args.clipIds, picture.map(clip => clip.id));
    assert.equal(options.includeImages, true);
    return { ...sheet(9, [2, 6, 9, 11]), images: [image] };
  });
  const direction = await runShotcraftNative(source);
  assert.equal(direction.modelEvidence.receiptId, 'call_0');
  assert.deepEqual(direction.images, [image]);

  const partial = setup('direct', () => ({ ...sheet(9, [2]), images: [image] }));
  await assert.rejects(runShotcraftNative(partial), { reason: 'shotcraft_preview_incomplete' });
});

test('reviewed rough cut preloads current pictures and each source receipt without writing or handing off', async () => {
  const image = { type: 'image', mimeType: 'image/jpeg', data: 'fixture' };
  const source = setup('rough_cut', (name, args, options) => {
    if (name === 'edit_view') {
      assert.deepEqual(args.clipIds, [...picture.map(clip => clip.id), 'another-cup']);
      assert.equal(options.includeImages, true);
      return { ...sheet(9, [2, 6, 9, 11, 45]), images: [image] };
    }
    assert.equal(name, 'edit_media_info');
    return { revision: 9, duration: 60, hasAudio: args.file === track.source };
  });
  source.stage.review = true;
  source.stage.before.clips.push({ ...picture[2], id: 'another-cup', source: './assets/cup.mp4', start: 44 });

  const { modelEvidence, images } = await runShotcraftNative(source);
  assert.deepEqual(images, [image]);
  assert.equal(modelEvidence.revision, 9);
  assert.deepEqual(modelEvidence.evidenceToolCallIds, ['call_0', 'call_1', 'call_2', 'call_3', 'call_4', 'call_5']);
  assert.deepEqual(modelEvidence.media.map(item => item.file), [...picture.map(clip => clip.source), track.source]);
  assert.deepEqual(modelEvidence.clips.find(item => item.id === 'another-cup'), {
    id: 'another-cup', label: '杯子', tag: 'video', file: picture[2].source, timelineStart: 44,
    timelineEnd: 46, sourceStart: 0, playbackRate: 1, sampleTimes: [45],
  });
  assert.equal(source.calls.length, 6);
});

test('built-in fine cut applies only the frozen plan and verifies the newer scene before handoff', async () => {
  const source = setup('fine_cut', (name, args) => {
    switch (name) {
      case 'editorial_plan':
        assert.deepEqual(args.operations, ['cut', 'packaging']);
        assert.equal(args.basisRevision, 9);
        return { saved: true };
      case 'edit_assemble_timeline':
        assert.deepEqual(args, { applyApprovedShotcraft: true });
        return { revision: 10, result: { duration: 6 } };
      case 'edit_view':
        assert.ok(args.times.includes(.12));
        assert.ok(args.times.includes(2.9) && args.times.includes(3.1));
        return sheet(10, args.times);
      case 'editorial_handoff':
        assert.equal(args.basisRevision, 10);
        assert.equal(args.operationKind, 'cut');
        assert.deepEqual(args.evidenceToolCallIds, ['call_0', 'call_1', 'call_2']);
        return { saved: true };
      default: assert.fail(name);
    }
  });
  source.stage.approvedShotcraftAssembly = {
    videoClips: [{ ...picture[0], duration: 3 }, { ...picture[1], start: 3, duration: 3 }],
    audioClips: [{ start: 3, duration: 2 }],
  };
  const result = await runShotcraftNative(source);
  assert.match(result.summary, /成片 6 秒，2 段视频、1 处直切、0 处转场、1 段独立声音/);
  assert.deepEqual(source.calls.map(call => call.name), ['editorial_plan', 'edit_assemble_timeline', 'edit_view', 'editorial_handoff']);
});
