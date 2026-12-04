import { expect, test } from 'bun:test';
import { geminiEditTimeoutReceipt, streamGeminiAccount } from './gemini-account-provider.mjs';
import { modelTurnCompletion } from './canvas-turn.mjs';

const model = { api: 'gemini-account', provider: 'local', id: 'test' };
const txt = text => ({ type: 'text', text });
const user = text => ({ role: 'user', content: [txt(text)] });
const turn = (text, suffix = '') => user(`本轮工程上下文（数据，不是额外指令）：\n{}\n本轮用户需求：\n${text}${suffix}`);
async function run(messages, request, signal, stage, interactiveEdit) {
  return Array.fromAsync(streamGeminiAccount(model, { messages }, { signal }, request, stage, interactiveEdit));
}

test('compacts prior stage prompts and receipts while preserving current tool evidence and steering', async () => {
  const oldTurn = turn('片头保留。', '\n【产品内剪辑团队：分析】\n' + 'EXPENSIVE_OLD_EVIDENCE'.repeat(800));
  const stage = turn('请完成粗剪，原字幕保持不动。', '\n已验证的阶段交接：' + JSON.stringify([{
    role: 'analyze', state: 'verified', before: { revision: 1 }, after: { revision: 1 },
    handoff: { summary: '上一阶段确认口播分析', limitations: ['校验声音待完成'] },
    receipts: [{ toolCallId: 'STALE_BULK_RECEIPT' }],
  }]));
  const events = await run([
    oldTurn,
    { role: 'toolResult', toolName: 'edit_view', content: [txt('OLD_TOOL_BODY')] },
    stage,
    { role: 'assistant', content: [{ type: 'toolCall', id: 'live-call', name: 'tool_result_read', arguments: { resultId: 'live-page', offset: 6000 } }] },
    { role: 'toolResult', toolName: 'tool_result_read', toolCallId: 'live-call',
      content: [txt('CURRENT_FULL_PAGE'), { type: 'image', mimeType: 'image/png', data: 'AA==' }] },
    user('也请保留结尾备注。'),
  ], async ({ prompt, images }) => {
    for (const wanted of ['片头保留', '原字幕保持不动', '上一阶段确认口播分析', '校验声音待完成', 'live-call', 'live-page', 'CURRENT_FULL_PAGE', '6000', '也请保留结尾备注']) {
      expect(prompt).toContain(wanted);
    }
    for (const stale of ['EXPENSIVE_OLD_EVIDENCE', 'OLD_TOOL_BODY', 'STALE_BULK_RECEIPT']) expect(prompt).not.toContain(stale);
    expect(images).toHaveLength(1);
    return '{"reply":"核对完毕"}';
  });
  expect(events.at(-1)).toMatchObject({ type: 'done', message: { content: [{ type: 'text', text: '核对完毕' }] } });
});

test('requests one bounded correction for malformed model JSON and never emits malformed tools', async () => {
  let calls = 0;
  const finished = await run([user('请求')], async ({ prompt }) => {
    calls++;
    if (calls === 1) return '这里是没有结构的文字';
    expect(prompt).toContain('previous answer had an invalid format');
    return '{"reply":"格式已修复"}';
  });
  expect(calls).toBe(2);
  expect(finished.at(-1)).toMatchObject({ type: 'done', message: { content: [{ type: 'text', text: '格式已修复' }] } });

  calls = 0;
  const failed = await run([user('请求')], async () => {
    calls++;
    return '{"tool":"unknown_tool","arguments":{}}';
  });
  expect(calls).toBe(2);
  expect(failed.map(event => event.type)).toEqual(['error']);
  expect(modelTurnCompletion(failed.at(-1).error).errorReason).toBe('gemini_invalid_reply');
});

test('transport errors and cancellation do not request a second model turn', async () => {
  const controller = new AbortController();
  let calls = 0;
  const failed = await run([user('请求')], async () => {
    calls++;
    controller.abort();
    return '无效格式';
  }, controller.signal);
  expect(calls).toBe(1);
  expect(failed.at(-1)).toMatchObject({ type: 'error', reason: 'aborted' });
});

