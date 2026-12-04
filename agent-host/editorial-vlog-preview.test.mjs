import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { compileVlogPreview, renderVlogPreview, vlogPreviewParameters } from './editorial-vlog-preview.mjs';
import { createVlogDirectorTools } from './editorial-vlog-tools.mjs';
import { validateDirectorArguments } from './codex-director-mcp.mjs';

export const musicAsset = { file: 'builtin-music:local-forecast-slower', title: 'Local Forecast – Slower', artist: 'Kevin MacLeod',
  duration: 46, license: 'CC BY 4.0', sourceUrl: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1300014' };
export const snapshot = { revision: 5, width: 640, height: 360, fps: 30, duration: 80,
  clips: Array.from({ length: 8 }, (_, index) => ({ id: `clip-${index + 1}`, tag: 'video', track: 0, source: `assets/source-${index + 1}.mp4`,
    sourceStart: 0, start: index * 10, duration: 10, playbackRate: 1, label: `镜头${index + 1}` })) };
export const plan = {
  label: '忙里偷闲', summary: '先给咖啡特写，再交代雨天与进店，留一口安静的现场声作为结尾。',
  shots: [4, 1, 2, 3, 5, 6, 7, 8].map(id => ({ clipId: `clip-${id}`, sourceStart: 1, duration: 3,
    motion: id === 4 ? 'push-in' : 'none', reason: `用镜头${id}推进这段日常的情绪` })),
  joins: Array.from({ length: 7 }, (_, index) => ({ incomingIndex: index + 2,
    type: index === 2 ? 'dissolve' : index === 4 ? 'push-left' : index === 6 ? 'dip' : 'cut',
    duration: [2, 4, 6].includes(index) ? .3 : 0, reason: index === 2 ? '室外转室内，柔和连接' : '延续动作与注意力' })),
  titles: [{ text: '给自己一点时间', start: .2, duration: 2.6, kind: 'hero', reason: '先提出这版的情绪主线' },
    { text: '雨还在下\n咖啡已经好了', start: 10.2, duration: 2.8, kind: 'caption', reason: '与进店的温暖形成对照' }],
  ambience: [{ clipId: 'clip-8', sourceStart: 1.2, start: 18, duration: 4.8, volume: .5, fadeIn: .25, fadeOut: .5, reason: '同组实录现场声，留出片尾的呼吸感' }],
  music: { sourceStart: 0, start: .6, duration: 22.6, volume: .22, fadeIn: .7, fadeOut: 1.2 },
};

test('full-film compiler preserves selected source order, exact duration, graphics, transitions and separate licensed music', () => {
  const film = compileVlogPreview(snapshot, plan, { musicAsset });
  assert.equal(film.duration, 24);
  assert.deepEqual(film.shots.map(shot => shot.clip.id), ['clip-4', 'clip-1', 'clip-2', 'clip-3', 'clip-5', 'clip-6', 'clip-7', 'clip-8']);
  assert.equal(film.specification.assets.length, 10);
  assert.equal(film.specification.assets[0].source, 'assets/source-4.mp4');
  assert.match(film.specification.html, /data-duration="3.3"/);
  assert.match(film.specification.script, /xPercent/);
  assert.match(film.specification.script, /scale/);
  assert.match(film.specification.html, /Kevin MacLeod · CC BY 4.0/);
  assert.match(film.specification.html, /data-start="21.2" data-duration="2.8"/);
  assert.match(film.specification.html, /vlog-music[\s\S]*data-automation=/);
  assert.doesNotMatch(film.specification.html, /object-position/);
});

test('bounded reframe maps to object-position on the source video', () => {
  const withReframe = reframe => ({ ...plan, shots: [{ ...plan.shots[0], reframe }, ...plan.shots.slice(1)] });
  const reframed = withReframe({ x: 68.25, y: 0 });
  assert.equal(validateDirectorArguments(reframed, vlogPreviewParameters), true);
  const { specification } = compileVlogPreview(snapshot, reframed, { musicAsset });
  assert.match(specification.html, /id="vlog-shot-1"[^>]+style="z-index:1;object-position:68\.25% 0%"/u);
  assert.match(specification.html, /id="vlog-shot-2"[^>]+style="z-index:2"/u);
  assert.match(specification.css, /object-fit:cover/u);
  for (const invalid of [null, { x: 0 }, { x: '68', y: 50 }, { x: -1, y: 50 }, { x: 50, y: 101 }, { x: 50, y: 50, css: 'unset' }]) {
    assert.equal(validateDirectorArguments(withReframe(invalid), vlogPreviewParameters), false);
    assert.throws(() => compileVlogPreview(snapshot, withReframe(invalid), { musicAsset }), { reason: 'editorial_vlog_invalid' });
  }
});

test('director requests measured audio once per source and distinguishes absent, quiet and unmeasured audio', async () => {
  const before = structuredClone(snapshot);
  before.clips[1].source = before.clips[0].source;
  const calls = [];
  const audioLevel = { time: 2.5, duration: 5, meanDb: -32.9, peakDb: -11.2 };
  const director = createVlogDirectorTools({ stage: { before }, reportProgress() {}, signal: new AbortController().signal,
    async native(name, input) {
      calls.push([name, input]);
      if (name === 'edit_media_info') return { revision: 5, duration: 10, width: 800, height: 360,
        hasAudio: !input.file.endsWith('-3.mp4'), ...(input.file.endsWith('-1.mp4') ? { audioLevel } : {}) };
      assert.equal(name, 'edit_silences');
      return { revision: 5, sourceIntervals: [{ start: .5, end: 1.5 }] };
    } });
  const context = await director.runTool('vlog_context', {});
  assert.match(context.rules, /开场.*推动故事.*结尾/u);
  assert.match(context.rules, /同期声.*源区间/u);
  assert.deepEqual(context.planExample.shots[0].reframe, { x: 65, y: 50 });
  const evidence = await director.runTool('vlog_media_info', {});
  assert.match(evidence.soundEvidence, /无法区分人声、环境声与噪声/u);
  assert.deepEqual(evidence.sources[0].audioLevel, audioLevel);
  assert.deepEqual(evidence.sources[1].quietRanges, [[.5, 1.5]]);
  assert.equal(evidence.sources[1].width, 800);
  assert.deepEqual(evidence.sources[2], { clipId: 'clip-3', label: '镜头3', duration: 10,
    width: 800, height: 360, hasAudio: false, audioLevel: null, quietRanges: [] });
  assert.equal(evidence.sources[3].hasAudio, true);
  assert.equal(evidence.sources[3].audioLevel, null);
  const info = calls.filter(([name]) => name === 'edit_media_info');
  assert.equal(info.length, 7);
  assert.ok(info.every(([, args]) => args.sampleAudio === true));
  assert.ok(!calls.some(([name, args]) => name === 'edit_silences' && args.file.endsWith('-3.mp4')));
  assert.equal(await director.runTool('vlog_media_info', {}), evidence);
  assert.equal(calls.length, 13);
});

test('director measures the two sides of a proposed seam in source time', async () => {
  const samples = [];
  const director = createVlogDirectorTools({ stage: { before: snapshot }, reportProgress() {}, signal: new AbortController().signal,
    async native(name, input) {
      assert.equal(name, 'edit_media_info');
      samples.push(input);
      return { revision: 5, hasAudio: true, audioLevels: [{ level: { meanDb: -31 + 6 * (samples.length - 1) } }] };
    } });
  const seam = { outgoingId: 'clip-1', outgoingEnd: 8.5, incomingId: 'clip-2', incomingStart: 2 };
  const measured = await director.runTool('vlog_sound_seam', seam);
  assert.deepEqual(samples, [{ file: 'assets/source-1.mp4', audioSampleTimes: [8.34] }, { file: 'assets/source-2.mp4', audioSampleTimes: [2.16] }]);
  assert.equal(measured.deltaDb, 6);
  await assert.rejects(director.runTool('vlog_sound_seam', { ...seam, outgoingEnd: 12 }), { reason: 'vlog_seam_outside_source' });
});

test('compiler rejects missing source coverage, invalid handles, unlicensed music and arbitrary model source code', () => {
  const compile = change => compileVlogPreview(snapshot, { ...plan, ...change }, { musicAsset });
  assert.throws(() => compile({ shots: plan.shots.slice(1) }), { reason: 'editorial_vlog_invalid' });
  assert.throws(() => compile({ shots: plan.shots.map((shot, index) => index === 1 ? { ...shot, clipId: 'clip-4' } : shot) }), { reason: 'editorial_vlog_invalid' });
  assert.throws(() => compile({ shots: plan.shots.map(shot => ({ ...shot, duration: 4 })) }), { reason: 'editorial_vlog_invalid' });
  assert.throws(() => compile({ shots: plan.shots.map((shot, index) => index === 2 ? { ...shot, sourceStart: 7 } : shot) }), { reason: 'editorial_vlog_invalid' });
  assert.throws(() => compile({ html: '<script>fetch("anything")</script>' }), { reason: 'editorial_vlog_invalid' });
  assert.throws(() => compileVlogPreview(snapshot, plan, { musicAsset: { ...musicAsset, license: 'unknown' } }), { reason: 'editorial_vlog_invalid' });
  assert.throws(() => compileVlogPreview(snapshot, plan, { musicAsset: { ...musicAsset, file: '/tmp/unowned.mp3' } }), { reason: 'editorial_vlog_invalid' });
  assert.throws(() => compile({ ambience: [{ ...plan.ambience[0], sourceStart: 9 }] }), { reason: 'editorial_vlog_invalid' });
});

test('visible model copy is escaped inside host-authored DOM and cannot become executable markup', () => {
  const film = compileVlogPreview(snapshot, { ...plan, titles: [{ ...plan.titles[0], text: '<img src=x onerror=alert(1)>' }] }, { musicAsset });
  assert.match(film.specification.html, /&lt;img/);
  assert.ok(!film.specification.script.includes('onerror'));
  assert.ok(!film.specification.html.includes('<img'));
});

function toolFixture({ silentAmbience = false, stale = false, absentAudio = false } = {}) {
  const calls = [];
  let creates = 0;
  const runTool = async (name, input) => {
    calls.push(name);
    if (name === 'edit_media_info') return { revision: stale ? 4 : 5, duration: 10, hasAudio: !absentAudio };
    if (name === 'edit_silences') return { revision: 5, mappingWarnings: [], sourceIntervals: silentAmbience ? [{ start: 0, end: 10 }] : [] };
    if (name === 'hyperframes_candidate') return { candidateId: `candidate_${String(++creates).padStart(32, '0')}`, sourceHash: `source-${creates}` };
    if (name === 'hyperframes_check') return { ok: true, sourceHash: `source-${creates}`, report: { browserSkipped: false }, imageFiles: ['actual.png'] };
    if (name === 'hyperframes_preview') return { ...input, baseRevision: 5, sourceHash: `source-${creates}`, hasAudio: true, duration: 24, previewHash: 'a'.repeat(64) };
    assert.fail(`unexpected write/tool: ${name}`);
  };
  return { calls, runTool, creates: () => creates };
}

test('renderer saves one checked full-film proposal and reuses only an identical current-version immutable candidate', async () => {
  const f = toolFixture(), stage = { before: structuredClone(snapshot), receipts: [] };
  const [preview] = await renderVlogPreview({ stage, args: plan, musicAsset, runTool: f.runTool });
  assert.equal(stage.before.revision, 5);
  assert.equal(preview.mode, 'vlog');
  assert.equal(preview.start, 0);
  assert.equal(stage.plan.replaceTimeline, true);
  assert.equal(stage.plan.scenePreviews.length, 1);
  assert.equal(stage.handoff.outcome, 'proposed');
  assert.equal(stage.handoff.decisions.filter(decision => decision.kind === 'reorder').length, 8);
  assert.match(stage.plan.musicCredit, /Kevin MacLeod/);
  stage.priorProposal = { plan: stage.plan };
  const [reused] = await renderVlogPreview({ stage, args: plan, musicAsset, runTool: f.runTool });
  assert.equal(reused.candidateId, preview.candidateId);
  assert.equal(f.creates(), 1);
  await renderVlogPreview({ stage, args: { ...plan, titles: [{ ...plan.titles[0], text: '忙里偷一点闲' }] }, musicAsset, runTool: f.runTool });
  assert.equal(f.creates(), 2);
});

test('renderer refuses missing or silent ambience and stale source measurements before authoring', async () => {
  for (const options of [{ silentAmbience: true }, { stale: true }, { absentAudio: true }]) {
    const f = toolFixture(options);
    await assert.rejects(renderVlogPreview({ stage: { before: snapshot, receipts: [] }, args: plan, musicAsset, runTool: f.runTool }), { reason: 'editorial_vlog_invalid' });
    assert.equal(f.creates(), 0);
  }
});

test('host-authored full film passes the pinned official browser check and produces a real mixed 24-second MP4', {
  skip: !process.env.HYPERFRAMES_BROWSER_PATH, timeout: 180_000,
}, async t => {
  const [{ createProjectStore }, { initializeProject }, { createHyperframesScenes }] = await Promise.all([
    import('../edit-host/project-store.mjs'), import('../edit-host/starter.mjs'), import('../edit-host/hyperframes-scenes.mjs'),
  ]);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang-vlog-render-'));
  const store = createProjectStore(root), edit = await store.ensure('vlog-engine');
  await initializeProject(store.workDir(edit.editId));
  const author = createHyperframesScenes(store), execute = promisify(execFile);
  t.after(async () => { await author.close(); await fs.rm(root, { recursive: true, force: true }); });
  const source = path.join(store.workDir(edit.editId), 'assets/source-1.mp4');
  await execute(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=800x360:r=30:d=10',
    '-f', 'lavfi', '-i', 'sine=frequency=450:sample_rate=48000:duration=10',
    '-vf', 'drawbox=x=0:y=0:w=110:h=60:color=red:t=fill,drawbox=x=110:y=0:w=100:h=60:color=blue:t=fill',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', source]);
  await Promise.all(Array.from({ length: 7 }, (_, index) => fs.link(source, path.join(path.dirname(source), `source-${index + 2}.mp4`))));
  const actual = { ...snapshot, revision: 0 };
  const reframed = { ...plan, shots: [{ ...plan.shots[0], reframe: { x: 80, y: 50 } }, ...plan.shots.slice(1)] };
  const { specification } = compileVlogPreview(actual, reframed, { musicAsset });
  const candidate = await author.create(edit.editId, { ...specification, baseRevision: 0 });
  const checked = await author.inspect(edit.editId, { candidateId: candidate.candidateId, command: 'check' });
  assert.equal(checked.ok, true, JSON.stringify({ report: checked.report, log: checked.log, stderr: checked.stderr }));
  assert.ok(checked.imageFiles.length > 0);
  const preview = await author.renderPreview(edit.editId, candidate.candidateId);
  assert.equal(preview.duration, 24);
  assert.equal(preview.width, 640);
  assert.equal(preview.height, 360);
  assert.equal(preview.hasAudio, true);
  assert.ok(preview.size > 100_000);
  const media = await author.readPreview(edit.editId, candidate.candidateId);
  const { stdout: cropPixel } = await execute(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-ss', '0.1', '-i', media.file,
    '-frames:v', '1', '-vf', 'crop=2:2:8:8,format=rgb24', '-f', 'rawvideo', '-'], { encoding: 'buffer' });
  assert.ok(cropPixel[2] > cropPixel[0] + 100, '80% horizontal crop must reveal the blue mark where a centered crop shows red');
  const { stdout } = await execute(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-ss', '19', '-i', media.file,
    '-t', '0.2', '-vn', '-ac', '1', '-f', 's16le', '-'], { encoding: 'buffer' });
  let squares = 0;
  for (let offset = 0; offset < stdout.length; offset += 2) squares += stdout.readInt16LE(offset) ** 2;
  assert.ok(Math.sqrt(squares / (stdout.length / 2)) > 50, 'actual mixed music and ambience must be audible');
  assert.equal((await store.state(edit.editId)).revision, 0);
});
