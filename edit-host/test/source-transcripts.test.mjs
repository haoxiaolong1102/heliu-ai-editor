import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProjectStore } from '../project-store.mjs';
import { createSourceTranscripts, readTranscriptCutWords } from '../source-transcripts.mjs';
import { initializeProject } from '../starter.mjs';

test('source transcript keeps its task and timeline-independent corrections across project reopen', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang transcript '));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const store = createProjectStore(directory);
  const { editId } = await store.ensure('conversation');
  await initializeProject(store.workDir(editId));
  const source = 'assets/source.wav';
  const sourcePath = path.join(store.workDir(editId), source);
  const entry = path.join(store.workDir(editId), 'index.html');
  const timelineBefore = await fs.readFile(entry, 'utf8');
  const sourceBytes = 'fixture; no recognition or real media needed for storage test';
  await fs.mkdir(path.dirname(sourcePath), { recursive: true });
  await fs.writeFile(sourcePath, sourceBytes);
  const sha256 = crypto.createHash('sha256').update(sourceBytes).digest('hex');
  const taskId = 'local_asr_task_01';
  let transcript = createSourceTranscripts(store);
  const call = (action, payload = {}) => transcript(editId, action, { file: source, ...payload });
  assert.deepEqual(await call('read'), { transcript: null });
  const { transcript: started } = await call('bind', { sha256, taskId, duration: 60 });
  assert.equal(started.status, 'queued');
  transcript = createSourceTranscripts(createProjectStore(directory));
  assert.equal((await call('read')).transcript.taskId, taskId);
  await assert.rejects(call('settle', { taskId: 'other', status: 'succeeded', segments: [] }), { reason: 'transcript_task_conflict' });
  await assert.rejects(call('settle', { taskId, status: 'succeeded', segments: [null] }), { reason: 'transcript_invalid_result' });
  const recognized = { startMs: 1541, endMs: 3980, text: '今天我们来喝咖妃。' };
  const { transcript: ready } = await call('settle', { taskId, status: 'succeeded', segments: [recognized] });
  const { transcript: corrected } = await call('correct', { revision: ready.revision, index: 0, text: '今天我们来喝咖啡。' });
  await assert.rejects(call('correct', { revision: ready.revision, index: 0, text: '旧版本' }), { reason: 'transcript_version_conflict' });
  transcript = createSourceTranscripts(createProjectStore(directory));
  assert.deepEqual((await call('read')).transcript.segments, [{ ...recognized, text: '今天我们来喝咖啡。' }]);
  assert.equal((await call('settle', { taskId, status: 'succeeded', segments: [recognized] })).transcript.revision, corrected.revision);
  await assert.rejects(call('settle', { taskId, status: 'succeeded', timingLevel: 'token', segments: [{ ...recognized, startMs: 1542 }] }),
    { reason: 'transcript_task_conflict' });
  const { transcript: aligned } = await call('settle', { taskId, status: 'succeeded', timingLevel: 'token', segments: [{ ...recognized, tokens: [
    { startMs: 1550, endMs: 1701, text: '今天' }, { startMs: 1710, endMs: 1845, text: '我们' },
    { startMs: 1860, endMs: 2075, text: '来喝' }, { startMs: 2075, endMs: 2865, text: '咖妃' },
  ] }] });
  assert.equal(aligned.timingLevel, 'token');
  assert.equal(aligned.segments[0].text, '今天我们来喝咖啡。');
  assert.equal(aligned.segments[0].recognizedText, recognized.text);
  assert.deepEqual(aligned.segments[0].words[0], { text: '今天', startMs: 1550, endMs: 1701 });
  assert.deepEqual(await readTranscriptCutWords(store, editId, { file: source, revision: aligned.revision, index: 0, first: 0, last: 1 }),
    { start: 1.55, end: 1.845, count: 2 });
  await assert.rejects(readTranscriptCutWords(store, editId, { file: source, revision: corrected.revision, index: 0, first: 0, last: 0 }),
    { reason: 'transcript_version_conflict' });
  assert.equal(await fs.readFile(entry, 'utf8'), timelineBefore);
  assert.equal((await store.state(editId)).revision, 0);
  await fs.writeFile(sourcePath, 'this is a different piece of media');
  assert.deepEqual(await call('read'), { transcript: null });
  await assert.rejects(call('correct', { revision: corrected.revision, index: 0, text: '在其他素材上写入' }), { reason: 'transcript_not_found' });
});