test('Gemini does not resend previous editor frames after a later text-only tool', async () => {
  const image = { type: 'image', mimeType: 'image/png', data: 'AA==' };
  const turns = [turn('检查当前画面'), { role: 'toolResult', toolName: 'edit_view', toolCallId: 'frame',
    content: [txt('FRAME_RECEIPT'), image] }, { role: 'toolResult', toolName: 'tool_result_read', toolCallId: 'read',
    content: [txt('CURRENT_PAGE')] }];
  await run(turns, async ({ prompt, images }) => {
    expect(images).toHaveLength(0);
    expect(prompt).toContain('FRAME_RECEIPT');
    expect(prompt).toContain('CURRENT_PAGE');
    return '{"reply":"收到"}';
  });
  const result = await run(turns, async () => {
    throw Object.assign(new Error('Gemini 回复超时，请稍后重试'), { reason: 'gemini_timeout' });
  });
  expect(modelTurnCompletion(result.at(-1).error).errorReason).toBe('gemini_timeout');
});

test('editorial role survives a malformed reply retry and unavailable model fails specifically', async () => {
  const received = [];
  const fine = await run([turn('请精剪')], async args => {
    received.push(args.editorialRole);
    return received.length === 1 ? 'invalid' : '{"reply":"完成"}';
  }, undefined, { role: 'fine_cut' });
  expect(received).toEqual(['fine_cut', 'fine_cut']);
  expect(fine.at(-1).type).toBe('done');

  const director = await run([turn('请设计叙事')], async args => {
    expect(args.editorialRole).toBe('direct');
    throw Object.assign(new Error('模型不可用'), { reason: 'gemini_editorial_model_unavailable' });
  }, undefined, { role: 'direct' });
  expect(modelTurnCompletion(director.at(-1).error).errorReason).toBe('gemini_editorial_model_unavailable');
});

test('director can request public sources and inspect source audio metadata without gaining web writes', async () => {
  const toolsAdded = ['web_search', 'web_read', 'web_download', 'workspace_run', 'edit_media_info', 'edit_silences'].map(name => ({
    name, description: name, parameters: { type: 'object' },
  }));
  const messages = [{ role: 'system', content: '', toolsAdded }, turn('参考最近的咖啡 Vlog')];
  const result = await run(messages, async ({ prompt }) => {
    for (const name of ['web_search', 'web_read', 'edit_media_info', 'edit_silences']) expect(prompt).toContain(`"name":"${name}"`);
    for (const name of ['web_download', 'workspace_run']) expect(prompt).not.toContain(`"name":"${name}"`);
    return '{"tool":"web_search","arguments":{"query":"coffee cafe vlog"}}';
  }, undefined, { role: 'direct' });
  expect(result.find(event => event.type === 'toolcall_end').toolCall.name).toBe('web_search');
});

const providerToolBlocked = () => Object.assign(new Error('Gemini 尝试在剪辑工具之外执行操作'), { reason: 'gemini_tool_blocked' });

test('director recovers once with text-only JSON and existing evidence after a provider tool is blocked', async () => {
  const handoff = { name: 'editorial_handoff', description: 'Save evidence', parameters: { type: 'object' } };
  const image = { type: 'image', mimeType: 'image/png', data: 'AA==' };
  const messages = [{ role: 'system', content: '', toolsAdded: [handoff] }, turn('按安静独处设计开头'),
    { role: 'toolResult', toolName: 'edit_music_beats', toolCallId: 'beats-v3', content: [txt('MUSIC_BEATS_EVIDENCE')] },
    { role: 'toolResult', toolName: 'edit_view', toolCallId: 'frames-v3', content: [txt('CURRENT_TIMELINE_EVIDENCE'), image] }];
  const stage = { shotcraft: true, role: 'direct', usesFastDirector: () => false };
  let calls = 0;
  const request = async ({ prompt, images, shotcraftFast, editorialRole }) => {
    expect(editorialRole).toBe('direct');
    expect(shotcraftFast).not.toBe(true);
    if (++calls !== 2) throw providerToolBlocked();
    expect(prompt).toContain('This is a text-only retry');
    expect(prompt).toContain('Do not invoke any Antigravity');
    expect(prompt).toContain('MUSIC_BEATS_EVIDENCE');
    expect(prompt).toContain('CURRENT_TIMELINE_EVIDENCE');
    expect(images).toEqual([image]);
    return '{"tool":"editorial_handoff","arguments":{"basisRevision":3,"outcome":"planned"}}';
  };
  const recovered = await run(messages, request, undefined, stage);
  expect(calls).toBe(2);
  expect(recovered.filter(event => event.type === 'toolcall_end').map(event => event.toolCall.name)).toEqual(['editorial_handoff']);
  const stillBlocked = await run(messages, request, undefined, stage);
  expect(calls).toBe(3);
  expect(stillBlocked.map(event => event.type)).toEqual(['error']);
});

