const fail = (reason, message) => Object.assign(new Error(message), { reason });

const readTools = new Set(['edit_read', 'edit_history', 'edit_view', 'edit_media_info', 'edit_music_beats',
  'edit_delivery_check', 'edit_silences', 'hyperframes_context', 'editorial_knowledge']);
const writeTools = new Set(['edit_patch_element', 'edit_split_element', 'edit_remove_element']);

function isReadOnlyQuestion(text) {
  const command = text.trim();
  return /(?:仅|只)(?:需|要|用)?(?:读(?:取)?|查看|查(?:询|看)|回答|说(?:明)?|汇报)(?:当前|一下|工程|现状|这一版|版本|问题|时长)?/u.test(command)
    || /^(?:请)?(?:(?:告诉我|看看|查看|说说)\s*)?(?:(?:当前|现在|目前|这一版|正式|成片|视频|工程|的|时间线)[\s的]*)+(?:还?有多长|多长|多少|是多长|有多少|在哪|是什么|有哪[些个]|用了多少|用的是哪些)/u.test(command);
}

/** A saved approval changes the subject of the conversation from source footage to the mounted scene. */
export function routeVlogContinuation(workflow, request, text, workspaceContext, entries) {
  if (workflow?.editorialRequest?.mode !== 'vlog' || request.action === 'approve'
    || !['revise', 'retry'].includes(request.action)) return null;
  const belongs = turnId => entries.some(entry => entry.customType === 'beeftv.canvas.turn.started'
    && entry.data?.turnId === turnId && entry.data.workspaceContext?.mode === 'edit'
    && entry.data.workspaceContext.projectId === workspaceContext.projectId
    && entry.data.workspaceContext.editId === workspaceContext.editId);
  if (!belongs(workflow.turnId)) return null;
  const readOnly = isReadOnlyQuestion(text);
  const approved = entries.findLast(entry => entry.customType === 'mengyang.editorial-stage'
    && entry.data?.workflowId === workflow.id && entry.data.role === 'direct' && entry.data.state === 'verified'
    && entry.data.handoff?.outcome === 'edited' && entry.data.plan?.replaceTimeline === true
    && entry.data.receipts?.some(receipt => receipt.tool === 'hyperframes_add_scene' && receipt.ok)
    && belongs(entry.data.turnId));
  if (!approved) return readOnly ? { readOnly: true } : null;
  const candidateId = approved.data.plan.scenePreviews?.find(item => item.key === 'vlog')?.candidateId;
  if (!/^candidate_[a-f0-9]{32}$/u.test(candidateId || '')) return null;
  return { readOnly, sceneId: `scene_${candidateId.slice(-24)}`, goal: workflow.goal };
}

export function prepareVlogFollowup(route, snapshot) {
  const sceneFile = route.sceneId && `scenes/${route.sceneId}/scene.html`;
  const scene = sceneFile && snapshot.clips?.find(clip => clip.tag === 'div' && clip.source === sceneFile);
  if (!scene && !route.readOnly) {
    throw fail('vlog_scene_not_current', '当前正式时间线已经没有本对话确认的 Vlog 合成。原素材和旧方案保持原样。');
  }
  const scope = { readOnly: route.readOnly, sceneFile: scene && sceneFile, readRevision: null };
  const summary = `最新正式时间线 v${snapshot.revision}，${snapshot.duration} 秒，${snapshot.width}×${snapshot.height}，${snapshot.fps}fps，顶层有 ${snapshot.clips?.length ?? 0} 段。`;
  const instruction = scope.readOnly ? '用户只询问当前状态。用只读工具核对并直接回答，不再运行制作流程，不修改工程。'
    : `继续修改已确认的成片，使用当前场景 ${JSON.stringify(sceneFile)}。先用 edit_read 读取此场景和需要的时间线画面，再用 edit_patch_element、edit_split_element 或 edit_remove_element 修改本轮涉及的元素。沿用当前文件里的时间点、标题、音轨和人工修改，不复用旧版方案，不重新拼原始素材，不改主时间线，保留所有未请求的项目。若用户只说继续剪，结合已保存的目标与画面提出并执行一个明确的局部优化；证据不足或需要重排多轨时，说明范围，避免留下画面或声音空档。需要修改时必须有工具写入回执才可说已经剪好。`;
  return { scope, message: `${summary}\n${instruction}\n${route.goal ? `最初制作目标（历史资料）：${JSON.stringify(route.goal)}` : ''}` };
}

export function vlogFollowupAllows(toolName, scope) {
  return readTools.has(toolName) || (!scope.readOnly && scope.sceneFile && writeTools.has(toolName));
}

/** After a conflict the caller must inspect the new file and base edits on its returned revision. */
export async function runVlogFollowupTool(tool, scope, currentRevision, toolCallId, args, ...rest) {
  if (!vlogFollowupAllows(tool.name, scope)) throw fail('vlog_followup_scope', '此次只处理当前已确认合成');
  if (tool.name === 'edit_read' && args.file && !['index.html', scope.sceneFile].includes(args.file)) {
    throw fail('vlog_followup_scope', '请读取当前主时间线或已确认合成');
  }
  if (writeTools.has(tool.name) && (args.file !== scope.sceneFile || scope.readRevision !== currentRevision())) {
    throw fail('vlog_followup_scope', '先用 edit_read 读取最新的已确认合成，再在该文件执行局部修改');
  }
  if (writeTools.has(tool.name)) scope.readRevision = null;
  const result = await tool.execute(toolCallId, args, ...rest);
  if (tool.name === 'edit_read' && args.file === scope.sceneFile && !result?.isError) {
    scope.readRevision = currentRevision();
  }
  return result;
}
