import crypto from 'node:crypto';

const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fileName = file => String(file || '').replace(/^(\.\/)+/, '');

export function transcriptionHash(data) {
  if (data?.status === 'failed' && /未发现语音|未识别出语音/.test(String(data?.errorMessage || data?.error || ''))) {
    return hash({ segments: [], srt: '' });
  }
  if (data?.status !== 'succeeded') return null;
  let result = data.resultJson;
  if (typeof result === 'string') { try { result = JSON.parse(result); } catch { return null; } }
  return Array.isArray(result?.segments) ? hash(result) : null;
}

function normalizeSource(source, localFile) {
  if (typeof source?.sha256 === 'string' && /^[a-f0-9]{64}$/.test(source.sha256) && source.resourceId && source.assetId) return source;
  if (typeof localFile?.sha256 === 'string' && /^[a-f0-9]{64}$/.test(localFile.sha256)) {
    const id = `local_${localFile.sha256.slice(0, 24)}`;
    return { resourceId: id, assetId: id, sha256: localFile.sha256 };
  }
  return null;
}

function sourceInfo(stage, file) {
  for (const receipt of [...stage.receipts].reverse()) {
    if (!receipt.ok || receipt.tool !== 'edit_media_info' || fileName(receipt.args?.file) !== fileName(file)) continue;
    const normalized = normalizeSource(receipt.data?.source, receipt.data?.localFile);
    if (normalized) return normalized;
  }
  return null;
}

export function inheritedTranscriptionMatches(stage, file, receipt) {
  const source = sourceInfo(stage, file), resultHash = transcriptionHash(receipt.data);
  if (!source || !resultHash || receipt.tool !== 'media_transcription' || !receipt.ok) return false;
  return (stage.inheritedASR || []).some(binding => binding.projectId === stage.workspaceContext?.projectId
    && binding.editId === stage.workspaceContext?.editId && fileName(binding.file) === fileName(file)
    && binding.taskId === receipt.args?.taskId && receipt.data.taskId === binding.taskId
    && binding.sourceHash === source.sha256 && binding.resourceId === source.resourceId && binding.assetId === source.assetId
    && binding.resultHash === resultHash);
}

export function collectVerifiedASRBindings(stage, workspaceContext) {
  const bindings = [];
  for (const receipt of stage.receipts.filter(receipt => receipt.ok && receipt.tool === 'edit_media_info')) {
    const file = receipt.args?.file, source = sourceInfo(stage, file);
    if (!source) continue;
    for (const result of stage.receipts.filter(item => item.ok && item.tool === 'media_transcription' && transcriptionHash(item.data))) {
      const submitted = stage.receipts.some(item => item.ok && item.tool === 'edit_transcribe' && fileName(item.args?.file) === fileName(file)
        && item.data?.taskId === result.args?.taskId && result.data.taskId === result.args.taskId
        && item.data.media?.source?.sha256 === source.sha256 && item.data.media?.source?.resourceId === source.resourceId);
      if (!submitted && !inheritedTranscriptionMatches(stage, file, result)) continue;
      bindings.push({ projectId: workspaceContext.projectId, editId: workspaceContext.editId, file: fileName(file), taskId: result.data.taskId,
        resourceId: source.resourceId, assetId: source.assetId, sourceHash: source.sha256, resultHash: transcriptionHash(result.data) });
    }
  }
  return [...new Map(bindings.map(binding => [`${binding.file}:${binding.taskId}`, binding])).values()];
}

// Restore evidence from the official same-session journal, including versions
// predating the explicit binding field. Only successful native tool results
// whose digest matches a VERIFIED stage receipt qualify. User messages, model
// assertions and workflow task IDs alone never create a trusted ASR binding.
export function restoreVerifiedASRBindings(entry, workspaceContext) {
  const entries = entry.manager.getEntries(), contexts = new Map(), calls = new Map(), results = new Map(), bindings = [];
  for (const record of entries) {
    if (record.type === 'custom' && record.customType.endsWith('.started') && record.data?.workspaceContext) contexts.set(record.data.turnId, record.data.workspaceContext);
    const message = record.type === 'message' ? record.message : null;
    if (message?.role === 'assistant') for (const item of message.content || []) if (item.type === 'toolCall') calls.set(item.id, { tool: item.name, args: item.arguments });
    if (message?.role === 'toolResult' && !message.isError) results.set(message.toolCallId, message);
  }
  for (const record of entries) {
    const proof = record.data, context = contexts.get(proof?.turnId);
    if (record.type !== 'custom' || record.customType !== 'mengyang.editorial-stage' || proof?.state !== 'verified'
      || context?.projectId !== workspaceContext.projectId || context?.editId !== workspaceContext.editId) continue;
    const stage = { receipts: [], inheritedASR: bindings, workspaceContext };
    for (const receipt of proof.receipts || []) {
      if (!receipt.ok || !['edit_media_info', 'edit_transcribe', 'media_transcription'].includes(receipt.tool)) continue;
      const call = calls.get(receipt.toolCallId), result = results.get(receipt.toolCallId);
      if (!call || call.tool !== receipt.tool || result?.toolName !== receipt.tool) continue;
      for (const part of result.content || []) {
        if (part.type !== 'text') continue;
        try {
          let data = JSON.parse(part.text);
          if (data.truncated === true && data.resultId) data = JSON.parse(entry.readSavedToolResult?.(data.resultId));
          if (hash(data) !== receipt.resultHash) continue;
          stage.receipts.push({ ...receipt, args: call.args, data });
          break;
        } catch { /* Missing private result file is not verification. Requery via the native tool. */ }
      }
    }
    bindings.push(...collectVerifiedASRBindings(stage, workspaceContext));
  }
  return [...new Map(bindings.map(binding => [`${binding.file}:${binding.taskId}`, binding])).values()];
}
