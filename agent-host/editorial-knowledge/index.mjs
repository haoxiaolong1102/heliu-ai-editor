import { readFileSync } from 'node:fs';

export const EDITORIAL_STAGES = Object.freeze(['analyze', 'rough_cut', 'direct', 'fine_cut', 'deliver']);

const roles = Object.freeze({
  analyze: '素材分析：读取当前 revision、片段与素材元数据。给关键素材标注源区间和当前时间线区间，建立带证据的镜头表：谁在做什么、景别与注意点、动作起落及方向、可用的动作声或对白、这个镜头能交代什么。口播另标观点、重录、可疑停顿及相关证据。交接最强的内容、可用镜头、缺失的覆盖和判断边界，不写时间线。',
  rough_cut: '初剪：依据素材分析组织完整内容，剪除有证据的冗余停顿、口误、重复词与无声空段，保持句义连贯和自然呼吸。依据用户目的确定片长。说明最新时长、实际删改片段及待复核接缝。',
  direct: '剪辑导演：根据当前初剪、用户目标和可见证据判断片种、观众期待、情绪变化与信息顺序。考虑镜头组接、动作或视线连续性、节奏反差、原声或声音桥、文字或动效；按内容取舍，直接切和保留原画面也是有效手法。说明关键选择建立在什么可观察事实、为什么在这里、如何执行和回看。仅在真实备选能改变表达时说明取舍，不设效果数量配额。',
  fine_cut: '精剪：读取最新版本，落实用户批准的导演方案，核对语言和声音接缝、镜头重排、转场及包装，按需使用现有技能和素材。再次精剪以当前保留区间为准，恢复依据编辑历史和源余量。说明实际变更、证据及待复核项。',
  deliver: '交稿质检：回读最新时间线，检查时长、分辨率、声音、字幕范围和合成画面。区分实测与抽样局限。按用户明确要求准备封面、比例、发布文案或导出，核验真实结果。',
});

const commonGuidance = '专业知识卡是条件式建议，不是已完成检测或执行结果。开始每个阶段都要重新读取当前工程和 revision；原片 ASR 时间须映射到最新保留片段，不可直接当时间线时间。保留用户当前约束、已有人工修改和必要呼吸；不把全部无声判成垃圾，不以固定时长代替内容判断。工具必须在本轮真实可用；unsupported 能力不可冒充已执行，ASR 不能证明咳嗽、键盘声、音乐拍点或听感。建议、执行、回读验证分别留证；CAS 冲突不得强制覆盖。';

function assertStage(stage) {
  if (!EDITORIAL_STAGES.includes(stage)) throw new RangeError('Unknown editorial stage; expected analyze, rough_cut, direct, fine_cut or deliver');
}

function readData(file) {
  const data = JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
  if (data.schemaVersion !== 1) throw new Error(`Unsupported editorial knowledge schema: ${file}`);
  return data;
}

const sourceData = readData('./sources.json');
const cardData = readData('./cards.json');
const glossaryData = readData('./glossary.json');
const caseData = readData('./cases.json');
const sourcesById = new Map();
for (const source of sourceData.sources) {
  if (!source.id || sourcesById.has(source.id) || new URL(source.url).protocol !== 'https:') {
    throw new Error('Invalid or duplicate editorial source');
  }
  sourcesById.set(source.id, source);
}
const ids = new Set();
for (const card of cardData.cards) {
  if (!card.id || ids.has(card.id)) throw new Error('Invalid or duplicate editorial card');
  ids.add(card.id);
  for (const key of ['stages', 'sourceIds', 'sourceFacts', 'evidenceRequired', 'appliesWhen', 'counterexamples', 'recommendations', 'toolMapping', 'acceptanceChecks', 'keywords']) {
    if (!Array.isArray(card[key]) || card[key].length === 0) throw new Error(`Missing editorial card field: ${card.id}.${key}`);
  }
  if (card.exclusiveKeywords !== undefined && (!Array.isArray(card.exclusiveKeywords) || !card.exclusiveKeywords.length
    || card.exclusiveKeywords.some(keyword => typeof keyword !== 'string' || !keyword.trim()))) throw new Error(`Invalid specialized editorial card: ${card.id}`);
  card.stages.forEach(assertStage);
  for (const id of card.sourceIds) {
    if (!sourcesById.has(id)) throw new Error(`Unknown editorial source in ${card.id}`);
  }
  if (card.sourceFacts.some(fact => !card.sourceIds.includes(fact.sourceId))) throw new Error(`Unlinked editorial fact: ${card.id}`);
  for (const mapping of card.toolMapping) {
    if (!['available', 'partial', 'unsupported'].includes(mapping.status) || !mapping.boundary || !mapping.purpose) throw new Error(`Invalid tool mapping: ${card.id}`);
    if (mapping.status === 'unsupported' && (mapping.tool !== null || !mapping.capability)) throw new Error(`Unsupported capability must not name an executable tool: ${card.id}`);
    if (mapping.status !== 'unsupported' && typeof mapping.tool !== 'string') throw new Error(`Missing tool name: ${card.id}`);
  }
}

