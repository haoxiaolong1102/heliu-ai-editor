import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EDITORIAL_STAGES, getEditorialKnowledgeMetadata, getEditorialRoleGuidance, selectEditorialCases, selectEditorialKnowledge, selectEditorialTerms } from './index.mjs';

test('each real stage gets bounded local knowledge with evidence, counterexamples and source attribution', () => {
  for (const stage of EDITORIAL_STAGES) {
    assert.match(getEditorialRoleGuidance(stage), /revision/);
    const cards = selectEditorialKnowledge({ stage });
    assert.equal(cards.length, 4);
    for (const card of cards) {
      assert.ok(card.stages.includes(stage));
      assert.equal(card.evidenceStatus, 'required_not_verified');
      assert.equal(card.recommendationBasis, 'application_rule');
      assert.ok(card.evidenceRequired.length && card.counterexamples.length && card.acceptanceChecks.length);
      assert.deepEqual(card.sources.map(source => source.id), card.sourceIds);
      assert.ok(card.sources.every(source => source.url.startsWith('https://')));
    }
  }
});

test('follow-up refinement selects latest timeline and restore rules, not an original-duration target', () => {
  const cards = selectEditorialKnowledge({ stage: 'fine_cut', query: '再次精剪，还是一样，继续剪当前48秒，字幕不要改；太狠就恢复', limit: 2 });
  assert.equal(cards[0].id, 'iterative-edit-and-restore');
  assert.ok(cards.some(card => card.id === 'evidence-and-current-state'));
  assert.match(cards[0].recommendations.join(' '), /旧计划不能原样重放/);
  assert.match(cards[0].recommendations.join(' '), /关联字幕/);
});

test('cough and keyboard requests retain unsupported audio capability, never invent a detector', () => {
  const [card] = selectEditorialKnowledge({ stage: 'analyze', query: '咳嗽和键盘、鼠标的噪声要去掉', limit: 1 });
  assert.equal(card.id, 'non-speech-events');
  const classifier = card.toolMapping.find(mapping => mapping.capability === 'audio_event_classification');
  assert.equal(classifier.status, 'unsupported');
  assert.equal(classifier.tool, null);
  assert.equal(card.evidenceStatus, 'required_not_verified');
  assert.match(card.counterexamples.join(' '), /没有字幕/);
});

test('pause advice exposes real current-timeline silence measurement without claiming VAD', () => {
  const [card] = selectEditorialKnowledge({ stage: 'fine_cut', query: '停顿 静音 无声 vad', limit: 1 });
  assert.equal(card.id, 'speech-pause-evidence');
  const silence = card.toolMapping.find(mapping => mapping.tool === 'edit_silences');
  assert.equal(silence.status, 'partial');
  assert.match(silence.boundary, /timelineIntervals/);
  assert.match(silence.boundary, /mappingWarnings/);
  assert.equal(card.toolMapping.find(mapping => mapping.capability === 'speech_activity_detection').status, 'unsupported');
});

test('J/L-cut synonyms work across punctuation and do not escape stage boundaries', () => {
  const [card] = selectEditorialKnowledge({ stage: 'direct', query: 'Use a J–cut and L_cut 声音桥', limit: 1 });
  assert.equal(card.id, 'jl-split-edits');
  assert.equal(card.selectionBasis, 'keyword');
  assert.ok(!selectEditorialKnowledge({ stage: 'analyze', query: 'J-cut L-cut', limit: 8 }).some(item => item.id === 'jl-split-edits'));
});

test('retrieval is bounded, deterministic and cannot mutate shared source records', () => {
  const options = { stage: 'fine_cut', query: '停顿 呼吸 vad asr', limit: 99 };
  const original = selectEditorialKnowledge(options);
  assert.equal(original.length, 8);
  assert.equal(selectEditorialKnowledge({ stage: 'direct', limit: 0 }).length, 1);
  const changed = selectEditorialKnowledge(options);
  changed[0].recommendations.length = 0;
  changed[0].sources[0].url = 'https://invalid.example';
  assert.deepEqual(selectEditorialKnowledge(options), original);
});

test('unknown stages and malformed selectors fail explicitly instead of leaking all rules', () => {
  for (const stage of [undefined, 'auto', 'editor', '__proto__']) {
    assert.throws(() => getEditorialRoleGuidance(stage), RangeError);
    assert.throws(() => selectEditorialKnowledge({ stage }), RangeError);
  }
  assert.throws(() => selectEditorialKnowledge({ stage: 'analyze', query: {} }), TypeError);
  assert.throws(() => selectEditorialKnowledge({ stage: 'analyze', limit: NaN }), TypeError);
  assert.throws(() => selectEditorialKnowledge({ stage: 'analyze', limit: '8' }), TypeError);
});

