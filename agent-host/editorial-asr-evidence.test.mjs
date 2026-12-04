import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SessionManager } from '@earendil-works/pi-coding-agent';
import { createContextTools } from './turn-context.mjs';
import { newTurnAccumulator, resetTurnAccumulator } from './canvas-turn.mjs';
import { restoreVerifiedASRBindings, inheritedTranscriptionMatches, transcriptionHash } from './editorial-asr-evidence.mjs';

const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const context = { mode: 'edit', projectId: 'project-owned', editId: 'edit-owned', revision: 1 };
const source = { resourceId: 'voice-resource', assetId: 'voice-asset', sha256: 'a'.repeat(64) };
const transcription = { taskId: 'existing-asr', status: 'succeeded', resultJson: JSON.stringify({ segments: Array.from({ length: 250 }, (_, i) => ({ startMs: i * 1000, endMs: i * 1000 + 800, text: 'The actual local transcript remains in this official private tool result.' })) }) };

async function persistedFixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mengyang-asr-recovery-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const manager = SessionManager.create(directory, path.join(directory, 'sessions'));
  const turn = resetTurnAccumulator(newTurnAccumulator(), 1, 'previous-turn');
  const tools = createContextTools({ directory: path.join(directory, 'results'), manager, turn, generation: {} });
  manager.appendCustomEntry('beeftv.canvas.turn.started', { turnId: 'previous-turn', workspaceContext: context });
  const receipts = [];
  for (const [tool, args, data] of [
    ['edit_media_info', { file: 'voice.mp4' }, { revision: 1, file: 'voice.mp4', hasAudio: true, source }],
    ['edit_transcribe', { file: 'voice.mp4' }, { taskId: 'existing-asr', media: { file: 'voice.mp4', source } }],
    ['media_transcription', { taskId: 'existing-asr' }, transcription],
  ]) {
    const toolCallId = `native-${tool}`;
    manager.appendMessage({ role: 'assistant', content: [{ type: 'toolCall', id: toolCallId, name: tool, arguments: args }], timestamp: Date.now(), stopReason: 'toolUse' });
    const wrapped = tools.wrap([{ name: tool, execute: async () => ({ content: [{ type: 'text', text: JSON.stringify(data) }] }) }])[0];
    const result = await wrapped.execute(toolCallId, args);
    manager.appendMessage({ role: 'toolResult', toolCallId, toolName: tool, content: result.content, isError: false, timestamp: Date.now() });
    receipts.push({ toolCallId, tool, revision: 1, ok: true, resultHash: digest(data) });
  }
  manager.appendCustomEntry('mengyang.editorial-stage', { turnId: 'previous-turn', workflowId: 'existing-workflow', role: 'analyze', state: 'verified', receipts });
  const reopened = SessionManager.open(manager.getSessionFile(), path.join(directory, 'sessions'), directory);
  const reopenedTools = createContextTools({ directory: path.join(directory, 'results'), manager: reopened, turn, generation: {} });
  return { entry: { manager: reopened, readSavedToolResult: reopenedTools.readSavedResult }, directory };
}

test('restart restores old verified native ASR proof with paginated private result and no binding field', async t => {
  const { entry } = await persistedFixture(t);
  const bindings = restoreVerifiedASRBindings(entry, context);
  assert.equal(bindings.length, 1);
  assert.equal(bindings[0].taskId, 'existing-asr');
  assert.equal(bindings[0].sourceHash, source.sha256);
  assert.equal(bindings[0].resultHash, transcriptionHash(transcription));
  assert.equal(restoreVerifiedASRBindings(entry, { ...context, projectId: 'foreign' }).length, 0);
  assert.equal(restoreVerifiedASRBindings(entry, { ...context, editId: 'foreign' }).length, 0);
});

test('failed/unverified stages and corrupt/missing private native results cannot create inherited evidence', async t => {
  const { entry } = await persistedFixture(t);
  const records = entry.manager.getEntries();
  for (const state of ['blocked', 'failed', 'running']) {
    const altered = { ...entry, manager: { getEntries: () => records.map(r => r.customType === 'mengyang.editorial-stage' ? { ...r, data: { ...r.data, state } } : r) } };
    assert.equal(restoreVerifiedASRBindings(altered, context).length, 0);
  }
  assert.equal(restoreVerifiedASRBindings({ ...entry, readSavedToolResult: () => JSON.stringify({ ...transcription, status: 'running' }) }, context).length, 0);
  assert.equal(restoreVerifiedASRBindings({ ...entry, readSavedToolResult: () => { throw Error('missing'); } }, context).length, 0);
});

test('reuse requires current native source identity and actual successful unchanged result, not a task id claim', async t => {
  const { entry } = await persistedFixture(t);
  const bindings = restoreVerifiedASRBindings(entry, context);
  const stage = { workspaceContext: context, inheritedASR: bindings, receipts: [{ tool: 'edit_media_info', ok: true, revision: 8, args: { file: 'voice.mp4' }, data: { revision: 8, source } }] };
  const receipt = { tool: 'media_transcription', ok: true, args: { taskId: 'existing-asr' }, data: transcription };
  assert.equal(inheritedTranscriptionMatches(stage, 'voice.mp4', receipt), true);
  assert.equal(inheritedTranscriptionMatches(stage, 'other.mp4', receipt), false);
  for (const changed of [
    { ...receipt, data: { ...transcription, status: 'running' } },
    { ...receipt, args: { taskId: 'other' } },
    { ...receipt, data: { ...transcription, taskId: 'other' } },
    { ...receipt, data: { ...transcription, resultJson: JSON.stringify({ segments: [] }) } },
  ]) assert.equal(inheritedTranscriptionMatches(stage, 'voice.mp4', changed), false);
  for (const key of ['resourceId', 'assetId', 'sha256']) {
    const changed = structuredClone(stage); changed.receipts[0].data.source[key] = key === 'sha256' ? 'b'.repeat(64) : 'other';
    assert.equal(inheritedTranscriptionMatches(changed, 'voice.mp4', receipt), false);
  }
  assert.equal(inheritedTranscriptionMatches({ ...stage, inheritedASR: [] }, 'voice.mp4', receipt), false);
});
