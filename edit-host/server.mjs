import http from 'node:http';
import { createVisualFrames } from './visual-frames.mjs';
import { createSilenceAnalysis } from './silence-analysis.mjs';
import { createReferenceAnalysis } from './reference-analysis.mjs';
import { createEditorialDelivery } from './editorial-delivery.mjs';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import { parseHTML } from 'linkedom';
import { createReadStream } from 'node:fs';
import { createProjectStore, failure } from './project-store.mjs';
import { createStudioGateway, readBody, sendError } from './studio-gateway.mjs';
import { createProjectTimelines } from './project-timelines.mjs';
import { createHypitScenes } from './hypit-scenes.mjs';
import { createLibraryMedia } from './library-media.mjs';
import { listSavedExports, savedExport } from './saved-exports.mjs';
import { createHypitProductions } from './hypit-productions.mjs';
import { configureBundledRuntime } from './bundled-runtime.mjs';
import { createHyperframesScenes } from './hyperframes-scenes.mjs';
import { assembleProductTimeline, smartPolishTalkingHead, searchStockMediaCatalog, importStockMediaAsset } from './studio-product-source.mjs';
import { applySpeechTemplate, readSpeechTemplateSource } from './speech-template.mjs';
import { applyFineCut } from './fine-cut.mjs';
import { readMusicBeats } from './music-beats.mjs';
import { createSourceTranscripts } from './source-transcripts.mjs';
import { createPublicVideoImport } from './public-video-import.mjs';
import { createNarrationTools } from './voice-studio-engine.mjs';
import { createHeliuNativeEngine } from './heliu-native-engine.mjs';
import { detectJianyingDraftsRoot, exportJianyingDraft } from './jianying-export.mjs';
import { createBotSkillManager } from './bot-skill-manager.mjs';

configureBundledRuntime();

const token = process.env.BEEFTV_EDIT_HOST_TOKEN;
const dataDir = process.env.BEEFTV_EDIT_DATA_DIR;
if (!token || !dataDir || !path.isAbsolute(dataDir)) throw new Error('The product must provide an absolute edit data directory and a private host token');
const store = createProjectStore(dataDir);
const timelines = createProjectTimelines(store);
const gateway = createStudioGateway(store);
const scenes = createHypitScenes(store, gateway);
const media = createLibraryMedia(store, gateway);
const publicVideos = createPublicVideoImport(store, gateway);
const productions = createHypitProductions(store, scenes);
const hyperframes = createHyperframesScenes(store);
const visuals = createVisualFrames(store);
const silences = createSilenceAnalysis(store, visuals);
const references = createReferenceAnalysis(store, visuals);
const delivery = createEditorialDelivery(store, visuals);
const transcripts = createSourceTranscripts(store);
const narration = createNarrationTools(store, gateway);
const nativeEngine = createHeliuNativeEngine(store);
const botSkills = createBotSkillManager({ dataDir: path.dirname(dataDir) });
const sameToken = value => typeof value === 'string' && value.length === token.length
  && crypto.timingSafeEqual(Buffer.from(value), Buffer.from(token));

