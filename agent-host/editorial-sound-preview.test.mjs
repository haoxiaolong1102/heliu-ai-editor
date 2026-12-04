import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileSoundPreview, renderSoundPreviews } from './editorial-sound-preview.mjs';

const clip = (id, source, start, duration) => ({ id, source, start, duration, label: id,
  tag: 'video', track: 0, sourceStart: 0, playbackRate: 1 });
const before = { revision: 8, duration: 30, width: 1080, height: 1920, fps: 30,
  clips: [clip('street', 'street.mp4', 0, 10), clip('shop', 'shop.mp4', 10, 8), clip('window', 'window.mp4', 18, 12)] };
const args = { outgoingClipId: 'street', incomingClipId: 'shop', ambienceClipId: 'window', beforeSeconds: 2,
  afterSeconds: 3, ambientSourceAtCut: 2, leadSeconds: .6, directVolume: .8, leadVolume: .8, summary: '进店对照' };

test('comparison shares pictures and the same source sound after the cut', () => {
  const { start, variants: [cut, lead] } = compileSoundPreview(before, args);
  assert.equal(start, 8);
  assert.equal(cut.specification.html.split('<audio')[0], lead.specification.html.split('<audio')[0]);
  assert.equal(cut.cueTime, 2);
  assert.equal(lead.cueTime, 1.4);
  assert.equal(cut.cueSource, 2);
  assert.equal(lead.cueSource, 1.4);
  assert.throws(() => compileSoundPreview(before, { ...args, incomingClipId: 'window' }), { reason: 'editorial_preview_invalid' });
});

test('draft renders checked variants, reusing the unchanged preview on revision', async () => {
  let creates = 0;
  const runTool = async (name, input) => {
    if (name === 'edit_media_info') return { revision: 8, hasAudio: input.file !== 'shop.mp4' };
    if (name === 'edit_silences') return { revision: 8, sourceIntervals: input.file === 'street.mp4' ? [{ start: 0, end: 10 }] : [] };
    if (name === 'hyperframes_candidate') return { candidateId: `candidate_${String(++creates).padStart(32, '0')}`, sourceHash: `source${creates}` };
    if (name === 'hyperframes_check') return { ok: true, report: { browserSkipped: false }, imageFiles: ['preview.png'], sourceHash: `source${creates}` };
    if (name === 'hyperframes_preview') return { ...input, baseRevision: 8, sourceHash: `source${creates}`, duration: 5, hasAudio: true, previewHash: `preview${creates}` };
    assert.fail(`unexpected tool ${name}`);
  };
  const stage = { before, receipts: [] };
  await renderSoundPreviews({ stage, args, runTool });
  assert.equal(stage.handoff.outcome, 'proposed');
  assert.equal(creates, 2);
  const first = stage.plan.scenePreviews.map(preview => preview.candidateId);
  stage.priorProposal = { plan: stage.plan };
  await renderSoundPreviews({ stage, args: { ...args, leadVolume: .4 }, runTool });
  assert.equal(creates, 3);
  assert.equal(stage.plan.scenePreviews[0].candidateId, first[0]);
  assert.notEqual(stage.plan.scenePreviews[1].candidateId, first[1]);
});