test('private sidecar allows only the matching authenticated edit scope to bind and read a source transcript', { timeout: 20000 }, async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang transcript route '));
  const token = 'synthetic-source-transcript-host-token';
  const store = createProjectStore(directory);
  const { editId } = await store.ensure('source_transcript');
  await initializeProject(store.workDir(editId));
  const file = 'assets/interview.wav';
  const fixtureBytes = 'source-test fixture';
  await fs.writeFile(path.join(store.workDir(editId), file), fixtureBytes);
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    env: { ...process.env, BEEFTV_EDIT_HOST_TOKEN: token, BEEFTV_EDIT_DATA_DIR: directory, BEEFTV_EDIT_LIFETIME_STDIN: '1' },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const exited = once(child, 'exit');
  t.after(async () => { child.stdin.end(); await exited; await fs.rm(directory, { recursive: true, force: true }); });
  const [message] = await once(createInterface({ input: child.stdout }), 'line', { signal: AbortSignal.timeout(12000) });
  const { endpoint } = JSON.parse(message);
  const call = (action, body = {}, projectId = 'source_transcript', authorize = true) => fetch(
    `${endpoint}/edits/${editId}/source-transcripts/${action}?projectId=${projectId}`, { method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(authorize && { 'X-Beeftv-Edit-Host': token }) }, body: JSON.stringify({ file, ...body }) });
  assert.equal((await call('read', {}, 'source_transcript', false)).status, 403);
  assert.equal((await call('read', {}, 'other_project')).status, 403);
  const sourceHash = crypto.createHash('sha256').update(fixtureBytes).digest('hex');
  const binding = { sha256: sourceHash, taskId: 'owned_asr_task', duration: 4 };
  const bound = await call('bind', binding);
  assert.equal(bound.status, 200, await bound.clone().text());
  const recognized = { startMs: 0, endMs: 1790, text: '测试用的源素材片段。' };
  const complete = await call('settle', { taskId: binding.taskId, status: 'succeeded', segments: [recognized] });
  assert.equal(complete.status, 200, await complete.clone().text());
  const { data } = await (await call('read')).json();
  assert.deepEqual(data.transcript.segments, [recognized]);
  assert.equal((await store.state(editId)).revision, 0);
});

test('timed transcript merges recognized subwords and rejects missing or conflicting alignments', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mengyang timed words '));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const store = createProjectStore(directory);
  const { editId } = await store.ensure('timed_words');
  const file = 'voice.wav';
  await fs.writeFile(path.join(store.workDir(editId), file), 'speech');
  const call = (action, payload = {}) => createSourceTranscripts(store)(editId, action, { file, ...payload });
  const taskId = 'local_timed_asr';
  await call('bind', { sha256: crypto.createHash('sha256').update('speech').digest('hex'), taskId, duration: 5 });
  const token = (text, startMs, endMs) => ({ text, startMs, endMs });
  const { transcript } = await call('settle', { taskId, status: 'succeeded', timingLevel: 'token', segments: [
    { startMs: 0, endMs: 790, text: 'misunderstood, twice', tokens: [token('mis', 11, 105), token('under', 105, 205),
      token('stood', 205, 299), token(',', 300, 320), token(' twice', 400, 700)] },
    { startMs: 1000, endMs: 2000, text: 'missing beginning', tokens: [token(' beginning', 1500, 1800)] },
    { startMs: 2100, endMs: 3000, text: 'overlapping speech', tokens: [token('overlapping', 2120, 2500), token(' speech', 2470, 2950)] },
  ] });
  assert.deepEqual(transcript.segments[0].words, [{ text: 'misunderstood', startMs: 11, endMs: 299 }, { text: 'twice', startMs: 400, endMs: 700 }]);
  assert.equal(transcript.segments[1].words, undefined);
  assert.equal(transcript.segments[2].words, undefined);
  await assert.rejects(readTranscriptCutWords(store, editId, { file, revision: transcript.revision, index: 1, first: 0, last: 0 }),
    { reason: 'transcript_word_timing_missing' });
});
