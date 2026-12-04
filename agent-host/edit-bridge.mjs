import { toolOperationId } from './session-identity.mjs';
import crypto from 'node:crypto';
import { budgetError, spendToolStep } from './request-budget.mjs';
import { yue2GenerationRequested } from './codex-edit.mjs';
import { explicitReferenceLink, nativeEditorAgentTools } from './native-editor-agents.mjs';

export function canApplyNativeFineCut(turn, toolCallId) {
  return turn.editorialStage?.fastPath === 'applying_cuts' || (Boolean(turn.editorialStage?.approvedWriteId) && turn.editorialStage.approvedWriteId === toolCallId)
    || (!turn.editorialStage && Boolean(turn.evaVerifiedCut) && turn.evaVerifiedCut === toolCallId);
}

export function createEditBridge({ opsUrl, hostToken, desktopToken, turnBudgetContext, readOnly = false }) {
  const fades = { fadeIn: { type: 'number', minimum: 0, maximum: 10, description: 'Fade-in seconds.' },
    fadeOut: { type: 'number', minimum: 0, maximum: 10, description: 'Fade-out seconds.' } };
  const cropPercent = { type: 'number', minimum: 0, maximum: 100 };
  const pictureAppearance = {
    reframe: { type: 'object', additionalProperties: false, required: ['x', 'y'],
      description: 'Per-shot object position in percent. 50/50 is centered. Zero aligns left/top and 100 aligns right/bottom. Choose this after seeing the subject in the delivery aspect.',
      properties: { x: cropPercent, y: cropPercent } },
    grade: { type: 'object', additionalProperties: false, minProperties: 1,
      description: 'Optional per-shot brightness, contrast and saturation multipliers. 1 is neutral. Use for small, visually justified corrections.',
      properties: { brightness: { type: 'number', minimum: 0.8, maximum: 1.2 }, contrast: { type: 'number', minimum: 0.8, maximum: 1.2 },
        saturation: { type: 'number', minimum: 0.75, maximum: 1.25 } } },
  };
  async function request(canvasId, editId, action, payload, signal, turnId) {
    const readsMediaPool = action === 'materials';
    const response = await fetch(`${opsUrl}/edit-projects/${encodeURIComponent(canvasId)}/edits/${encodeURIComponent(editId)}/${action}`, {
      method: readsMediaPool ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'X-Beeftv-Agent-Token': hostToken,
        'X-Desktop-Token': desktopToken, 'X-Beeftv-Agent-Turn': turnId }, ...(readsMediaPool ? {} : { body: JSON.stringify(payload) }), signal,
    });
    const envelope = await response.json();
    if (!response.ok || envelope.code !== 0) throw Object.assign(new Error(envelope.msg || 'Edit command failed'), { reason: envelope.reason });
    return envelope.data;
  }

  const definitions = [
    ...nativeEditorAgentTools,
    { name: 'edit_media_pool', description: 'List real media in the current project, including newly imported videos, audio and images not yet on the timeline. Use their exact file values for media analysis or later placement. This reads the pool without adding any clips.', properties: {}, action: 'materials', readOnly: true },
    { name: 'edit_view', description: 'Inspect the current editing revision. Use contactSheet=true with explicit timeline times or clipIds to see up to 12 samples in one labeled image, especially when analyzing a batch of clips or checking a transition before/during/after. Otherwise use time or times, clipIds for midpoints, or file for original file frames. Only renderMode=composite verifies layout, subtitles and overlays; source-fallback does not.',
      properties: {
        time: { type: 'number', minimum: 0 },
        times: { type: 'array', description: 'Original media timestamps when file is given, otherwise composite timeline timestamps. More than four timeline samples require contactSheet=true.', items: { type: 'number', minimum: 0 }, maxItems: 12 },
        clipIds: { type: 'array', description: 'Inspect clip midpoints. More than four clips require contactSheet=true.', items: { type: 'string' }, maxItems: 12 },
        file: { type: 'string' },
        contactSheet: { type: 'boolean', description: 'Combine timeline samples into one labeled image. Requires explicit times or clipIds and no file.' },
      }, action: 'vision', readOnly: true },
    { name: 'edit_media_info', description: 'Inspect an actual project video/audio file: duration, dimensions, audio presence and timeline placements. sampleAudio measures middle-window dBFS. audioSampleTimes measures short dBFS windows centered at 1–6 original-file times (e.g. near cut boundaries). This does not classify speech, music or noise. Map source timestamps using sourceStart/playbackRate and automation.', properties: { file: { type: 'string' }, sampleAudio: { type: 'boolean' }, audioSampleTimes: { type: 'array', minItems: 1, maxItems: 6, items: { type: 'number', minimum: 0 } } }, required: ['file'], action: 'media-info', readOnly: true },
    { name: 'edit_music_beats', description: 'Measure low-frequency/broadband onsets in a real audio clip of the CURRENT timeline (typically the BGM). Returns estimated BPM, confidence, and start-relative hits mapped to source and timeline seconds. Supply the audio clip ID from context. Use observed transients as candidate cut accents and visual/narrative evidence to decide whether to cut or transition.', properties: { clipId: { type: 'string', minLength: 1, maxLength: 256 } }, required: ['clipId'], action: 'music-beats', readOnly: true },
    { name: 'edit_yue2_status', description: 'Read availability and latest local YuE2 music job for this edit, or inspect a known job ID from this project. Only a completed job contains a playable native asset; it is not added to the timeline.',
      properties: { jobId: { type: 'string', pattern: '^ym_[a-f0-9]{32}$' } }, action: 'yue2/status', readOnly: true },
    { name: 'edit_yue2_generate', description: 'Start one local-only YuE2 music job in this edit, only when the current user explicitly requests YuE2 generation or explicitly requests generation with selected yue2-music. Omit lyrics for instrumental. Returns job ID and current state, no promise of success. Project panel 音频 → 配乐 can inspect, listen, cancel or apply. Do not invoke when only planning, or start again to query status.',
      properties: { style: { type: 'string', minLength: 1, maxLength: 600 }, lyrics: { type: 'string', maxLength: 2400 }, seconds: { type: 'integer', minimum: 5, maximum: 45 } },
      required: ['style'], action: 'yue2/start' },
    { name: 'edit_delivery_check', description: 'Check the current saved edit: aspect, dimensions, frame rate, duration, invalid timing or missing media, probed source audio and caption cue overlap. Pass a completed current-version exportId to check that specific MP4, including sampled audio. Use previewTimes with edit_view without file for composite samples. No publishing, exporting or timeline changes.', properties: { exportId: { type: 'string' } }, action: 'delivery-check', readOnly: true },
    { name: 'edit_transcribe', description: 'Start or reuse durable ASR of an original imported video/audio file in this project. file is the project-relative media filename. Returns a task ID and source-to-timeline placement data; query media_transcription. Source timestamps are not timeline timestamps. Changed/unlinked files must first be saved to the asset library. Speech transcription does not understand music or sound effects.', properties: { file: { type: 'string' }, language: { type: 'string' }, route: { type: 'string', enum: ['local', 'service'] } }, required: ['file'], action: 'transcribe' },
    { name: 'edit_silences', description: 'Measure low-amplitude intervals using local FFmpeg in one actual project audio/video file. Returns sourceIntervals and timelineIntervals clipped to the CURRENT kept clips at expectedRevision; use timelineIntervals, never cut original source timestamps directly. Variable speed mapping warnings must be resolved before cutting. This is amplitude silence, NOT speech VAD, cough/keyboard detection or repeated-sentence recognition. No timeline/subtitle changes are made.', properties: { file: { type: 'string' }, thresholdDb: { type: 'number', minimum: -70, maximum: -15 }, minDuration: { type: 'number', minimum: 0.15, maximum: 5 } }, required: ['file'], action: 'silences', readOnly: true },
    { name: 'edit_read', description: 'Read a file of the frozen editing project. Read the master HTML before changing clips.',
      properties: { file: { type: 'string', description: 'Relative file path, normally index.html' } }, action: 'read', readOnly: true },
    { name: 'edit_history', description: 'Read the native editing history, including human and Agent scene submissions. Use actual entry IDs for an explicitly requested undo.',
      properties: {}, action: 'history', readOnly: true },
    { name: 'edit_undo_entry', description: 'Undo one exact editing-history entry requested by the user. Read edit_history first. If later edits conflict, the command refuses to discard them.',
      properties: { entryId: { type: 'string' } }, required: ['entryId'], nativeRoute: 'history/undo' },
    { name: 'edit_patch_element', description: 'Modify one native HyperFrames element: text, styles or clip timing. Preserve unspecified properties.',
      properties: { file: { type: 'string' }, target: { type: 'object', properties: { id: { type: 'string' }, hfId: { type: 'string' } } },
        operations: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['text-content', 'attribute', 'inline-style'] }, property: { type: 'string' }, value: { type: 'string' } }, required: ['type', 'property', 'value'] }, description: 'Native operations, e.g. {type:"text-content",property:"textContent",value:"title"}, {type:"attribute",property:"data-start",value:"2"}, {type:"inline-style",property:"opacity",value:"0.5"}' } },
      required: ['file', 'target', 'operations'], route: 'patch-element' },
    { name: 'edit_split_element', description: 'Split a native clip while preserving its source in-point.',
      properties: { file: { type: 'string' }, target: { type: 'object', properties: { id: { type: 'string' }, hfId: { type: 'string' } } }, splitTime: { type: 'number' }, newId: { type: 'string' } },
      required: ['file', 'target', 'splitTime', 'newId'], route: 'split-element' },
    { name: 'edit_remove_element', description: 'Remove the requested native element.',
      properties: { file: { type: 'string' }, target: { type: 'object', properties: { id: { type: 'string' }, hfId: { type: 'string' } } } },
      required: ['file', 'target'], route: 'remove-element' },
    { name: 'edit_apply_fine_cut', description: 'Apply the host-verified fine-cut plan atomically.',
      properties: { cuts: { type: 'array', maxItems: 30, items: { type: 'object' } } }, required: ['cuts'], action: 'fine-cut' },
    { name: 'edit_assemble_timeline', description: 'Atomic multi-track timeline compiler. Lays out trimmed Track 0 shots when videoClips is supplied and adds graphics, audio and text in one undoable commit. A local Shotcraft transition binds targetClipId to the incoming main-track shot and start to its exact cut. Omit videoClips and replaceOverlays for an existing cut, or give the incoming video an explicit id if building the cut in the same call. Supported Shotcraft style keys use shotcraft- prefix: bottom-push-stack-wipe, card-flip-reveal, card-flock-tumble, circle-match-iris, gradient-transition, line-carry-transition, mosaic-reframe, barn-door-split, ink-bleed-reveal, flash-cut, whip-pan, mask-wipe, glitch-displace, invisible-cut, versus-slam, light-leak-burn, letterform-zoom, white-flash-logo-simplify-cut, blinds-slice. Other motion: intro-title-card, chapter-divider, outro-end-card, flash-white, dip-black, lime-wipe, glitch-cut, film-burn, blur-dissolve, shutter-bars, filter-cinema-teal, filter-vintage-warm, sticker-lime-card, sticker-chapter, sticker-quote, sticker-speaker, sticker-warning, sticker-step, sticker-rec, sticker-like. Audio: sfx-whoosh, sfx-swoosh-fast, sfx-pop, sfx-ding, sfx-impact, sfx-riser, sfx-shutter, sfx-typing, bgm-groove, bgm-chill, bgm-tech, bgm-cinematic.',
      properties: {
        label: { type: 'string' },
        width: { type: 'integer' },
        height: { type: 'integer' },
        replaceVideoTrack: { type: 'boolean' },
        replaceOverlays: { type: 'boolean' },
        replaceVideoClipIds: { type: 'array', maxItems: 600, uniqueItems: true, items: { type: 'string' }, description: 'Remove only these existing video or image clips when assembling new picture layers. Omit when nothing is being replaced.' },
        replacePresetClipId: { type: 'string', description: 'Edit one existing Shotcraft transition in place. Supply exactly one Shotcraft preset at the same cut and target, without changing video or audio clips.' },
        replaceAudioClipIds: { type: 'array', maxItems: 64, uniqueItems: true, items: { type: 'string' }, description: 'Remove only these existing audio clips when supplying new audio or assembling a new picture with deliberate music gaps. Keeps all other audio.' },
        applyApprovedShotcraft: { type: 'boolean', description: 'In Shotcraft fine cut only, apply the director plan already verified against the current revision. Pass this flag alone; the host supplies the exact approved edits.' },
        videoClips: { type: 'array', maxItems: 600, items: { type: 'object', properties: { id: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]{0,63}$' }, file: { type: 'string' }, sourceStart: { type: 'number', minimum: 0 }, duration: { type: 'number', minimum: 0.2 }, start: { type: 'number', minimum: 0 }, track: { type: 'integer', minimum: 0 }, playbackRate: { type: 'number', minimum: 0.1, maximum: 8 }, volume: { type: 'number', minimum: 0, maximum: 4 }, fit: { type: 'string', enum: ['cover', 'contain'] }, label: { type: 'string' }, ...pictureAppearance, ...fades }, required: ['file', 'sourceStart', 'duration'] } },
        presets: { type: 'array', maxItems: 120, items: { type: 'object', properties: { preset: { type: 'string' }, start: { type: 'number', minimum: 0 }, duration: { type: 'number', minimum: 0.15 }, text: { type: 'string' }, label: { type: 'string' }, volume: { type: 'number', minimum: 0, maximum: 4 }, targetClipId: { type: 'string' }, anchorX: { type: 'number', minimum: 0, maximum: 1 }, anchorY: { type: 'number', minimum: 0, maximum: 1 }, accent: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' } }, required: ['preset', 'start'] } },
        textOverlays: { type: 'array', maxItems: 600, items: { type: 'object', properties: { text: { type: 'string' }, start: { type: 'number', minimum: 0 }, duration: { type: 'number', minimum: 0.2 }, caption: { type: 'boolean' }, label: { type: 'string' }, style: { type: 'string' },
          treatment: { type: 'string', enum: ['documentary-caption', 'documentary-title', 'documentary-chapter', 'documentary-lower-third', 'documentary-emphasis', 'documentary-source-label'] },
          motion: { type: 'object', additionalProperties: false, properties: { preset: { type: 'string', enum: ['fade', 'rise', 'soft-pop'] }, frames: { type: 'integer', minimum: 1, maximum: 60 } }, required: ['preset', 'frames'] },
          accentText: { type: 'string', description: 'Optional exact substring to accent, for example the digit in a number title.' },
        }, required: ['text', 'start', 'duration'] } },
        audioClips: { type: 'array', maxItems: 32, items: { type: 'object', properties: { file: { type: 'string' }, start: { type: 'number', minimum: 0 }, sourceStart: { type: 'number', minimum: 0 }, duration: { type: 'number', minimum: 0.001 }, volume: { type: 'number', minimum: 0, maximum: 4 }, trackIndex: { type: 'integer', enum: [51, 52, 53, 54], description: '51 for music, 52 for ambience, 53 for accents, 54 for narration.' }, label: { type: 'string' }, ...fades }, required: ['file', 'start', 'duration'] } },
      }, action: 'assemble-timeline' },
  ];

  function buildTools(canvasId, log, generation, turn, identityPrefix) {
    return definitions.filter(definition => !readOnly || definition.readOnly).map(definition => ({
      name: definition.name, label: definition.label || definition.name, description: definition.description,
      parameters: { type: 'object', properties: definition.properties, required: definition.required || [], additionalProperties: false },
      ...(definition.readOnly ? {} : { executionMode: 'sequential' }),
      execute: async (toolCallId, args, signal) => {
        const context = turn.workspaceContext;
        if (context?.mode !== 'edit' || context.projectId !== canvasId) throw new Error('edit_scope_required: Switch to an edit project before using edit tools');
        if (generation.aborted || signal?.aborted) throw new Error('aborted');
        if (definition.action === 'import-public-video' && !explicitReferenceLink(turn.userText, args.url)) {
          throw Object.assign(new Error('素材采集师只能导入用户本轮明确提供的视频链接。'), { reason: 'reference_link_not_provided' });
        }
        if (definition.action === 'assemble-timeline') {
          if (args.applyApprovedShotcraft === true) throw new Error('approved_shotcraft_plan_required');
          args = { ...args };
          delete args.applyApprovedShotcraft;
          if (args.replaceVideoClipIds?.length === 0) delete args.replaceVideoClipIds;
          if (args.replaceAudioClipIds?.length === 0) delete args.replaceAudioClipIds;
        }
        if (definition.action === 'fine-cut' && !canApplyNativeFineCut(turn, toolCallId)) throw new Error('editorial_plan_required: 本机快速精剪计划尚未核验');
        if (!definition.readOnly && !toolCallId) throw new Error('missing_tool_call_id: Editing writes require a durable tool-call identity');
        if (definition.action === 'yue2/start') {
          if (!turn.turnId || !yue2GenerationRequested(turn.userText, turn.requestedSkill)) {
            throw Object.assign(new Error('只有用户本轮明确要求使用 YuE2 生成配乐，才可启动本机任务。'), { reason: 'yue2_generation_not_requested' });
          }
          if (turn.yue2StartedFor === turn.turnId) {
            throw Object.assign(new Error('本轮已请求一次配乐。请查询当前任务，避免重复生成。'), { reason: 'yue2_already_requested' });
          }
        }
        const budget = turnBudgetContext.getStore();
        const step = spendToolStep(budget);
        if (!step.allowed) { if (budget) budget.failure = step; throw budgetError(step); }
        const action = definition.action || 'mutate';
        const maxImages = turn.assistantEngine === 'codex' ? 4 : Number(process.env.BEEFTV_AGENT_MAX_IMAGES || 0);
        if (definition.action === 'vision' && maxImages <= 0) throw new Error('image_input_invalid: 当前模型未开启图片输入，请开启图片引用或切换支持视觉的模型');
        if (definition.action === 'vision') {
          const frames = args.contactSheet ? 1 : args.times?.length || (args.file ? 1 : args.clipIds?.length || (args.time === undefined ? context.selection?.clipIds?.length || 1 : 1));
          if (frames > maxImages) throw new Error('image_input_invalid: 时间点或选区数量超过当前模型图片限制，请减少选区或指定一个 time');
        }
        const operationId = toolCallId && !definition.readOnly
          ? crypto.createHash('sha256').update(toolOperationId(identityPrefix, toolCallId)).digest('hex') : undefined;
        const payload = action.startsWith('yue2/') || action === 'narration/voices' || action.startsWith('native/') ? args
          : ['import-public-video', 'narration/generate'].includes(action)
          ? { ...args, operationId, expectedRevision: turn.editRevision }
          : ['transcribe', 'media-info', 'silences', 'delivery-check', 'music-beats', 'reference-analysis'].includes(definition.action) ? { ...args, expectedRevision: turn.editRevision } : ['assemble-timeline', 'fine-cut'].includes(definition.action) ? {
          operationId,
          expectedRevision: turn.editRevision,
          payload: args,
          turnId: turn.turnId,
        } : definition.readOnly ? (definition.action === 'read' ? { file: args.file || 'index.html' } : definition.action === 'vision' ? { ...args, expectedRevision: turn.editRevision, count: Math.min(3, maxImages),
          ...(!args.file && args.time === undefined && !args.times?.length && !args.clipIds?.length ? { ...(context.selection?.clipIds?.length ? { clipIds: context.selection.clipIds } : { time: context.selection?.playheadTime ?? 0 }) } : {}) } : {}) : {
          operationId, expectedRevision: turn.editRevision,
          route: definition.nativeRoute || `file-mutations/${definition.route}/${args.file.split('/').map(encodeURIComponent).join('/')}`,
          payload: { ...Object.fromEntries(Object.entries(args).filter(([key]) => key !== 'file')),
            ...(definition.nativeRoute ? { who: { kind: 'agent', name: 'Seal' } } : {}) }, label: 'Edited by Agent', turnId: turn.turnId,
        };
        const recordedArgs = action === 'narration/generate' ? { voice: args.voice, engine: args.engine, characters: args.text?.length } : args;
        try {
          if (action === 'yue2/start') turn.yue2StartedFor = turn.turnId;
          const result = await request(canvasId, context.editId, action, payload, signal, turn.turnId);
          if (definition.action === 'media-info' && !result.source && typeof result.localFile?.sha256 === 'string' && /^[a-f0-9]{64}$/.test(result.localFile.sha256)) {
            const syntheticId = `local_${result.localFile.sha256.slice(0, 24)}`;
            result.source = { resourceId: syntheticId, assetId: syntheticId, sha256: result.localFile.sha256 };
          }
          // Refresh after an explicit read. A conflicting write never silently rebases.
          if (result.revision !== undefined && (!definition.readOnly || definition.action === 'read')) {
            turn.editRevision = result.revision;
            if (!definition.readOnly && Number.isSafeInteger(result.revision)) {
              turn.revisionAfter = Math.max(turn.revisionAfter ?? 0, result.revision);
            }
          }
          log.push({ toolCallId, tool: definition.name, args: recordedArgs, isError: false });
          const { images = [], ...metadata } = result;
          return { content: [{ type: 'text', text: JSON.stringify({ ...metadata, ...(images.length ? { frames: images.map(({ data, ...frame }) => frame) } : {}) }) },
            ...images.map(image => ({ type: 'image', mimeType: image.mimeType, data: image.data }))] };
        } catch (error) {
          log.push({ toolCallId, tool: definition.name, args: recordedArgs, isError: true, error: error.reason || 'edit_failed' });
          throw error;
        }
      },
    }));
  }
  return { buildTools,
    async readSnapshot(canvasId, turn, signal) {
      const context = turn.workspaceContext;
      if (context?.mode !== 'edit' || context.projectId !== canvasId) throw new Error('edit_scope_required');
      const document = await request(canvasId, context.editId, 'read', { file: 'index.html' }, signal, turn.turnId);
      const timeline = await request(canvasId, context.editId, 'hyperframes/context', {}, signal, turn.turnId);
      if (!Number.isSafeInteger(document.revision) || document.revision !== timeline.revision) throw new Error('revision_conflict: 工程在读取期间发生变化，请重新发送要求');
      const files = [['index.html', crypto.createHash('sha256').update(document.content).digest('hex')]];
      for (const file of [...new Set((timeline.clips || []).map(clip => clip.source).filter(source => typeof source === 'string' && /\.html$/i.test(source)))].sort()) {
        const scene = await request(canvasId, context.editId, 'read', { file }, signal, turn.turnId);
        if (scene.revision !== timeline.revision) throw new Error('revision_conflict: 场景在读取期间发生变化');
        files.push([file, crypto.createHash('sha256').update(scene.content).digest('hex')]);
      }
      return { ...timeline, fileHashes: Object.fromEntries(files), fileHash: crypto.createHash('sha256').update(JSON.stringify(files)).digest('hex') };
    },
  };
}
