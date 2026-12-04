import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { failure, sourcePath, assertPlainTree } from './project-store.mjs';

const allowedFormats = 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,mp3,wav,ogg,aac,flac';
const maxOutputBytes = 2 * 1024 * 1024;
const rounded = value => Math.round(value * 1_000_000) / 1_000_000;

export function silenceParameters(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(key => !['file', 'expectedRevision', 'thresholdDb', 'minDuration'].includes(key))) {
    throw failure('invalid_silence_parameters', '静音分析参数无效');
  }
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) {
    throw failure('revision_required', '请先读取当前工程版本再分析静音');
  }
  const thresholdDb = input.thresholdDb ?? -35;
  const minDuration = input.minDuration ?? 0.35;
  if (!Number.isFinite(thresholdDb) || thresholdDb < -70 || thresholdDb > -15
    || !Number.isFinite(minDuration) || minDuration < 0.15 || minDuration > 5) {
    throw failure('invalid_silence_parameters', '静音阈值须在 -70 至 -15 dB，最短时长须在 0.15 至 5 秒之间');
  }
  return { thresholdDb, minDuration };
}

export function parseSilenceIntervals(log, duration, minDuration) {
  const intervals = [];
  let start = null;
  for (const match of log.matchAll(/\bsilence_(start|end):\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/gi)) {
    const time = Math.max(0, Math.min(duration, Number(match[2])));
    if (match[1] === 'start') { if (start === null) start = time; }
    else if (start !== null) {
      if (time - start >= minDuration - 0.002) intervals.push({ start: rounded(start), end: rounded(time), duration: rounded(time - start) });
      start = null;
    }
  }
  if (start !== null && duration - start >= minDuration - 0.002) {
    intervals.push({ start: rounded(start), end: rounded(duration), duration: rounded(duration - start) });
  }
  if (intervals.length > 5000) throw failure('silence_result_too_large', '静音候选过多，请提高最短静音时长后重试', 413);
  return intervals;
}

export function mapSilenceIntervals(sourceIntervals, placements, duration) {
  const timelineIntervals = [], mappingWarnings = [];
  for (const placement of placements) {
    const { clipId, start, sourceStart, playbackRate } = placement;
    if (!clipId || ![start, sourceStart, playbackRate, placement.duration].every(Number.isFinite)
      || start < 0 || sourceStart < 0 || playbackRate <= 0 || placement.duration <= 0 || sourceStart >= duration) {
      mappingWarnings.push({ clipId, reason: 'invalid_placement', message: '片段入点、速度或时长无效，未推测时间线区间。' });
      continue;
    }
    if (placement.automation) {
      mappingWarnings.push({ clipId, reason: 'automation_requires_review', message: '片段带自动化曲线，请先检查变速与时间映射，不能直接删除。' });
      continue;
    }
    const sourceEnd = Math.min(duration, sourceStart + placement.duration * playbackRate);
    for (const interval of sourceIntervals) {
      const from = Math.max(interval.start, sourceStart), to = Math.min(interval.end, sourceEnd);
      if (to - from <= .001) continue; // Ignore sub-millisecond decoder boundary rounding.
      const mappedStart = start + (from - sourceStart) / playbackRate;
      const mappedEnd = start + (to - sourceStart) / playbackRate;
      timelineIntervals.push({ clipId, start: rounded(mappedStart), end: rounded(mappedEnd), duration: rounded(mappedEnd - mappedStart),
        sourceStart: rounded(from), sourceEnd: rounded(to) });
    }
  }
  timelineIntervals.sort((a, b) => a.start - b.start || a.clipId.localeCompare(b.clipId));
  return { timelineIntervals, mappingWarnings };
}

// No shell, network protocols or credential-bearing environment. Cancellation
// is bounded even if a stuck child ignores SIGTERM.
export function runSilenceProcess(command, args, { signal, timeoutMs = 110_000 } = {}) {
  if (signal?.aborted) return Promise.reject(failure('analysis_cancelled', '静音分析已取消', 499));
  return new Promise((resolve, reject) => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
      /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR|HOME|USERPROFILE)$/i.test(key)));
    const child = spawn(command, args, { env: { ...env, LC_ALL: 'C' }, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', bytes = 0, stopped, killTimer;
    const stop = error => {
      if (stopped) return;
      stopped = error;
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill('SIGTERM');
      killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      }, 1_000);
      killTimer.unref();
    };
    const timeout = setTimeout(() => stop(failure('analysis_timeout', '静音分析超时，未修改工程', 504)), timeoutMs);
    const cancel = () => stop(failure('analysis_cancelled', '静音分析已取消', 499));
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    const receive = chunk => {
      bytes += chunk.length;
      if (bytes > maxOutputBytes) { stop(failure('analysis_output_too_large', '静音检测输出超出限制，请提高最短静音时长', 413)); return; }
      output += chunk.toString('utf8');
    };
    child.stdout.on('data', receive); child.stderr.on('data', receive);
    const clean = () => { clearTimeout(timeout); clearTimeout(killTimer); signal?.removeEventListener('abort', cancel); };
    child.once('error', error => { clean(); reject(failure('analysis_unavailable', `无法启动本机静音分析：${error.code || 'process_error'}`, 503)); });
    child.once('close', code => {
      clean();
      if (stopped) { reject(stopped); return; }
      if (code !== 0) { reject(failure('analysis_failed', '无法分析该音轨，请检查媒体格式及文件是否完整', 422)); return; }
      resolve(output);
    });
  });
}