test('a provider tool block never replays a native edit already attempted in the stage', async () => {
  const toolsAdded = ['edit_assemble_timeline', 'editorial_handoff'].map(name => ({ name, description: name, parameters: { type: 'object' } }));
  const messages = [{ role: 'system', content: '', toolsAdded }, turn('应用导演的剪辑方案'),
    { role: 'assistant', content: [{ type: 'toolCall', id: 'native-write-1', name: 'edit_assemble_timeline', arguments: {} }] }];
  let calls = 0;
  const events = await run(messages, async ({ prompt }) => {
    if (++calls === 1) throw providerToolBlocked();
    expect(prompt).toContain('This is a text-only retry');
    expect(prompt).toContain('native-write-1');
    expect(prompt).not.toContain('"name":"edit_assemble_timeline"');
    return '{"tool":"edit_assemble_timeline","arguments":{}}';
  }, undefined, { role: 'fine_cut' });
  expect(calls).toBe(2);
  expect(events.map(event => event.type)).toEqual(['error']);
});

const timeout = () => Object.assign(new Error('Gemini 回复超时'), { reason: 'gemini_timeout' });

test('ordinary editing retries only one unanswered inference while preserving admitted images and one tool call', async () => {
  let attempts = 0;
  let retries = 0;
  const image = { type: 'image', mimeType: 'image/png', data: 'AA==' };
  const policy = { savedTimeoutReply: () => null, retryTimeout: () => ++retries === 1 };
  const timelineTool = { name: 'edit_assemble_timeline', description: 'Commit edit', parameters: { type: 'object' } };
  const messages = [{ role: 'system', content: '', toolsAdded: [timelineTool] }, turn('按当前合成图加一个转场'),
    { role: 'toolResult', toolName: 'edit_view', toolCallId: 'frame', content: [txt('VERIFY_REVISION_11'), image] }];
  const request = async ({ prompt, images, interactiveEdit }) => {
    expect(interactiveEdit).toBe(true);
    expect(images).toEqual([image]);
    expect(prompt).toContain('VERIFY_REVISION_11');
    attempts++;
    if (attempts === 2) return '{"tool":"edit_assemble_timeline","arguments":{"revision":11}}';
    throw timeout();
  };
  const edited = await run(messages, request, undefined, null, policy);
  const calls = edited.filter(event => event.type === 'toolcall_end');
  expect(attempts).toBe(2);
  expect(calls).toHaveLength(1);
  expect(calls[0].toolCall).toMatchObject({ name: 'edit_assemble_timeline', arguments: { revision: 11 } });
  const failed = await run(messages, request, undefined, null, policy);
  expect(attempts).toBe(3);
  expect(failed.at(-1)).toMatchObject({ type: 'error', error: { errorReason: 'gemini_timeout' } });
});

test('account without the fast profile uses its default without renegotiating each step', async () => {
  const profiles = [];
  const policy = { savedTimeoutReply: () => null, retryTimeout: () => false };
  const request = async ({ interactiveEdit }) => {
    profiles.push(interactiveEdit);
    if (interactiveEdit) throw Object.assign(new Error('profile not available'), { reason: 'gemini_interactive_model_unavailable' });
    return '{"reply":"普通对话已回应"}';
  };
  for (let i = 0; i < 2; i++) {
    const result = await run([turn('检查画面')], request, undefined, null, policy);
    expect(result.at(-1).type).toBe('done');
  }
  expect(profiles).toEqual([true, undefined, undefined]);
});

