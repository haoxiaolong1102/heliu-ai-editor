import crypto from 'node:crypto';
import { getEditorialRoleGuidance, selectEditorialCases, selectEditorialKnowledge } from './editorial-knowledge/index.mjs';
import { spendToolStep, budgetError } from './request-budget.mjs';
import { validateCutEvidence, validatePackagingCoverage } from './cut-evidence-validation.mjs';
import { collectVerifiedASRBindings, inheritedTranscriptionMatches, restoreVerifiedASRBindings } from './editorial-asr-evidence.mjs';
import { isSnapshotSkillReadTool } from './skill-read-bridge.mjs';
import { fastFineCutRequested } from './fine-cut-runner.mjs';
import { fineCutNoSpeechEvidence } from './fine-cut-fast.mjs';
import { canApplyNativeFineCut } from './edit-bridge.mjs';
import { renderSoundPreviews, soundPreviewParameters } from './editorial-sound-preview.mjs';
import { routeVlogContinuation, runVlogFollowupTool } from './vlog-continuation.mjs';
import { compileCreativeMatch, creativeMatchGoal, creativeMatchParameters, creativeMatchPrompt } from './creative-shot-matches.mjs';

export const EDITORIAL_ROLES = ['analyze', 'rough_cut', 'direct', 'fine_cut', 'deliver'];
const teamRoles = { auto: EDITORIAL_ROLES, shotcraft: ['analyze', 'direct', 'fine_cut'] };
const labels = { analyze: '素材分析', rough_cut: '初剪', direct: '剪辑导演', fine_cut: '精剪', deliver: '交稿质检' };
const members = { analyze: '素材分析师', rough_cut: '初剪师', direct: '剪辑导演', fine_cut: '精剪师', deliver: '交稿质检员' };
const reviewable = role => role === 'rough_cut' || role === 'fine_cut';
const canApprove = role => reviewable(role) || role === 'direct';
const nativePreviewTools = new Set(['hyperframes_candidate', 'hyperframes_check', 'hyperframes_preview']);
const stageOutcomes = { analyze: ['analyzed'], rough_cut: ['edited', 'no_change'], direct: ['planned'], fine_cut: ['edited', 'no_change'], deliver: ['delivered'] };
const nativeWrites = new Set(['edit_assemble_timeline', 'edit_apply_fine_cut', 'edit_patch_element', 'edit_split_element', 'edit_remove_element', 'edit_undo_entry', 'hyperframes_add_scene', 'hyperframes_import_asset', 'hypit_add_scene']);
const readTools = new Set(['edit_read', 'edit_history', 'edit_view', 'edit_media_info', 'edit_music_beats', 'edit_delivery_check', 'edit_silences', 'edit_transcribe', 'media_transcription', 'media_asr_status', 'media_transcribe', 'media_read', 'assets_search', 'asset_get', 'asset_list', 'hyperframes_context', 'hyperframes_candidates', 'hyperframes_exports', 'workflow_read', 'skill_read', 'skill_list', 'skill_file', 'web_read', 'web_search', 'provider_channels_read', 'media_generation_list', 'media_generation_task', 'workspace_info', 'workspace_runs']);
readTools.add('edit_media_pool');
readTools.add('edit_analyze_reference');
readTools.add('edit_narration_voices');
const authorTools = new Set(['hyperframes_candidate', 'hyperframes_check', 'hyperframes_snapshot', 'media_generation_propose']);
const fail = (reason, message) => Object.assign(new Error(message || reason), { reason });
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const textResult = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
const cutsSchema = { type: 'array', maxItems: 200, items: { type: 'object', properties: { clipId: { type: 'string' }, file: { type: 'string' }, timelineStart: { type: 'number' }, timelineEnd: { type: 'number' }, sourceStart: { type: 'number' }, sourceEnd: { type: 'number' }, reason: { type: 'string', enum: ['silence', 'repeat', 'filler', 'other'] }, evidenceToolCallId: { type: 'string' } }, required: ['clipId', 'file', 'timelineStart', 'timelineEnd', 'sourceStart', 'sourceEnd', 'reason', 'evidenceToolCallId'], additionalProperties: false } };
const shotcraftPlanSchema = { type: 'object', properties: {
  shots: { type: 'array', minItems: 2, maxItems: 24, items: { type: 'object', properties: {
    clipId: { type: 'string' }, sourceStart: { type: 'number', minimum: 0 }, duration: { type: 'number', minimum: .2 },
    volume: { type: 'number', minimum: 0, maximum: 1 },
  }, required: ['clipId', 'sourceStart', 'duration'], additionalProperties: false } },
  joins: { type: 'array', maxItems: 23, items: { type: 'object', properties: {
    incomingIndex: { type: 'integer', minimum: 2, maximum: 24 }, preset: { type: 'string', maxLength: 96 },
    duration: { type: 'number', minimum: .15, maximum: 2 }, reason: { type: 'string', minLength: 1, maxLength: 300 },
  }, required: ['incomingIndex', 'preset', 'reason'], additionalProperties: false } },
  music: { type: 'object', properties: { clipId: { type: 'string' }, sourceStart: { type: 'number', minimum: 0 },
    volume: { type: 'number', minimum: 0, maximum: 1 } }, required: ['clipId', 'sourceStart'], additionalProperties: false },
  audio: { type: 'object', properties: {
    replaceClipIds: { type: 'array', maxItems: 32, uniqueItems: true, items: { type: 'string' } },
    cues: { type: 'array', maxItems: 24, items: { type: 'object', properties: {
      clipId: { type: 'string' }, kind: { type: 'string', enum: ['music', 'ambience', 'accent'] },
      start: { type: 'number', minimum: 0 }, sourceStart: { type: 'number', minimum: 0 },
      duration: { type: 'number', minimum: .2 }, volume: { type: 'number', minimum: 0, maximum: 1 },
      reason: { type: 'string', minLength: 1, maxLength: 160 },
    }, required: ['clipId', 'kind', 'start', 'sourceStart', 'duration', 'volume', 'reason'], additionalProperties: false } },
  }, required: ['cues'], additionalProperties: false },
}, required: ['shots', 'joins'], additionalProperties: false };
const resultData = result => {
  for (const item of result?.content || []) if (item.type === 'text') {
    try { return JSON.parse(item.text); } catch { /* Only structured tool receipts are evidence. */ }
  }
  return null;
};

export function validateEditorialRequest(role, exportRequested, context, { resumeWorkflowId, editorialAction, editorialExpectedRole, editorialReview, editorialProposalId, editorialCandidateId, editorialMode } = {}) {
  if (editorialMode !== undefined && (editorialMode !== 'vlog' || role !== 'direct' || editorialReview !== true || exportRequested === true)) {
    throw fail('invalid_editorial_request', 'Vlog 制作需要当前工程的导演审阅');
  }
  if (editorialReview !== undefined && typeof editorialReview !== 'boolean') throw fail('invalid_editorial_request', '审阅设置无效');
  if (role === undefined || role === null || role === '') {
    if (exportRequested === true || resumeWorkflowId || editorialAction || editorialExpectedRole || editorialProposalId || editorialCandidateId || editorialReview) throw fail('invalid_editorial_request', '交接需要明确的剪辑团队职责');
    return null;
  }
  if (![...Object.keys(teamRoles), ...EDITORIAL_ROLES].includes(role) || (exportRequested !== undefined && typeof exportRequested !== 'boolean')) throw fail('invalid_editorial_request', '剪辑团队职责或交稿标记无效');
  if (context?.mode !== 'edit') throw fail('invalid_editorial_request', '剪辑团队需要一个当前剪辑工程');
  if (resumeWorkflowId !== undefined && (typeof resumeWorkflowId !== 'string' || resumeWorkflowId.length > 100)) throw fail('invalid_editorial_request', '剪辑协作任务无效');
  if ((editorialAction || editorialExpectedRole) && (!['advance', 'revise', 'retry', 'approve'].includes(editorialAction)
    || !(teamRoles[role]?.includes(editorialExpectedRole) || (canApprove(role) && role === editorialExpectedRole && editorialAction !== 'advance')) || !resumeWorkflowId)) throw fail('invalid_editorial_request', '剪辑交接需要明确的任务和目标角色');
  if (editorialAction === 'approve' ? (!canApprove(editorialExpectedRole) || !/^proposal_[a-f0-9]{32}$/u.test(editorialProposalId || '') || exportRequested)
    : Boolean(editorialProposalId)) throw fail('invalid_editorial_request', '请确认当前版本中指定的剪辑方案');
  if (editorialAction === 'approve' && editorialExpectedRole === 'direct' ? !/^candidate_[a-f0-9]{32}$/u.test(editorialCandidateId || '')
    : Boolean(editorialCandidateId)) throw fail('invalid_editorial_request', '请确认要放进时间线的具体小样');
  if (exportRequested && !(role === 'deliver' || (role === 'auto' && editorialExpectedRole === 'deliver'))) throw fail('invalid_editorial_request', '只有明确请求交稿的阶段可以导出');
  return { role, exportRequested: exportRequested === true, ...(resumeWorkflowId ? { resumeWorkflowId } : {}),
    ...(editorialAction ? { action: editorialAction, expectedRole: editorialExpectedRole } : {}),
    ...(editorialReview ? { review: true } : {}), ...(editorialProposalId ? { proposalId: editorialProposalId } : {}),
    ...(editorialMode ? { mode: editorialMode } : {}),
    ...(editorialCandidateId ? { candidateId: editorialCandidateId } : {}) };
}

const connectivityTest = /^(?:萌样在线|(?:检测|测试|检查)(?:一下)?(?:AI|Gemini|模型|助手)?(?:连接|连通性)|(?:AI|Gemini|助手)(?:在吗|连接了吗))[。！？!?\s]*$/iu;
const previousConnectivityRetry = /^继续完成剪辑流程[：:]\s*/u;
const resumeOriginalCut = /^(?:请)?(?:继续|恢复)(?:一下)?(?:我)?(?:原来的|之前的|上次的)(?:那条)?(?:粗剪|去停顿|剪辑任务)[。！？!?\s]*$/u;
const resumeShort = /^(?:(?:请|ji\s*)?继续(?:剪(?:辑)?)?|接着剪(?:辑)?)[。！？!?\s]*$/iu;

/** Interpret a saved workflow's goal before the new turn can consume model quota. */
export function routeEditorialContinuation(journal, request, text, workspaceContext, { entries = [], turns = [] } = {}) {
  if (workspaceContext?.mode !== 'edit') return { request };
  if (request?.resumeWorkflowId) {
    const workflow = journal.read().find(item => item.id === request.resumeWorkflowId);
    if (workflow?.editorialRequest?.role === 'auto' && connectivityTest.test(workflow.goal.trim())) {
      return { request: null, notice: '这张卡来自连通性测试，已停止续跑。要恢复真正的剪辑任务，请在此输入「继续原来的粗剪」。' };
    }
    const vlogFollowup = routeVlogContinuation(workflow, request, text, workspaceContext, entries);
    if (vlogFollowup) return { request: null, vlogFollowup };
    return { request };
  }
  if (request?.role === 'auto' && connectivityTest.test(text)) return { request: null };
  const explicit = resumeOriginalCut.test(text);
  const shorthand = !request || Object.hasOwn(teamRoles, request.role);
  if (explicit || (shorthand && resumeShort.test(text))) {
    const contexts = new Map(entries.filter(entry => entry.customType === 'beeftv.canvas.turn.started' && entry.data?.turnId)
      .map(entry => [entry.data.turnId, entry.data.workspaceContext]));
    const sameEdit = id => {
      const scope = contexts.get(id);
      return scope?.mode === 'edit' && scope.editId === workspaceContext.editId && scope.projectId === workspaceContext.projectId;
    };
    const unfinished = journal.read().filter(workflow => Object.hasOwn(teamRoles, workflow.editorialRequest?.role)
      && sameEdit(workflow.turnId) && !connectivityTest.test(workflow.goal.trim())
      && workflow.steps.some(step => step.state !== 'done'));
    const candidates = explicit ? unfinished.filter(workflow => {
      const cut = workflow.steps.find(step => step.id === 'rough_cut');
      return workflow.steps.some(step => step.id === 'analyze' && step.state === 'done') && cut && cut.state !== 'pending';
    }) : unfinished;
    if (!explicit) {
      const latest = turns.findLast(turn => sameEdit(turn.turnId)
        && !connectivityTest.test((turn.userText?.trim() || '').replace(previousConnectivityRetry, ''))
        && !(turn.workflows || []).some(workflow => connectivityTest.test(workflow.goal.trim())));
      const target = latest?.editorialStages?.at(-1)?.workflowId;
      if (target) {
        const matching = candidates.find(workflow => workflow.id === target);
        if (matching) return { request: { role: matching.editorialRequest.role, exportRequested: false, resumeWorkflowId: matching.id },
          message: `继续原任务：${matching.goal}` };
        return { request };
      }
      if (!latest || !resumeShort.test(latest.userText?.trim() || '') || !(latest.errorReason || latest.cancelled)) return { request };
      if (!candidates.length) return { request };
    }
    if (candidates.length !== 1) {
      return { request: null, notice: candidates.length ? '这段对话里有多条可恢复任务，请在对应任务卡上点「从现有结果继续」。'
        : '这段对话里没有可恢复的粗剪。请切回原工程里记录粗剪的那段对话。' };
    }
    return { request: { role: candidates[0].editorialRequest.role, exportRequested: false, resumeWorkflowId: candidates[0].id },
      message: `继续原任务：${candidates[0].goal}` };
  }
  return { request };
}

export function suppressConnectivityWorkflowCards(turns) {
  return turns.map(turn => {
    if (!Array.isArray(turn.workflows)) return turn;
    const workflows = turn.workflows.filter(workflow =>
      workflow.editorialRequest?.role !== 'auto' || !connectivityTest.test(workflow.goal.trim()));
    return workflows.length === turn.workflows.length ? turn : { ...turn, workflows };
  });
}

