import path from 'node:path';
import { openStudio } from './hyperframes.mjs';
import { applyDeliveryLayout } from './editorial-delivery.mjs';

// Export must not wait on implicit Google font downloads. Authored font faces
// and locally bundled/system fonts remain available in this isolated process.
process.env.MENGYANG_OFFLINE_RENDER_FONTS = '1';

let studio;
let state;
let timer;
let closing = false;
const layoutController = new AbortController();
async function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  layoutController.abort();
  clearInterval(timer);
  state?.cancel?.();
  if (studio) { studio.watcher.close(); await studio.shutdown(); }
  process.exit(code);
}
const report = () => {
  const { progress, status, stage, error, audioLoweredDb } = state;
  process.send?.({ type: 'progress', state: { progress, status, stage, error, audioLoweredDb } });
};
process.on('message', message => {
  if (message?.type === 'cancel') { void shutdown(); return; }
  if (message?.type !== 'render' || studio || closing) return;
  try {
    studio = openStudio(message.projectDir, message.options.project.id, path.join(path.dirname(message.projectDir), 'history'));
    state = studio.adapter.startRender(message.options);
    timer = setInterval(async () => {
      if (state.status === 'rendering') { report(); return; }
      clearInterval(timer);
      if (state.status === 'complete' && message.aspectRatio) {
        process.send?.({ type: 'progress', state: { status: 'rendering', progress: 0.98, stage: '正在适配导出比例' } });
        try {
          await applyDeliveryLayout(message.options.outputPath, message.aspectRatio, layoutController.signal);
        } catch {
          if (closing) return;
          process.send?.({ type: 'progress', state: { status: 'failed', progress: 0, error: '适配导出比例失败' } });
          void shutdown(1);
          return;
        }
      }
      if (closing) return;
      report();
      void shutdown(state.status === 'complete' ? 0 : 1);
    }, 250);
    if (state.status === 'rendering') report();
  } catch (error) {
    process.send?.({ type: 'progress', state: { status: 'failed', progress: 0, error: error.message } });
    void shutdown(1);
  }
});
process.once('disconnect', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
process.once('SIGINT', () => void shutdown());