test('timeout after a committed edit confirms only its native receipt and does not retry or replay', async () => {
  const calls = [{ tool: 'edit_assemble_timeline', isError: false }, { tool: 'edit_remove_element', isError: true },
    { tool: 'edit_view', isError: false }];
  const change = { revisionBefore: 11, revisionAfter: 12 };
  expect(geminiEditTimeoutReceipt({ ...change, revisionAfter: 11 }, calls)).toBeNull();
  expect(geminiEditTimeoutReceipt(change, calls.slice(1))).toBeNull();
  let dispatched = 0;
  const result = await run([turn('请求')], async () => { dispatched++; throw timeout(); }, undefined, null, {
    savedTimeoutReply: () => geminiEditTimeoutReceipt(change, calls),
    retryTimeout: () => { throw new Error('would replay a write'); },
  });
  expect(dispatched).toBe(1);
  const reply = result.at(-1).message.content[0].text;
  expect(reply).toContain('v12');
  expect(reply).toContain('更新时间线');
  expect(reply).toContain('成片验收仍待检查');
  expect(reply).not.toContain('移除');
});

test('honors cancellation even if a provider returns content immediately afterward', async () => {
  const controller = new AbortController();
  const events = await run([turn('停止')], async () => {
    controller.abort();
    return '{"reply":"unexpected"}';
  }, controller.signal);
  expect(events.map(event => event.type)).toEqual(['error']);
  expect(events[0].reason).toBe('aborted');
});

test('Shotcraft analysis selects the fast visual profile and keeps the real beat tool', async () => {
  const beats = { name: 'edit_music_beats', description: 'Read actual audio beats', parameters: { type: 'object' } };
  const messages = [{ role: 'system', content: '', toolsAdded: [beats] }, turn('分析配乐和镜头')];
  const events = await run(messages, async ({ editorialRole, shotcraftFast, prompt }) => {
    expect(editorialRole).toBe('analyze');
    expect(shotcraftFast).toBe(true);
    expect(prompt).toContain('edit_music_beats');
    return '{"tool":"edit_music_beats","arguments":{"clipId":"music"}}';
  }, undefined, { role: 'analyze', shotcraft: true });
  expect(events.find(event => event.type === 'toolcall_end').toolCall.name).toBe('edit_music_beats');
});

test('Shotcraft director falls back once after real model inactivity and remains fast for its current phase', async () => {
  let fast = false;
  let activations = 0;
  const stage = { role: 'direct', shotcraft: true, usesFastDirector: () => fast, enableFastDirector: () => {
    activations++;
    fast = true;
    return true;
  } };
  const seen = [];
  const request = async ({ editorialRole, shotcraftFast }) => {
    expect(editorialRole).toBe('direct');
    seen.push(shotcraftFast);
    if (seen.length === 1) throw Object.assign(timeout(), { timeoutPhase: 'session/prompt' });
    return '{"reply":"当前片段验证通过"}';
  };
  for (let i = 0; i < 2; i++) {
    const result = await run([turn('分析合成画面，设计接缝')], request, undefined, stage);
    expect(result.at(-1).type).toBe('done');
  }
  expect(seen).toEqual([undefined, true, true]);
  expect(activations).toBe(1);

  const failed = await run([turn('下一步超时')], async ({ shotcraftFast }) => {
    expect(shotcraftFast).toBe(true);
    throw Object.assign(timeout(), { timeoutPhase: 'session/prompt' });
  }, undefined, stage);
  expect(failed.at(-1).error.errorReason).toBe('gemini_timeout');
  expect(activations).toBe(1);
});

test('ordinary director, ACP handshake timeout and cancellation do not trigger the Shotcraft fallback', async () => {
  for (const [shotcraft, phase, aborted] of [[false, 'session/prompt', false], [true, 'session/new', false], [true, 'session/prompt', true]]) {
    const controller = new AbortController();
    let calls = 0;
    const result = await run([turn('设计方案')], async () => {
      calls++;
      if (aborted) controller.abort();
      throw Object.assign(timeout(), { timeoutPhase: phase });
    }, controller.signal, { role: 'direct', shotcraft, usesFastDirector: () => false,
      enableFastDirector: () => { throw new Error('Unexpected fallback'); } });
    expect(calls).toBe(1);
    expect(result.at(-1).error.errorReason).toBe(aborted ? undefined : 'gemini_timeout');
  }
});

