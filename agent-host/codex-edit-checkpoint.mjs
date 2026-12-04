export const CODEX_EDIT_CHECKPOINT_TYPE = 'mengyang.codex-edit-checkpoint';

const stageLabels = {
  context: '正在读取当前时间线',
  evidence: '正在分析实际素材和声音',
  editing: '正在写入可编辑时间线',
  review: '正在检查当前画面和声音',
  delivery: '正在核对交付',
};
const toolStages = {
  hyperframes_context: 'context',
  edit_production_context: 'context',
  edit_media_info: 'evidence',
  edit_analyze_reference: 'evidence',
  edit_narration_voices: 'context',
  edit_import_reference_link: 'editing',
  edit_generate_narration: 'editing',
  edit_silences: 'evidence',
  edit_transcribe: 'evidence',
  media_transcription: 'evidence',
  edit_music_beats: 'evidence',
  edit_assemble_timeline: 'editing',
  edit_patch_element: 'editing',
  edit_split_element: 'editing',
  edit_remove_element: 'editing',
  edit_apply_fine_cut: 'editing',
  edit_undo_entry: 'editing',
  edit_view: 'review',
  edit_delivery_check: 'review',
  edit_production_delivery: 'delivery',
  edit_export: 'delivery',
};
const assetProgress = {
  edit_import_reference_link: '素材采集师正在导入公开视频',
  edit_generate_narration: '配音师正在生成旁白',
};
const revision = value => Number.isSafeInteger(value) && value >= 0;

export function createCodexEditCheckpoint({ manager, turn, continuation, requireDelivery, onProgress }) {
  const { projectId, editId } = turn.workspaceContext;
  const startingRevision = turn.workspaceContext.revision;
  let state = {
    turnId: turn.turnId, projectId, editId, goalTurnId: continuation?.goalTurnId || turn.turnId,
    startingRevision, lastSavedRevision: continuation?.lastSavedRevision,
    requireDelivery: requireDelivery ?? (continuation?.requireDelivery === true), status: 'running', stages: {}, successfulTools: 0, failedTools: 0,
  };
  let localRevision;
  const record = patch => {
    state = { ...state, ...patch };
    manager.appendCustomEntry(CODEX_EDIT_CHECKPOINT_TYPE, state);
    return state;
  };
  record({});

  return {
    toolStarted(name) {
      const phase = toolStages[name];
      if (!phase || (state.activeStage === phase && !assetProgress[name])) return;
      record({ activeStage: phase });
      onProgress?.({ stage: phase, note: assetProgress[name] || stageLabels[phase], revision: state.lastSavedRevision });
    },
    toolFinished(name, { isError = false, revisionBefore, delivery } = {}) {
      const phase = toolStages[name];
      const saved = turn.revisionAfter;
      const nextRevision = revision(revisionBefore) && revision(saved) && saved > revisionBefore
        && saved > (localRevision ?? -1) ? saved : null;
      const stages = { ...state.stages };
      if (!isError && phase) stages[phase] = true;
      if (nextRevision !== null) localRevision = nextRevision;
      const latest = revision(turn.editRevision) ? turn.editRevision : startingRevision;
      // Only the renderer's successful, current-revision receipt can establish delivery.
      const verified = !isError && delivery?.verified === true && typeof delivery.exportId === 'string'
        && delivery.exportId.length > 0 && revision(delivery.revision) && delivery.revision === latest;
      const patch = {
        stages, [isError ? 'failedTools' : 'successfulTools']: state[isError ? 'failedTools' : 'successfulTools'] + 1,
        ...(nextRevision !== null ? { lastSavedRevision: nextRevision } : {}),
        ...(verified ? { delivery: { revision: latest, exportId: delivery.exportId } } : {}),
      };
      record(patch);
      if (nextRevision !== null) onProgress?.({ stage: 'editing',
        note: assetProgress[name] ? `素材已加入媒体池 · v${nextRevision}` : `已写入时间线 v${nextRevision}`, revision: nextRevision });
    },
    finish({ errorReason, cancelled = false, toolBudgetExhausted = false, incomplete = false } = {}) {
      const latest = revision(turn.editRevision) ? turn.editRevision : startingRevision;
      const delivered = state.delivery?.revision === latest && Boolean(state.delivery?.exportId);
      const saved = revision(state.lastSavedRevision);
      const stopped = Boolean(errorReason) || cancelled || toolBudgetExhausted;
      const unfinished = stopped || incomplete || state.requireDelivery && !delivered;
      const status = delivered ? 'delivered' : unfinished ? saved ? 'partial' : 'interrupted'
        : localRevision !== undefined ? 'edited' : state.failedTools > 0 ? 'needs_attention'
          : state.successfulTools > 0 ? 'no_change' : 'no_action';
      return record({ status, activeStage: undefined, ...(errorReason ? { errorReason } : {}) });
    },
  };
}

export function projectCodexEditCheckpoints(entries) {
  const latest = new Map();
  for (const entry of entries) {
    if (entry.type === 'custom' && entry.customType === CODEX_EDIT_CHECKPOINT_TYPE && entry.data?.turnId) {
      latest.set(entry.data.turnId, entry.data);
    }
  }
  return latest;
}

const resumable = new Set(['running', 'partial', 'interrupted', 'needs_attention']);
const continuePattern = /^(?:请(?:你)?\s*)?(?:再\s*)?(?:继续|接着|从(?:上次|断点)|\b(?:continue|resume)\b)/iu;

export function findCodexEditContinuation({ context, history, userText }) {
  if (!continuePattern.test(String(userText || '').trim())) return null;
  const sameEdit = history.filter(item => item.workspaceContext?.projectId === context.projectId
    && item.workspaceContext?.editId === context.editId);
  for (let index = sameEdit.length - 1; index >= 0; index--) {
    const prior = sameEdit[index];
    const checkpoint = prior.codexCheckpoint;
    if (checkpoint?.status === 'no_action') continue;
    const legacyInterrupted = prior.assistantEngine === 'codex' && Boolean(prior.errorReason || prior.cancelled);
    if (!checkpoint) {
      if (!legacyInterrupted) return null;
    } else if (!resumable.has(checkpoint.status) || checkpoint.projectId !== context.projectId
      || checkpoint.editId !== context.editId) {
      return null;
    }
    const goalTurnId = checkpoint?.goalTurnId || prior.turnId;
    const originalGoal = sameEdit.find(item => item.turnId === goalTurnId)?.userText || prior.userText;
    const lastSavedRevision = checkpoint?.lastSavedRevision ?? prior.change?.revisionAfter;
    return {
      goalTurnId, originalGoal: String(originalGoal || '').slice(0, 8000),
      priorTurnId: prior.turnId, requireDelivery: checkpoint?.requireDelivery === true,
      lastSavedRevision, mustVerifyRevision: context.revision !== lastSavedRevision,
    };
  }
  return null;
}
