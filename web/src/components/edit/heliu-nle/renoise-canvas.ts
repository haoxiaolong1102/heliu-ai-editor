import type { HeliuClip, HeliuFaceSafeZone } from './types';

const FONT = "'HeliuSourceHanSans', 'Source Han Sans CN', 'PingFang SC', 'Noto Sans CJK SC', 'Microsoft YaHei', Inter, system-ui, sans-serif";

export interface RenoiseDrawOptions {
  fontFamily?: string;
  faceSafeZone?: HeliuFaceSafeZone | null;
}

function hash(a: number, b: number, c: number): number {
  let h =
    Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^
    Math.imul((b | 0) + 0x7f4a7c15, 0xc2b2ae35) ^
    Math.imul((c | 0) + 0x165667b1, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function rng(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const EASE = {
  in2: (t: number) => t * t,
  out2: (t: number) => 1 - (1 - t) * (1 - t),
  out3: (t: number) => 1 - Math.pow(1 - t, 3),
  inout2: (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  outBack: (t: number) => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
};

const E = (name: keyof typeof EASE, v: number) => EASE[name](Math.min(1, Math.max(0, v)));

let grainTiles: HTMLCanvasElement[] | null = null;
function getGrainTiles(): HTMLCanvasElement[] {
  if (grainTiles) return grainTiles;
  const T = 256;
  const cell = 2;
  const n = Math.ceil(T / cell);
  grainTiles = [0, 1, 2, 3].map(k => {
    const small = document.createElement('canvas');
    small.width = small.height = n;
    const sc = small.getContext('2d')!;
    const img = sc.createImageData(n, n);
    const r = rng(7 * 131 + k);
    for (let p = 0; p < n * n; p++) {
      const v = r() * 255;
      img.data[p * 4] = v;
      img.data[p * 4 + 1] = v;
      img.data[p * 4 + 2] = v;
      img.data[p * 4 + 3] = 255;
    }
    sc.putImageData(img, 0, 0);
    const tile = document.createElement('canvas');
    tile.width = tile.height = T;
    const tc = tile.getContext('2d')!;
    tc.imageSmoothingEnabled = false;
    tc.drawImage(small, 0, 0, T, T);
    return tile;
  });
  return grainTiles;
}

export function drawRenoiseClip(
  ctx: CanvasRenderingContext2D,
  clip: HeliuClip,
  localT: number,
  W: number,
  H: number,
  fps: number,
  options?: RenoiseDrawOptions,
) {
  const T = Math.max(0.1, clip.duration);
  if (localT < 0 || localT > T) return;
  const kind = clip.preset || '';
  const i = Math.round(localT * fps);
  const accent = clip.accent || '#d4f075';
  const rawText = clip.text || '';
  const isPortrait = H > W;
  const baseW = isPortrait ? W : Math.min(W, H * 1.45);
  const activeFont = options?.fontFamily || FONT;
  const safeTopFrac = Math.max(0.065, Math.min(0.155, options?.faceSafeZone?.safeTopY ?? 0.095));
  const safeLowerFrac = Math.max(0.68, Math.min(0.76, options?.faceSafeZone?.safeLowerY ?? 0.735));

  if (kind === 'rn-fx-film-grain') {
    const tiles = getGrainTiles();
    const tile = tiles[Math.floor(hash(7, i, 1) * 4)];
    const fade = Math.min(1, localT / 0.25, (T - localT) / 0.25);
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = Math.max(0, 0.14 * fade);
    ctx.translate(Math.floor(hash(7, i, 2) * 256), Math.floor(hash(7, i, 3) * 256));
    const pat = ctx.createPattern(tile, 'repeat');
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(-256, -256, W + 512, H + 512);
    }
    ctx.restore();
    return;
  }

  if (kind === 'rn-fx-light-leak') {
    const fade = Math.min(1, localT / 0.35, (T - localT) / 0.45);
    const ph = hash(3, 0, 0) * 6.283;
    const cx = (0.82 + Math.sin(localT * 0.9 + ph) * 0.12) * W;
    const cy = (0.22 + Math.cos(localT * 0.7 + ph) * 0.12) * H;
    const R = 0.62 * Math.max(W, H);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    g.addColorStop(0, '#ffd88a');
    g.addColorStop(0.36, accent);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = Math.max(0, 0.44 * fade);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    return;
  }

  if (kind === 'rn-lower-third') {
    const parts = (rawText || '合流创作者\n自研原生引擎').split('\n');
    const name = (parts[0] || '合流创作者').trim();
    const title = (parts[1] || '').trim();
    const nameSize = Math.round(baseW * 0.038);
    const titleSize = Math.round(nameSize * 0.64);
    const pad = nameSize * 0.46;
    const bar = Math.max(4, nameSize * 0.14);
    ctx.save();
    ctx.font = `700 ${nameSize}px ${activeFont}`;
    const nameW = ctx.measureText(name).width;
    ctx.font = `500 ${titleSize}px ${activeFont}`;
    const titleW = title ? ctx.measureText(title).width : 0;
    const boxW = Math.min(W * 0.86, Math.max(nameW, titleW) + pad * 2.2);
    const boxH = pad * 1.55 + nameSize + (title ? titleSize * 1.38 : 0);
    const X = W * 0.06;
    const Y = H * safeLowerFrac;
    const close = E('inout2', (localT - (T - 0.35)) / 0.35);
    const barP = E('out3', localT / 0.28) * (1 - close);
    const wipe = E('out3', (localT - 0.16) / 0.44) * (1 - close);
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.roundRect(X, Y + boxH * (1 - barP), bar, boxH * barP, 3);
    ctx.fill();
    if (wipe > 0) {
      ctx.beginPath();
      ctx.rect(X + bar, Y, boxW * wipe, boxH);
      ctx.clip();
      ctx.fillStyle = 'rgba(13, 16, 24, 0.82)';
      ctx.beginPath();
      ctx.roundRect(X + bar, Y, boxW, boxH, [0, 10, 10, 0]);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.stroke();
      const slide = (1 - wipe) * -boxW * 0.22;
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${nameSize}px ${activeFont}`;
      ctx.fillText(name, X + bar + pad + slide, Y + pad * 0.72, boxW - pad * 1.6);
      if (title) {
        ctx.globalAlpha = 0.82;
        ctx.font = `500 ${titleSize}px ${activeFont}`;
        ctx.fillText(title, X + bar + pad + slide, Y + pad * 0.72 + nameSize * 1.24, boxW - pad * 1.6);
      }
    }
    ctx.restore();
    return;
  }

  if (kind === 'rn-kinetic-headline') {
    // Anchored cleanly in the TOP SAFE BAND above the speaker's head — NEVER overlaps the face!
    const linesRaw = (rawText || '核心观点').split('\n').map(s => s.trim()).filter(Boolean);
    const mainText = linesRaw[0] || '核心观点';
    const subLine = linesRaw[1] && !linesRaw[1].startsWith('高光词:') ? linesRaw[1] : '';
    const px = Math.round(baseW * (isPortrait ? 0.056 : 0.048));
    const exit = E('in2', (localT - (T - 0.3)) / 0.3);
    const enter = E('out3', localT / 0.36);
    const alpha = Math.max(0, E('out2', localT / 0.22) * (1 - exit));
    const cy = H * (safeTopFrac + 0.025) + (1 - enter) * px * 0.4;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `700 ${px}px ${activeFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const maxW = W * 0.84;
    const tw = Math.min(maxW, ctx.measureText(mainText).width);
    const padX = Math.round(px * 0.65);
    const padY = Math.round(px * 0.36);
    const boxW = tw + padX * 2;
    const boxH = px * 1.22 + padY * 2 + (subLine ? px * 0.72 : 0);
    // Frosted editorial header plate
    ctx.fillStyle = 'rgba(11, 14, 22, 0.78)';
    ctx.beginPath();
    ctx.roundRect((W - boxW) / 2, cy - boxH / 2, boxW, boxH, Math.round(px * 0.28));
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // Accent hairline on top edge
    ctx.fillStyle = accent;
    ctx.fillRect((W - Math.min(boxW * 0.45, tw * 0.6)) / 2, cy - boxH / 2, Math.min(boxW * 0.45, tw * 0.6), Math.max(3, Math.round(px * 0.07)));
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(mainText, W / 2, subLine ? cy - px * 0.26 : cy + 1, maxW);
    if (subLine) {
      ctx.font = `500 ${Math.round(px * 0.48)}px ${activeFont}`;
      ctx.fillStyle = accent;
      ctx.fillText(subLine, W / 2, cy + px * 0.56, maxW);
    }
    ctx.restore();
    return;
  }

  if (kind === 'rn-pointer-callout') {
    // Sleek editorial top-safe glass callout pill (physically above speaker's head — NEVER H*0.42 on the face!)
    const parts = (rawText || '核心亮点').split('\n').map(s => s.trim()).filter(Boolean);
    const title = parts[0] || '核心亮点';
    const sub = parts[1] || '';
    const px = Math.round(baseW * (isPortrait ? 0.042 : 0.036));
    const subPx = Math.round(px * 0.62);
    const enter = E('out3', localT / 0.32);
    const exit = E('in2', (localT - (T - 0.28)) / 0.28);
    const alpha = Math.max(0, Math.min(1, enter) * (1 - exit));
    const yTop = H * safeTopFrac + (1 - enter) * -14;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `700 ${px}px ${activeFont}`;
    const maxTextW = W * 0.74;
    const titleW = Math.min(maxTextW, ctx.measureText(title).width);
    ctx.font = `500 ${subPx}px ${activeFont}`;
    const subW = sub ? Math.min(maxTextW, ctx.measureText(sub).width) : 0;
    const dotR = Math.max(5, Math.round(px * 0.16));
    const padX = Math.round(px * 0.64);
    const padY = Math.round(px * 0.38);
    const boxW = Math.min(W * 0.88, Math.max(titleW, subW) + padX * 2 + dotR * 4.2);
    const boxH = px * 1.2 + padY * 2 + (sub ? subPx * 1.35 : 0);
    const bx = (W - boxW) / 2;

    // Soft drop shadow + translucent dark glass capsule
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = 'rgba(13, 17, 26, 0.84)';
    ctx.beginPath();
    ctx.roundRect(bx, yTop, boxW, boxH, Math.round(px * 0.38));
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Subtle glowing border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Accent pulsing indicator dot on left
    const pulse = 0.78 + 0.22 * Math.sin(localT * 5.2);
    const dotX = bx + padX + dotR;
    const dotY = yTop + boxH / 2;
    ctx.fillStyle = accent;
    ctx.globalAlpha = alpha * 0.24 * pulse;
    ctx.beginPath();
    ctx.arc(dotX, dotY, dotR * 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(dotX, dotY, dotR, 0, Math.PI * 2);
    ctx.fill();

    // Typography using active bundled open-source font!
    const textX = dotX + dotR * 2.6;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `700 ${px}px ${activeFont}`;
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(title, textX, yTop + padY, maxTextW);
    if (sub) {
      ctx.font = `500 ${subPx}px ${activeFont}`;
      ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
      ctx.fillText(sub, textX, yTop + padY + px * 1.24, maxTextW);
    }
    ctx.restore();
    return;
  }

  if (kind === 'rn-step-progress') {
    const steps = (rawText || '痛点 | 对比 | 结论').split(/[|｜]/).map(s => s.trim()).filter(Boolean).slice(0, 5);
    if (!steps.length) return;
    const px = Math.round(baseW * (isPortrait ? 0.028 : 0.024));
    const activeIdx = Math.min(steps.length - 1, Math.floor((localT / T) * steps.length));
    const fade = Math.min(1, localT / 0.24, (T - localT) / 0.24);
    const yTop = H * Math.max(0.055, safeTopFrac - 0.015);
    const barW = W * 0.88;
    const bx = (W - barW) / 2;
    const gap = 8;
    const pillW = (barW - gap * (steps.length - 1)) / steps.length;
    const pillH = Math.round(px * 2.15);

    ctx.save();
    ctx.globalAlpha = Math.max(0, fade);
    ctx.font = `600 ${px}px ${activeFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    steps.forEach((step, idx) => {
      const sx = bx + idx * (pillW + gap);
      const isActive = idx === activeIdx;
      const isDone = idx < activeIdx;
      ctx.fillStyle = isActive ? accent : (isDone ? 'rgba(255,255,255,0.16)' : 'rgba(13,17,26,0.74)');
      ctx.beginPath();
      ctx.roundRect(sx, yTop, pillW, pillH, 999);
      ctx.fill();
      ctx.strokeStyle = isActive ? accent : 'rgba(255,255,255,0.15)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = isActive ? '#0f1117' : (isDone ? '#f8fafc' : 'rgba(226,232,240,0.74)');
      ctx.fillText(step, sx + pillW / 2, yTop + pillH / 2 + 1, pillW - 14);
    });
    ctx.restore();
    return;
  }

  if (kind === 'rn-rolling-counter') {
    const parts = (rawText || '100%\n核心指标').split('\n').map(s => s.trim()).filter(Boolean);
    const rawMetric = parts[0] || '100%';
    const desc = parts[1] || '';
    const m = /^([^0-9.-]*)([0-9]+(?:\.[0-9]+)?)(.*)$/.exec(rawMetric);
    const prog = E('out3', localT / Math.min(1.1, T * 0.55));
    let shown = rawMetric;
    if (m) {
      const target = Number(m[2]);
      const decimals = (m[2].split('.')[1] || '').length;
      shown = `${m[1]}${(target * prog).toFixed(decimals)}${m[3]}`;
    }
    const fade = Math.min(1, localT / 0.22, (T - localT) / 0.26);
    const numPx = Math.round(baseW * (isPortrait ? 0.088 : 0.072));
    const descPx = Math.round(numPx * 0.34);
    const yTop = H * safeTopFrac;
    ctx.save();
    ctx.globalAlpha = Math.max(0, fade);
    ctx.font = `900 ${numPx}px ${activeFont}`;
    const numW = ctx.measureText(shown).width;
    ctx.font = `600 ${descPx}px ${activeFont}`;
    const descW = desc ? ctx.measureText(desc).width : 0;
    const padX = Math.round(numPx * 0.45);
    const padY = Math.round(numPx * 0.24);
    const boxW = Math.min(W * 0.84, Math.max(numW, descW) + padX * 2);
    const boxH = numPx * 1.1 + padY * 2 + (desc ? descPx * 1.45 : 0);
    const bx = (W - boxW) / 2;
    ctx.fillStyle = 'rgba(12, 16, 25, 0.84)';
    ctx.beginPath();
    ctx.roundRect(bx, yTop, boxW, boxH, 20);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `900 ${numPx}px ${activeFont}`;
    ctx.fillStyle = accent;
    ctx.fillText(shown, W / 2, yTop + padY, boxW - padX);
    if (desc) {
      ctx.font = `600 ${descPx}px ${activeFont}`;
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(desc, W / 2, yTop + padY + numPx * 1.12, boxW - padX);
    }
    ctx.restore();
    return;
  }

  if (kind === 'rn-fx-glitch-burst') {
    const env = Math.sin(Math.PI * Math.min(1, Math.max(0, localT / T)));
    const slices = 10;
    const bh = Math.ceil(H / slices);
    ctx.save();
    for (let k = 0; k < slices; k++) {
      if (hash(5, i, k) > 0.42 * env) continue;
      const barW = W * (0.25 + hash(5, i, k + 20) * 0.75);
      const barX = (hash(5, i, k + 50) - 0.2) * W;
      ctx.globalAlpha = (0.18 + hash(5, i, k + 80) * 0.36) * env;
      ctx.fillStyle = k % 2 === 0 ? accent : '#ff3366';
      ctx.fillRect(barX, k * bh, barW, Math.max(4, bh * (0.18 + hash(5, i, k + 120) * 0.35)));
    }
    ctx.restore();
    return;
  }

  // Face-safe fallback for any remaining text-bearing Renoise presets (ALWAYS top safe band, NEVER H*0.42!)
  if (rawText) {
    const line = rawText.split('\n')[0];
    const px = Math.round(baseW * 0.042);
    const fade = Math.min(1, localT / 0.22, (T - localT) / 0.25);
    const cy = H * (safeTopFrac + 0.03);
    ctx.save();
    ctx.globalAlpha = Math.max(0, fade);
    ctx.font = `700 ${px}px ${activeFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = Math.min(W * 0.84, ctx.measureText(line).width + px * 1.2);
    const th = px * 1.72;
    ctx.fillStyle = 'rgba(12, 15, 24, 0.84)';
    ctx.beginPath();
    ctx.roundRect((W - tw) / 2, cy - th / 2, tw, th, px * 0.36);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(line, W / 2, cy + 1, W * 0.78);
    ctx.restore();
  }
}

export function drawQuoteCard(ctx: CanvasRenderingContext2D, clip: HeliuClip, localT: number, W: number, H: number) {
  const text = clip.text?.trim();
  if (!text) return;
  const T = Math.max(0.1, clip.duration);
  const fade = Math.min(1, localT / 0.22, (T - localT) / 0.26);
  const slide = (1 - E('out3', localT / 0.26)) * 16;
  const shortSide = Math.min(W, H);
  const px = Math.round(shortSide * 0.076);
  const x = Math.round(W * 0.052);
  const yRule = Math.round(H * 0.13);
  const accent = clip.accent || '#e9bd67';

  ctx.save();
  ctx.globalAlpha = Math.max(0, fade);
  ctx.font = `800 ${px}px ${FONT}`;
  const tw = ctx.measureText(text).width;
  const ruleW = Math.min(W * 0.46, Math.max(shortSide * 0.18, tw * 1.04));
  ctx.fillStyle = accent;
  ctx.fillRect(x, yRule, ruleW, Math.max(3, Math.round(px * 0.07)));
  ctx.textBaseline = 'top';
  ctx.shadowColor = 'rgba(7, 18, 34, 0.85)';
  ctx.shadowBlur = px * 0.28;
  ctx.shadowOffsetY = px * 0.06;
  ctx.fillStyle = '#f6f8fc';
  ctx.fillText(text, x, yRule + Math.round(px * 0.2) + slide, W * 0.56);
  ctx.restore();
}

export function drawCaption(ctx: CanvasRenderingContext2D, clip: HeliuClip, localT: number, W: number, H: number) {
  const text = clip.text?.trim();
  if (!text) return;
  const T = Math.max(0.1, clip.duration);
  const fade = Math.min(1, localT / 0.08, (T - localT) / 0.08);
  const shortSide = Math.min(W, H);
  const px = Math.round(shortSide * 0.044);
  const padX = Math.round(px * 0.42);
  const padY = Math.round(px * 0.22);

  ctx.save();
  ctx.globalAlpha = Math.max(0, fade);
  ctx.font = `600 ${px}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const maxW = W * 0.84;
  const measured = Math.min(maxW, ctx.measureText(text).width);
  const boxW = measured + padX * 2;
  const boxH = px * 1.24 + padY * 2;
  const cx = W / 2;
  const cy = H * 0.905;

  ctx.fillStyle = 'rgba(7, 26, 48, 0.86)';
  ctx.beginPath();
  ctx.roundRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH, Math.max(4, px * 0.14));
  ctx.fill();
  ctx.fillStyle = '#f6f8fc';
  ctx.fillText(text, cx, cy + 1, maxW);
  ctx.restore();
}