const handoffTool = { name: 'editorial_handoff', description: 'Submit stage handoff', parameters: { type: 'object' } };

test('Shotcraft repairs an unsubmitted director draft using the same actual revision, evidence and image', async () => {
  const frames = { type: 'image', mimeType: 'image/png', data: 'AA==' };
  const input = [{ role: 'system', content: '', toolsAdded: [handoffTool] }, turn('设计雨天片的接缝'),
    { role: 'toolResult', toolName: 'edit_view', toolCallId: 'native-view', isError: false, content: [txt('{"revision":10}'), frames] }];
  const stage = { role: 'direct', shotcraft: true, usesFastDirector: () => true };
  let attempts = 0;
  const events = await run(input, async ({ prompt, images, shotcraftFast }) => {
    attempts++;
    expect(images).toEqual([frames]);
    expect(shotcraftFast).toBe(true);
    if (attempts === 1) return '{"reply":"留第一处硬切，随后配合节拍用转场。"}';
    for (const text of ['Shotcraft 交接补发', 'shotcraftPlan', '留第一处硬切', 'native-view', 'revision']) expect(prompt).toContain(text);
    return '{"tool":"editorial_handoff","arguments":{"basisRevision":10,"outcome":"planned","evidenceToolCallIds":["native-view"]}}';
  }, undefined, stage);
  expect(attempts).toBe(2);
  expect(events.some(event => event.type === 'text_delta')).toBe(false);
  expect(events.find(event => event.type === 'toolcall_end').toolCall).toMatchObject({ name: 'editorial_handoff', arguments: { basisRevision: 10 } });
});

test('Shotcraft handoff repair never replays a native edit after either a confirmed or ambiguous write', async () => {
  const assemble = { name: 'edit_assemble_timeline', description: 'Write timeline', parameters: { type: 'object' } };
  const writeEvidence = [false, true].map(isError => ({ role: 'toolResult', toolName: assemble.name, toolCallId: 'old-write', isError,
    content: [txt('{"revision":11}')] }));
  writeEvidence.push({ role: 'assistant', content: [{ type: 'toolCall', id: 'unsettled-write', name: assemble.name, arguments: {} }] });
  for (const attempt of writeEvidence) {
    const input = [{ role: 'system', content: '', toolsAdded: [assemble, handoffTool] }, turn('落实导演计划'), attempt];
    let calls = 0;
    const events = await run(input, async ({ prompt }) => {
      calls++;
      if (calls === 1) return '{"reply":"方案准备完成。"}';
      const declarations = prompt.match(/Editor tool declarations:\n([^\n]+)/)[1];
      expect(declarations).toContain('editorial_handoff');
      expect(declarations).not.toContain(assemble.name);
      return `{"tool":"${assemble.name}","arguments":{}}`;
    }, undefined, { role: 'fine_cut', shotcraft: true });
    expect(calls).toBe(2);
    expect(events.map(event => event.type)).toEqual(['error']);
  }
});

test('Shotcraft draft recovery is bounded and a saved handoff needs no further inference', async () => {
  const messages = [{ role: 'system', content: '', toolsAdded: [handoffTool] }, turn('检查素材')];
  let calls = 0;
  const request = async () => { calls++; return '{"reply":"草稿，仍未交接。"}'; };
  let result = await run(messages, request, undefined, { role: 'analyze', shotcraft: true });
  expect(calls).toBe(2);
  expect(result.at(-1).message.content[0].text).toBe('草稿，仍未交接。');
  result = await run([...messages, { role: 'toolResult', toolName: 'editorial_handoff', isError: false,
    content: [txt('{"saved":true,"verificationPending":true}')] }], request, undefined, { role: 'analyze', shotcraft: true });
  expect(calls).toBe(2);
  expect(result.at(-1).message.content[0].text).toBe('已提交阶段交接，正在核对实际结果。');
  await run(messages, request, undefined, { role: 'analyze' });
  expect(calls).toBe(3);
});