function sameFile(a, b) {
  return ['dev', 'ino', 'size', 'mtimeMs', 'ctimeMs'].every(key => a[key] === b[key]);
}

export function createSilenceAnalysis(store, visuals) {
  const running = new Set();
  async function analyze(editId, input, owned, { signal } = {}) {
    const parameters = silenceParameters(input);
    const file = sourcePath(store.workDir(editId), input.file);
    if (!/\.(mp4|mov|m4v|webm|mkv|mp3|wav|m4a|ogg|aac|flac)$/i.test(input.file)) {
      throw failure('unsupported_media', '静音分析只接受当前工程内的视频或音频文件');
    }
    if (running.size) throw failure('analysis_busy', '正在分析静音，请稍候重试', 409);
    const controller = new AbortController();
    let finish;
    controller.done = new Promise(resolve => { finish = resolve; });
    const cancel = () => controller.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    const deadline = Date.now() + 110_000;
    const timer = setTimeout(() => controller.abort(failure('analysis_timeout', '静音分析超时，未修改工程', 504)), 110_000);
    running.add(controller);
    try {
      if (controller.signal.aborted) throw failure('analysis_cancelled', '静音分析已取消', 499);
      const info = await visuals.info(editId, input, owned, { signal: controller.signal });
      if (!info.hasAudio) throw failure('audio_missing', '该素材没有音轨，不能据此判断口播停顿');
      if (!Number.isFinite(info.duration) || info.duration <= 0) throw failure('duration_missing', '无法读取有效音轨时长');
      const before = await store.locked(editId, async () => {
        if ((await store.state(editId)).revision !== info.revision) throw failure('revision_conflict', '工程已变化，请重新分析当前版本', 409);
        await assertPlainTree(store.workDir(editId));
        const stat = await fs.lstat(file);
        if (!stat.isFile() || stat.isSymbolicLink()) throw failure('media_not_found', '素材不属于当前工程', 404);
        return stat;
      });
      let log = await runSilenceProcess(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', [
        '-hide_banner', '-nostdin', '-nostats', '-v', 'info', '-protocol_whitelist', 'file,pipe', '-format_whitelist', allowedFormats,
        '-i', file, '-map', '0:a:0', '-vn', '-sn', '-dn',
        '-af', `silencedetect=noise=${parameters.thresholdDb}dB:duration=${parameters.minDuration}`,
        '-f', 'null', '-',
      ], { signal: controller.signal, timeoutMs: Math.max(1, deadline - Date.now()) });
      let sourceIntervals = parseSilenceIntervals(log, info.duration, parameters.minDuration);
      if (sourceIntervals.length === 0 && input.thresholdDb === undefined) {
        const relaxedDb = -25;
        const relaxedMin = Math.min(parameters.minDuration, 0.25);
        const relaxedLog = await runSilenceProcess(process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg', [
          '-hide_banner', '-nostdin', '-nostats', '-v', 'info', '-protocol_whitelist', 'file,pipe', '-format_whitelist', allowedFormats,
          '-i', file, '-map', '0:a:0', '-vn', '-sn', '-dn',
          '-af', `silencedetect=noise=${relaxedDb}dB:duration=${relaxedMin}`,
          '-f', 'null', '-',
        ], { signal: controller.signal, timeoutMs: Math.max(1, deadline - Date.now()) });
        sourceIntervals = parseSilenceIntervals(relaxedLog, info.duration, relaxedMin);
      }
      await store.locked(editId, async () => {
        await owned.history.flush(); await assertPlainTree(store.workDir(editId));
        if ((await store.state(editId)).revision !== info.revision) throw failure('revision_conflict', '分析期间工程已变化，请重新分析最新版本', 409);
        if (!sameFile(before, await fs.lstat(file))) throw failure('media_changed', '分析期间源文件已变化，请重新分析', 409);
      });
      return { ...info, analysis: { kind: 'amplitude-silence', engine: 'ffmpeg.silencedetect', ...parameters, audioStream: 0 },
        sourceIntervals, ...mapSilenceIntervals(sourceIntervals, info.placements, info.duration),
        coverage: '检测原素材第一条音轨的低能量区间；timelineIntervals 仅映射当前时间线保留的恒速片段。这不是语音VAD、咳嗽、键盘声、重复话或口误识别；未分析混音或自动删除任何片段，需结合转写与用户要求判断。' };
    } catch (error) {
      if (controller.signal.aborted) throw controller.signal.reason?.reason ? controller.signal.reason : failure('analysis_cancelled', '静音分析已取消', 499);
      throw error;
    } finally {
      clearTimeout(timer); signal?.removeEventListener('abort', cancel); running.delete(controller); finish();
    }
  }
  return { analyze, busy: () => running.size, close: async () => {
    const tasks = [...running];
    for (const controller of tasks) controller.abort();
    await Promise.all(tasks.map(controller => controller.done));
  } };
}