function servePreview(req, res, { file, receipt }) {
  const size = receipt.size;
  const headers = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  let status = 200, start = 0, end = size - 1;
  if (req.headers.range) {
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (range?.[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
    } else if (range?.[2]) start = Math.max(0, size - Number(range[2]));
    if (!range || !range[1] && !range[2] || !Number.isSafeInteger(start) || start > end) {
      res.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  res.writeHead(status, { ...headers, 'Content-Length': end - start + 1 });
  if (req.method === 'HEAD') return res.end();
  const stream = createReadStream(file, { start, end });
  stream.once('error', () => res.destroy());
  res.once('close', () => stream.destroy());
  stream.pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    if (!sameToken(req.headers['x-beeftv-edit-host'])) throw failure('host_token_required', 'Private product control channel', 403);
    const url = new URL(req.url, 'http://127.0.0.1');
    const importing = req.method === 'POST' && /^\/edits\/[a-zA-Z0-9_-]+\/(?:hypit\/)?assets\/import$/.test(url.pathname);
    const body = importing ? JSON.parse(Buffer.from(String(req.headers['x-beeftv-media-metadata'] || ''), 'base64').toString())
      : ['GET', 'HEAD'].includes(req.method) ? {} : JSON.parse((await readBody(req)).toString() || '{}');
    let data;
    if (req.method === 'GET' && url.pathname === '/update/status') {
      data = { ready: store.busy() + gateway.busy() + nativeEngine.busy() + productions.busy() + hyperframes.busy() + visuals.busy() + silences.busy() + references.busy() + narration.busy() + publicVideos.busy() === 0 };
    } else if (req.method === 'GET' && url.pathname === '/wechat-channels/status') {
      data = await nativeEngine.getWechatChannelsStatus();
    } else if (req.method === 'POST' && url.pathname === '/wechat-channels/credentials') {
      data = await nativeEngine.saveWechatChannelsCredentials(body);
    } else if (req.method === 'POST' && url.pathname === '/timelines') {
      data = await timelines.manage(body.projectId, body);
    } else if (req.method === 'POST' && url.pathname === '/open') {
      data = await timelines.open(body.projectId, { timelineId: body.timelineId, activate: true }, async editId => {
        if (body.native === true) {
          const st = await store.state(editId);
          const mediaBaseUrl = await nativeEngine.issueMediaBaseUrl(editId);
          return { editId, projectId: st.projectId, revision: st.revision, studioUrl: '', ticket: '', native: true, mediaBaseUrl };
        }
        return (await gateway.open(editId)).ticket(body.parentOrigin, body.theme);
      });
    } else if (req.method === 'POST' && url.pathname === '/production/open') {
      data = await timelines.open(body.projectId, { timelineId: body.timelineId, editId: body.editId }, editId => productions.open(editId));
    } else {
      const match = /^\/edits\/([a-zA-Z0-9_-]+)(\/.*)?$/.exec(url.pathname);
      if (!match) throw failure('not_found', 'Unknown editor operation', 404);
      const [, editId, action = ''] = match;
      const state = await store.state(editId);
      if (state.projectId !== url.searchParams.get('projectId')) throw failure('edit_scope_mismatch', 'This edit belongs to another project', 403);
      await timelines.requireVisible(state);
      const preview = /^\/hyperframes\/candidates\/(candidate_[0-9a-f]{32})\/preview$/.exec(action);
      if (preview && ['GET', 'HEAD'].includes(req.method)) return servePreview(req, res, await hyperframes.readPreview(editId, preview[1]));
      // Self-owned HeliuNLE native engine routes (zero HyperFrames Studio / iframe overhead!)
      if (action.startsWith('/native/')) {
        const sub = action.slice('/native/'.length);
        if (['GET', 'HEAD'].includes(req.method) && sub.startsWith('media/')) {
          const relMedia = decodeURIComponent(sub.slice('media/'.length));
          await nativeEngine.streamMedia(req, res, editId, relMedia, { original: url.searchParams.get('original') === '1' });
          return;
        }
        if (['GET', 'HEAD'].includes(req.method) && sub.startsWith('preview-stream/')) {
          const key = sub.slice('preview-stream/'.length);
          await nativeEngine.streamSeamlessPreview(req, res, editId, key);
          return;
        }
        if (req.method === 'GET' && sub === 'thumb') {
          await nativeEngine.serveThumb(req, res, editId, url.searchParams.get('path'), url.searchParams.get('t'));
          return;
        }
        if (req.method === 'GET' && sub === 'document') {
          data = await nativeEngine.loadDocument(editId);
        } else if (req.method === 'POST' && sub === 'save') {
          data = await nativeEngine.saveDocument(editId, body);
        } else if (req.method === 'POST' && sub === 'voice-enhance') {
          data = await nativeEngine.setVoiceEnhance(editId, body?.mode);
        } else if (req.method === 'POST' && sub === 'sensory-inspect') {
          data = await nativeEngine.sensoryInspectEdit(editId);
        } else if (req.method === 'POST' && sub === 'taste-brief') {
          data = await nativeEngine.setTasteBrief(editId, body);
        } else if (req.method === 'POST' && sub === 'matched-sfx') {
          data = await nativeEngine.findMatchedSfx(editId, body);
        } else if (req.method === 'POST' && sub === 'aesthetic-audit') {
          data = await nativeEngine.auditAesthetics(editId);
        } else if (req.method === 'POST' && sub === 'export') {
          const job = await nativeEngine.startExport(editId, body);
          const { _promise, ...cleanJob } = job;
          data = cleanJob;
        } else if (req.method === 'POST' && sub === 'export-sync') {
          data = await nativeEngine.exportSync(editId, body);
        } else if (req.method === 'GET' && /^export\/nexp_[a-f0-9]+$/.test(sub)) {
          data = nativeEngine.getExportJob(sub.split('/')[1]);
        } else if (req.method === 'POST' && sub === 'reveal') {
          data = await nativeEngine.revealOutput(body.path);
        } else if (req.method === 'GET' && sub === 'sfx-catalog') {
          data = { items: await nativeEngine.loadSfxCatalog() };
        } else if (req.method === 'POST' && sub === 'sfx-import') {
          data = await nativeEngine.importBuiltinSfx(editId, body.sfxId);
        } else if (req.method === 'GET' && sub === 'canvas-templates') {
          data = await nativeEngine.loadCanvasTemplates();
        } else if (req.method === 'POST' && sub === 'canvas-template') {
          data = await nativeEngine.applyCanvasTemplate(editId, body);
        } else if (req.method === 'POST' && sub === 'canvas-plate-import') {
          data = await nativeEngine.importCanvasPlateToMedia(editId, body.themeId, body.orientation);
        } else if (['GET', 'POST'].includes(req.method) && (sub === 'pro-tools' || sub === 'pro-tools/detect')) {
          data = await nativeEngine.detectProTools();
        } else if (req.method === 'POST' && sub === 'pro-tools/blender') {
          data = await nativeEngine.runBlenderTool(editId, body);
        } else if (req.method === 'POST' && sub === 'pro-tools/after-effects') {
          data = await nativeEngine.runAfterEffectsTool(editId, body);
        } else if (req.method === 'POST' && sub === 'pro-tools/code-motion') {
          data = await nativeEngine.runCodeMotionTool(editId, body);
        } else if (req.method === 'POST' && sub === 'browser-capture') {
          data = await nativeEngine.captureBrowserVisual(editId, body);
        } else if (req.method === 'POST' && sub === 'web-image-search') {
          data = await nativeEngine.searchWebImage(editId, body);
        } else if (req.method === 'POST' && sub === 'motion-card') {
          data = await nativeEngine.renderMotionCard(editId, body);
        } else if (req.method === 'POST' && sub === 'export-remotion') {
          data = await nativeEngine.exportRemotionProject(editId, body);
        } else if (req.method === 'POST' && sub === 'fredtalk-catalog') {
          data = await nativeEngine.searchFredTalkCatalog(body || {});
        } else if (req.method === 'GET' && sub === 'wechat-channels/status') {
          data = await nativeEngine.getWechatChannelsStatus();
        } else if (req.method === 'POST' && sub === 'wechat-channels/credentials') {
          data = await nativeEngine.saveWechatChannelsCredentials(body);
        } else if (req.method === 'POST' && sub === 'wechat-channels/search') {
          data = await nativeEngine.searchWechatChannels(body);
        } else if (req.method === 'POST' && sub === 'wechat-channels/download') {
          data = await nativeEngine.downloadWechatChannel(editId, body);
        } else if (req.method === 'POST' && sub === 'media-catalog') {
          data = await nativeEngine.batchCatalogMedia(editId, body);
        } else if (req.method === 'POST' && sub === 'media-organize') {
          data = await nativeEngine.organizeMediaPool(editId, body);
        } else if (req.method === 'POST' && sub === 'media-assemble-sorted') {
          data = await nativeEngine.assembleSortedMediaPool(editId);
        } else if (['GET', 'POST'].includes(req.method) && sub === 'bot-skills') {
          data = await botSkills.listBotSkills();
        } else if (req.method === 'POST' && sub === 'bot-skills/read') {
          data = await botSkills.readBotSkill(body.skillId || body.botKey);
        } else if (req.method === 'POST' && sub === 'bot-skills/tune') {
          data = await botSkills.tuneBotSkill(body);
        } else if (req.method === 'GET' && sub === 'jianying-status') {
          const draftsRoot = await detectJianyingDraftsRoot();
          data = { detected: Boolean(draftsRoot), draftsRoot };
        } else if (req.method === 'POST' && sub === 'export-jianying') {
          data = await store.locked(editId, () => exportJianyingDraft(store, editId, body));
        } else {
          throw failure('not_found', 'Unknown native engine operation', 404);
        }
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ code: 0, data, msg: '' }));
        return;
      }
      const yue2 = req.method === 'POST' && ['/yue2/status', '/yue2/start'].includes(action);
      const sourceTranscript = req.method === 'POST' && /^\/source-transcripts\/(read|bind|settle|correct)$/.exec(action);
      const inspectingImport = req.method === 'POST' && action === '/inspect-import';
      const narrationAction = req.method === 'POST' && /^\/narration\/(voices|generate)$/.exec(action);
      const importingPublic = req.method === 'POST' && action === '/import-public-video';
      const nativeRead = req.method === 'GET' && ['/materials', '/context', '/exports'].includes(action);
      const owned = yue2 || sourceTranscript || inspectingImport || narrationAction || importingPublic || nativeRead ? null : await gateway.open(editId);
      if (req.method === 'GET' && action === '/materials') {
        const doc = await nativeEngine.loadDocument(editId);
        data = {
          materials: (doc.media || []).map(item => ({
            file: item.file,
            title: item.label || path.basename(item.file),
            kind: item.kind,
            ...(item.assetId ? { assetId: item.assetId } : {}),
          })),
        };
      } else if (req.method === 'GET' && action === '/context') {
        const doc = await nativeEngine.loadDocument(editId);
        data = {
          projectId: state.projectId,
          editId,
          revision: doc.revision,
          selection: { clipIds: [], time: 0 },
          overview: {
            width: doc.width,
            height: doc.height,
            duration: doc.duration,
            clipCount: doc.clips.length,
            clips: doc.clips.slice(0, 20).map(c => ({
              id: c.id,
              label: String(c.label || '').slice(0, 120),
              start: c.start,
              duration: c.duration,
              track: c.trackId,
            })),
          },
          recentChanges: [],
        };
      } else if (sourceTranscript) data = await transcripts(editId, sourceTranscript[1], body);
      else if (inspectingImport) data = await media.inspectImport(body);
      else if (importingPublic) {
        const controller = new AbortController();
        const cancel = () => { if (!res.writableEnded) controller.abort(); };
        res.once('close', cancel);
        try { data = await publicVideos.import(editId, body, controller.signal); }
        finally { res.off('close', cancel); }
      }
      else if (narrationAction) {
        const controller = new AbortController();
        const cancel = () => { if (!res.writableEnded) controller.abort(); };
        res.once('close', cancel);
        try {
          data = narrationAction[1] === 'voices'
            ? await narration.voices({ engine: body.engine, signal: controller.signal })
            : await narration.generate(editId, body, { signal: controller.signal });
        } finally { res.off('close', cancel); }
      }
      else if (yue2) {
        if (action === '/yue2/start') data = await gateway.music.start(editId, body);
        else if (body.jobId !== undefined) data = { job: await gateway.music.find(editId, body.jobId) };
        else data = await gateway.music.status(editId);
      } else if (req.method === 'POST' && action === '/vision') {
        data = await visuals.read(editId, body, owned);
      }
      else if (req.method === 'POST' && action === '/media-info') data = await visuals.info(editId, body, owned);
      else if (req.method === 'POST' && action === '/reference-analysis') {
        const controller = new AbortController();
        const cancel = () => { if (!res.writableEnded) controller.abort(); };
        res.once('close', cancel);
        try { data = await references.analyze(editId, body, owned, { signal: controller.signal }); }
        finally { res.off('close', cancel); }
      }
      else if (req.method === 'POST' && action === '/music-beats') data = await readMusicBeats(store, editId, body, owned);
      else if (req.method === 'POST' && action === '/delivery-check') {
        const controller = new AbortController();
        const cancel = () => { if (!res.writableEnded) controller.abort(); };
        res.once('close', cancel);
        try { data = await delivery.check(editId, body, owned, { signal: controller.signal }); }
        finally { res.off('close', cancel); }
      }
      else if (req.method === 'POST' && action === '/speech-template-source') data = await readSpeechTemplateSource(store, editId, body);
      else if (req.method === 'POST' && action === '/speech-template') {
        const { operationId, expectedRevision, clipId, templateId, segments } = body;
        const input = { clipId, templateId, segments };
        const requestKey = crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex');
        const receipt = state.receipts?.[operationId];
        let intervals = [];
        if (!receipt && templateId !== 'talk-add-captions') {
          const source = await readSpeechTemplateSource(store, editId, input);
          if (source.revision !== expectedRevision) throw failure('revision_conflict', '分析期间时间线有改动，请基于最新版本重新套用', 409);
          const controller = new AbortController();
          const cancel = () => { if (!res.writableEnded) controller.abort(); };
          res.once('close', cancel);
          try {
            intervals = (await silences.analyze(editId, { file: source.file, expectedRevision, thresholdDb: -34,
              minDuration: .48 }, owned, { signal: controller.signal })).sourceIntervals;
          } finally { res.off('close', cancel); }
        }
        data = await store.transaction(editId, { operationId, expectedRevision, requestKey },
          () => applySpeechTemplate(store, owned, editId, input, intervals));
      }
      else if (req.method === 'POST' && action === '/silences') {
        const controller = new AbortController();
        const cancel = () => { if (!res.writableEnded) controller.abort(); };
        res.once('close', cancel);
        try { data = await silences.analyze(editId, body, owned, { signal: controller.signal }); }
        finally { res.off('close', cancel); }
      }
      else if (req.method === 'GET' && action === '') data = state;
      else if (req.method === 'POST' && action.startsWith('/hypit/')) {
        const command = action.slice('/hypit/'.length);
        if (command === 'open') data = await productions.open(editId);
        else if (command === 'read') data = await productions.read(editId, body);
        else if (command === 'write') data = await productions.write(editId, body);
        else if (command === 'start') data = await productions.start(editId, body);
        else if (command === 'status') data = await productions.status(editId, body.jobId);
        else if (command === 'list') data = await productions.list(editId);
        else if (command === 'cancel') data = await productions.cancel(editId, body.jobId);
        else if (command === 'publish') data = await productions.publish(editId, body);
        else if (command === 'assets/import' && importing) data = await productions.importAsset(editId, body, req);
        else if (command === 'frames') data = await productions.frames(editId, body);
        else throw failure('command_forbidden', 'Unknown Hypit operation', 403);
      }
      else if (req.method === 'POST' && action === '/assets/import-local') {
        const { resourceKey, ...input } = body;
        if (typeof resourceKey !== 'string' || !resourceKey) throw failure('local_resource_required', '缺少已保存的本机素材');
        data = await media.importMedia(editId, input, null, resourceKey);
      }
      else if (importing) data = await media.importMedia(editId, body, req);
      else if (req.method === 'GET' && action === '/exports') data = await listSavedExports(store, editId);
      else if (req.method === 'GET' && action === '/materials') data = await store.locked(editId, async () => {
        const response = await owned.studio.app.request(`/api/projects/${editId}`);
        if (!response.ok) throw failure('materials_unavailable', '无法读取当前剪辑工程的素材', response.status);
        const { files } = await response.json();
        const { document } = parseHTML(await fs.readFile(path.join(store.workDir(editId), 'index.html'), 'utf8'));
        const labels = new Map([...document.querySelectorAll('[src][data-label]')].map(node => [node.getAttribute('src')?.replace(/^\.\//, ''), node.getAttribute('data-label')]));
        const assetIDs = new Map();
        for (const node of document.querySelectorAll('meta[name="beeftv-asset-name"][data-label]')) {
          const file = node.getAttribute('content');
          if (file && !labels.has(file)) labels.set(file, node.getAttribute('data-label'));
          if (file && node.hasAttribute('data-beeftv-asset-id')) assetIDs.set(file, node.getAttribute('data-beeftv-asset-id'));
        }
        const kinds = { '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.webp': 'image', '.gif': 'image', '.svg': 'image', '.avif': 'image',
          '.mp4': 'video', '.mov': 'video', '.webm': 'video', '.m4v': 'video', '.mp3': 'audio', '.wav': 'audio', '.m4a': 'audio', '.aac': 'audio', '.ogg': 'audio', '.flac': 'audio' };
        return { materials: files.filter(file => kinds[path.extname(file).toLowerCase()]).map(file => ({ file,
          title: labels.get(file) || path.basename(file), kind: kinds[path.extname(file).toLowerCase()],
          ...(assetIDs.has(file) ? { assetId: assetIDs.get(file) } : {}) })) };
      });
      else if (req.method === 'GET' && /^\/exports\/[a-zA-Z0-9_]+\/file$/.test(action)) {
        const exported = await savedExport(store, editId, action.split('/')[2]);
        if (exported.summary.status !== 'complete' || exported.summary.format !== 'mp4') throw failure('export_not_ready', 'Only completed MP4 exports can enter the asset library', 409);
        const info = await fs.lstat(exported.file);
        if (!info.isFile() || info.isSymbolicLink()) throw failure('export_not_ready', 'Export file is unavailable', 409);
        res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': info.size, 'Cache-Control': 'no-store' });
        const stream = createReadStream(exported.file);
        res.once('close', () => stream.destroy()); stream.on('error', () => res.destroy()); stream.pipe(res); return;
      }
      else if (req.method === 'POST' && action === '/candidates') data = await scenes.create(editId, body);
      else if (req.method === 'GET' && action === '/candidates') data = await scenes.list(editId);
      else if (req.method === 'POST' && action === '/promote') data = await scenes.promote(editId, body);
      else if (req.method === 'POST' && action === '/hyperframes/context') data = await hyperframes.context(editId, gateway);
      else if (req.method === 'POST' && action === '/hyperframes/candidate') data = await hyperframes.create(editId, body);
      else if (req.method === 'POST' && action === '/hyperframes/inspect') data = await hyperframes.inspect(editId, body);
      else if (req.method === 'POST' && action === '/hyperframes/review') data = await hyperframes.review(editId, body.candidateId);
      else if (req.method === 'POST' && action === '/hyperframes/preview') data = await hyperframes.renderPreview(editId, body.candidateId);
      else if (req.method === 'POST' && action === '/hyperframes/candidates') data = await scenes.list(editId);
      else if (req.method === 'POST' && action === '/hyperframes/export') data = await owned.render(body);
      else if (req.method === 'POST' && action === '/hyperframes/exports') data = await listSavedExports(store, editId);
      else if (req.method === 'POST' && action === '/assemble-timeline') {
        data = await store.transaction(editId, {
          operationId: body.operationId,
          expectedRevision: body.expectedRevision,
          requestKey: crypto.createHash('sha256').update(JSON.stringify({ action: 'assemble-timeline', payload: body.payload })).digest('hex'),
        }, async () => assembleProductTimeline(store, owned, editId, body.payload || {}));
      }
      else if (req.method === 'POST' && action === '/fine-cut') {
        data = await store.transaction(editId, { operationId: body.operationId, expectedRevision: body.expectedRevision,
          requestKey: crypto.createHash('sha256').update(JSON.stringify({ action: 'fine-cut', payload: body.payload })).digest('hex'),
        }, () => applyFineCut(store, owned, editId, body.payload));
      }
      else if (req.method === 'POST' && action === '/smart-talking-head') {
        data = await store.transaction(editId, {
          operationId: body.operationId,
          expectedRevision: body.expectedRevision,
          requestKey: crypto.createHash('sha256').update(JSON.stringify({ action: 'smart-talking-head', payload: body.payload || body })).digest('hex'),
        }, async () => smartPolishTalkingHead(store, owned, editId, body.payload || body || {}));
      }
      else if (req.method === 'POST' && action === '/stock-media') {
        data = await searchStockMediaCatalog(body.payload || body || {});
      }
      else if (req.method === 'POST' && action === '/import-stock-media') {
        data = await store.transaction(editId, {
          operationId: body.operationId,
          expectedRevision: body.expectedRevision,
          requestKey: crypto.createHash('sha256').update(JSON.stringify({ action: 'import-stock-media', payload: body.payload || body })).digest('hex'),
        }, async () => importStockMediaAsset(store, owned, editId, body.payload || body || {}));
      }
      else if (req.method === 'POST' && action === '/mutate') {
        let route = typeof body.route === 'string' ? body.route.trim() : '';
        // Auto-heal common agent mistakes: empty file ("file-mutations/patch-element/") or passing binary media path instead of "index.html"
        const mutMatch = /^(file-mutations\/(?:patch-element|split-element|remove-element))\/(.*)$/.exec(route);
        if (mutMatch) {
          const targetFile = decodeURIComponent(mutMatch[2] || '').trim();
          if (!targetFile || /\.(png|jpe?g|webp|gif|mp4|mov|mkv|webm|wav|mp3|ogg|m4a|aac)$/i.test(targetFile)) {
            route = `${mutMatch[1]}/index.html`;
          }
        }
        const allowed = /^(?:file-mutations\/(?:patch-element|split-element|remove-element)\/[^?]+|history\/(?:step|undo|restore))$/;
        if (!allowed.test(route)) throw failure('mutation_not_allowed', 'Use a supported native editing command', 403);
        data = await store.transaction(editId, { operationId: body.operationId, expectedRevision: body.expectedRevision,
          requestKey: crypto.createHash('sha256').update(JSON.stringify({ route, payload: body.payload })).digest('hex') }, async () => {
          const window = route.startsWith('history/') ? null : await owned.history.beginWindow({ kind: 'agent', name: 'Seal' }, body.label || 'Edited by Agent');
          try {
            const response = await owned.studio.app.request(`/api/projects/${editId}/${route}`, { method: 'POST',
              headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body.payload) });
            const result = await response.json();
            if (!response.ok || result.matched === false || result.ok === false) throw failure('native_edit_rejected', result.error || 'Element not found or edit conflicts', response.ok ? 409 : response.status);
            return result;
          } finally { await window?.close(); }
        });
      }
      else if (req.method === 'POST' && action === '/read') {
        const file = String(body.file || 'index.html');
        if (/\.(png|jpe?g|webp|gif|bmp|avif|mp4|mov|mkv|webm|wav|mp3|ogg|m4a|aac|otf|ttf|woff2?|wasm|zip|dmg)$/i.test(file)) {
          throw failure('binary_file_not_readable', `禁止用 edit_read 读取二进制媒体文件（${file}）。查看图片/成片画面请用 edit_view，查看媒体参数请用 edit_media_info。`, 400);
        }
        data = await store.locked(editId, async () => {
          const response = await owned.studio.app.request(`/api/projects/${editId}/files/${file.split('/').map(encodeURIComponent).join('/')}`);
          if (!response.ok) throw failure('file_not_found', 'Project file not found', response.status);
          return { editId, revision: (await store.state(editId)).revision, file, content: await response.text(), version: response.headers.get('ETag') };
        });
      }
      else if (req.method === 'GET' && action === '/context') {
        data = await store.locked(editId, async () => {
          const response = await owned.studio.app.request(`/api/projects/${editId}/selection`);
          if (!response.ok) throw failure('selection_unavailable', 'Selection is unavailable', response.status);
          await owned.history.flush();
          const { document } = parseHTML(await fs.readFile(path.join(store.workDir(editId), 'index.html'), 'utf8'));
          const root = document.querySelector('[data-composition-id]');
          const clips = [...document.querySelectorAll('.clip')];
          return { projectId: state.projectId, editId, revision: (await store.state(editId)).revision, selection: await response.json(),
            overview: { width: Number(root?.getAttribute('data-width')), height: Number(root?.getAttribute('data-height')),
              duration: Number(root?.getAttribute('data-duration')), clipCount: clips.length,
              clips: clips.slice(0, 20).map(node => ({ id: node.id, label: (node.getAttribute('data-label') || '').slice(0, 120),
                start: Number(node.getAttribute('data-start')), duration: Number(node.getAttribute('data-duration')), track: Number(node.getAttribute('data-track-index')) })) },
            recentChanges: owned.history.list().slice(-5).map(entry => ({ id: entry.id, label: String(entry.label || '').slice(0, 160),
              who: entry.who, timestamp: entry.timestamp, createdAt: entry.createdAt })) };
        });
      } else if (req.method === 'POST' && action === '/history') {
        data = await store.locked(editId, async () => {
          await owned.history.flush();
          const response = await owned.studio.app.request(`/api/projects/${editId}/history`);
          if (!response.ok) throw failure('history_unavailable', 'Editing history is unavailable', response.status);
          return { editId, revision: (await store.state(editId)).revision, ...await response.json() };
        });
      } else throw failure('not_found', 'Unknown editor operation', 404);
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ code: 0, data, msg: '' }));
  } catch (error) { if (!res.headersSent) sendError(res, error); else res.destroy(); }
});

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await productions.close();
  await hyperframes.close();
  await silences.close();
  references.close();
  visuals.close();
  await gateway.close();
  await nativeEngine.close();
  process.exit(0);
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
if (process.env.BEEFTV_EDIT_LIFETIME_STDIN === '1') {
  process.stdin.resume();
  process.stdin.once('end', () => void shutdown());
}
server.listen(0, '127.0.0.1', () => console.log(JSON.stringify({ endpoint: `http://127.0.0.1:${server.address().port}` })));
