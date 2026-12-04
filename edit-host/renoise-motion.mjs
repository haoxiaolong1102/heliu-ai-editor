// Native Canvas2D motion graphics & deterministic pixel FX runtime ported from
// renoise-ai/renoise-kit (MIT License: rn/fx/fx.js + rn/templates/*.html) for 合流剪辑工作台.

export const RENOISE_MOTION_PRESETS = Object.freeze({
  'rn-kinetic-headline': {
    kind: 'sticker',
    label: 'Renoise · 逐字弹跳大标题',
    duration: 3.2,
    trackIndex: 34,
    text: '让每一帧画面都更有力量\n高光词:画面,力量',
    accent: '#d4f075',
  },
  'rn-text-behind': {
    kind: 'sticker',
    label: 'Renoise · 人物穿插巨幅大字',
    duration: 3.6,
    trackIndex: 28,
    text: 'HELIU STUDIO',
    accent: '#ffffff',
  },
  'rn-rolling-counter': {
    kind: 'sticker',
    label: 'Renoise · 弹性数字滚动计数',
    duration: 3.4,
    trackIndex: 34,
    text: '120,000+\n本月新增创作者',
    accent: '#d4f075',
  },
  'rn-data-bars': {
    kind: 'sticker',
    label: 'Renoise · 动态柱状图增长',
    duration: 4.0,
    trackIndex: 34,
    text: '剪辑效率对比（分钟）\n传统多软件:180\n半自动工具:75\n合流工作台:18',
    accent: '#d4f075',
  },
  'rn-pointer-callout': {
    kind: 'sticker',
    label: 'Renoise · 脉冲折线标注气泡',
    duration: 3.2,
    trackIndex: 34,
    text: '核心细节 · 4K 零拷贝原生处理',
    accent: '#d4f075',
  },
  'rn-step-progress': {
    kind: 'sticker',
    label: 'Renoise · 联动进度步骤条',
    duration: 4.5,
    trackIndex: 34,
    text: '导入素材 | 一句话精剪 | 扒片存风格 | 导出成片',
    accent: '#d4f075',
  },
  'rn-lower-third': {
    kind: 'sticker',
    label: 'Renoise · 擦幕人物名片条',
    duration: 3.6,
    trackIndex: 34,
    text: '合流创作者\nAI 智能剪辑工作流实战演示',
    accent: '#7ff5d6',
  },
  'rn-fx-film-grain': {
    kind: 'fx',
    label: 'Renoise · 35mm 确定性胶片颗粒',
    duration: 4.0,
    trackIndex: 35,
    text: '',
    accent: '#ffffff',
  },
  'rn-fx-light-leak': {
    kind: 'fx',
    label: 'Renoise · 动态漂移胶片漏光',
    duration: 3.5,
    trackIndex: 35,
    text: '',
    accent: '#ff8a3d',
  },
  'rn-fx-glitch-burst': {
    kind: 'fx',
    label: 'Renoise · 条带撕裂故障特效',
    duration: 1.8,
    trackIndex: 35,
    text: '',
    accent: '#7ff5d6',
  },
});

export const RENOISE_MOTION_KEYS = Object.freeze(Object.keys(RENOISE_MOTION_PRESETS));

export function isRenoiseMotionPreset(key) {
  return typeof key === 'string' && Object.hasOwn(RENOISE_MOTION_PRESETS, key);
}

