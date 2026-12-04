import assert from 'node:assert/strict';
import test from 'node:test';
import { projectTurnHistory } from './canvas-turn.mjs';
import { createCodexEditCheckpoint, findCodexEditContinuation } from './codex-edit-checkpoint.mjs';

const type = 'beeftv.canvas.turn';
const context = { projectId: 'project', editId: 'edit', revision: 7 };

function recording() {
  const turn = { turnId: 'original', workspaceContext: context, editRevision: 7, revisionAfter: 0 };
  const entries = [{ type: 'custom', customType: `${type}.started`,
    data: { turnId: turn.turnId, workspaceContext: context, userText: '导出一条有字幕、动效和配乐的成片', assistantEngine: 'codex' } }];
  const events = [];
  const manager = { appendCustomEntry: (customType, data) => entries.push({ type: 'custom', customType, data }) };
  return { turn, manager, entries, events, onProgress: event => events.push(event) };
}

test('a timeout with no native edit is distinguished from a confirmed partial timeline', () => {
  const idle = createCodexEditCheckpoint(recording());
  assert.equal(idle.finish().status, 'no_action');
  assert.equal(idle.finish({ errorReason: 'timeout' }).status, 'interrupted');

  const active = recording();
  const checkpoint = createCodexEditCheckpoint({ ...active, requireDelivery: true });
  checkpoint.toolStarted('edit_assemble_timeline');
  active.turn.editRevision = active.turn.revisionAfter = 8;
  checkpoint.toolFinished('edit_assemble_timeline', { revisionBefore: 7 });
  assert.equal(checkpoint.finish({ toolBudgetExhausted: true }).status, 'partial');
  assert.equal(active.events.at(-1).revision, 8);
  assert.deepEqual(projectTurnHistory(active.entries, type)[0].codexCheckpoint.stages, { editing: true });
});

test('a process restart can recover the intended work from its own project only', () => {
  const active = recording();
  const checkpoint = createCodexEditCheckpoint({ ...active, requireDelivery: true });
  active.turn.editRevision = active.turn.revisionAfter = 8;
  checkpoint.toolFinished('edit_assemble_timeline', { revisionBefore: 7 });
  const [restored] = projectTurnHistory(active.entries, type);
  assert.equal(restored.codexCheckpoint.status, 'partial');
  const resume = findCodexEditContinuation({ context: { ...context, revision: 9 }, history: [restored], userText: '继续，字幕保持原样' });
  assert.deepEqual(resume, { goalTurnId: 'original', priorTurnId: 'original', originalGoal: restored.userText,
    requireDelivery: true, lastSavedRevision: 8, mustVerifyRevision: true });
  for (const args of [{ context: { ...context, editId: 'uncorrelated' }, userText: '接着做' }, { context, userText: '不要继续' }]) {
    assert.equal(findCodexEditContinuation({ ...args, history: [restored] }), null);
  }
});

test('only a verified export of the latest revision marks delivery complete', () => {
  const active = recording();
  const checkpoint = createCodexEditCheckpoint({ ...active, requireDelivery: true });
  active.turn.editRevision = active.turn.revisionAfter = 8;
  checkpoint.toolFinished('edit_assemble_timeline', { revisionBefore: 7 });
  checkpoint.toolFinished('edit_production_delivery', { revisionBefore: 8, delivery: { verified: true, revision: 7, exportId: 'stale' } });
  assert.equal(checkpoint.finish().status, 'partial');
  checkpoint.toolFinished('edit_production_delivery', { revisionBefore: 8, delivery: { verified: true, revision: 8, exportId: 'real' } });
  const result = checkpoint.finish();
  assert.equal(result.status, 'delivered');
  assert.deepEqual(result.delivery, { revision: 8, exportId: 'real' });
  active.turn.editRevision = active.turn.revisionAfter = 9;
  checkpoint.toolFinished('edit_patch_element', { revisionBefore: 8 });
  assert.equal(checkpoint.finish().status, 'partial');
});

test('a follow-up can explicitly defer delivery of previously started work', () => {
  const active = recording();
  const checkpoint = createCodexEditCheckpoint({ ...active, requireDelivery: false, continuation: {
    goalTurnId: 'original', lastSavedRevision: 7, requireDelivery: true,
  } });
  active.turn.editRevision = active.turn.revisionAfter = 8;
  checkpoint.toolFinished('edit_patch_element', { revisionBefore: 7 });
  assert.equal(checkpoint.finish().status, 'edited');
});
