// HyperFrames 0.8.130 already limits warm-up to the next clip on each track.
// Its preloader opens media at zero and starts seeking when a trimmed clip becomes
// visible. Use the same upcoming clip to decode its actual source in-point early.
const successor = 'Nc.set(E.el,u),fr.get(E.el)!==!0&&(fr.set(E.el,!0),ro(E.el))';

function warmPreviewInpoint(clip) {
  const video = clip.el;
  const start = clip.mediaStart;
  if (video.tagName !== 'VIDEO' || !video.paused || video.error || video.seeking
    || !Number.isFinite(start) || start <= 0 || Math.abs(video.currentTime - start) <= .04) return;
  try {
    // Before loadedmetadata, currentTime sets the default playback start.
    video.currentTime = start;
  } catch {
    // Normal on-cut seeking remains in charge when a decoder rejects early seeking.
  }
}

export function warmStudioPreviewRuntime(source) {
  const offset = source.indexOf(successor);
  if (offset < 0 || source.indexOf(successor, offset + successor.length) >= 0) return source;
  return source.replace(successor, `${successor},(${warmPreviewInpoint.toString()})(E)`);
}