const cardsById = new Map(cardData.cards.map(card => [card.id, card]));
const caseIds = new Set();
for (const item of caseData.cases) {
  const source = sourcesById.get(item.sourceId);
  if (!item.id || caseIds.has(item.id) || !source?.license || !source?.publisher) {
    throw new Error(`Unattributed or duplicate editorial case: ${item.id}`);
  }
  caseIds.add(item.id);
  if (!item.title || !item.takeaway || item.evidenceType !== 'reference_frame_samples') {
    throw new Error(`Unverified editorial case: ${item.id}`);
  }
  for (const key of ['intents', 'keywords', 'appliesWhen', 'avoidWhen']) {
    if (!Array.isArray(item[key]) || !item[key].length || item[key].some(value => typeof value !== 'string' || !value.trim())) {
      throw new Error(`Invalid editorial case field: ${item.id}.${key}`);
    }
  }
  const rangePattern = /^\d{2}:[0-5]\d(?:–\d{2}:[0-5]\d)?$/u;
  if (!Array.isArray(item.observations) || !item.observations.length ||
    item.observations.some(({ range, fact }) => !rangePattern.test(range) || typeof fact !== 'string' || !fact.trim())) {
    throw new Error(`Invalid timecoded observation: ${item.id}`);
  }
}
const termIds = new Set();
for (const term of glossaryData.terms) {
  if (!term.id || termIds.has(term.id)) throw new Error('Invalid or duplicate editorial term');
  termIds.add(term.id);
  for (const key of ['name', 'category', 'definition']) {
    if (typeof term[key] !== 'string' || !term[key].trim()) throw new Error(`Missing editorial term field: ${term.id}.${key}`);
  }
  for (const key of ['aliases', 'appliesWhen', 'avoidWhen', 'relatedCardIds', 'sourceIds']) {
    if (!Array.isArray(term[key]) || !term[key].length || term[key].some(item => typeof item !== 'string' || !item.trim())) {
      throw new Error(`Invalid editorial term field: ${term.id}.${key}`);
    }
  }
  if (!['available', 'partial', 'unsupported'].includes(term.support?.status) || !term.support.boundary) throw new Error(`Missing editorial term support boundary: ${term.id}`);
  if (term.sourceIds.some(id => !sourcesById.has(id)) || term.relatedCardIds.some(id => !cardsById.has(id))) {
    throw new Error(`Unlinked editorial term: ${term.id}`);
  }
}