test('available/partial mappings name real bridge tools; unsupported items remain non-executable', () => {
  const definitions = ['edit-bridge.mjs', 'hyperframes-bridge.mjs', 'creator-bridge.mjs'].map(file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')).join('\n');
  const names = new Set([...definitions.matchAll(/name:\s*['"]([^'"]+)['"]/g)].map(match => match[1]));
  const { cards } = JSON.parse(readFileSync(new URL('./cards.json', import.meta.url), 'utf8'));
  for (const card of cards) {
    for (const mapping of card.toolMapping) {
      if (mapping.status === 'unsupported') assert.equal(mapping.tool, null);
      else assert.ok(names.has(mapping.tool), `Unknown executable tool ${mapping.tool} in ${card.id}`);
    }
  }
});

test('metadata does not claim knowledge retrieval performs video or audio analysis', () => {
  const metadata = getEditorialKnowledgeMetadata();
  assert.equal(metadata.cardCount, 23);
  assert.equal(metadata.sourceCount, 36);
  assert.equal(metadata.termCount, 75);
  assert.equal(metadata.caseCount, 4);
  assert.equal(metadata.performsAnalysisOrExecution, false);
});

test('same source evidence yields different brief-specific real cases; unrelated requests get none', () => {
  const context = '雨天咖啡日常Vlog，前站保留了环境声';
  const sharedPrompt = '雨天咖啡，短片导演，重选开头、顺序、声音和留白';
  const [quiet] = selectEditorialCases({ query: `安静独处。${sharedPrompt}`, context });
  const [contrast] = selectEditorialCases({ query: `忙里偷闲。${sharedPrompt}`, context });
  assert.equal(quiet.id, 'spring-quiet-reveal');
  assert.equal(contrast.id, 'coffee-run-pace-contrast');
  assert.notEqual(quiet.source.url, contrast.source.url);
  for (const item of [quiet, contrast]) {
    assert.equal(item.evidenceStatus, 'reference_only');
    assert.match(item.source.license, /CC BY/);
    assert.ok(item.source.credit && item.takeaway && item.avoidWhen.length);
    assert.ok(item.observations.every(observation => /^\d\d:\d\d/u.test(observation.range)));
  }
  assert.deepEqual(selectEditorialCases({ stage: 'rough_cut', query: '安静独处' }), []);
  assert.deepEqual(selectEditorialCases({ query: '字幕颜色改红' }), []);
  assert.equal(selectEditorialCases({ query: '产品演示和步骤' })[0].id, 'wikimedia-tutorial-visible-steps');
  assert.equal(selectEditorialCases({ query: '双机位访谈' })[0].id, 'nasa-interview-axes');
});

test('editing-videos attribution travels with the methods used for Vlogs and explanatory edits', () => {
  for (const query of ['雨天咖啡Vlog 安静独处', '访谈 教程 操作演示']) {
    const [card] = selectEditorialKnowledge({ stage: 'direct', query });
    assert.ok(card.sourceFacts.some(fact => fact.sourceId === 'editing-videos'));
    assert.equal(card.sources.find(source => source.id === 'editing-videos')?.license, 'MIT');
    assert.equal(card.evidenceStatus, 'required_not_verified');
  }
});

test('eva-video-style and Douyin short-video queries retrieve director and fine-cut packaging rules', () => {
  const directCards = selectEditorialKnowledge({ stage: 'direct', query: '抖音 黄金前3秒 eva-video-style T01 T11 一键剪辑', limit: 2 });
  assert.equal(directCards[0].id, 'eva-style-douyin-director');
  assert.ok(directCards[0].relatedTerms.some(term => term.id === 'douyin-three-second-hook' || term.id === 'eva-morphing-window'));
  const fineCards = selectEditorialKnowledge({ stage: 'fine_cut', query: 'eva-video-style 视窗变形 动态字卡 音效卡点 一键生成', limit: 2 });
  assert.equal(fineCards[0].id, 'eva-kinetic-packaging-fine-cut');
});

test('director retrieves content-dependent methods without pulling specialized styles into ordinary Vlogs', () => {
  const query = '抖音日常Vlog，选合适的转场动效、音乐与包装';
  const cards = selectEditorialKnowledge({ stage: 'direct', query, limit: 8 });
  assert.ok(cards.some(card => card.id === 'observational-vlog-sequence'));
  assert.ok(cards.some(card => card.id === 'motivated-transition-choice'));
  assert.ok(cards.every(card => !card.id.startsWith('eva-') && !card.id.startsWith('mengyang-action')));
  const inferred = selectEditorialKnowledge({ stage: 'direct', query: '选合适的手法', context: '采访的论点、证据镜头和反应镜头', limit: 1 });
  assert.equal(inferred[0].id, 'explanation-and-interview-structure');
  assert.equal(inferred[0].selectionBasis, 'context_keyword');
  const explicit = selectEditorialKnowledge({ stage: 'direct', query: '保留字幕、花字与现有字体', context: '旅行的日常Vlog，咖啡、雨天和街景', limit: 1 });
  assert.equal(explicit[0].id, 'captions-and-typography');
});

test('glossary covers real editing categories with conditions, local support boundaries and resolved sources', () => {
  const { terms } = JSON.parse(readFileSync(new URL('./glossary.json', import.meta.url), 'utf8'));
  assert.ok(terms.length >= 60 && terms.length <= 80);
  assert.ok(new Set(terms.map(term => term.category)).size >= 8);
  assert.equal(new Set(terms.map(term => term.id)).size, terms.length);
  const cards = JSON.parse(readFileSync(new URL('./cards.json', import.meta.url), 'utf8')).cards;
  for (const term of terms) {
    const card = cards.find(card => term.relatedCardIds.includes(card.id));
    const result = selectEditorialTerms({ stage: card.stages[0], query: term.name }).find(item => item.id === term.id);
    assert.ok(result, `Unretrievable term ${term.id}`);
    assert.ok(result.definition && result.appliesWhen.length && result.avoidWhen.length && result.support.boundary);
    assert.deepEqual(result.sources.map(source => source.id), term.sourceIds);
  }
});

test('glossary bilingual aliases reach the existing card API with truthful unsupported status', () => {
  const cards = selectEditorialKnowledge({ stage: 'fine_cut', query: 'waveform monitor', limit: 1 });
  assert.equal(cards[0].id, 'color-and-image-consistency');
  assert.equal(cards[0].selectionBasis, 'keyword');
  const [scope] = cards[0].relatedTerms;
  assert.equal(scope.name, '波形示波器');
  assert.equal(scope.support.status, 'unsupported');
  assert.equal(scope.definitionBasis, 'primary_sources');
  const vad = selectEditorialTerms({ stage: 'analyze', query: 'VAD' })[0];
  assert.equal(vad.id, 'vad');
  assert.equal(vad.support.status, 'unsupported');
  assert.match(vad.support.boundary, /低电平/);
  assert.equal(selectEditorialTerms({ stage: 'deliver', query: 'dBTP' })[0].support.status, 'unsupported');
});

test('glossary query is stage-scoped, bounded, token-aware and never dumped into default prompts', () => {
  assert.deepEqual(selectEditorialTerms({ stage: 'analyze', query: 'J–cut L_cut' }), []);
  assert.deepEqual(selectEditorialTerms({ stage: 'analyze', query: 'ASRANDOM invading' }), []);
  assert.deepEqual(selectEditorialTerms({ stage: 'direct' }), []);
  assert.ok(selectEditorialKnowledge({ stage: 'direct' }).every(card => card.relatedTerms.length === 0));
  const query = '字幕 标题 花字 蒙版 关键帧 插值 缓入缓出 不透明度 叠化 淡黑 J-cut L-cut 音效 配乐';
  const terms = selectEditorialTerms({ stage: 'fine_cut', query, limit: 999 });
  assert.equal(terms.length, 6);
  const cards = selectEditorialKnowledge({ stage: 'fine_cut', query, limit: 999 });
  const attached = cards.flatMap(card => card.relatedTerms);
  assert.ok(cards.every(card => card.relatedTerms.length <= 3));
  assert.ok(attached.length <= 6 && attached.length > 0);
  assert.equal(new Set(attached.map(term => term.id)).size, attached.length);
  assert.throws(() => selectEditorialTerms({ stage: 'auto', query }), RangeError);
  assert.throws(() => selectEditorialTerms({ stage: 'direct', query: null }), TypeError);
  assert.throws(() => selectEditorialTerms({ stage: 'direct', limit: Infinity }), TypeError);
});

test('glossary term and source copies cannot mutate future prompt retrieval', () => {
  const request = { stage: 'direct', query: 'J-cut L-cut' };
  const expected = selectEditorialTerms(request);
  const changed = selectEditorialTerms(request);
  changed[0].definition = 'changed'; changed[0].sources[0].url = 'https://invalid.example';
  assert.deepEqual(selectEditorialTerms(request), expected);
  const cards = selectEditorialKnowledge(request);
  cards.flatMap(card => card.relatedTerms)[0].support.status = 'available';
  assert.deepEqual(selectEditorialTerms(request), expected);
});
