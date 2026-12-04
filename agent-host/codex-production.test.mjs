import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asksToVerifySavedMP4, findExistingProductionExport, productionIntent, runProductionContext, runProductionDelivery } from './codex-production.mjs';

const signal = new AbortController().signal;
const report = () => {};

test('a complex edit requests real layers and respects deferred export', () => {
  const brief = '请在当前工程直接制作一条短片。加中文字幕、花字，资料画面叠化，音乐配乐和独立音效。先把 MP4 导出留给我人工核对。';
  assert.deepEqual(productionIntent(brief), { full: true, requirements: ['captions', 'graphics', 'broll', 'dissolve', 'music', 'effects'], exportDeferred: false, exportAllowed: true });
  assert.equal(productionIntent('请帮我剪辑，加字幕和配乐，等我确认再导出').exportAllowed, false);
  assert.equal(productionIntent('再去一下停顿').full, false);
});

test('production brief uses scoped media, real speech times in seconds, and visual evidence', async () => {
  const image = { type: 'image', data: 'AA==', mimeType: 'image/jpeg' };
  const timeline = { revision: 8, width: 1920, height: 1080, fps: 30, duration: 20, clips: [
    { id: 'talk', tag: 'video', label: '口播', source: 'talk.mp4', start: 0, duration: 10, sourceStart: 2, playbackRate: 1 },
    { id: 'cutaway', tag: 'video', label: '环境', source: 'silent.mp4', start: 10, duration: 8, sourceStart: 0, playbackRate: 1 },
    { id: 'bed', tag: 'audio', label: '配乐', source: 'bed.wav', start: 18, duration: 2, sourceStart: 0, playbackRate: 1 },
  ] };
  const call = async (name, args) => {
    if (name === 'hyperframes_context') return timeline;
    if (name === 'edit_media_info') return { revision: 8, hasAudio: args.file !== 'silent.mp4', duration: 25 };
    if (name === 'edit_silences') return { sourceIntervals: [{ start: 2, end: 2.5 }] };
    if (name === 'edit_transcribe') { assert.equal(args.file, 'talk.mp4'); return { taskId: 'asr' }; }
    if (name === 'media_transcription') return { taskId: 'asr', status: 'succeeded',
      resultJson: JSON.stringify({ segments: [{ startMs: 2600, endMs: 3000, text: 'Hello', tokens: [{ startMs: 2600, endMs: 2900, text: 'Hello' }] }] }) };
    assert.equal(name, 'edit_view');
    assert.deepEqual(args.times, [3, 7, 12.4, 15.6]);
    return { revision: 8, renderMode: 'composite', images: [image] };
  };
  const result = await runProductionContext({ args: {}, call, signal, report });
  assert.deepEqual(result.images, [image]);
  assert.equal(result.data.visual.samples[0].sourceTime, 5);
  assert.deepEqual(result.data.speech[0].segments, [{ start: 2.6, end: 3, text: 'Hello', tokens: [{ start: 2.6, end: 2.9, text: 'Hello' }] }]);
  await assert.rejects(runProductionContext({ args: { speechFiles: ['outside.mp4'] }, call, signal, report }), { reason: 'production_source_not_on_timeline' });
});

test('recently imported media is analyzable before any item is added to the timeline', async () => {
  const image = { type: 'image', data: 'AA==', mimeType: 'image/jpeg' };
  const call = async (name, input) => {
    if (name === 'hyperframes_context') return { revision: 2, width: 1920, height: 1080, fps: 30, duration: 1, clips: [] };
    if (name === 'edit_media_pool') return { materials: [{ file: 'assets/library/walk.mp4', title: '散步.mp4', kind: 'video' }] };
    if (name === 'edit_media_info') return { revision: 2, hasAudio: false, duration: 14 };
    assert.equal(name, 'edit_view');
    assert.deepEqual(input, { file: 'assets/library/walk.mp4', times: [7] });
    return { revision: 2, renderMode: 'source', images: [image] };
  };
  const result = await runProductionContext({ args: {}, call, signal, report });
  assert.equal(result.data.totalClips, 0);
  assert.equal(result.data.media[0].inMediaPool, true);
  assert.equal(result.data.media[0].label, '散步.mp4');
  assert.deepEqual(result.data.visual.samples, [{ sourceTime: 7, source: 'assets/library/walk.mp4', label: '散步.mp4' }]);
  assert.deepEqual(result.images, [image]);
});

test('delivery refuses missing layers and verifies only the exact current native output', async () => {
  const calls = [];
  const clips = [{ trackKind: 'captions' }];
  const call = async (name, args) => {
    calls.push(name);
    if (name === 'hyperframes_context') return { revision: 9, fps: 30, clips };
    if (name === 'edit_delivery_check') return { revision: 9, issues: [], ...(args.exportId && { export: { status: 'checked', exportId: args.exportId } }) };
    if (name === 'hyperframes_export') return { revision: 9, operationId: 'native', result: { exportId: 'new', inputRevision: 9 } };
    assert.equal(name, 'hyperframes_exports');
    if (!args.exportId) return [];
    return [{ exportId: 'new', inputRevision: 9, status: 'complete' }];
  };
  const params = { args: { exportMP4: true }, call, signal, report, exportAllowed: true,
    requireNewVersion: true, startRevision: 8, requirements: ['captions', 'graphics'] };
  assert.deepEqual((await runProductionDelivery(params)).data.missingLayers, ['独立文字或动效']);
  assert.ok(!calls.includes('hyperframes_export'));
  clips.push({ trackKind: 'graphics' });
  await assert.rejects(runProductionDelivery({ ...params, exportAllowed: false }), { reason: 'production_export_not_requested' });
  const finished = await runProductionDelivery(params);
  assert.equal(finished.data.status, 'complete');
  assert.equal(finished.data.output.export.exportId, 'new');
});

test('explicit local verification selects only a persisted current-version MP4', async () => {
  assert.equal(asksToVerifySavedMP4('继续，只检查当前版本和已经生成的 MP4，保持时间线与文件原样。'), true);
  assert.equal(asksToVerifySavedMP4('继续重新剪，再生成 MP4'), false);
  const call = async name => name === 'hyperframes_context' ? { revision: 9 } : [
    { exportId: 'previous', inputRevision: 8, format: 'mp4', status: 'complete' },
    { exportId: 'unreadable', inputRevision: 9, format: 'mp4', status: 'failed' },
    { exportId: 'latest', inputRevision: 9, format: 'mp4', status: 'complete' },
  ];
  assert.deepEqual(await findExistingProductionExport(call), { revision: 9, exportId: 'latest' });
});