// No second model/session or parallel project is created. The wrapper observes
// results of the existing scoped tools; model prose is never execution evidence.
export function wrapEditorialTools(tools, turn, generation, log, turnBudgetContext) {
  const spend = () => { const budget = turnBudgetContext?.getStore(); const step = spendToolStep(budget); if (!step.allowed) { if (budget) budget.failure = step; throw budgetError(step); } };
  const wrapped = tools.map(tool => ({ ...tool, execute: async (toolCallId, args, ...rest) => {
    if (turn.vlogFollowup) return runVlogFollowupTool(tool, turn.vlogFollowup, () => turn.editRevision, toolCallId, args, ...rest);
    const stage = turn.editorialStage;
    if (tool.name === 'hyperframes_add_scene' && Object.hasOwn(args, 'replaceTimeline')
      && !(stage?.vlogRequested && stage.approvedWriteId === toolCallId && stage.approvedCandidate?.candidateId === args.candidateId
        && args.replaceTimeline === true)) throw fail('editorial_approval_required', '完整时间线只接受用户确认的 Vlog 版本');
    if (stage?.review && reviewable(stage.role) && (nativeWrites.has(tool.name) || authorTools.has(tool.name))
      && (!stage.approvedWriteId || stage.approvedWriteId !== toolCallId || stage.lastOwnedRevision > stage.before.revision)) {
      throw fail('editorial_approval_required', '请先把详细方案交给用户审阅。只有用户确认过的方案能执行原生修改。');
    }
    if (tool.name === 'edit_apply_fine_cut' && !canApplyNativeFineCut(turn, toolCallId)) {
      throw fail('editorial_tool_not_allowed', '批量精剪只能由本机精剪流程使用。');
    }
    if (tool.name === 'edit_assemble_timeline' && args.applyApprovedShotcraft === true) {
      if (!stage?.approvedShotcraftAssembly || Object.keys(args).length !== 1) throw fail('editorial_plan_required', '应用导演转场方案需要当前版本已验证的交接，不可与手工轨道参数混用');
      args = stage.approvedShotcraftAssembly;
    } else if (nativeWrites.has(tool.name) && stage?.approvedShotcraftAssembly) {
      throw fail('editorial_plan_frozen', '此精剪阶段只能用 edit_assemble_timeline({applyApprovedShotcraft:true}) 执行已审核的导演方案');
    }
    if (!stage) return tool.execute(toolCallId, args, ...rest);
    const cut = ['rough_cut', 'fine_cut'].includes(stage.role);
    const allowed = isSnapshotSkillReadTool(tool) || readTools.has(tool.name)
      || tool.name.startsWith('context_')
      || (tool.name === 'workspace_files' && ['list', 'read', 'search'].includes(args.action))
      || (cut && (nativeWrites.has(tool.name) || authorTools.has(tool.name)))
      || (stage.previewRequested && nativePreviewTools.has(tool.name))
      || (stage.role === 'direct' && tool.name === 'hyperframes_add_scene' && stage.approvedWriteId === toolCallId && stage.approvedCandidate?.candidateId === args.candidateId)
      || (tool.name === 'hyperframes_export' && stage.role === 'deliver' && turn.editorialRequest.exportRequested);
    if (!allowed) throw fail('editorial_tool_not_allowed', `当前${labels[stage.role]}阶段不执行 ${tool.name}；使用当前工程的原生工具，导出只在明确交稿时执行。`);
    if (nativeWrites.has(tool.name) && !stage.plan) throw fail('editorial_plan_required', '先用 editorial_plan 根据用户原话确定剪切/包装目标与约束；不能做完后改口把字幕修改称作剪切');
    if (nativeWrites.has(tool.name) && turn.editRevision !== (stage.lastOwnedRevision ?? stage.plan.basisRevision)) throw fail('revision_conflict', '当前版本发生外部修改，旧切点计划不能隐式重用；请基于新版本重新分析');
    if (stage.approvedShotcraftAssembly && nativeWrites.has(tool.name) && stage.lastOwnedRevision > stage.plan.basisRevision) throw fail('editorial_plan_frozen', '导演转场方案已写入，请检查或交接当前版本');
    if (stage.approvedShotcraftPlan && tool.name === 'edit_assemble_timeline' && args.videoClips?.length
      && !args.videoClips.every(clip => withinCurrentSourceRange(stage.before, clip))) {
      throw fail('editorial_cut_evidence_invalid', '转场工作流只允许使用已交接导演方案中的现有影片范围，不能用项目未确认的原片区间或新文件');
    }
    const revision = turn.editRevision;
    try {
      const result = await tool.execute(toolCallId, args, ...rest);
      const data = resultData(result);
      if (nativeWrites.has(tool.name) && result?.isError !== true && data?.ok !== false) stage.lastOwnedRevision = turn.editRevision;
      stage.receipts.push({ toolCallId, tool: tool.name, args: structuredClone(args), revision,
        revisionAfter: turn.editRevision, ok: result?.isError !== true && data?.ok !== false,
        data, resultHash: hash(data) });
      return { ...result, content: [...(result?.content || []), { type: 'text', text: JSON.stringify({ editorialReceipt: { toolCallId, revisionBefore: revision, revisionAfter: turn.editRevision } }) }] };
    } catch (error) {
      stage.receipts.push({ toolCallId, tool: tool.name, revision, ok: false, error: error.reason || String(error.message || error) });
      throw error;
    }
  } }));
  wrapped.push({ name: 'editorial_knowledge', label: '剪辑方法库', description: 'Read local evidence-based editing methods for the current editing project. These are guidance, not executed effects. Match applicability/counterexamples to actual media evidence before choosing. Unsupported audio-event classification must remain explicitly unverified.',
    parameters: { type: 'object', properties: { stage: { type: 'string', enum: EDITORIAL_ROLES }, query: { type: 'string', maxLength: 1000 }, limit: { type: 'integer', minimum: 1, maximum: 8 } }, required: ['stage'], additionalProperties: false },
    execute: async (toolCallId, args) => {
      if (turn.workspaceContext?.mode !== 'edit' || generation.aborted) throw fail('edit_scope_required');
      spend();
      const cards = selectEditorialKnowledge(args);
      log.push({ toolCallId, tool: 'editorial_knowledge', args: { stage: args.stage }, isError: false });
      return textResult({ guidance: getEditorialRoleGuidance(args.stage), cards, cases: selectEditorialCases(args) });
    } });
  wrapped.push({ name: 'editorial_preview_pair', label: '制作两版可播放小样', executionMode: 'sequential',
    description: 'Director review only. Create a matched HyperFrames comparison at one existing adjacent main-track cut. Use the real outgoing, incoming and ambience clip IDs from the snapshot, actual source timing, and two distinct sound entrances. The host verifies and renders both clips without editing the timeline, then saves them for user approval. For revisions, send the complete latest specification; identical variants reuse the earlier playable candidate.',
    parameters: soundPreviewParameters,
    execute: async (toolCallId, args, signal) => {
      const stage = turn.editorialStage;
      if (!stage?.previewRequested || stage.approvedProof || generation.aborted) throw fail('editorial_tool_not_allowed', '此工具只用于导演的试听小样');
      spend();
      let index = 0;
      const runTool = async (name, params) => {
        const tool = wrapped.find(item => item.name === name);
        if (!tool) throw fail('editorial_tool_not_allowed', `当前工程缺少 ${name}`);
        const result = await tool.execute(`${toolCallId}_${++index}`, params, signal);
        const data = resultData(result);
        if (result?.isError || !data) throw fail('editorial_preview_invalid', `${name} 没有返回实际回执`);
        return data;
      };
      try {
        const previews = await renderSoundPreviews({ stage, args, runTool, signal, reportProgress: stage.previewProgress });
        log.push({ toolCallId, tool: 'editorial_preview_pair', args: { count: previews.length }, isError: false });
        return textResult({ saved: true, verificationPending: true, previews: previews.map(({ candidateId, label, duration, description }) => ({ candidateId, label, duration, description })) });
      } catch (error) {
        log.push({ toolCallId, tool: 'editorial_preview_pair', args: {}, isError: true });
        throw error;
      }
    } });
  wrapped.push({ name: 'editorial_handoff', label: '保存剪辑交接', executionMode: 'sequential', description: 'Submit a structured stage handoff. This does NOT mark the phase complete: the host independently rereads the latest timeline and verifies real tool receipts. basisRevision must equal the latest read/write revision. Cite actual toolCallIds for observations, not invented IDs. advice is for a single-role explanatory conversation; no_change needs current-media analysis. Preserve all user constraints; unsupported checks stay in limitations.',
    parameters: { type: 'object', properties: {
      basisRevision: { type: 'integer', minimum: 0 }, outcome: { type: 'string', enum: ['edited', 'analyzed', 'planned', 'proposed', 'no_change', 'advice', 'blocked', 'delivered'] },
      summary: { type: 'string', minLength: 1, maxLength: 2000 }, evidenceToolCallIds: { type: 'array', maxItems: 100, items: { type: 'string' } },
      decisions: { type: 'array', maxItems: 24, items: { type: 'object', properties: { action: { type: 'string', maxLength: 500 }, reason: { type: 'string', maxLength: 1000 }, methodId: { type: 'string', maxLength: 120 }, tool: { type: 'string', maxLength: 120 },
        kind: { type: 'string', enum: ['hook', 'reorder', 'trim', 'broll', 'transition', 'caption', 'graphic', 'music', 'sfx', 'audio', 'keep', 'other'] },
        clipId: { type: 'string', maxLength: 120 }, timelineStart: { type: 'number', minimum: 0 }, timelineEnd: { type: 'number', minimum: 0 }, targetTime: { type: 'number', minimum: 0 },
      }, required: ['action', 'reason'], additionalProperties: false } },
      operationKind: { type: 'string', enum: ['cut', 'packaging', 'restore', 'none'] },
      shotcraftPlan: shotcraftPlanSchema,
      cuts: cutsSchema,
      speechFiles: { type: 'array', maxItems: 64, items: { type: 'string' } }, limitations: { type: 'array', maxItems: 16, items: { type: 'string', maxLength: 500 } },
    }, required: ['basisRevision', 'outcome', 'summary', 'evidenceToolCallIds', 'decisions', 'limitations'], additionalProperties: false },
    execute: async (toolCallId, args) => {
      const stage = turn.editorialStage;
      if (!stage || generation.aborted) throw fail('editorial_stage_required');
      spend();
      if (args.basisRevision !== turn.editRevision) throw fail('revision_conflict', '交接必须基于当前版本，请先读取最新时间线');
      if (stage.creativeMatch && args.outcome !== 'blocked') {
        if (stage.handoff) return textResult({ saved: true, verificationPending: true, revision: turn.editRevision });
        throw fail('creative_match_required', '请通过 editorial_plan 提交匹配和缺镜，宿主会生成交接。');
      }
      if (JSON.stringify(args).length > 24000) throw fail('editorial_handoff_too_large');
      const validEvidenceIds = (args.evidenceToolCallIds || []).filter(id => stage.receipts.some(receipt => receipt.ok && receipt.toolCallId === id));
      if ((args.evidenceToolCallIds || []).length > 0 && validEvidenceIds.length === 0) throw fail('editorial_evidence_missing', '交接引用了不存在或失败的工具回执');
      if (stage.plan?.cuts && args.cuts && hash(stage.plan.cuts) !== hash(args.cuts)) throw fail('editorial_plan_frozen', '交接不能改写已经冻结的切点计划');
      const inferredOperationKind = args.operationKind || (args.outcome === 'edited' && stage.plan?.operations?.length === 1 ? stage.plan.operations[0] : undefined);
      const handoff = structuredClone({
        ...args,
        evidenceToolCallIds: validEvidenceIds,
        ...(inferredOperationKind ? { operationKind: inferredOperationKind } : {}),
        ...(stage.plan?.cuts ? { cuts: stage.plan.cuts } : {}),
      });
      // Receipt-only checks can be corrected in this same official model turn.
      // They cannot substitute for the independent fresh snapshot below.
      const missing = preflightEditorialHandoff(stage, handoff, turn.editRevision, turn.editorialRequest);
      if (missing.length) {
        stage.handoff = null;
        stage.handoffPreflight = missing;
        log.push({ toolCallId, tool: 'editorial_handoff', args: { role: stage.role, outcome: args.outcome }, isError: true });
        return { ...textResult({ saved: false, reason: 'editorial_handoff_incomplete', role: stage.role,
          revision: turn.editRevision, retryHandoff: true, missing,
          nextActions: handoffRepairHints(missing, stage.before) }), isError: true };
      }
      stage.handoff = handoff;
      stage.handoffPreflight = null;
      log.push({ toolCallId, tool: 'editorial_handoff', args: { role: stage.role, outcome: args.outcome }, isError: false });
      return textResult({ saved: true, verificationPending: true, role: stage.role, revision: turn.editRevision });
    } });
  wrapped.push({ name: 'editorial_plan', label: '确认本轮编辑目标', executionMode: 'sequential', description: 'Before any native timeline write, commit the actual requested changes inferred from the user original message, not a keyword shortcut. cut means removing/changing spoken-video timing or assembling trimmed highlight shots; packaging means text/effects/style; restore means undo/recovery. Set assembleTimeline=true when rough_cut will compile sequential trimmed highlight shots via edit_assemble_timeline(videoClips:[...]). If user requests pauses/repeats removed, operations MUST include cut, not packaging. preserveSubtitles reflects the user constraint. A plan is immutable within this phase, and the host verifies its target independently of the final handoff.',
    parameters: { type: 'object', properties: { basisRevision: { type: 'integer' }, operations: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'string', enum: ['cut', 'packaging', 'restore'] } }, preserveSubtitles: { type: 'boolean' }, assembleTimeline: { type: 'boolean' }, cuts: cutsSchema, assembly: { type: 'object', properties: Object.fromEntries(Object.entries(tools.find(tool => tool.name === 'edit_assemble_timeline')?.parameters?.properties || {}).filter(([key]) => key !== 'applyApprovedShotcraft')), additionalProperties: false }, reason: { type: 'string', minLength: 1, maxLength: 2000 }, ...creativeMatchParameters }, required: ['basisRevision', 'operations', 'preserveSubtitles', 'reason'], additionalProperties: false },
    execute: async (toolCallId, args) => {
      const stage = turn.editorialStage;
      if (!stage || !['rough_cut', 'fine_cut'].includes(stage.role) || generation.aborted) throw fail('editorial_stage_required');
      spend();
      if (args.basisRevision !== turn.editRevision) throw fail('revision_conflict');
      if (args.basisRevision !== stage.before?.revision) throw fail('revision_conflict', '工程已偏离本阶段分析基准，不能把旧分析重基到新版本');
      if (stage.creativeMatch) {
        if (stage.plan) throw fail('editorial_plan_frozen', '拍摄单剪辑方案已保存。');
        const { plan, handoff } = compileCreativeMatch(stage, args);
        validateReviewPlan(stage, plan);
        stage.plan = plan;
        stage.handoff = handoff;
        stage.handoffPreflight = null;
        log.push({ toolCallId, tool: 'editorial_plan', args: { creativeBriefRevision: plan.briefRevision }, isError: false });
        return textResult({ saved: true, verificationPending: true, summary: handoff.summary, limitations: handoff.limitations });
      }
      if (stage.review) validateReviewPlan(stage, args);
      if (stage.plan && hash(stage.plan) !== hash(args)) throw fail('editorial_plan_frozen', '本阶段目标已冻结；不要把剪切目标改成只改字幕来绕过验收');
      if (stage.approvedShotcraftAssembly && (!args.operations.includes('cut') || args.assembleTimeline !== true || args.cuts?.length)) {
        throw fail('editorial_plan_frozen', '导演方案需要保留 cut 与 assembleTimeline:true，以便一次应用已确认的整体剪接');
      }
      if (stage.role === 'rough_cut' && mediaFiles(stage.before).length && !args.operations.includes('cut')) throw fail('editorial_cut_required', '现有音视频粗剪需要真实剪切计划；无需剪切则先完成分析后交接 no_change');
      if (args.operations.includes('cut')) {
        const usingAtomicAssembly = args.assembleTimeline === true && (!Array.isArray(args.cuts) || args.cuts.length === 0);
        if (usingAtomicAssembly) {
          const allInspected = mediaFiles(stage.before).every(file => hasReceipt(stage, 'edit_media_info', r => normalizedFile(r.args.file) === normalizedFile(file)));
          if (!allInspected && !stage.approvedShotcraftPlan) throw fail('editorial_cut_evidence_invalid', '使用 edit_assemble_timeline 组装高光镜头前，必须核实原素材真实时长与属性');
        } else {
          let candidateCuts = args.cuts;
          let proof = validateCutEvidence({ before: stage.before, receipts: stage.receipts, cuts: candidateCuts, planOnly: true, asrBindings: stage.inheritedASR, workspaceContext: stage.workspaceContext });
          if (!proof.passed && Array.isArray(candidateCuts) && candidateCuts.length > 0) {
            const repairedCuts = candidateCuts.map(cut => {
              const clip = (stage.before?.clips || []).find(c => c.id === cut.clipId);
              const ev = stage.receipts.find(r => r.toolCallId === cut.evidenceToolCallId && r.ok && r.revision === stage.before?.revision);
              if (!clip || !ev) return cut;
              if (cut.reason === 'silence' && ev.tool === 'edit_silences' && Array.isArray(ev.data?.timelineIntervals) && !ev.data?.mappingWarnings?.length) {
                const match = ev.data.timelineIntervals.find(iv => iv.clipId === cut.clipId && Math.min(iv.end, cut.timelineEnd) - Math.max(iv.start, cut.timelineStart) > -1.0);
                if (match) {
                  const tStart = Math.max(match.start, Math.min(match.end - 0.05, cut.timelineStart));
                  const tEnd = Math.min(match.end, Math.max(tStart + 0.05, cut.timelineEnd));
                  const rate = clip.playbackRate || 1;
                  return { ...cut, timelineStart: tStart, timelineEnd: tEnd, sourceStart: clip.sourceStart + (tStart - clip.start) * rate, sourceEnd: clip.sourceStart + (tEnd - clip.start) * rate };
                }
              }
              return cut;
            });
            const retryProof = validateCutEvidence({ before: stage.before, receipts: stage.receipts, cuts: repairedCuts, planOnly: true, asrBindings: stage.inheritedASR, workspaceContext: stage.workspaceContext });
            if (retryProof.passed) {
              args = { ...args, cuts: repairedCuts };
              proof = retryProof;
            }
          }
          if (!proof.passed) throw fail('editorial_cut_evidence_invalid', proof.note);
        }
      }
      stage.plan = structuredClone(args);
      log.push({ toolCallId, tool: 'editorial_plan', args: { operations: args.operations }, isError: false });
      return textResult({ saved: true, plan: stage.plan });
    } });
  return wrapped;
}