function normalized(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[‐‑–—_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function retrievalInput(stage, query, limit, cap) {
  assertStage(stage);
  if (typeof query !== 'string') throw new TypeError('Editorial query must be a string');
  if (!Number.isFinite(limit)) throw new TypeError('Editorial limit must be a finite number');
  return { needle: normalized(query.slice(0, 2000)), maximum: Math.max(1, Math.min(cap, Math.floor(limit))) };
}

function matchesTerm(needle, term) {
  const value = normalized(term);
  // ASCII aliases such as ASR, VAD and FPS are tokens, not arbitrary fragments
  // of filenames or other words. Chinese names can occur inside a sentence.
  if (/^[a-z0-9 ]+$/.test(value)) {
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`).test(needle);
  }
  return needle.includes(value);
}

function glossaryMatches(stage, needle, maximum) {
  if (!needle) return [];
  return glossaryData.terms.filter(term => term.relatedCardIds.some(id => cardsById.get(id).stages.includes(stage)))
    .map(term => ({ term, matchedAliases: [term.name, ...term.aliases].filter(alias => matchesTerm(needle, alias)) }))
    .filter(item => item.matchedAliases.length)
    .map(item => ({ ...item, score: Math.max(...item.matchedAliases.map(alias => normalized(alias).length)) + item.matchedAliases.length / 100 }))
    .sort((a, b) => b.score - a.score || a.term.id.localeCompare(b.term.id, 'en')).slice(0, maximum);
}

function termResult({ term, matchedAliases }) {
  return {
    ...term,
    definitionBasis: glossaryData.definitionBasis,
    usageBasis: glossaryData.usageBasis,
    supportBasis: glossaryData.supportBasis,
    matchedAliases,
    sources: term.sourceIds.map(id => sourcesById.get(id)),
  };
}

/** Small query-only glossary result; terminology never claims an executed capability. */
export function selectEditorialTerms({ stage, query = '', limit = 6 } = {}) {
  const { needle, maximum } = retrievalInput(stage, query, limit, 6);
  return structuredClone(glossaryMatches(stage, needle, maximum).map(termResult));
}

/** Offline case analogies. Unrelated requests get no filmmaking defaults. */
export function selectEditorialCases({ stage = 'direct', query = '', context = '', limit = 3 } = {}) {
  const { needle, maximum } = retrievalInput(stage, query, limit, 3);
  const { needle: contextNeedle } = retrievalInput(stage, context, 1, 1);
  if (stage !== 'direct') return [];
  return caseData.cases
    .map(item => ({
      item,
      intentTerms: item.intents.filter(term => matchesTerm(needle, term)),
      directTerms: item.keywords.filter(term => matchesTerm(needle, term)),
      contextTerms: [...item.intents, ...item.keywords].filter(term => matchesTerm(contextNeedle, term)),
    }))
    .filter(result => result.intentTerms.length || result.directTerms.length || result.contextTerms.length)
    .sort((left, right) => right.intentTerms.length - left.intentTerms.length ||
      right.directTerms.length - left.directTerms.length || right.contextTerms.length - left.contextTerms.length ||
      left.item.id.localeCompare(right.item.id, 'en'))
    .slice(0, maximum)
    .map(({ item, intentTerms, directTerms, contextTerms }) => structuredClone({
      ...item,
      source: sourcesById.get(item.sourceId),
      matchedTerms: [...new Set([...intentTerms, ...directTerms, ...contextTerms])],
      evidenceStatus: 'reference_only',
    }));
}

/** Chinese role instruction; does not retrieve project state or execute media tools. */
export function getEditorialRoleGuidance(role) {
  assertStage(role);
  return `${roles[role]}\n${commonGuidance}`;
}

/** Deterministic retrieval. Explicit user needs outrank supporting media findings. */
export function selectEditorialKnowledge({ stage, query = '', context = '', limit = 4 } = {}) {
  const { needle, maximum } = retrievalInput(stage, query, limit, 8);
  const { needle: contextNeedle } = retrievalInput(stage, context, 1, 1);
  const explicitlyEnabled = `${needle} ${contextNeedle}`;
  const explicitTerms = glossaryMatches(stage, needle, 6);
  const extraTerms = glossaryMatches(stage, contextNeedle, 6).filter(item => !explicitTerms.some(match => match.term.id === item.term.id));
  const terms = [...explicitTerms, ...extraTerms].slice(0, 6);
  const ranked = cardData.cards.filter(card => card.stages.includes(stage) && (
    !card.exclusiveKeywords || card.exclusiveKeywords.some(term => matchesTerm(explicitlyEnabled, term))
  )).map(card => {
    const matchedTerms = card.keywords.filter(term => matchesTerm(needle, term));
    const contextMatches = card.keywords.filter(term => matchesTerm(contextNeedle, term));
    const glossaryHits = terms.filter(item => item.term.relatedCardIds.includes(card.id));
    // Glossary aliases fill retrieval gaps without displacing a direct match
    // for a safety constraint such as "字幕不要改" or "继续剪当前版本".
    const glossaryScore = hits => Math.max(0, ...hits.filter(item => item.term.relatedCardIds.includes(card.id))
      .map(item => item.term.relatedCardIds[0] === card.id ? 0.5 : 0.25));
    return { card, matchedTerms, glossaryHits, score: matchedTerms.length || glossaryScore(explicitTerms),
      contextScore: contextMatches.length || glossaryScore(extraTerms) };
  });
  ranked.sort((left, right) => right.score - left.score || right.contextScore - left.contextScore
    || right.card.priority - left.card.priority || left.card.id.localeCompare(right.card.id, 'en'));
  const attached = new Set();
  return ranked.slice(0, maximum).map(({ card, matchedTerms, glossaryHits, score, contextScore }) => {
    // Keep the existing Card[] contract and prompt size: at most six terms
    // across a response, three per card, and no duplicates on shared cards.
    const relatedTerms = glossaryHits.filter(item => !attached.has(item.term.id)).slice(0, 3);
    relatedTerms.forEach(item => attached.add(item.term.id));
    return structuredClone({
      ...card,
      recommendationBasis: 'application_rule',
      evidenceStatus: 'required_not_verified',
      matchedTerms,
      relatedTerms: relatedTerms.map(termResult),
      selectionBasis: score ? 'keyword' : contextScore ? 'context_keyword' : 'stage_default',
      sources: card.sourceIds.map(id => sourcesById.get(id)),
    });
  });
}

export function getEditorialKnowledgeMetadata() {
  return {
    schemaVersion: 1,
    reviewedAt: sourceData.reviewedAt,
    stages: [...EDITORIAL_STAGES],
    cardCount: cardData.cards.length,
    sourceCount: sourcesById.size,
    termCount: glossaryData.terms.length,
    caseCount: caseData.cases.length,
    maxRelatedTerms: 6,
    maxTermsPerCard: 3,
    retrieval: 'local_keyword_stage_scoped',
    performsAnalysisOrExecution: false,
  };
}
