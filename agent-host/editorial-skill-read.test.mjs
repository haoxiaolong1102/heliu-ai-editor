import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSkillReadBridge, isSnapshotSkillReadTool, withBundledEvaSkill, loadSelectedSkill } from './skill-read-bridge.mjs';
import { createTurnBudget } from './request-budget.mjs';
import { wrapEditorialTools } from './editorial-workflow.mjs';

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mengyang-skill-read-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const root = path.join(directory, 'installed-snapshot');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'SKILL.md'), '# Local skill\nUse the current timeline.');
  fs.writeFileSync(path.join(directory, 'outside.md'), 'Not authorized by this snapshot.');
  fs.symlinkSync(path.join(directory, 'outside.md'), path.join(root, 'escape.md'));
  const context = new AsyncLocalStorage(), generation = { aborted: false }, log = [];
  const turn = { editRevision: 1, workspaceContext: { mode: 'edit' },
    skillSnapshot: { skills: [{ id: 'local-skill', name: 'local-skill', version: '1', contentHash: 'test', root }] },
    editorialStage: { role: 'fine_cut', receipts: [] }, editorialRequest: { role: 'fine_cut', exportRequested: false } };
  const original = createSkillReadBridge({ turnBudgetContext: context }).buildTools('project', log, generation, turn)[0];
  const wrapped = wrapEditorialTools([original], turn, generation, log, context)[0];
  return { directory, root, context, turn, generation, original, wrapped, log };
}

test('editorial stages allow the real snapshot-scoped skill reader and preserve budget/receipt accounting', async t => {
  const f = fixture(t), budget = createTurnBudget({ maxToolSteps: 2 });
  assert.equal(isSnapshotSkillReadTool(f.original), true);
  await f.context.run(budget, async () => {
    const result = await f.wrapped.execute('read-current-skill', { path: path.join(f.root, 'SKILL.md') });
    assert.match(result.content[0].text, /Use the current timeline/);
    assert.equal(budget.toolSteps, 1);
    assert.equal(f.turn.skillsUsed[0].id, 'local-skill');
    assert.equal(f.turn.editorialStage.receipts[0].ok, true);
    assert.equal(f.turn.editorialStage.receipts[0].tool, 'read');
    assert.equal(JSON.parse(result.content.at(-1).text).editorialReceipt.toolCallId, 'read-current-skill');
  });
});

test('same-name or cloned generic readers do not receive the trusted skill capability', async t => {
  const f = fixture(t); let executed = 0;
  const forged = { ...f.original, execute: async () => { executed++; return {}; } };
  assert.equal(isSnapshotSkillReadTool(forged), false);
  const tool = wrapEditorialTools([forged], f.turn, f.generation, [], f.context)[0];
  await assert.rejects(tool.execute('forged-read', { path: path.join(f.root, 'SKILL.md') }), error => error.reason === 'editorial_tool_not_allowed');
  assert.equal(executed, 0);
});

test('the admitted skill reader still rejects out-of-snapshot paths, symlink escapes, disabled skills, unsupported types and exhausted budget', async t => {
  const f = fixture(t);
  const read = file => f.wrapped.execute('bounded-read', { path: file });
  await assert.rejects(read(path.join(f.directory, 'outside.md')), /skill_read_path_out_of_scope/);
  await assert.rejects(read(path.join(f.root, 'escape.md')), /skill_read_path_out_of_scope/);
  await assert.rejects(read('SKILL.md'), /absolute_path/);
  fs.writeFileSync(path.join(f.root, 'binary.png'), 'unsupported');
  await assert.rejects(read(path.join(f.root, 'binary.png')), /text_file_required/);
  f.turn.skillSnapshot = { skills: [] };
  await assert.rejects(read(path.join(f.root, 'SKILL.md')), /skill_read_path_out_of_scope/);
  f.turn.skillSnapshot = { skills: [{ id: 'local-skill', name: 'local-skill', root: f.root }] };
  const budget = createTurnBudget({ maxToolSteps: 1 });
  await f.context.run(budget, async () => {
    await read(path.join(f.root, 'SKILL.md'));
    await assert.rejects(read(path.join(f.root, 'SKILL.md')), error => error.reason === 'turn_tool_step_budget_exhausted');
  });
  f.generation.aborted = true;
  await assert.rejects(read(path.join(f.root, 'SKILL.md')), /aborted/);
});

test('withBundledEvaSkill injects eva-video-style for Mengyang runtime snapshots and allows fine_cut to read EVA templates', async t => {
  const f = fixture(t);
  const runtimeSnapshot = withBundledEvaSkill({
    revision: 'rev-1',
    skills: [{ id: 'runtime_hyperframes', name: 'hyperframes', version: '0.8.130', contentHash: 'hf', root: f.root }],
  });
  const eva = runtimeSnapshot.skills.find(s => s.name === 'eva-video-style');
  assert.ok(eva, 'eva-video-style should be injected into runtime snapshot');
  f.turn.skillSnapshot = runtimeSnapshot;
  const loaded = await loadSelectedSkill(runtimeSnapshot, 'eva-video-style');
  assert.equal(loaded.skill.name, 'eva-video-style');
  assert.match(loaded.content, /Eva Video Style/);
  const budget = createTurnBudget({ maxToolSteps: 4 });
  await f.context.run(budget, async () => {
    const wf = await f.wrapped.execute('read-eva-workflow', { path: path.join(eva.root, 'references', 'mengyang-workflow.md') });
    assert.match(wf.content[0].text, /萌样剪辑工作台/);
    assert.ok(f.turn.skillsUsed.some(s => s.name === 'eva-video-style'));
  });
});