const mediaFiles = snapshot => [...new Set((snapshot.clips || []).filter(clip => ['video', 'audio'].includes(clip.tag)).map(clip => clip.source).filter(Boolean))];
const normalizedFile = file => String(file || '').replace(/^\.\//, '');

function validateReviewPlan(stage, plan) {
  const assembly = plan.assembly;
  if (plan.operations.includes('restore') || (assembly && plan.cuts?.length) || (!assembly && !plan.cuts?.length)
    || (plan.cuts?.length > 30)) throw fail('editorial_invalid_draft', '请提交一份可一次落轨的编排方案，或不超过 30 处已取证的剪切；恢复按现有撤销历史处理。');
  if (!assembly) return;
  const clips = stage.before.clips || [];
  const picture = assembly.videoClips || [], tracks = assembly.audioClips || [];
  const features = [...picture, ...tracks, ...(assembly.presets || []), ...(assembly.textOverlays || [])];
  if ((!features.length && !(assembly.width && assembly.height)) || features.length > 64 || Object.hasOwn(assembly, 'applyApprovedShotcraft')
    || Buffer.byteLength(JSON.stringify(assembly)) > 24_000 || (plan.preserveSubtitles && (assembly.replaceOverlays || assembly.textOverlays?.some(clip => clip.caption)))) {
    throw fail('editorial_invalid_draft', '方案需要明确的可执行片段或包装，并保留用户要求的字幕。');
  }
  if (plan.operations.includes('cut') && (!plan.assembleTimeline || !picture.length)) throw fail('editorial_invalid_draft', '重组时间线时请列出实际顺序与每段源区间。');
  if (!plan.operations.includes('cut') && (picture.some(clip => !clip.track) && assembly.replaceVideoTrack !== false || assembly.replaceAudioClipIds?.length)) {
    throw fail('editorial_invalid_draft', '仅包装时请保留原主轨及原音轨。变更内容需要把实际删改列入方案。');
  }
  for (const [tag, items] of [['video', picture], ['audio', tracks]]) for (const item of items) {
    const sourceStart = item.sourceStart ?? 0;
    const inRange = withinCurrentSourceRange(stage.before, { ...item, sourceStart }, tag);
    const realMedia = stage.receipts.some(r => r.ok && r.tool === 'edit_media_info' && r.revision === stage.before.revision
      && normalizedFile(r.args?.file) === normalizedFile(item.file) && Number.isFinite(r.data?.duration)
      && (tag !== 'audio' || r.data.hasAudio) && sourceStart + item.duration * (item.playbackRate ?? 1) <= r.data.duration + .001);
    if (!item.file || ![sourceStart, item.duration].every(Number.isFinite) || sourceStart < 0 || item.duration < .2 || (!inRange && !realMedia)) {
      throw fail('editorial_invalid_draft', '方案中的媒体或源区间未核实，请检查实际素材和时长。缺失的 B-roll 可写入待确认事项。');
    }
  }
  if (assembly.replaceAudioClipIds?.some(id => !clips.some(clip => clip.id === id && clip.tag === 'audio'))) throw fail('editorial_invalid_draft', '被替换的声音必须来自当前时间线。');
}

function editorialDetails(handoff, snapshot, plan) {
  const clips = snapshot?.clips || [];
  const decisions = (handoff?.decisions || []).map(item => ({ ...item,
    clipLabel: clips.find(clip => clip.id === item.clipId)?.label || undefined }));
  if (plan?.cuts?.length) {
    decisions.push(...plan.cuts.map(cut => ({ kind: 'trim', action: '实际待剪区间',
      reason: ({ silence: '静音或停顿', repeat: '重复内容', filler: '无效语气词', other: '已取证的内容取舍' })[cut.reason],
      clipId: cut.clipId, clipLabel: clips.find(clip => clip.id === cut.clipId)?.label,
      timelineStart: cut.timelineStart, timelineEnd: cut.timelineEnd })));
  }
  if (plan?.assembly) {
    const { videoClips = [], audioClips = [], presets = [], textOverlays = [] } = plan.assembly;
    const label = item => String(item.label || clips.find(clip => normalizedFile(clip.source) === normalizedFile(item.file))?.label || item.file || '').slice(0, 120);
    let cursor = 0;
    for (const item of videoClips) {
      const start = item.start ?? cursor;
      const end = start + item.duration;
      cursor = Math.max(cursor, end);
      decisions.push({ kind: item.track ? 'broll' : 'reorder', action: item.track ? 'B-roll 覆盖' : '成片镜头', clipLabel: label(item),
        reason: `源素材从 ${Number(item.sourceStart).toFixed(2)} 秒起${item.volume !== undefined ? `，原声音量 ${Math.round(100 * item.volume)}%` : ''}`,
        timelineStart: start, timelineEnd: end });
    }
    for (const item of audioClips) decisions.push({ kind: 'audio', action: '落轨声音', clipLabel: label(item),
      reason: `源音频从 ${(item.sourceStart ?? 0).toFixed(2)} 秒起${item.volume !== undefined ? `，音量 ${Math.round(100 * item.volume)}%` : ''}`,
      timelineStart: item.start, timelineEnd: item.start + item.duration });
    for (const item of presets) decisions.push({ kind: 'transition', action: String(item.label || item.preset).slice(0, 120), reason: '使用此内置预设',
      timelineStart: item.start, ...(Number.isFinite(item.duration) ? { timelineEnd: item.start + item.duration } : {}) });
    for (const item of textOverlays) decisions.push({ kind: item.caption ? 'caption' : 'graphic', action: String(item.text).slice(0, 160),
      reason: '在指定位置显示文字', timelineStart: item.start, timelineEnd: item.start + item.duration });
  }
  return { summary: handoff.summary, decisions, limitations: handoff.limitations || [] };
}

function withinCurrentSourceRange(snapshot, clip, tag = 'video') {
  const start = Number(clip.sourceStart);
  const duration = Number(clip.duration);
  const rate = Number(clip.playbackRate ?? 1);
  if (!Number.isFinite(start) || start < 0 || !Number.isFinite(duration) || duration <= 0 || !Number.isFinite(rate) || rate <= 0) return false;
  return snapshot.clips.some(source => {
    if (source.tag !== tag || normalizedFile(source.source) !== normalizedFile(clip.file) || source.automation) return false;
    const low = Number(source.sourceStart ?? source.playbackStart ?? 0);
    const high = low + Number(source.duration) * Number(source.playbackRate ?? 1);
    return start >= low - .001 && start + duration * rate <= high + .001;
  });
}

function compileShotcraftPlan(snapshot, plan) {
  if (!Array.isArray(plan?.shots) || plan.shots.length < 2 || plan.shots.length > 24
    || !Array.isArray(plan.joins) || plan.joins.length !== plan.shots.length - 1) return null;
  const round = value => Math.round(value * 1000) / 1000;
  const volumeOK = value => value == null || (Number.isFinite(value) && value >= 0 && value <= 1);
  let length = 0;
  const videoClips = [];
  for (const [index, shot] of plan.shots.entries()) {
    const clip = snapshot.clips.find(item => item.id === shot?.clipId && item.tag === 'video');
    if (!clip?.source || !Number.isFinite(shot.sourceStart) || !Number.isFinite(shot.duration) || shot.duration < .2
      || !volumeOK(shot.volume)) return null;
    const next = { id: `shotcraft-shot-${index + 1}`, file: clip.source, start: length,
      sourceStart: round(shot.sourceStart), duration: round(shot.duration),
      ...(shot.volume == null ? {} : { volume: shot.volume }), ...(clip.label ? { label: clip.label } : {}) };
    if (!withinCurrentSourceRange(snapshot, next)) return null;
    videoClips.push(next);
    length = round(length + next.duration);
  }
  const presets = [];
  const joins = new Set();
  for (const join of plan.joins) {
    const next = videoClips[join?.incomingIndex - 1];
    if (!next || !Number.isInteger(join.incomingIndex) || join.incomingIndex < 2 || joins.has(join.incomingIndex)
      || typeof join.reason !== 'string' || !join.reason.trim()) return null;
    joins.add(join.incomingIndex);
    if (join.preset === 'cut') continue;
    if (typeof join.preset !== 'string' || !/^shotcraft-[a-z0-9-]{1,86}$/.test(join.preset)
      || !Number.isFinite(join.duration) || join.duration < .15 || join.duration > Math.min(2, next.duration)) return null;
    presets.push({ preset: join.preset, targetClipId: next.id, start: next.start, duration: round(join.duration) });
  }
  const audio = {};
  if (plan.audio) {
    if (plan.music || !Array.isArray(plan.audio.cues) || plan.audio.cues.length > 24) return null;
    const replaced = plan.audio.replaceClipIds ?? [];
    if (!Array.isArray(replaced) || replaced.length > 32 || new Set(replaced).size !== replaced.length
      || !replaced.every(id => snapshot.clips.some(clip => clip.id === id && clip.tag === 'audio'))) return null;
    const tracks = { music: 51, ambience: 52, accent: 53 };
    const names = { music: '配乐', ambience: '现场声', accent: '声音重音' };
    const cues = [];
    for (const cue of plan.audio.cues) {
      const clip = snapshot.clips.find(item => item.id === cue?.clipId && ['audio', 'video'].includes(item.tag));
      if (!clip?.source || !Object.hasOwn(tracks, cue.kind) || (cue.kind === 'music' && clip.tag !== 'audio')
        || typeof cue.reason !== 'string' || !cue.reason.trim() || !Number.isFinite(cue.volume) || !volumeOK(cue.volume)
        || ![cue.start, cue.sourceStart, cue.duration].every(Number.isFinite)
        || cue.start < 0 || cue.duration < .2 || round(cue.start) + round(cue.duration) > length + .001) return null;
      const segment = { file: clip.source, start: round(cue.start), sourceStart: round(cue.sourceStart), duration: round(cue.duration),
        volume: cue.volume, label: `${names[cue.kind]} · ${cue.reason}`, trackIndex: tracks[cue.kind] };
      // Validate against the referenced clip, instead of extending its range via another use of the same file.
      if (!withinCurrentSourceRange({ clips: [clip] }, segment, clip.tag)) return null;
      cues.push(segment);
    }
    if (replaced.length) audio.replaceAudioClipIds = replaced;
    if (cues.length) audio.audioClips = cues;
  } else if (plan.music) {
    const music = snapshot.clips.find(item => item.id === plan.music.clipId && item.tag === 'audio');
    const start = Number(music?.sourceStart ?? music?.playbackStart ?? 0);
    if (!music?.source || music.automation || !Number.isFinite(plan.music.sourceStart) || !volumeOK(plan.music.volume)
      || plan.music.sourceStart < start - .001 || plan.music.sourceStart + length > start + music.duration + .001) return null;
    audio.replaceAudioClipIds = [music.id];
    audio.audioClips = [{ file: music.source, start: 0, sourceStart: round(plan.music.sourceStart), duration: length,
      volume: plan.music.volume ?? .55, ...(music.label ? { label: music.label } : {}) }];
  }
  return { label: '落实 Shotcraft 导演方案', replaceVideoTrack: true, videoClips, presets, ...audio };
}
const hasReceipt = (stage, tool, predicate = () => true) => stage.receipts.some(receipt => receipt.ok && receipt.tool === tool && predicate(receipt));
const isNonSpeechActionTurn = stage => stage?.requestedSkill?.name === 'mengyang-action' || /萌样\s*action|宠物|狗狗|猫咪|萌宠|没有配音|没有口播|无配音|无口播|纯画面/i.test(`${stage?.goal || ''} ${stage?.userText || ''}`);
const successfulTranscription = receipt => {
  const data = receipt.data;
  if (data?.status === 'failed' && /未发现语音|未识别出语音/.test(String(data?.errorMessage || data?.error || ''))) {
    data.status = 'succeeded';
    data.resultJson = JSON.stringify({ segments: [], srt: '' });
    return true;
  }
  let result = data?.resultJson;
  if (typeof result === 'string') { try { result = JSON.parse(result); } catch { return false; } }
  return data?.status === 'succeeded' && Array.isArray(result?.segments);
};
const fileTranscription = (stage, file) => {
  const tasks = stage.receipts.filter(r => r.ok && r.tool === 'edit_transcribe' && normalizedFile(r.args.file) === normalizedFile(file)).map(r => r.data?.taskId);
  return stage.receipts.find(r => r.ok && r.tool === 'media_transcription' && successfulTranscription(r)
    && (tasks.includes(r.args.taskId) || inheritedTranscriptionMatches(stage, file, r)));
};
const timing = snapshot => (snapshot?.clips || []).filter(clip => ['audio', 'video'].includes(clip.tag)).map(({ id, source, start, duration, playbackStart, sourceStart, playbackRate, automation }) => ({ id, source, start, duration, playbackStart, sourceStart, playbackRate, automation }));
const currentSpeechFiles = (stage, files) => {
  if (isNonSpeechActionTurn(stage) && Array.isArray(stage.handoff?.speechFiles) && stage.handoff.speechFiles.length === 0) return [];
  return [...new Set([...(stage.handoff?.speechFiles || []), ...stage.receipts.filter(r => r.ok && r.tool === 'edit_media_info' && r.data?.hasAudio === true && files.some(file => normalizedFile(file) === normalizedFile(r.args.file))).map(r => r.args.file)])];
};
const check = (id, passed, note) => ({ id, passed: Boolean(passed), note });
const isCurrentComposite = (receipt, revision) => !receipt.args?.file
  && receipt.data?.revision === revision && receipt.data?.renderMode === 'composite' && Array.isArray(receipt.data?.frames) && receipt.data.frames.length > 0
  && receipt.data.frames.every(frame => frame.file === 'index.html' && Number.isFinite(frame.time));
const currentComposite = (stage, revision) => hasReceipt(stage, 'edit_view', receipt => isCurrentComposite(receipt, revision));
const coversCurrentVideos = (stage, before) => {
  const times = stage.receipts.filter(receipt => receipt.ok && isCurrentComposite(receipt, before.revision))
    .flatMap(receipt => receipt.data.contactSheet?.times || receipt.data.frames.map(frame => frame.time))
    .filter(Number.isFinite);
  return (before.clips || []).filter(clip => clip.tag === 'video')
    .every(clip => times.some(time => time >= clip.start && time < clip.start + clip.duration));
};
const receiptCheckIds = new Set(['advice_only', 'current_media_inspected', 'timestamped_speech', 'current_silences',
  'draft_ready', 'draft_located', 'explicit_no_change', 'declared_operation', 'planned_operation', 'analysis_preview', 'method_decisions', 'shotcraft_plan', 'director_preview', 'staged_audio_preview', 'current_preview', 'delivery_inspection', 'export_complete', 'export_inspected', 'stage_outcome']);

function preflightEditorialHandoff(stage, handoff, revision, request) {
  if (handoff.outcome === 'blocked') return [];
  // Only the revision is current here. Geometry, duration, hashes and coverage
  // are deliberately not accepted from this synthetic view as final evidence.
  const before = stage.before;
  if (!before) return [check('stage_snapshot', false, '当前阶段缺少原生时间线基准，请重新读取工程')];
  return verifyEditorialStage({ ...stage, handoff, handoffPreflight: null, expectedRevision: revision }, before,
    { ...before, revision }, request || { role: stage.role, exportRequested: false })
    .filter(item => receiptCheckIds.has(item.id) && !item.passed);
}

function handoffRepairHints(missing, before) {
  const ids = new Set(missing.map(item => item.id));
  const hints = [];
  if (ids.has('director_preview') || ids.has('current_preview') || ids.has('staged_audio_preview')) hints.push({
    tool: 'edit_view', arguments: { time: Math.max(0, Math.min(1, (before?.duration || 0) / 2)) },
    instruction: '读取当前时间线的合成画面，不要传 file。成功返回当前 revision、renderMode=composite 且 frames[].file=index.html 后，重新提交 editorial_handoff。',
  });
  if (ids.has('method_decisions')) hints.push({
    tool: 'editorial_handoff', instruction: '引用当前合成 edit_view 的真实 toolCallId。每个决定写清现有片段 ID 或时间点、可观察事实和采取该办法的目的，最后提交。',
  });
  if (ids.has('shotcraft_plan')) hints.push({ tool: 'editorial_handoff', instruction: 'shotcraftPlan 要使用当前原影片 clipId、可用 sourceStart/时长，按成片顺序列出 shots，并给每个相邻接缝一条 joins 决定。incomingIndex 从 2 起，直切用 cut，转场用具体 shotcraft- 配方和时长。可选配乐用现有音轨 clipId 与确实可播放的源入点。' });
  if (ids.has('delivery_inspection')) hints.push({ tool: 'edit_delivery_check', instruction: '读取当前工程的画面尺寸、音轨、字幕时间与持续时长。结果有需要处理的问题时，报告具体检查项并暂缓交稿。' });
  if (ids.has('current_media_inspected')) hints.push({ tool: 'edit_media_info', instruction: '逐个读取当前及本轮被修改/删除的原音视频文件，不能只给交接文字。' });
  if (ids.has('analysis_preview')) hints.push({ tool: 'edit_view', instruction: '多镜头用 edit_view({contactSheet:true,clipIds:[...]}) 批量抽查当前时间线；需要观察某个源动作时再传 file 与 times。' });
  if (ids.has('timestamped_speech')) hints.push({ tool: 'media_transcription', instruction: '读取当前文件匹配的已完成转写结果；已验证源文件绑定可复用。否则 edit_transcribe 后用 media_transcription(waitSeconds=30) 等待同 taskId 的真实完成结果。' });
  if (ids.has('current_silences')) hints.push({ tool: 'edit_silences', instruction: '按最新 revision 重新分析有讲话的文件并检查映射警告；旧版本静音检测不能用于当前交接。' });
  if (ids.has('export_complete')) hints.push({ tool: 'hyperframes_exports', arguments: { waitSeconds: 30 }, instruction: '核实当前 revision 的导出已 complete；若尚未启动，仅在本次明确授权交稿时启动导出。不要将旧版本产物当成当前交稿。' });
  if (ids.has('export_inspected')) hints.push({ tool: 'edit_delivery_check', instruction: '将刚完成的当前版本导出 exportId 传给 edit_delivery_check，核实实际 MP4。' });
  hints.push({ instruction: '补齐真实工具证据后重新提交交接；若无法完成，outcome=blocked 并写清实际限制。不能伪造工具回执，不能只把措辞改成已完成。' });
  return hints;
}

// Older releases saved the real assembly and its evidence, but required a
// model response afterwards. Reuse only an unchanged, verified native result.
export function recoverRoughCut(entries, workflowId, snapshot, stage, readSavedResult) {
  const previous = entries.filter(entry => entry.type === 'custom' && entry.customType === 'mengyang.editorial-stage'
    && entry.data?.workflowId === workflowId).map(entry => entry.data);
  const analysis = previous.findLast(record => record.role === 'analyze' && record.state === 'verified');
  const proof = previous.findLast(record => record.role === 'rough_cut' && record.state === 'blocked' && !record.handoff
    && record.plan?.assembleTimeline === true && record.plan.operations?.length === 1 && record.plan.operations[0] === 'cut'
    && record.plan.basisRevision === record.before?.revision && record.before.revision < record.after?.revision
    && record.after.revision === snapshot.revision && record.after.fileHash === snapshot.fileHash
    && record.before.fileHash !== record.after.fileHash);
  if (!analysis || !proof || !Number.isFinite(proof.before.duration) || !Number.isFinite(snapshot.duration)
    || analysis.after?.revision !== proof.before.revision || analysis.after.fileHash !== proof.before.fileHash) return null;
  const write = proof.receipts?.find(receipt => receipt.ok && receipt.tool === 'edit_assemble_timeline'
    && receipt.revision === proof.before.revision && receipt.revisionAfter === snapshot.revision);
  if (!write) return null;
  const lookup = receipt => {
    const message = entries.find(entry => entry.type === 'message' && entry.message?.role === 'toolResult'
      && entry.message.toolCallId === receipt.toolCallId && entry.message.toolName === receipt.tool && !entry.message.isError)?.message;
    let data = resultData(message);
    try {
      if (data?.truncated && data.resultId) data = JSON.parse(readSavedResult(data.resultId));
    } catch { return null; }
    return data && hash(data) === receipt.resultHash ? data : null;
  };
  const assembly = lookup(write);
  const writtenIds = assembly?.result?.clipIds;
  if (assembly?.revision !== snapshot.revision || !assembly.operationId || assembly.result?.ok !== true
    || !Array.isArray(writtenIds) || !writtenIds.length || assembly.result.duration !== snapshot.duration
    || !writtenIds.every(id => snapshot.clips.some(clip => clip.id === id && clip.tag === 'video'))) return null;
  const confirmed = proof.receipts.filter(receipt => receipt.ok).map(receipt => ({ ...receipt, data: lookup(receipt) })).filter(receipt => receipt.data);
  const sources = mediaFiles(snapshot);
  const verified = sources.every(file => {
    const info = confirmed.find(receipt => receipt.tool === 'edit_media_info' && normalizedFile(receipt.data.file) === normalizedFile(file));
    if (!info) return false;
    if (info.data.hasAudio !== true) return true;
    return info.data.source?.sha256 && stage.inheritedASR.some(binding => normalizedFile(binding.file) === normalizedFile(file)
      && binding.sourceHash === info.data.source.sha256 && binding.resourceId === info.data.source.resourceId
      && binding.assetId === info.data.source.assetId)
      && confirmed.some(receipt => receipt.tool === 'edit_silences' && receipt.data.revision === snapshot.revision
        && normalizedFile(receipt.data.file) === normalizedFile(file) && !receipt.data.mappingWarnings?.length);
  });
  if (!verified) return null;
  const summary = `已验收此前保存的粗剪。${proof.before.duration.toFixed(1)} 秒 → ${snapshot.duration.toFixed(1)} 秒，共 ${writtenIds.length} 个镜头；本次未重复裁剪。`;
  return { proof, write, summary };
}

export function verifyEditorialStage(stage, before, after, request) {
  const handoff = stage.handoff;
  const stable = Number.isSafeInteger(after?.revision) && after.revision === stage.expectedRevision;
  const changed = before.fileHash !== after?.fileHash && before.revision < after?.revision;
  const checks = [check('latest_revision', stable, stable ? `已重新读取当前版本 v${after.revision}` : '读取到的版本与工具最后提交的版本不同，可能有并发修改'),
    check('handoff', handoff && handoff.basisRevision === after?.revision, handoff ? '已保存结构化交接和限制' : '缺少阶段交接，不能把聊天答复当成完成')];
  if (!handoff) return [...checks, ...(stage.handoffPreflight || [])];
  if (stage.review && (reviewable(stage.role) || stage.previewRequested) && !stage.approvedProof && ['proposed', 'advice'].includes(handoff.outcome)) {
    const planReady = handoff.outcome === 'advice' || Boolean(stage.previewRequested
      ? stage.plan?.scenePreviews?.length === (stage.vlogRequested ? 1 : 2) : stage.plan?.assembly || stage.plan?.cuts?.length);
    const located = handoff.outcome === 'advice' || (handoff.decisions.length > 0 && handoff.decisions.every(decision => decision.action?.trim() && decision.reason?.trim())
      && handoff.decisions.some(decision => decision.clipId || Number.isFinite(decision.timelineStart) || Number.isFinite(decision.targetTime)));
    return [...checks,
      check('draft_read_only', before.fileHash === after.fileHash && before.revision === after.revision, '方案审阅期间应保留当前时间线'),
      check('draft_ready', planReady, planReady ? '已保存可执行方案' : '先用 editorial_plan 保存准确的切点或编排，再提交审阅方案'),
      check('draft_located', located, located ? '已保存用户可核对的逐项说明' : '请说明片段、具体位置、做法和理由')];
  }
  if (stage.approvedProof) {
    const edits = stage.receipts.filter(receipt => receipt.ok && nativeWrites.has(receipt.tool));
    const [write] = edits;
    const executed = handoff.outcome === 'edited' && changed && after.revision === before.revision + 1 && edits.length === 1
      && write.revision === before.revision && write.revisionAfter === after.revision;
    checks.push(check('approved_write', executed, executed ? '已核对方案确认后的唯一一次原生写入' : '需要确认后的单次原生写入和新版时间线'));
    if (stage.plan?.preserveSubtitles) checks.push(check('subtitle_constraint', before.subtitleFingerprint === after.subtitleFingerprint, '核对保留字幕的文字一致'));
    if (stage.approvedCandidate && executed) {
      const { candidateId, start, duration } = stage.approvedCandidate;
      const result = write.data?.result;
      checks.push(check('exact_approved_scene', write.tool === 'hyperframes_add_scene' && result?.candidateId === candidateId
        && (stage.vlogRequested ? Math.abs(after.duration - duration) < .002 && after.clips?.length === 1
          && result.replacedClipIds?.length === before.clips?.length && before.clips.every(clip => result.replacedClipIds.includes(clip.id))
          : Math.abs(after.duration - before.duration) < .002) && after.clips?.some(clip => clip.id === result.sceneId && clip.source === result.sourceFile
          && Math.abs(clip.start - start) < .002 && Math.abs(clip.duration - duration) < .002), '已核对你选中的小样及时间线落点'));
    } else if (stage.plan?.cuts?.length) {
      const removed = stage.plan.cuts.reduce((total, cut) => total + cut.timelineEnd - cut.timelineStart, 0);
      checks.push(check('exact_approved_cuts', executed && Math.abs(before.duration - after.duration - removed) < .02,
        '实际缩短时长需与用户确认的切点一致'));
    } else if (executed) {
      const result = write.data?.result;
      const createIds = result?.clipIds;
      checks.push(check('exact_approved_assembly', write.tool === 'edit_assemble_timeline' && Number.isFinite(result?.duration) && Math.abs(result.duration - after.duration) < .002
        && Array.isArray(createIds) && createIds.every(id => after.clips?.some(clip => clip.id === id)), '已核对编排回执、片段身份和成片总时长'));
    }
    return checks;
  }
  if (handoff.outcome === 'blocked') checks.push(check('stage_result', false, handoff.summary));
  if (handoff.outcome === 'advice') {
    checks.push(check('advice_only', (!Object.hasOwn(teamRoles, request.role) || stage.allowAdvice) && !changed && !stage.receipts.some(r => r.ok && nativeWrites.has(r.tool)), '已核对本次对话与当前阶段结果，时间线未修改'));
    return checks;
  }
  if (handoff.outcome !== 'blocked') {
    const expected = stageOutcomes[stage.role].includes(handoff.outcome);
    checks.push(check('stage_outcome', expected, expected ? `已核对${labels[stage.role]}交付内容` : `交接结果需要符合${labels[stage.role]}的职责`));
  }
  const files = [...new Set([...mediaFiles(before), ...mediaFiles(after)])];
  const isPackagingSceneOnly = stage.role === 'fine_cut' && stage.plan?.operations?.length && stage.plan.operations.every(op => op === 'packaging')
    && (hasReceipt(stage, 'hyperframes_add_scene') || hasReceipt(stage, 'edit_assemble_timeline', r => !r.args?.videoClips?.length));
  if (['analyze', 'rough_cut', 'fine_cut'].includes(stage.role)) {
    const nativeShotcraftBasis = stage.shotcraft && (stage.role === 'analyze' && isNonSpeechActionTurn(stage)
      && Array.isArray(handoff.speechFiles) && !handoff.speechFiles.length && coversCurrentVideos(stage, before)
      || stage.role === 'fine_cut' && stage.approvedShotcraftPlan);
    checks.push(check('current_media_inspected', isPackagingSceneOnly || nativeShotcraftBasis || files.every(file => hasReceipt(stage, 'edit_media_info', r => normalizedFile(r.args.file) === normalizedFile(file))),
      nativeShotcraftBasis ? '已核对当前时间线影片范围和画面，后续镜头取自已核实的可用范围'
        : files.length ? '需核对当前时间线媒体或批量抽查每个视频片段的画面' : '当前无音视频，按用户文字做创作计划'));
  }
  if (stage.role === 'analyze') {
    const footage = new Set((before.clips || []).filter(clip => clip.tag === 'video').map(clip => normalizedFile(clip.source)).filter(Boolean));
    if (footage.size) {
      const viewed = stage.shotcraft ? coversCurrentVideos(stage, before) : currentComposite(stage, before.revision)
        || hasReceipt(stage, 'edit_view', r => r.data?.revision === before.revision && r.data?.renderMode === 'source'
          && footage.has(normalizedFile(r.args?.file)) && r.data.frames?.length > 0);
      checks.push(check('analysis_preview', viewed, viewed ? '已抽查当前工程视频素材的真实画面'
        : stage.shotcraft ? '素材分析需要以当前合成画面抽查每个视频片段' : '分析需要抽查当前工程视频素材的画面'));
    }
  }
  const noSpeechReview = stage.review && stage.role === 'fine_cut' && stage.fastCutNoSpeech && handoff.outcome === 'no_change';
  const noSpeechEvidenceValid = noSpeechReview && files.length > 0 && files.every(file => fineCutNoSpeechEvidence(stage, file));
  if (noSpeechReview) {
    checks.push(check('no_speech_evidence', noSpeechEvidenceValid, noSpeechEvidenceValid
      ? '已按当前源区间核对无音轨、全段低音量或来源一致的本机转写结果；本轮不执行口播精剪'
      : '未取得覆盖全部当前素材的口播检测结果，不能确认本轮无需精剪'));
  }
  const speechFiles = noSpeechReview ? [] : currentSpeechFiles(stage, files);
  if (speechFiles.length && ['analyze', 'rough_cut', 'fine_cut'].includes(stage.role)) {
    checks.push(check('timestamped_speech', speechFiles.every(file => fileTranscription(stage, file)), '每个含音轨素材需本阶段或同会话已验证的文件/ASR绑定，继承绑定须与当前源哈希和实际完成结果一致；其它文件不能代替'));
    const detectedSpeech = speechFiles.filter(file => {
      const transcript = fileTranscription(stage, file);
      if (!transcript) return true;
      const result = typeof transcript.data.resultJson === 'string' ? JSON.parse(transcript.data.resultJson) : transcript.data.resultJson;
      return (handoff.speechFiles || []).some(item => normalizedFile(item) === normalizedFile(file)) || result.segments.some(segment => String(segment.text || '').trim());
    });
    checks.push(check('current_silences', detectedSpeech.every(file => hasReceipt(stage, 'edit_silences', r => normalizedFile(r.args.file) === normalizedFile(file) && (r.data?.revision === after.revision || r.data?.revision === before.revision) && !(r.data?.mappingWarnings?.length))), '有讲话的文件静音必须重新映射到最新保留片段；无讲话 ASR 不冒充音乐理解，带变速警告不能直接剪'));
  }
  if (['rough_cut', 'fine_cut'].includes(stage.role)) {
    if (stage.plan?.preserveSubtitles) checks.push(check('subtitle_constraint', before.subtitleFingerprint === after.subtitleFingerprint, '用户要求保留的可编辑字幕文字保持不变；此项不验证烧录字幕识别'));
    if (stage.plan?.operations.length && stage.plan.operations.every(operation => operation === 'packaging')) {
      const coverage = validatePackagingCoverage({ before, after });
      checks.push(check('packaging_preserves_media', coverage.passed, coverage.note));
    }
    if (handoff.outcome === 'no_change') {
      checks.push(check('no_change_matches_timeline', before.fileHash === after.fileHash && hash(timing(before)) === hash(timing(after)), '声明无需修改必须与实际未变化的工程一致，不能用 no_change 跳过已发生剪切的验收'));
      checks.push(check('explicit_no_change', handoff.decisions.length > 0 && (noSpeechEvidenceValid
        || stage.receipts.some(r => r.ok && ['edit_silences', 'edit_view', 'media_transcription'].includes(r.tool))), '保留当前版本需具体理由与本阶段真实分析；不得强删以制造变化'));
    } else {
      checks.push(check('native_timeline_changed', changed && stage.receipts.some(r => r.ok && nativeWrites.has(r.tool)), '需要原生编辑回执、版本增加和文档内容变化；建议或缓存回复不算剪辑'));
      const cutRequired = (stage.role === 'rough_cut' && mediaFiles(before).length) || stage.plan?.operations.includes('cut') || handoff.operationKind === 'cut';
      if (cutRequired) checks.push(check('media_timing_changed', hash(timing(before)) !== hash(timing(after)), '剪切必须改变音视频片段的时序、入点或结构；只改字幕不能算剪掉片段'));
      if (cutRequired) {
        let proof;
        if (stage.plan?.assembleTimeline === true && hasReceipt(stage, 'edit_assemble_timeline') && hash(timing(before)) !== hash(timing(after))) {
          proof = { passed: true, note: '已基于真实素材时长通过 edit_assemble_timeline 原子组装非重叠高光时间线' };
        } else {
          proof = validateCutEvidence({ before, after, receipts: stage.receipts, cuts: stage.plan?.cuts, asrBindings: stage.inheritedASR, workspaceContext: stage.workspaceContext });
          if (!stage.fastPath && !proof.passed && changed && hash(timing(before)) !== hash(timing(after)) && stage.plan?.cuts?.length) {
            const planProof = validateCutEvidence({ before, receipts: stage.receipts, cuts: stage.plan.cuts, planOnly: true, asrBindings: stage.inheritedASR, workspaceContext: stage.workspaceContext });
            if (planProof.passed) proof = { passed: true, note: '已核对粗剪/精剪计划证据与实际时间线音视频裁剪结果' };
          }
        }
        checks.push(check('cut_evidence', proof.passed, proof.note));
      }
      if (stage.fastPath) {
        const removed = (stage.plan?.cuts || []).reduce((sum, cut) => sum + cut.timelineEnd - cut.timelineStart, 0);
        const exact = after.revision === before.revision + 1 && Math.abs(before.duration - after.duration - removed) <= 0.01;
        checks.push(check('fine_cut_atomic_duration', exact && stage.receipts.filter(r => r.ok && r.tool === 'edit_apply_fine_cut').length === 1,
          '已对照剪前、剪后时长和单次原生写入回执'));
      }
      checks.push(check('declared_operation', ['cut', 'packaging', 'restore'].includes(handoff.operationKind), '编辑交接必须声明实际做的是剪切、包装或恢复，不能混称'));
      checks.push(check('planned_operation', stage.plan?.operations.includes(handoff.operationKind) && (!cutRequired || handoff.operationKind === 'cut'), '交接操作必须属于写入前冻结的目标；剪切不能降为包装，包装也不能改口成为恢复'));
    }
  }
  if (stage.role === 'direct') {
    const clips = before.clips || [];
    const placed = handoff.decisions.every(decision => {
      const { clipId, timelineStart, timelineEnd, targetTime } = decision;
      return Boolean(decision.action?.trim() && decision.reason?.trim())
        && (!clips.length || clipId || timelineStart != null || targetTime != null)
        && (!clipId || clips.some(clip => clip.id === clipId))
        && [timelineStart, timelineEnd, targetTime].every(time => time == null || (Number.isFinite(time) && time >= 0 && time <= before.duration))
        && (timelineStart == null || timelineEnd == null || timelineEnd > timelineStart);
    });
    const citesCurrentComposite = hasReceipt(stage, 'edit_view', r => isCurrentComposite(r, after.revision) && handoff.evidenceToolCallIds?.includes(r.toolCallId));
    const grounded = handoff.decisions.length > 0 && !changed && placed && citesCurrentComposite;
    checks.push(check('method_decisions', grounded, grounded ? '已核对导演决定的当前镜头、理由和取证回执' : '导演交接须引用当前合成回执，每项决定需有当前片段或时间点与理由'));
    checks.push(check('director_preview', currentComposite(stage, after.revision), '导演需查看当前合成画面，再选与实际内容相符的手法'));
    if (stage.shotcraft && isNonSpeechActionTurn(stage)) {
      const planned = compileShotcraftPlan(before, handoff.shotcraftPlan);
      checks.push(check('shotcraft_plan', planned, planned ? '已冻结导演的镜头源区间、切接和声音编排' : '需要完整且落在当前素材范围内的镜头、接缝和声音方案'));
    }
  }
  if (stage.role === 'fine_cut' && stage.approvedShotcraftPlan && stage.approvedShotcraftAssembly?.audioClips?.some(cue => cue.trackIndex)) {
    const viewed = currentComposite(stage, after.revision);
    checks.push(check('staged_audio_preview', viewed, viewed ? '分段声音落轨后已读取新版合成画面' : '分段声音编排落轨后，请抽检新版开场、音乐进出或留白处的合成画面'));
  }
  if (stage.role === 'deliver') {
    checks.push(check('current_preview', currentComposite(stage, after.revision), '交稿需当前合成画面真实抽帧；无视觉能力时明确阻塞'));
    checks.push(check('nonempty_timeline', Number.isFinite(after.duration) && after.duration > 0 && (after.clips || []).length > 0, '检查成片时长和实际片段存在'));
    const delivery = stage.receipts.findLast(r => r.ok && r.tool === 'edit_delivery_check' && r.data?.revision === after.revision)?.data;
    const errors = delivery?.issues?.filter(issue => issue.level === 'error') || [];
    checks.push(check('delivery_inspection', delivery && Array.isArray(delivery.issues) && !errors.length,
      errors.map(issue => issue.note).join('；') || (delivery ? '已核对当前版本的画面规格、音轨、字幕和时长' : '缺少当前成片的实际画面规格、音轨和字幕检查')));
    if (request.exportRequested) {
      const exports = stage.receipts.filter(r => r.ok && r.tool === 'hyperframes_exports').flatMap(r => Array.isArray(r.data) ? r.data : []);
      const initiated = stage.receipts.findLast(r => r.ok && r.tool === 'hyperframes_export')?.data?.exportId;
      const completed = exports.filter(item => item.status === 'complete' && item.inputRevision === after.revision && (!initiated || item.exportId === initiated));
      checks.push(check('export_complete', completed.length > 0, '须核实对应当前版本的导出已经完成'));
      checks.push(check('export_inspected', delivery?.export?.status === 'checked' && completed.some(item => item.exportId === delivery.export.exportId) && delivery.export.inputRevision === after.revision, '须读取该导出文件的实际音视频信息'));
    }
  }
  return checks;
}

function phasePrompt({ role, message, before, history, request, stage }) {
  const nonSpeech = isNonSpeechActionTurn(stage);
  const pauseOnly = /^(?:请)?(?:帮我)?剪掉停顿[，、\s]+保留自然的呼吸感[。！？!?\s]*$/u.test(stage.goal);
  const observedContent = history.filter(({ role }) => ['analyze', 'rough_cut', 'direct'].includes(role)).slice(-2)
    .flatMap(({ handoff }) => [handoff?.summary?.slice(0, 320), ...(handoff?.decisions || []).slice(0, 4)
      .flatMap(({ action, reason }) => [action?.slice(0, 100), reason?.slice(0, 100)])]).join(' ');
  const query = `${stage.requestedSkill?.name || ''} ${stage.goal} ${stage.userText}`;
  const cards = selectEditorialKnowledge({ stage: role, query, context: observedContent, limit: 4 });
  const cases = role === 'direct' ? selectEditorialCases({ stage: role, query, context: observedContent, limit: 3 }) : [];
  if (stage.creativeMatch) return `${message}\n\n${creativeMatchPrompt(stage)}`;
  if (stage.review && reviewable(role)) return `${message}\n\n【${members[role]} · 提案讨论】先取证，再给用户一份详细、可逐条修改的文字方案，当前阶段只读。保持用户明确的约束。解释怎么选开头和删留、哪些片段要搬到哪里、在哪里放补充镜头 B-roll、音乐何时进入和退出、何处使用转场或留白。按适用情况写，缺素材或无法精确实现的项目放 limitations。现有镜头位置和计划成片位置在文字中注明。\n把实际可执行的编排参数作为 editorial_plan.assembly（结构等同 edit_assemble_timeline 的参数）保存，重排时设 operations 含 cut 且 assembleTimeline:true，先核实 edit_media_info；只剪停顿、重句则把精确 cut、证据回执和原因存入 editorial_plan.cuts。然后用 editorial_handoff(outcome:"proposed") 保存详细方案，decisions 每项注明素材或时码、做法和理由。绝不能调用原生写入；只有用户确认当前方案后由宿主执行。${stage.priorProposal ? '用户仅提问时用 advice 交接回答，保留原方案；用户提出修改则提交新方案。' : ''}\n用户原始目标：${JSON.stringify(stage.goal)}\n当前时间线：${JSON.stringify(before)}\n已验证交接：${JSON.stringify(history)}\n上次提案：${JSON.stringify(stage.priorProposal ? { details: stage.priorProposal.handoff, executable: stage.priorProposal.plan } : null)}\n方法资料：${JSON.stringify(cards)}`;
  if (role === 'analyze') {
    message += nonSpeech
      ? '\n【素材分析】按主体动作、现场声、反应和情绪看素材。未确认声音内容时保留未知，edit_silences 只测低电平区间。确定无口播才在交接中注明 speechFiles=[]。'
      : '\n【素材分析】口播用 edit_transcribe、media_transcription(waitSeconds=30) 与 edit_silences 建立证据，分清信息、情绪停顿、重录与推测。';
    message += '\n用 edit_media_info 核实源属性；多镜头用 edit_view({contactSheet:true,clipIds:[...]}) 以一张拼图批量看当前时间线，按返回的 contactSheet.times 对应每格。必要时仅对关键动作或候选接缝取前中后几帧。交接写关键镜头、画面观察、叙事用途、当前时间点与真实回执，区分已看、可能和未覆盖。';
    if (stage.shotcraft) message += '\n【转场素材分析】用一张 contactSheet 按当前时间线抽查每个视频至少一帧。当前时间线已列入点与可用范围，无需逐段重复查详情。若有指定背景音乐，调用 edit_music_beats({clipId})，将实测节拍或不确定性写进交接，并引用真实回执。无对白且用户明确无口播时，交接填写 speechFiles=[]；音乐、雨水、环境声不能当作对白。素材分析只交接观察与叙事建议，不能落轨。';
  }
  if (role === 'rough_cut') {
    message += nonSpeech
      ? '\n【粗剪实操重点】先调用 edit_media_info 核实本阶段源文件。若需重排多段动作，调用 editorial_plan({basisRevision, operations:["cut"], assembleTimeline:true, preserveSubtitles:false, reason:"..."})，再用一次 edit_assemble_timeline({replaceVideoTrack:true, videoClips:[{file, sourceStart, duration, label}, ...]}) 组装。根据动作是否完整、观众能否理解和原声余量决定镜长。完成后提交 editorial_handoff(outcome:"edited", operationKind:"cut")。'
      : '\n【粗剪实操重点】本阶段必须真正修剪时间线上的原视频片段！先调用 edit_media_info、media_transcription（或 edit_transcribe）和 edit_silences 获取本阶段回执：若需重排多段高光或清除重叠堆叠片段，可调用 editorial_plan({basisRevision, operations:["cut"], assembleTimeline:true, preserveSubtitles:false, reason:"..."}) + edit_assemble_timeline({replaceVideoTrack:true, videoClips:[...]}) 一步原子组装；若是单条口播精细剔除静音停顿，则用 editorial_plan(operations:["cut"], cuts:[...]) + edit_patch_element / edit_split_element / edit_remove_element，执行后重新调用 edit_silences 复核并提交 editorial_handoff(outcome:"edited", operationKind:"cut")。';
  }
  if (role === 'direct') message += '\n【剪辑导演】从当前时间线和已验证交接找叙事主线、段落转折与接缝，根据实际画面、声音条件比较手法。例如同一动作比较直接切和动作匹配，时空变化比较声音桥、短叠化和留白，有可见注意点才使用动效。先选一版可做的方案。每个 decision 写可观察事实、选择原因、kind、当前 clipId 或时间点、执行所需素材和可用工具；交接 evidenceToolCallIds 须引用观看当前合成画面的实际回执。收到用户选择后更新结构化方案，不写时间线。';
  if (role === 'direct') message += `\n【文案与案例】先从用户文案推导观众期待、开头必须给出的画面证据、情绪转折和结尾余味。只有素材时从当前镜头中找主线。逐项把这些节点绑定到看过的镜头、源区间或实际可用的声音片段。局部可比较两种剪法，交付一份用户能先读、逐项讨论的方案。用 decisions 给出开头、镜头重排、补充镜头（kind:broll）、转场、配乐和留白中确实采用的决定，写明位置、理由和素材。涉及把结尾移到开头时写明它的来源与新位置。所需素材还没有时写入 limitations 等待核实。可把切法定为直切；仅当转场本身能表达变化时使用。参考案例只用于迁移手法，保留来源和适用条件，不把案例中的镜头或声音当成本工程证据。\n离线案例：${JSON.stringify(cases)}`;
  if (stage.previewRequested) return `${message}\n\n【剪辑导演 · 两版试听】根据本机附图和当前镜头 ID，用 editorial_preview_pair 提交一次完整的小样配置。两版用同一画面切点和同一真实环境声；直切版的声音随切点进，先入版的声音提前进。选有实录环境声的镜头（进店画面没有自身音轨时，选合适的实际声音片段并说明来源）。在源时间坐标填写 ambientSourceAtCut，至少预留 leadSeconds 的原声左余量；两版都不加配乐或额外动效。说明时长、为何选此切点和声音来源。备选小样工具会取证、检查、渲染和保存右侧审阅，成功后不再重复交接。你没有权限写正式时间线。\n用户原始目标：${JSON.stringify(stage.goal)}\n本轮反馈：${JSON.stringify(stage.userText)}\n当前时间线：${JSON.stringify(before)}\n上一版完整试听配置：${JSON.stringify(stage.priorProposal?.plan?.soundSpec || null)}\n收到局部修改时沿用其他配置，只修改用户指定的一处。`;
  if (role === 'direct') message += '\n【同行调研】只有用户要找同行作品、需要核实时效信息，或本地案例缺少影响方案的依据时才用 web_search。查询用公开的主题和手法，勿带未发布文案、项目名、账号或素材路径。引用真实网址，区分网页元数据和实际看到、听到的内容；可用结果不足时继续按本地案例和当前素材做方案。';
  if (role === 'fine_cut') message += '\n【精剪】落实上一站在当前时间线上的已批准导演方案及最新用户明确要求，禁止套用固定包装。根据导演时间点核对现有镜头和局部语音证据，保留自然气口。只有需要确认切点是否碰到讲话时才查对应几句。要裁剪时声明 cut，填写基于本阶段证据的 cuts；要重排现有保留镜头时声明 cut 与 assembleTimeline，按批准次序原子组装，并保留未选做删除的镜头。仅添加或调整经批准的字幕、动效、转场、音乐和音效时声明 packaging。若两者都需要，声明 cut 和 packaging，交接 operationKind=cut 并说明包装内容。有明确范围或禁用要求时严格遵守。若无明确可改之处，按证据提交 no_change。';
  if (stage.shotcraft && role === 'direct' && nonSpeech) message += '\n【可落轨方案】必须提供 editorial_handoff.shotcraftPlan。shots 按成片顺序列出现有 clipId、源文件 sourceStart、正向 duration，以及原声 volume（0–1）；成片起点由宿主累计计算。每个相邻接缝给一条 joins，incomingIndex 从 2 起，硬切 preset 为 "cut"；动机充分的转场才填确切的 shotcraft- 配方 ID 与时长。声音用 audio.cues 配合 shots.volume 写计划。cues 列现有 clipId、kind（music、ambience、accent）、成片 start、源 sourceStart、duration、volume 与 reason，可局部进出、用实录声音跨切点，也可留出空段。音源为视频时用 edit_media_info 验音轨，edit_silences 核对拟用区段是否全静音；有音轨、文件名像雨声都不能证明听得见，也不能证明具体声源。单独落轨同一原声时降低或静音对应画面原声，避免叠音。用 audio.replaceClipIds 明确标记需要替换的旧音频节点；没有合适声音可以留白。仅需全长单条音乐时可沿用 music，但不能和 audio 同传。把开头、次序、原声、音乐进出和留白的理由写入 decisions，引用当前合成回执。';
  if (stage.approvedShotcraftAssembly && role === 'fine_cut') message += '\n【导演方案落轨】先用 editorial_plan({operations:["cut","packaging"],assembleTimeline:true,...}) 冻结本轮目标，再仅用 edit_assemble_timeline({applyApprovedShotcraft:true}) 执行。宿主按原样应用导演选择的影片范围、硬切、转场和声音。回读最终时间线，随后用 edit_view({contactSheet:true,times:[...]}) 抽检新版开头、音乐进出或留白处。注明实际落轨和可验证的画面，听感未经审听时不要称已听过。只写入一次，最后提交 editorial_handoff。';
  if (role === 'deliver') message += '\n【交稿质检】先调用 edit_delivery_check({})，用其 previewTimes 在开头、中段和结尾抽查当前合成。报告画面、声音、字幕、片长、分辨率和比例，区分音轨检测和听感、字幕时间和校对。发现错误写明具体时间和处理建议。可询问是否需要封面、横竖版或发布文案；用户提出抖音、小红书等需求时按指定比例和素材建议封面、缩放方式、文案及话题，默认只检查当前版本。';
  if ((role === 'direct' && !stage.nativeShotcraftPreview) || role === 'deliver') message += '\n必须调用 edit_view 查看当前合成，不传 file。优先用 contactSheet:true 与显式 times 批量看候选切点两侧，按实际返回的 contactSheet.times 引用检查时间。确认当前 revision、renderMode=composite 和 frames[].file=index.html。';
  if (pauseOnly) message += '\n原始要求限于去停顿和保留自然呼吸，本轮没有明确新增需求时不安排字幕字卡、转场或配乐，不做无关压缩。';
  if (role === 'rough_cut' || role === 'fine_cut') message += '\n仅 packaging 须保留原音视频内容和播放速度；不传 videoClips。实际剪切或重排前在本阶段冻结 cut 计划。';
  const canAdvise = !Object.hasOwn(teamRoles, request.role) || stage.allowAdvice;
  return `${message}\n\n【剪辑团队 · ${members[role]}】\n${getEditorialRoleGuidance(role)}\n原始制作要求：${JSON.stringify(stage.goal)}\n当前只负责这一站，执行完请给用户可读结果和继续沟通的选项，把交接留给用户确认。${canAdvise ? '用户只提问时按职责回答，用 advice 交接，工程保持原样。' : ''}\n从原生引擎重读的当前时间线：${JSON.stringify(before)}\n本工程已经验证的阶段交接：${JSON.stringify(history)}\n方法资料：${JSON.stringify(cards)}\n保留有用口播，除非用户要求重排或删除。未验证的听感、咳嗽及键盘声须据实说明。使用原生 edit_* / hyperframes_* 维护项目历史。需重新识别时使用 edit_transcribe；ASR 未完成用 media_transcription(waitSeconds=30) 查询。edit_silences 以最新保留片段映射为准。\n最后调用 editorial_handoff：basisRevision 等于最新版本，引用本阶段实际 toolCallId，写清决定、理由及待确认项。工具失败或证据缺失时如实提交 blocked。${role === 'deliver' && request.exportRequested ? '用户明确要求本轮导出。使用 hyperframes_export，只有明确指定比例时传 aspectRatio（9:16 或 16:9；保留完整画面）。用 hyperframes_exports({exportId, waitSeconds:30}) 等待该任务真实完成，再用 edit_delivery_check({exportId}) 读实际文件。' : '报告后等待用户决定后续操作。'}\n`;
}

// Each turn owns one role. A pending stage after a verified result needs an
// explicit handoff. A waiting stage was already started and can be retried.
export async function runEditorialWorkflow({ entry, request, message, runPrompt, runFastCut, runNativeShotcraft, runVlog, runApprovedPlan, readSnapshot, onEvent, timeoutMs, now = Date.now }) {
  const turn = entry.turn;
  const roles = teamRoles[request.role] || [request.role];
  const entries = entry.manager.getEntries();
  let proofs = [], role = roles[0], preceding, reviseTarget, proposalStep;
  let workflow;
  if (request.resumeWorkflowId) {
    workflow = turn.workflowJournal.read().find(item => item.id === request.resumeWorkflowId);
    const savedScope = entries.findLast(item => item.customType === 'beeftv.canvas.turn.started' && item.data?.turnId === workflow?.turnId)?.data.workspaceContext;
    if (workflow?.editorialRequest?.role !== request.role || (savedScope && (savedScope.editId !== turn.workspaceContext.editId || savedScope.projectId !== turn.workspaceContext.projectId))) {
      throw fail('invalid_editorial_request', '恢复的剪辑任务不属于当前会话和工程');
    }
    const nextIndex = workflow.steps.findIndex(step => step.state !== 'done');
    const next = workflow.steps[nextIndex];
    const previous = nextIndex < 0 ? workflow.steps.at(-1) : workflow.steps[nextIndex - 1];
    if (request.mode && request.mode !== workflow.editorialRequest.mode) throw fail('invalid_editorial_request', '这个制作模式不属于原来的审阅任务');
    request = { ...request, mode: workflow.editorialRequest.mode, review: request.review === true || workflow.editorialRequest.review === true };
    if (request.action === 'approve') {
      if (!request.review || next?.id !== request.expectedRole || next.proposal?.id !== request.proposalId) {
        throw fail('editorial_proposal_outdated', '这份方案已更新或已执行。请核对当前待确认的方案。');
      }
      role = next.id;
      proposalStep = next;
    } else if (request.action === 'advance') {
      if (next?.state !== 'pending' || previous?.state !== 'done' || next.id !== request.expectedRole) {
        throw fail('invalid_editorial_request', '当前交接状态已变化，请查看左侧剪辑团队后再交接');
      }
      role = next.id;
      preceding = previous;
    } else if (request.action === 'revise') {
      reviseTarget = [next?.state === 'waiting' ? next : null, previous].find(step => step?.id === request.expectedRole);
      if (!reviseTarget) throw fail('invalid_editorial_request', '请选当前正在制作或最近交接的角色');
      role = reviseTarget.id;
      proposalStep = reviseTarget;
    } else if (next?.state === 'waiting' || (next?.state === 'pending' && !previous)) {
      if (request.expectedRole && request.expectedRole !== next.id) throw fail('invalid_editorial_request', '待处理的角色已变化，请重新选择');
      role = next.id;
      if (next.proposal) return { observer: { lastAssistantMessage: { role: 'assistant', content: [{ type: 'text', text: '当前方案在等你确认。可以继续指出要改的位置，或点击「按此方案执行」。' }] }, toolActivity: [], execution: [] }, editorialStages: [] };
    } else {
      const note = next ? `可以继续和${members[previous.id]}聊。看完本阶段的结果后，点击「交给${members[next.id]}」。`
        : `这条剪辑的 ${roles.length} 个阶段已经通过。可以继续调整或在剪辑页导出当前版本。`;
      return { observer: { lastAssistantMessage: { role: 'assistant', content: [{ type: 'text', text: note }] }, toolActivity: [], execution: [] }, editorialStages: [] };
    }
    if (!roles.includes(role)) throw fail('invalid_editorial_request', '该剪辑任务的阶段无法恢复');
    proofs = entries.filter(item => item.type === 'custom' && item.customType === 'mengyang.editorial-stage' && item.data?.workflowId === workflow.id).map(item => item.data);
  } else workflow = turn.workflowJournal.save({ title: request.mode === 'vlog' ? '导演 Vlog 成片' : request.role === 'shotcraft' ? 'Shotcraft 转场制作' : request.role === 'auto' ? '剪辑团队完整制作' : labels[request.role], goal: turn.userText.slice(0, 8000), editorialRequest: request,
    steps: roles.map(role => ({ id: role, label: labels[role], state: 'pending' })) }, `${turn.turnId}:editorial:start`, turn.turnId);
  const observations = workflow.steps.filter(step => step.state === 'done' && roles.indexOf(step.id) <= roles.indexOf(role))
    .map(step => proofs.findLast(proof => proof.role === step.id && proof.state === 'verified' && proof.handoff?.outcome !== 'advice'))
    .filter(Boolean).map(({ role, after, handoff }) => ({ role, revision: after?.revision, handoff }));
  const verifiedASRBindings = restoreVerifiedASRBindings(entry, turn.workspaceContext);
  request = { ...request, exportRequested: role === 'deliver' && request.exportRequested };
  let finalResult = { observer: { lastAssistantMessage: null, finalMessageId: null }, error: null, timedOut: false, idleTimedOut: false };
  turn.editorialStages = [];
  turn.editorialRequest = request;
  const stageStarted = now();
  const stage = { role, receipts: [], handoff: null, expectedRevision: turn.editRevision,
    inheritedASR: verifiedASRBindings, workspaceContext: turn.workspaceContext,
    shotcraft: request.role === 'shotcraft', review: request.review === true, vlogRequested: request.mode === 'vlog',
    requestedSkill: turn.requestedSkill, userText: turn.userText, goal: workflow.goal };
  turn.editorialStage = stage;
  let before, after, checks, state = 'failed', note, started = false;
  try {
    if (entry.generation.aborted) throw fail('editorial_interrupted', '剪辑团队已停止，已保存的工程修改保留');
    before = await readSnapshot();
    if (entry.generation.aborted) throw fail('editorial_interrupted', '用户已停止，未开始新的阶段模型调用');
    if (now() - stageStarted >= timeoutMs) throw fail('editorial_stage_timeout', `${labels[role]}读取工程超时，已保存的阶段可以继续`);
    if (preceding && (preceding.revisionAfter !== before.revision || preceding.fileHash !== before.fileHash)) {
      throw fail('editorial_review_outdated', `工程已经更新到 v${before.revision}，请让${labels[preceding.id]}检查当前版本后再交接。`);
    }
    stage.before = before;
    if (stage.review && role === 'rough_cut' && stage.goal.includes(creativeMatchGoal)) {
      const saved = stage.workspaceContext?.creativeBrief;
      if (!saved?.confirmedBrief || !Number.isSafeInteger(saved.confirmedRevision) || saved.confirmedRevision < 1) {
        throw fail('creative_brief_unconfirmed', '请先确认要使用的拍摄单。');
      }
      stage.creativeMatch = { brief: saved.confirmedBrief, revision: saved.confirmedRevision };
    }
    const previousProposal = proofs.findLast(proof => proof.state === 'proposed' && proof.role === role && proof.handoff?.outcome === 'proposed'
      && (proposalStep?.proposal ? proof.proposal?.id === proposalStep.proposal.id : stage.vlogRequested && request.action !== 'approve' && proof.plan?.vlogSpec));
    if (previousProposal?.before?.revision === before.revision && previousProposal.before.fileHash === before.fileHash) stage.priorProposal = previousProposal;
    stage.previewRequested = stage.review && role === 'direct' && (stage.vlogRequested || Boolean(previousProposal?.plan?.scenePreviews)
      || /小样|两版.*试听|原声先入|声音先入|\bJ[ -]?cut\b/iu.test(`${stage.goal} ${stage.userText}`));
    if (request.action === 'approve') {
      if (!stage.priorProposal || !runApprovedPlan) throw fail('editorial_proposal_outdated', '工程或可执行方案已经变化，请重新打开当前阶段确认。');
      if (stage.creativeMatch && stage.priorProposal.plan?.briefRevision !== stage.creativeMatch.revision) {
        throw fail('editorial_proposal_outdated', '已确认的拍摄单版本变化了，请按新版重新匹配素材。');
      }
      stage.approvedProof = stage.priorProposal;
      if (role === 'direct') {
        stage.approvedCandidate = stage.priorProposal.plan?.scenePreviews?.find(item => item.candidateId === request.candidateId && item.baseRevision === before.revision);
        if (!stage.approvedCandidate) throw fail('editorial_proposal_outdated', '该小样已经过期或属于另一份方案，请重新查看右侧。');
      }
    }
    stage.approvedShotcraftPlan = stage.shotcraft && role === 'fine_cut' && isNonSpeechActionTurn(stage)
      && (!stage.review || request.action === 'advance')
      && observations.some(item => item.role === 'direct' && item.revision === before.revision && item.handoff?.outcome === 'planned');
    if (stage.approvedShotcraftPlan) {
      const direction = observations.findLast(item => item.role === 'direct' && item.revision === before.revision);
      stage.approvedShotcraftAssembly = compileShotcraftPlan(before, direction.handoff.shotcraftPlan);
      if (!stage.approvedShotcraftAssembly) throw fail('editorial_plan_required', '剪辑导演需要先确认当前版本完整的影片和转场计划');
    }
    stage.allowAdvice = reviseTarget?.state === 'done' && reviseTarget.revisionAfter === before.revision && reviseTarget.fileHash === before.fileHash;
    turn.editRevision = before.revision;
    turn.workspaceContext = Object.freeze({ ...turn.workspaceContext, revision: before.revision, overview: before });
    stage.expectedRevision = before.revision;
    const running = { type: 'editorial_stage', turnId: turn.turnId, role, state: 'running', workflowId: workflow.id, revisionBefore: before.revision, note: `正在基于 v${before.revision} ${labels[role]}` };
    turn.editorialStages.push(running);
    workflow = turn.workflowJournal.save({ id: workflow.id, expectedRevision: workflow.revision, title: workflow.title, goal: workflow.goal,
      ...(stage.review ? { editorialRequest: { ...workflow.editorialRequest, review: true } } : {}),
      steps: workflow.steps.map(step => step.id === role ? { id: role, label: labels[role], state: 'waiting', note: running.note }
        : reviseTarget && roles.indexOf(step.id) > roles.indexOf(role) ? { id: step.id, label: labels[step.id], state: 'pending' } : step) }, `${turn.turnId}:editorial:${role}:running`, turn.turnId);
    started = true;
    onEvent(running);
    const recovered = !stage.review && role === 'rough_cut' && request.resumeWorkflowId && request.action !== 'revise'
      ? recoverRoughCut(entries, workflow.id, before, stage, entry.readSavedToolResult) : null;
    if (recovered) {
      after = await readSnapshot();
      if (after.revision !== before.revision || after.fileHash !== before.fileHash) throw fail('revision_conflict', '验收时工程发生改动，请重新读取时间线');
      stage.handoff = { basisRevision: after.revision, outcome: 'edited', operationKind: 'cut', summary: recovered.summary,
        evidenceToolCallIds: [recovered.write.toolCallId], decisions: [], limitations: ['基于已保存的原生剪切与分析回执；当时的模型交接未完成。'] };
      stage.recoveredFrom = recovered.proof.before;
      checks = [check('latest_revision', true, `已重新读取当前版本 v${after.revision}`),
        check('existing_assembly', true, '已核对现有镜头、原生写入回执及当前合成指纹'),
        check('source_evidence', true, '已核对原素材分析及现版本的静音回执')];
      state = 'verified';
      note = recovered.summary;
    } else {
      if (!stage.review && role === 'rough_cut' && request.resumeWorkflowId && request.action !== 'revise' && proofs.some(proof => proof.role === 'rough_cut' && proof.state !== 'verified'
        && proof.before?.revision < proof.after?.revision && proof.receipts?.some(receipt => receipt.ok && nativeWrites.has(receipt.tool)))) {
        throw fail('existing_cut_unverified', '这条粗剪曾经写入时间线，现有版本未能与原回执一致核验。若要重新剪当前版本，请明确发送新要求。');
      }
      const inherited = stage.inheritedASR.length ? `\n同会话先前阶段已验证的原片ASR绑定：${JSON.stringify(stage.inheritedASR)}。原文件未变化时无需重新edit_transcribe；本阶段先edit_media_info核对source，再media_transcription查询实际完成结果即可复用。当前保留片段/静音仍须重新映射；缺失或变化时重新通过原生转写工具建立绑定。` : '';
      const directorHandoff = observations.find(item => item.role === 'direct' && item.revision === before.revision)?.handoff;
      const reportProgress = (progress, note, counts) => {
        const event = { ...running, progress, note, ...counts };
        turn.editorialStages = [event];
        onEvent(event);
      };
      if (stage.previewRequested) stage.previewProgress = note => reportProgress('collecting_evidence', note);
      const videoCount = (before.clips || []).filter(clip => clip.tag === 'video').length;
      const visualShotcraft = stage.shotcraft && /无口播|无配音|没有口播|没有配音|纯画面/u.test(stage.goal)
        && videoCount >= 2 && videoCount <= 12 && !stage.allowAdvice;
      const reviewRough = !stage.approvedProof && stage.review && role === 'rough_cut' && (stage.creativeMatch || /(?:^|[。；，、\s])(?:无口播|没有口播)(?:[。；，、\s]|$)/u.test(stage.goal))
        && videoCount >= (stage.creativeMatch ? 1 : 2) && videoCount <= 12;
      if (stage.creativeMatch && !stage.approvedProof) {
        if (!reviewRough) throw fail('creative_match_media_required', '拍摄单配镜头一次可读取时间线上 1–12 段视频。');
        if (!runNativeShotcraft) throw fail('creative_match_visual_required', '请在模型配置启用支持图片输入的助手模型，再按拍摄单匹配素材。');
      }
      let nativeShotcraft;
      if (stage.approvedProof) {
        await runApprovedPlan(stage, reportProgress);
        nativeShotcraft = { approved: true };
      } else if (stage.vlogRequested) {
        if (!runVlog) throw fail('vlog_director_unavailable', 'Codex 剪辑导演当前不可用');
        await runVlog(stage, reportProgress);
      } else if (stage.review && stage.approvedShotcraftAssembly && directorHandoff) {
        stage.plan = { basisRevision: before.revision, operations: ['cut', 'packaging'], preserveSubtitles: true, assembleTimeline: true,
          reason: '按已确认的导演选择制作可审阅的精剪方案', assembly: stage.approvedShotcraftAssembly };
        stage.handoff = { ...directorHandoff, outcome: 'proposed', summary: `精剪师准备按导演交接落轨。${directorHandoff.summary}` };
        nativeShotcraft = { proposed: true };
      } else if (runNativeShotcraft && (reviewRough || (stage.previewRequested && videoCount >= 2 && videoCount <= 12)
        || (!stage.review && stage.approvedShotcraftAssembly) || (visualShotcraft && ['analyze', 'direct'].includes(role)))) {
        try {
          nativeShotcraft = await runNativeShotcraft(stage, reportProgress);
        } catch (error) {
          if (stage.creativeMatch || (role !== 'direct' && !reviewRough) || entry.generation.aborted) throw error;
          reportProgress('collecting_evidence', '本机预读暂不可用，继续按当前时间线核对素材');
        }
      } else if (runFastCut && fastFineCutRequested(stage, directorHandoff)) {
        stage.approvedDecisions = directorHandoff?.decisions || [];
        try {
          stage.fastCutDetails = await runFastCut(stage, (progress, note, counts) => {
            stage.fastPath = progress;
            reportProgress(progress, note, counts);
          });
        } catch (error) {
          if (error?.reason !== 'fine_cut_unsupported' || stage.fastPath !== 'collecting_evidence') throw error;
          stage.fastPath = null;
          const fallback = { ...running, note: '当前轨道需要逐步核对，正在转入常规精剪' };
          turn.editorialStages = [fallback];
          onEvent(fallback);
        }
      }
      if (!stage.approvedProof && !stage.vlogRequested && !stage.fastCutDetails && (!nativeShotcraft || role === 'direct' || reviewRough)) {
        stage.preparedReview = reviewRough && Boolean(nativeShotcraft?.modelEvidence);
        stage.nativeShotcraftPreview = nativeShotcraft?.modelEvidence;
        const preloaded = nativeShotcraft?.modelEvidence ? `\n本机已抽查当前合成，附图和以下时码引用真实回执。${stage.creativeMatch ? '按拍摄单逐镜匹配并用 editorial_plan 提交。' : stage.preparedReview ? '现有素材已核实，直接给出编排并通过 editorial_plan 和 editorial_handoff 保存草案。已有回执可用于交接，不必再次逐个读取文件或分析音频。' : '引用该回执即可提交导演交接，除需要局部核对外无需重复调用 edit_view。'}资料：${JSON.stringify(nativeShotcraft.modelEvidence)}` : '';
        finalResult = await runPrompt(phasePrompt({ role, message: message + inherited + preloaded, before, history: observations, request, stage }), Math.max(1, timeoutMs - (now() - stageStarted)), payload => {
          const scoped = { ...payload, editorialRole: role, ...(payload.messageId ? { messageId: `${role}:${payload.messageId}` } : {}) };
          onEvent(scoped);
        }, nativeShotcraft?.images);
      }
      stage.expectedRevision = turn.editRevision;
      after = await readSnapshot();
      checks = verifyEditorialStage(stage, before, after, request);
      const last = finalResult.observer.lastAssistantMessage;
      const interruption = finalResult.error || finalResult.timedOut || finalResult.idleTimedOut
        || ['error', 'length', 'aborted'].includes(last?.stopReason) || entry.generation.aborted;
      const mediaPending = stage.receipts.some(r => r.ok && r.data?.waitingForMedia);
      if (interruption && (!stage.handoff || !checks.every(item => item.passed) || entry.generation.aborted || mediaPending)) {
        const stageTimedOut = finalResult.timedOut && !finalResult.idleTimedOut;
        checks.push(check('run_completed', false, String((stageTimedOut ? `${labels[role]}阶段达到时限，前面已通过的阶段已保存` : last?.errorMessage) || finalResult.error?.message || finalResult.error
          || (finalResult.timedOut ? '模型回复超时' : '模型运行已停止')).slice(0, 330)));
      } else if (interruption) {
        // The structured handoff and independently checked native evidence
        // are already committed. A missing final chat message is immaterial.
        finalResult = { ...finalResult, error: null, timedOut: false, idleTimedOut: false,
          observer: { ...finalResult.observer, lastAssistantMessage: null } };
        checks.push(check('saved_handoff', true, '已保存交接并复核真实时间线，尾部的聊天回复没有影响阶段结果'));
      }
      if (mediaPending) checks.push(check('media_ready', false, '等待媒体生成审批或实际结果，已保存当前工程和任务'));
      state = checks.every(item => item.passed) ? 'verified' : 'blocked';
      if (state === 'verified' && stage.review && (reviewable(role) || stage.previewRequested) && ['proposed', 'advice'].includes(stage.handoff?.outcome)) state = 'proposed';
      note = state !== 'blocked' ? stage.handoff.summary : checks.filter(item => !item.passed).map(item => item.note).join('；');
    }
  } catch (error) {
    if (!after && (stage.lastOwnedRevision > before?.revision || ['applying_cuts', 'verifying'].includes(stage.fastPath))) {
      try { after = await readSnapshot(); } catch { /* The recorded native operation remains available in history. */ }
    }
    note = String(error.message || error);
    finalResult = { ...finalResult, error };
    checks = [check('runtime', false, note)];
  }
  const directorAssembly = role === 'direct' && stage.handoff?.shotcraftPlan && before && compileShotcraftPlan(before, stage.handoff.shotcraftPlan);
  const details = stage.handoff && state !== 'blocked' ? editorialDetails(stage.handoff, before, stage.plan || (directorAssembly ? { assembly: directorAssembly } : null)) : undefined;
  const proposal = state === 'proposed' ? stage.handoff.outcome === 'advice' ? stage.priorProposal?.proposal
    : { id: `proposal_${hash([workflow.id, turn.turnId, role, before.fileHash]).slice(0, 32)}`, basisRevision: before.revision, ...details,
      ...(stage.vlogRequested ? { previewKind: 'vlog' } : {}),
      ...(stage.plan?.scenePreviews ? { previews: stage.plan.scenePreviews.map(({ candidateId, label, duration, description, start, baseRevision }) =>
        ({ candidateId, label, duration, description, start, baseRevision })) } : {}) } : undefined;
  const event = { type: 'editorial_stage', turnId: turn.turnId, role, state, workflowId: workflow.id, revisionBefore: before?.revision ?? stage.expectedRevision,
    ...(after ? { revisionAfter: after.revision } : {}), ...stage.fastCutDetails, note: note.slice(0, 1800), checks,
    ...(details ? { details } : {}), ...(proposal ? { proposal } : {}) };
  turn.editorialStages = [event];
  const proof = { role, state, before: before && { revision: before.revision, fileHash: before.fileHash, duration: before.duration }, recoveredFrom: stage.recoveredFrom,
    after: after && { revision: after.revision, fileHash: after.fileHash, duration: after.duration }, plan: stage.plan, handoff: stage.handoff,
    details, proposal,
    ...(stage.fastCutMetrics ? { fastCut: stage.fastCutMetrics } : {}), ...(stage.codexTrace ? { codexTrace: stage.codexTrace } : {}),
    asrBindings: state === 'verified' ? collectVerifiedASRBindings(stage, turn.workspaceContext) : [],
    receipts: stage.receipts.map(({ toolCallId, tool, revision, revisionAfter, ok, resultHash }) => ({ toolCallId, tool, revision, revisionAfter, ok, resultHash })), checks };
  entry.manager.appendCustomEntry('mengyang.editorial-stage', { turnId: turn.turnId, workflowId: workflow.id, ...proof });
  if (started || !preceding) {
    turn.workflowJournal.save({ id: workflow.id, expectedRevision: workflow.revision, title: workflow.title, goal: workflow.goal,
      steps: workflow.steps.map(step => step.id === role ? { ...step, label: labels[role], state: state === 'verified' ? 'done' : 'waiting', note: event.note, fileHash: after?.fileHash,
        editorialRole: role, revisionBefore: event.revisionBefore, revisionAfter: event.revisionAfter, checks, proposal } : step) }, `${turn.turnId}:editorial:${role}`, turn.turnId);
  }
  onEvent(event);
  turn.editorialStage = null;
  const existingText = (finalResult.observer.lastAssistantMessage?.content || [])
    .filter(part => part?.type === 'text' && String(part.text || '').trim())
    .map(part => String(part.text).trim())
    .join('\n\n');
  const replyText = state === 'blocked' ? `${labels[role]}尚未通过：${event.note}。已保存的修改保留在当前时间线。`
    : state === 'proposed' ? stage.handoff.outcome === 'advice' ? stage.handoff.summary : '方案已准备好。你可以直接告诉我想改哪一段，确认后我再执行。'
      : details?.summary || existingText || event.note;
  const observer = { ...finalResult.observer,
    toolActivity: (finalResult.observer.toolActivity || []).map(item => ({ ...item, editorialRole: role })),
    execution: (finalResult.observer.execution || []).map(item => ({ ...item, editorialRole: role, ...(item.id ? { id: `${role}:${item.id}` } : {}) })),
    lastAssistantMessage: replyText ? { ...finalResult.observer.lastAssistantMessage, role: 'assistant', content: [{ type: 'text', text: replyText }] } : finalResult.observer.lastAssistantMessage,
    finalMessageId: finalResult.observer.finalMessageId ? `${role}:${finalResult.observer.finalMessageId}` : null };
  const phaseTimeout = (finalResult.timedOut && !finalResult.idleTimedOut) || finalResult.error?.reason === 'editorial_stage_timeout';
  return { ...finalResult, observer, editorialStages: turn.editorialStages, phaseTimeout };
}

export async function applyEditorialProposal({ stage, runTool, reportProgress, signal }) {
  const proof = stage.approvedProof;
  const plan = proof?.plan;
  if (!plan || plan.basisRevision !== stage.before.revision || (!stage.approvedCandidate && !plan.assembly && !plan.cuts?.length)) {
    throw fail('editorial_approval_required', '当前方案已经变化，请重新确认');
  }
  stage.plan = structuredClone(plan);
  const cuts = Boolean(plan.cuts?.length);
  const candidate = stage.approvedCandidate;
  const name = candidate ? 'hyperframes_add_scene' : cuts ? 'edit_apply_fine_cut' : 'edit_assemble_timeline';
  stage.approvedWriteId = `approved_${proof.proposal.id}`;
  let result;
  try {
    signal?.throwIfAborted();
    reportProgress('applying_cuts', '按你确认的逐项方案写入时间线');
    const payload = candidate ? { candidateId: candidate.candidateId, sourceHash: candidate.sourceHash, start: candidate.start, append: false,
      ...(stage.vlogRequested ? { track: 0, replaceTimeline: true } : { track: 1, overlay: true }) }
      : cuts ? { cuts: plan.cuts } : plan.assembly;
    result = await runTool(name, payload, { id: stage.approvedWriteId });
  } finally {
    delete stage.approvedWriteId;
  }
  if (result.revision !== stage.before.revision + 1) throw fail('editorial_write_unverified', '写入回执与当前方案不一致，请核对最新时间线。');
  reportProgress('verifying', '已落轨，正在回读实际镜头、时间和字幕约束');
  stage.handoff = { ...proof.handoff, basisRevision: result.revision, outcome: 'edited',
    operationKind: plan.operations?.includes('cut') ? 'cut' : 'packaging',
    summary: candidate ? `已把你确认的「${candidate.label}」放到时间线 ${candidate.start} 秒，当前 v${result.revision}。`
      : `已按你确认的${labels[stage.role]}方案执行，时间线更新到 v${result.revision}。`,
    evidenceToolCallIds: stage.receipts.filter(receipt => receipt.ok).map(receipt => receipt.toolCallId),
  };
}