export function bindRenoiseMotionNode(node, presetKey, item = {}) {
  const spec = RENOISE_MOTION_PRESETS[presetKey];
  if (!spec) return;
  node.setAttribute('data-heliu-renoise-motion', presetKey);
  if (spec.kind === 'sticker') node.setAttribute('data-beeftv-template-text', 'true');
  const params = {};
  if (typeof item.accent === 'string' && /^#[0-9a-f]{6}$/i.test(item.accent)) params.accent = item.accent;
  else params.accent = spec.accent;
  if (Number.isFinite(Number(item.anchorX))) params.targetX = Math.max(0.08, Math.min(0.92, Number(item.anchorX)));
  if (Number.isFinite(Number(item.anchorY))) params.targetY = Math.max(0.08, Math.min(0.92, Number(item.anchorY)));
  node.setAttribute('data-heliu-renoise-params', JSON.stringify(params));
  node.setAttribute(
    'style',
    `position:absolute;inset:0;width:100%;height:100%;overflow:hidden;pointer-events:none;color:transparent;font-size:0;line-height:0;user-select:none;z-index:${spec.trackIndex}`,
  );
  const copy = typeof item.text === 'string' && item.text.trim() ? item.text.trim() : spec.text;
  if (copy) node.textContent = copy;
}

function playRenoiseMotion() {
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  if (!root) return;
  const nodes = [...root.querySelectorAll('[data-heliu-renoise-motion]')];
  if (!nodes.length) return;

  const W = Number(root.dataset.width) || 1280;
  const H = Number(root.dataset.height) || 720;
  const FPS = Number(root.dataset.fps) || 30;
  const FONT = "'PingFang SC', 'Noto Sans CJK SC', 'Microsoft YaHei', Inter, system-ui, sans-serif";

  // Deterministic RNFX math primitives (from renoise-ai/renoise-kit rn/fx/fx.js)
  function hash(a, b, c) {
    let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x165667b1, 0x27d4eb2f);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }
  function rng(seed) {
    let s = seed | 0;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const EASE = {
    linear: t => t,
    in2: t => t * t,
    out2: t => 1 - (1 - t) * (1 - t),
    out3: t => 1 - Math.pow(1 - t, 3),
    inout2: t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
    outBack: t => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
  };
  const E = (name, v) => EASE[name](Math.min(1, Math.max(0, v)));
  function punch(t, at, amount = 0.08, decay = 0.3) {
    const e = Math.max(0, 1 - (t - at) / decay);
    return t < at ? 1 : 1 + amount * e * e;
  }

  let grainTiles = null;
  function getGrainTiles() {
    if (grainTiles) return grainTiles;
    const T = 256, cell = 2, n = Math.ceil(T / cell);
    grainTiles = [0, 1, 2, 3].map(k => {
      const small = document.createElement('canvas');
      small.width = small.height = n;
      const sc = small.getContext('2d');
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
      const tc = tile.getContext('2d');
      tc.imageSmoothingEnabled = false;
      tc.drawImage(small, 0, 0, T, T);
      return tile;
    });
    return grainTiles;
  }

  function readClipText(node) {
    let out = '';
    for (const child of node.childNodes) {
      if (child.nodeType === 3) out += child.nodeValue || '';
    }
    return out.trim();
  }

  function renderPreset(ctx, kind, t, T, rawText, params) {
    ctx.clearRect(0, 0, W, H);
    if (t < 0 || t > T) return;
    const i = Math.round(t * FPS);
    const accent = params.accent || '#d4f075';
    const shortSide = Math.min(W, H);
    const isPortrait = H > W;
    const baseW = isPortrait ? W : Math.min(W, H * 1.45);

    if (kind === 'rn-kinetic-headline') {
      const linesRaw = (rawText || '让每一帧画面都更有力量').split('\n').map(s => s.trim()).filter(Boolean);
      let mainText = linesRaw[0] || '让每一帧画面都更有力量';
      let marks = new Set();
      if (linesRaw[1] && /^(高光词|highlight)[:：]/i.test(linesRaw[1])) {
        marks = new Set(linesRaw[1].replace(/^(高光词|highlight)[:：]\s*/i, '').split(/[,，、\s]+/).map(s => s.trim().toLowerCase()).filter(Boolean));
      } else if (linesRaw.length > 1) {
        mainText = linesRaw.join(' ');
      }
      const px = Math.round(baseW * 0.088);
      const lineH = px * 1.18;
      const exit = E('in2', (t - (T - 0.3)) / 0.3);
      ctx.save();
      ctx.font = `900 ${px}px ${FONT}`;
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = px * 0.2;
      ctx.shadowOffsetY = px * 0.05;
      const hasSpaces = /\s/.test(mainText);
      const tokens = hasSpaces ? mainText.split(/\s+/) : [...mainText];
      const gap = hasSpaces ? ctx.measureText(' ').width : 0;
      const maxW = W * 0.84;
      const lines = [[]];
      let used = 0;
      for (const w of tokens) {
        const tw = ctx.measureText(w).width;
        if (lines[lines.length - 1].length && used + gap + tw > maxW) { lines.push([]); used = 0; }
        const row = lines[lines.length - 1];
        used += (row.length ? gap : 0) + tw;
        row.push({ w, tw });
      }
      const topY = H * 0.48 - (lines.length * lineH) / 2;
      let k = 0;
      const stagger = Math.min(0.07, Math.max(0.025, 0.9 / Math.max(1, tokens.length)));
      lines.forEach((row, rIdx) => {
        const total = row.reduce((s, o) => s + o.tw, 0) + gap * (row.length - 1);
        let cx = (W - total) / 2;
        const cy = topY + lineH * (rIdx + 0.5);
        for (const item of row) {
          const p = E('outBack', (t - k * stagger) / 0.42);
          const a = E('out2', (t - k * stagger) / 0.25);
          ctx.globalAlpha = Math.max(0, a * (1 - exit));
          const lower = item.w.toLowerCase();
          let hit = marks.has(lower);
          if (!hit && marks.size) {
            for (const m of marks) {
              if (m.includes(lower) && mainText.toLowerCase().includes(m)) { hit = true; break; }
            }
          }
          ctx.fillStyle = hit ? accent : '#ffffff';
          ctx.fillText(item.w, cx, cy + (1 - p) * px * 0.58);
          cx += item.tw + gap;
          k += 1;
        }
      });
      ctx.restore();
      return;
    }

    if (kind === 'rn-text-behind') {
      const label = (rawText || 'HELIU STUDIO').split('\n')[0];
      const fade = 1 - E('in2', (t - (T - 0.3)) / 0.3);
      const enter = E('out3', t / 0.6);
      const s = 0.94 + 0.06 * (t / Math.max(0.1, T)) + 0.08 * (1 - enter);
      ctx.save();
      ctx.font = `900 100px ${FONT}`;
      const px = Math.min(H * 0.42, Math.floor((100 * 0.92 * W) / Math.max(1, ctx.measureText(label).width)));
      ctx.globalAlpha = Math.max(0, fade * enter * 0.92);
      ctx.translate(W / 2, H * 0.35);
      ctx.scale(s, s);
      ctx.font = `900 ${px}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = px * 0.14;
      ctx.fillStyle = accent;
      ctx.fillText(label, 0, 0);
      ctx.restore();
      return;
    }

    if (kind === 'rn-rolling-counter') {
      const parts = (rawText || '120,000+\n本月新增创作者').split('\n');
      const numLine = (parts[0] || '120,000+').trim();
      const subLine = (parts[1] || '').trim();
      const m = /^([^0-9.-]*)(-?[\d,]+(?:\.\d+)?)(.*)$/.exec(numLine);
      const prefix = m ? m[1] : '';
      const rawNum = m ? m[2].replace(/,/g, '') : '120000';
      const suffix = m ? m[3] : '+';
      const targetVal = Number(rawNum);
      const hasComma = m ? m[2].includes(',') : true;
      const decimals = rawNum.includes('.') ? rawNum.split('.')[1].length : 0;
      const countDur = Math.min(1.3, T * 0.45);
      const fade = 1 - E('in2', (t - (T - 0.3)) / 0.3);
      const enter = E('out3', t / 0.3);
      const prog = E('out3', t / countDur);
      const val = Number.isFinite(targetVal) ? targetVal * prog : 0;
      const [intPart, decPart] = Math.abs(val).toFixed(decimals).split('.');
      const grouped = hasComma ? intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : intPart;
      const formatted = (val < 0 ? '-' : '') + prefix + grouped + (decPart ? '.' + decPart : '') + suffix;
      const px = Math.round(baseW * 0.145);
      const sc = punch(t, countDur, 0.09, 0.3) * (0.85 + 0.15 * enter);
      ctx.save();
      ctx.globalAlpha = Math.max(0, enter * fade);
      ctx.translate(W / 2, H * 0.46);
      ctx.scale(sc, sc);
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = px * 0.14;
      ctx.shadowOffsetY = px * 0.04;
      ctx.font = `900 ${px}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = accent;
      ctx.fillText(formatted, 0, 0);
      ctx.restore();
      if (subLine) {
        const la = E('out2', (t - countDur * 0.55) / 0.4);
        ctx.save();
        ctx.globalAlpha = Math.max(0, la * fade);
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = px * 0.08;
        ctx.font = `700 ${Math.round(px * 0.28)}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(subLine, W / 2, H * 0.46 + px * 0.62 + (1 - la) * px * 0.15);
        ctx.restore();
      }
      return;
    }

    if (kind === 'rn-data-bars') {
      const lines = (rawText || '剪辑效率对比（分钟）\n传统多软件:180\n半自动工具:75\n合流工作台:18').split('\n').map(s => s.trim()).filter(Boolean);
      const items = [];
      let title = '';
      for (const line of lines) {
        const pair = /^(.+?)[:：]\s*(-?[\d.]+)(.*)$/.exec(line);
        if (pair) items.push({ label: pair[1].trim(), value: Number(pair[2]), unit: pair[3].trim() });
        else if (!title && !items.length) title = line;
      }
      if (!items.length) {
        items.push({ label: 'Before', value: 34, unit: '' }, { label: 'Week 1', value: 72, unit: '' }, { label: 'Now', value: 120, unit: '' });
      }
      const most = Math.max(...items.map(d => Math.abs(d.value)), 1);
      const hiIdx = items.findIndex(d => Math.abs(d.value) === most);
      const CW = isPortrait ? W * 0.88 : W * 0.62;
      const X = (W - CW) / 2;
      const rowH = Math.min(shortSide * 0.115, 84);
      const pad = rowH * 0.38;
      const labelPx = Math.round(rowH * 0.34);
      const titleH = title ? labelPx * 2.0 : 0;
      const cardH = titleH + items.length * rowH + pad * 1.5;
      const Y = (H - cardH) / 2;
      const fade = 1 - E('in2', (t - (T - 0.3)) / 0.3);
      const enter = E('out3', t / 0.35);
      ctx.save();
      ctx.globalAlpha = Math.max(0, fade * enter);
      ctx.fillStyle = 'rgba(16, 18, 28, 0.78)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(X, Y + (1 - enter) * rowH * 0.25, CW, cardH, rowH * 0.28);
      ctx.fill();
      ctx.stroke();
      ctx.textBaseline = 'middle';
      if (title) {
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 ${Math.round(labelPx * 1.08)}px ${FONT}`;
        ctx.fillText(title, X + pad, Y + pad + labelPx * 0.6);
      }
      ctx.font = `600 ${labelPx}px ${FONT}`;
      const labelW = Math.min(CW * 0.34, Math.max(...items.map(d => ctx.measureText(d.label).width)) + pad * 0.8);
      const barMax = Math.max(80, CW - pad * 2 - labelW - labelPx * 3.6);
      items.forEach((d, idx) => {
        const g = E('out3', (t - 0.18 - idx * 0.16) / 0.75);
        const ry = Y + pad + titleH + (idx + 0.5) * rowH;
        ctx.fillStyle = '#e5e7eb';
        ctx.font = `600 ${labelPx}px ${FONT}`;
        ctx.fillText(d.label, X + pad, ry);
        const bw = Math.max(8, (Math.abs(d.value) / most) * barMax * g);
        const bh = rowH * 0.48;
        ctx.fillStyle = idx === hiIdx ? accent : 'rgba(255,255,255,0.82)';
        ctx.beginPath();
        ctx.roundRect(X + pad + labelW, ry - bh / 2, bw, bh, bh / 2);
        ctx.fill();
        ctx.fillStyle = idx === hiIdx ? accent : '#ffffff';
        ctx.font = `800 ${labelPx}px ${FONT}`;
        const v = d.value * g;
        const txt = (Number.isInteger(d.value) ? Math.round(v) : v.toFixed(1)) + (d.unit || '');
        ctx.fillText(txt, X + pad + labelW + bw + labelPx * 0.45, ry);
      });
      ctx.restore();
      return;
    }

    if (kind === 'rn-pointer-callout') {
      const label = (rawText || '核心卖点标注').split('\n')[0];
      const px = Math.round(baseW * 0.036);
      const tx = (params.targetX ?? 0.62) * W;
      const ty = (params.targetY ?? 0.45) * H;
      const r = px * 0.56;
      const dir = tx < W / 2 ? 1 : -1;
      const ex = tx + dir * W * 0.11;
      const ey = ty - H * 0.11;
      const fade = 1 - E('in2', (t - (T - 0.3)) / 0.3);
      const ring = E('outBack', t / 0.28);
      const line = E('inout2', (t - 0.2) / 0.32);
      const lab = E('out3', (t - 0.44) / 0.28);
      const breathe = 1 + 0.08 * Math.sin(Math.max(0, t - 0.6) * Math.PI * 2 / 1.2);
      ctx.save();
      ctx.globalAlpha = Math.max(0, fade);
      ctx.strokeStyle = accent;
      ctx.lineWidth = Math.max(3, px * 0.12);
      ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(0,0,0,0.48)';
      ctx.shadowBlur = px * 0.28;
      if (ring > 0) {
        ctx.beginPath();
        ctx.arc(tx, ty, Math.max(1, r * ring * breathe), 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(tx, ty, Math.max(1, r * 0.24 * ring), 0, Math.PI * 2);
        ctx.fill();
      }
      if (line > 0) {
        const sx = tx + dir * r;
        ctx.beginPath();
        ctx.moveTo(sx, ty);
        ctx.lineTo(sx + (ex - sx) * line, ty + (ey - ty) * line);
        ctx.stroke();
      }
      if (lab > 0) {
        ctx.font = `800 ${px}px ${FONT}`;
        const bw = ctx.measureText(label).width + px * 0.95;
        const bh = px * 1.65;
        const bx = (dir > 0 ? ex : ex - bw) + dir * (1 - lab) * px;
        const by = ey - bh / 2;
        ctx.globalAlpha = Math.max(0, fade * lab);
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, bh * 0.24);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#111318';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, bx + px * 0.47, ey + px * 0.03);
      }
      ctx.restore();
      return;
    }

    if (kind === 'rn-step-progress') {
      const steps = (rawText || '导入素材 | 一句话精剪 | 扒片存风格 | 导出成片')
        .split(/\||\n|→|->/)
        .map(s => s.trim())
        .filter(Boolean)
        .slice(0, 6);
      const n = Math.max(1, steps.length);
      const px = Math.round(baseW * 0.026);
      const r = px * 0.62;
      const Y = H * 0.84;
      ctx.save();
      ctx.font = `800 ${px}px ${FONT}`;
      const maxLabelW = steps.reduce((m, s) => Math.max(m, ctx.measureText(s).width), 0);
      const cardX = W * 0.05;
      const cardW = W * 0.90;
      const edgePad = Math.min(cardW * 0.20, Math.max(r * 2.6, maxLabelW * 0.56 + px * 0.45));
      const X0 = cardX + edgePad;
      const X1 = cardX + cardW - edgePad;
      const at = k => (n === 1 ? (X0 + X1) / 2 : X0 + ((X1 - X0) * k) / (n - 1));
      const fade = 1 - E('in2', (t - (T - 0.3)) / 0.3);
      const enter = E('out3', t / 0.55);
      const span = Math.max(0.01, T - 0.85);
      const pos = Math.min(n - 1, Math.max(0, ((t - 0.55) / span) * n - 0.35));
      ctx.globalAlpha = Math.max(0, fade * enter);
      ctx.fillStyle = 'rgba(12, 14, 22, 0.76)';
      ctx.beginPath();
      ctx.roundRect(cardX, Y - r * 2.1, cardW, r * 6.4, r * 1.4);
      ctx.fill();
      ctx.lineWidth = Math.max(3, px * 0.15);
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.moveTo(X0, Y);
      ctx.lineTo(X0 + (X1 - X0) * enter, Y);
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.beginPath();
      ctx.moveTo(X0, Y);
      ctx.lineTo(n === 1 ? X0 : X0 + ((X1 - X0) * pos) / (n - 1), Y);
      ctx.stroke();
      steps.forEach((label, k) => {
        const current = Math.round(pos) === k;
        const reached = k <= pos + 1e-6;
        const dotR = Math.max(1, r * (current ? 1.24 : 1) * E('outBack', (t - k * 0.08) / 0.4));
        ctx.fillStyle = current ? accent : reached ? '#ffffff' : 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.arc(at(k), Y, dotR, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0e1016';
        ctx.font = `800 ${Math.round(px * 0.62)}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(k + 1), at(k), Y + px * 0.03);
        ctx.fillStyle = current ? accent : reached ? '#ffffff' : 'rgba(255,255,255,0.5)';
        ctx.font = `${current ? 800 : 600} ${px}px ${FONT}`;
        ctx.textBaseline = 'top';
        ctx.fillText(label, at(k), Y + r * 1.55);
      });
      ctx.restore();
      return;
    }

    if (kind === 'rn-lower-third') {
      const parts = (rawText || '合流创作者\nAI 智能剪辑工作流实战演示').split('\n');
      const name = (parts[0] || '合流创作者').trim();
      const title = (parts[1] || '').trim();
      const nameSize = Math.round(baseW * 0.044);
      const titleSize = Math.round(nameSize * 0.62);
      const pad = nameSize * 0.45;
      const bar = Math.max(5, nameSize * 0.14);
      ctx.save();
      ctx.font = `800 ${nameSize}px ${FONT}`;
      const nameW = ctx.measureText(name).width;
      ctx.font = `500 ${titleSize}px ${FONT}`;
      const titleW = title ? ctx.measureText(title).width : 0;
      const boxW = Math.max(nameW, titleW) + pad * 2.1;
      const boxH = pad * 1.6 + nameSize + (title ? titleSize * 1.38 : 0);
      const X = W * 0.06;
      const Y = H * 0.76 - boxH * 0.25;
      const close = E('inout2', (t - (T - 0.35)) / 0.35);
      const barP = E('out3', t / 0.28) * (1 - close);
      const wipe = E('out3', (t - 0.16) / 0.44) * (1 - close);
      ctx.fillStyle = accent;
      ctx.fillRect(X, Y + boxH * (1 - barP), bar, boxH * barP);
      if (wipe > 0) {
        ctx.beginPath();
        ctx.rect(X + bar, Y, boxW * wipe, boxH);
        ctx.clip();
        ctx.fillStyle = 'rgba(15, 17, 26, 0.78)';
        ctx.fillRect(X + bar, Y, boxW, boxH);
        const slide = (1 - wipe) * -boxW * 0.24;
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 ${nameSize}px ${FONT}`;
        ctx.fillText(name, X + bar + pad + slide, Y + pad * 0.78);
        if (title) {
          ctx.globalAlpha = 0.86;
          ctx.font = `500 ${titleSize}px ${FONT}`;
          ctx.fillText(title, X + bar + pad + slide, Y + pad * 0.78 + nameSize * 1.2);
        }
      }
      ctx.restore();
      return;
    }

    if (kind === 'rn-fx-film-grain') {
      const tiles = getGrainTiles();
      const tile = tiles[Math.floor(hash(7, i, 1) * 4)];
      const fade = Math.min(1, t / 0.25, (T - t) / 0.25);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 0.18 * fade);
      ctx.translate(Math.floor(hash(7, i, 2) * 256), Math.floor(hash(7, i, 3) * 256));
      ctx.fillStyle = ctx.createPattern(tile, 'repeat');
      ctx.fillRect(-256, -256, W + 512, H + 512);
      ctx.restore();
      return;
    }

    if (kind === 'rn-fx-light-leak') {
      const fade = Math.min(1, t / 0.35, (T - t) / 0.45);
      const ph = hash(3, 0, 0) * 6.283;
      const cx = (0.82 + Math.sin(t * 0.9 + ph) * 0.12) * W;
      const cy = (0.22 + Math.cos(t * 0.7 + ph) * 0.12) * H;
      const R = 0.62 * Math.max(W, H);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
      g.addColorStop(0, '#ffd88a');
      g.addColorStop(0.36, accent);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.globalAlpha = Math.max(0, 0.48 * fade);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      return;
    }

    if (kind === 'rn-fx-glitch-burst') {
      const env = Math.sin(Math.PI * Math.min(1, Math.max(0, t / Math.max(0.1, T))));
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
    }
  }

  const timeline = window.gsap
    ? ((window.__timelines ||= {})[root.dataset.compositionId] ||= window.gsap.timeline({ paused: true }))
    : null;

  const previewScale = (typeof navigator === 'object' && navigator && navigator.webdriver)
    ? 1
    : Math.min(1, 960 / Math.max(W, H, 1));

  for (const node of nodes) {
    const kind = node.dataset.heliuRenoiseMotion;
    const clipStart = Number(node.dataset.start);
    const clipDuration = Number(node.dataset.duration);
    if (!Number.isFinite(clipStart) || !Number.isFinite(clipDuration) || clipDuration <= 0) continue;
    let params = {};
    try { params = JSON.parse(node.dataset.heliuRenoiseParams || '{}'); } catch {}
    let canvas = node.querySelector('canvas[data-heliu-renoise-canvas]');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.setAttribute('data-heliu-renoise-canvas', '');
      canvas.setAttribute('data-hf-ignore', '');
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:block';
      node.appendChild(canvas);
    }
    canvas.width = Math.max(1, Math.round(W * previewScale));
    canvas.height = Math.max(1, Math.round(H * previewScale));
    const ctx = canvas.getContext('2d');
    if (kind === 'rn-fx-light-leak') node.style.mixBlendMode = 'screen';
    if (kind === 'rn-fx-film-grain') node.style.mixBlendMode = 'soft-light';

    let lastDrawnKey = null;
    const drawAt = localT => {
      const inactive = !Number.isFinite(localT) || localT < 0 || localT > clipDuration;
      const key = inactive ? 'inactive' : Math.round(localT * FPS);
      if (key === lastDrawnKey) return;
      lastDrawnKey = key;
      ctx.setTransform(previewScale, 0, 0, previewScale, 0, 0);
      if (inactive) {
        ctx.clearRect(0, 0, W, H);
        return;
      }
      renderPreset(ctx, kind, localT, clipDuration, readClipText(node), params);
    };
    drawAt(Math.min(clipDuration * 0.45, 0.8));

    if (timeline) {
      const state = { t: -1 };
      timeline.fromTo(
        state,
        { t: 0 },
        {
          t: clipDuration,
          duration: clipDuration,
          ease: 'none',
          immediateRender: false,
          onUpdate() { drawAt(state.t); },
        },
        clipStart,
      );
    }
  }
}

export const RENOISE_MOTION_RUNTIME_CODE = `(${playRenoiseMotion.toString()})();`;

export function installRenoiseMotionScript(document, root) {
  const existing = document.querySelector('script[data-heliu-renoise-motion]');
  if (!root.querySelector('[data-heliu-renoise-motion]')) {
    existing?.remove();
    return;
  }
  const script = existing || document.createElement('script');
  script.setAttribute('data-heliu-renoise-motion', '');
  script.textContent = RENOISE_MOTION_RUNTIME_CODE;
  if (!existing) (document.body || root.parentElement).appendChild(script);
}
