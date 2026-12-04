// Native two-shot adaptations of the corresponding Apache-2.0 Video Shotcraft
// demos. This function is serialized into the project's seekable composition.
export function playShotcraftTransitions() {
  if (!window.gsap) return;
  const root = document.querySelector('[data-composition-id="main"]') || document.querySelector('[data-composition-id]');
  const clips = root?.querySelectorAll('[data-mengyang-shotcraft-motion]');
  if (!clips?.length) return;
  const timeline = (window.__timelines ||= {})[root.dataset.compositionId] ||= window.gsap.timeline({ paused: true });
  const width = Number(root.dataset.width) || 1080;
  const height = Number(root.dataset.height) || 1920;
  const short = Math.min(width, height);
  const svgNS = 'http://www.w3.org/2000/svg';
  const clamp = value => Math.min(1, Math.max(0, value));
  const span = (value, start, finish) => clamp((value - start) / (finish - start));
  const mix = (a, b, x) => a + (b - a) * x;
  const glide = x => x * x * (3 - 2 * x);
  const out = x => 1 - (1 - x) ** 3;
  const fade = (p, start, peak, end) => p < peak ? span(p, start, peak) : 1 - span(p, peak, end);
  const opacity = (node, value) => { node.style.opacity = String(clamp(value)); };
  const transform = (node, x, y, scale = 1) => { node.style.transform = `translate3d(${x}px,${y}px,0) scale(${scale})`; };
  const cubic = (t, a, b) => (3 * (1 - t) ** 2 * a + 3 * (1 - t) * t * b + t ** 2) * t;
  const bezier = (p, x1, y1, x2, y2) => {
    if (p <= 0 || p >= 1) return p;
    let low = 0, high = 1;
    for (let i = 0; i < 17; i++) {
      const mid = (low + high) / 2;
      if (cubic(mid, x1, x2) < p) low = mid; else high = mid;
    }
    return cubic((low + high) / 2, y1, y2);
  };
  const hash = n => ((Math.sin(n * 12.9898) * 43758.5453) % 1 + 1) % 1;
  const set = (node, entries) => { for (const [key, value] of Object.entries(entries)) node.setAttribute(key, String(value)); return node; };
  const layer = (parent, style = '') => {
    const node = document.createElement('div');
    node.style.cssText = `position:absolute;inset:0;pointer-events:none;${style}`;
    parent.append(node);
    return node;
  };
  const svg = (parent, tag, entries = {}) => {
    const node = document.createElementNS(svgNS, tag);
    set(node, entries);
    parent.append(node);
    return node;
  };
  const canvas = parent => svg(parent, 'svg', { viewBox: `0 0 ${width} ${height}`, width, height,
    style: 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:hidden' });
  const poster = (parent, source, CSS = '') => {
    const node = source.cloneNode(false);
    node.removeAttribute('data-shotcraft-incoming-frame');
    node.removeAttribute('data-shotcraft-outgoing-frame');
    node.style.display = 'block';
    node.style.cssText += `;${CSS}`;
    parent.append(node);
    return node;
  };
  const tileFace = (parent, source, x, y, w, h, extra = '') => poster(parent, source,
    `inset:auto;left:${-x / w * 100}%;top:${-y / h * 100}%;width:${100 / w}%;height:${100 / h}%;${extra}`);
  const label = (parent, value, CSS = '') => {
    const node = layer(parent, `display:grid;place-items:center;text-align:center;line-height:1;font-family:system-ui,sans-serif;font-size:${short * .2}px;font-weight:900;letter-spacing:-.04em;${CSS}`);
    node.textContent = value;
    return node;
  };
  const lens = (parent, id) => {
    const frame = canvas(parent);
    const defs = svg(frame, 'defs');
    const mask = svg(defs, 'mask', { id, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width, height, 'mask-type': 'luminance' });
    svg(mask, 'rect', { width, height, fill: 'white' });
    return { frame, defs, mask, reference: `url(#${id})` };
  };
  const glow = color => `radial-gradient(ellipse at center,${color},transparent 68%)`;
  const bookend = p => 1 - span(p, .88, 1);
  const texture = node => node.getAttribute('data-shotcraft-frame') || node.getAttribute('src');
  const swap = (node, a, b, useB) => {
    const src = texture(useB ? b : a);
    if (texture(node) === src) return;
    if (node.hasAttribute('data-shotcraft-frame')) {
      node.setAttribute('data-shotcraft-frame', src);
      node.style.backgroundImage = `url("${src}")`;
    } else {
      node.setAttribute('src', src);
    }
  };

  const renderers = {
    'bottom-push-stack-wipe': ({ clip, old, live }) => {
      const seam = clip.querySelector('[data-shotcraft-seam]');
      return p => {
        const eased = bezier(p, .12, .9, .2, 1);
        live(`translate3d(0,${100 * (1 - eased)}%,0)`);
        transform(old, 0, -height * eased);
        seam.style.top = `${100 * (1 - eased)}%`;
        opacity(seam, (1 - eased) * 8);
      };
    },
    'barn-door-split': ({ clip, old, live, accent }) => {
      const doors = [0, 1].map(i => {
        const panel = layer(clip, `inset:0 auto 0 ${i * 50}%;width:50%;overflow:hidden`);
        tileFace(panel, old, i / 2, 0, .5, 1);
        const edge = layer(panel, `inset:0 ${i === 0 ? '0 0 auto' : 'auto 0 0'};width:3.2%;background:linear-gradient(${i === 0 ? 90 : 270}deg,transparent,${accent});mix-blend-mode:screen`);
        return { panel, edge };
      });
      const seam = layer(clip, `inset:50% auto auto 50%;width:2px;height:0;background:${accent};box-shadow:0 0 ${short * .028}px ${accent};transform:translate(-50%,-50%)`);
      old.style.display = 'none';
      return p => {
        const leave = bezier(span(p, .22, .89), .42, 0, .8, .25);
        opacity(seam, fade(p, 0, .23, .48));
        seam.style.height = `${out(span(p, 0, .25)) * 100}%`;
        doors.forEach(({ panel, edge }, i) => {
          transform(panel, (i === 0 ? -1 : 1) * leave * width * .52, 0);
          opacity(edge, fade(p, .12, .38, .82));
        });
        const arriving = 1 - out(span(p, .24, 1));
        live(`scale(${1 + .08 * arriving})`, `brightness(${1 + .3 * arriving})`);
      };
    },
    'circle-match-iris': ({ clip, old, live, x, y, reach, accent }) => {
      const ring = layer(clip, `inset:auto;left:${x}px;top:${y}px;border:2px solid ${accent};border-radius:50%;transform:translate(-50%,-50%);box-shadow:0 0 24px ${accent}99`);
      old.style.transformOrigin = `${x}px ${y}px`;
      return p => {
        const zoom = bezier(span(p, .13, .91), .62, 0, .32, 1);
        const radius = (short * .035 + reach * 1.04 * zoom) / (1 + .22 * p);
        const mask = `radial-gradient(circle at ${x}px ${y}px,transparent ${Math.max(0, radius - 1)}px,#000 ${radius + 1}px)`;
        old.style.maskImage = mask;
        transform(old, 0, 0, 1 + .22 * p);
        old.style.filter = `brightness(${1 - .55 * p})`;
        ring.style.width = ring.style.height = `${radius * (1 + .22 * p) * 2}px`;
        opacity(ring, (.52 + .4 * Math.sin(p * Math.PI * 5) ** 2) * (1 - span(p, .58, .91)));
        live(`scale(${1 + (1 - out(p)) * .035})`);
      };
    },
    'mask-wipe': ({ clip, old, live, x, y, accent }) => {
      const l = lens(clip, `${clip.id}-portal`);
      const rect = svg(l.mask, 'rect', { fill: 'black' });
      const border = svg(l.frame, 'rect', { fill: 'none', stroke: accent, 'stroke-width': Math.max(2, short * .003) });
      old.style.mask = l.reference;
      return p => {
        const k = bezier(span(p, .1, .94), .7, 0, .3, 1);
        const w = mix(width * .22, width + 4, k);
        const h = mix(height * .17, height + 4, k);
        const cx = mix(x, width / 2, k), cy = mix(y, height / 2, k);
        const rectProps = { x: cx - w / 2, y: cy - h / 2, width: w, height: h, rx: short * .035 * (1 - k) };
        set(rect, rectProps);
        set(border, { ...rectProps, opacity: (1 - k) * (.8 + .2 * Math.sin(p * Math.PI)) });
        live(`translate3d(${(x - width / 2) * .16 * (1 - k)}px,${(y - height / 2) * .16 * (1 - k)}px,0) scale(${mix(.52, 1, k)})`);
      };
    },
    'ink-bleed-reveal': ({ clip, old, live, x, y, reach, accent }) => {
      const l = lens(clip, `${clip.id}-ink`);
      const filter = svg(l.defs, 'filter', { id: `${clip.id}-turbulence`, x: '-40%', y: '-40%', width: '180%', height: '180%' });
      svg(filter, 'feTurbulence', { type: 'fractalNoise', baseFrequency: .023, numOctaves: 3, seed: 19, result: 'noise' });
      const displacement = svg(filter, 'feDisplacementMap', { in: 'SourceGraphic', in2: 'noise', xChannelSelector: 'R', yChannelSelector: 'G', scale: short * .08 });
      const filterRef = `url(#${clip.id}-turbulence)`;
      const hole = svg(l.mask, 'circle', { cx: x, cy: y, r: 0, fill: '#000', filter: filterRef });
      const wet = svg(l.frame, 'circle', { cx: x, cy: y, r: 0, fill: 'none', stroke: accent, filter: filterRef });
      old.style.mask = l.reference;
      return p => {
        const k = span(p, .08, .98);
        const r = Math.max(0, reach * 1.17 * (1 - (1 - k) ** 2) * (1 + .071 * Math.sin(k * Math.PI * 8) * (1 - k)));
        set(displacement, { scale: short * (.034 + k * .105) });
        set(hole, { r });
        set(wet, { r: r + 7 * k, 'stroke-width': short * .025 * Math.sin(k * Math.PI), opacity: .72 * (1 - span(k, .71, .99)) });
        live(`scale(${1 + .035 * (1 - out(k))})`);
      };
    },
    'flash-cut': ({ clip, old, live }) => {
      const white = layer(clip, 'background:#fffef8');
      return p => {
        transform(old, 0, 0, 1 + .16 * out(span(p, 0, .5)));
        opacity(old, 1 - span(p, .34, .56));
        opacity(white, p < .49 ? span(p, .06, .49) ** 2 : (1 - span(p, .53, 1)) ** 3);
        live(`scale(${1 + .055 * (1 - out(span(p, .46, 1)))})`);
      };
    },
    'whip-pan': ({ clip, old, live }) => {
      const frame = canvas(clip);
      const defs = svg(frame, 'defs');
      const filter = svg(defs, 'filter', { id: `${clip.id}-speed`, x: '-25%', width: '150%' });
      const blur = svg(filter, 'feGaussianBlur', { stdDeviation: '0 0' });
      const ref = `url(#${clip.id}-speed)`;
      const distance = p => (1 - Math.exp(-7 * p)) / (1 - Math.exp(-7));
      return p => {
        const ramp = p < .08 ? (p / .08) ** 2 * .08 : p;
        const k = distance(ramp);
        const speed = Math.min(64, Math.max(0, (distance(Math.min(1, ramp + .008)) - k) * width * 1.75));
        set(blur, { stdDeviation: `${speed} 0` });
        transform(old, -width * k, 0, 1.004);
        old.style.filter = ref;
        live(`translate3d(${width * (1 - k)}px,0,0) scale(1.004)`, ref);
      };
    },
    'invisible-cut': ({ clip, old, live, accent }) => {
      const shadow = layer(clip, 'inset:0 auto 0 0;width:130%;background:linear-gradient(90deg,transparent,#140b08bd 62%,transparent)');
      const front = layer(clip, `inset:0 auto 0 0;width:180%;background:linear-gradient(90deg,transparent 0%,${accent}94 7%,#35241b 15%,#211611 50%,#493125 85%,transparent 100%)`);
      return p => {
        const k = bezier(p, .3, 0, .7, 1);
        transform(front, width * mix(1.05, -1.85, k), 0);
        transform(shadow, width * mix(.8, -1.7, k), 0);
        transform(old, -width * .033 * glide(p), 0, 1.075);
        opacity(old, p < .5 ? 1 : 0);
        const drift = p < .96 ? (1 - p) ** 3 : 0;
        live(drift ? `translate3d(${width * .031 * drift}px,0,0) scale(${1 + .067 * drift})` : '');
      };
    },
    'light-leak-burn': ({ clip, old, live }) => {
      const blooms = ['#c2311a', '#ff5a1f', '#ffb347'].map((color, i) => layer(clip,
        `inset:0 auto auto 0;width:${235 - i * 38}%;height:110%;background:${glow(color)};mix-blend-mode:screen`));
      const flare = layer(clip, 'background:#ffe3b0;mix-blend-mode:screen');
      return p => {
        const strength = p < .43 ? span(p, .02, .43) ** 2 : (1 - span(p, .43, 1)) ** 1.45;
        blooms.forEach((node, i) => {
          node.style.transform = `translate3d(${width * mix(.22, -1.2, p) - i * width * .11}px,${height * mix(-.62, .61, p) + i * height * .095}px,0) rotate(-34deg)`;
          opacity(node, strength * (1 - i * .09));
        });
        opacity(flare, Math.min(.91, .39 * strength + .66 * strength ** 3));
        opacity(old, p < .43 ? 1 : 0);
        const grade = `brightness(${1 + .85 * strength}) contrast(${1 - .5 * strength}) saturate(${1 - .25 * strength})`;
        old.style.filter = grade;
        live('', grade);
      };
    },
    'gradient-transition': ({ clip, old }) => {
      const [linear, radial, conic] = [0, 1, 2].map(() => layer(clip, 'filter:blur(5px);transform:scale(1.03)'));
      const shade = (h, s, l) => `hsl(${h},${s}%,${l}%)`;
      return p => {
        const a = glide(span(p, 0, .4)), b = glide(span(p, .28, .69)), c = out(span(p, .57, 1));
        const envelope = Math.min(out(span(p, 0, .24)), 1 - glide(span(p, .73, 1)));
        linear.style.background = `linear-gradient(${mix(18, 198, a)}deg,${shade(mix(266, 320, a), 81, 64)},${shade(mix(300, 206, a), 69, 40)} 51%,#110b20 100%)`;
        radial.style.background = `radial-gradient(ellipse ${mix(48, 80, b)}% 73% at ${mix(24, 68, b)}% ${mix(72, 38, b)}%,#f269bf,#4d54c7 45%,#0e1021)`;
        conic.style.background = `conic-gradient(from ${250 * c}deg,#9d7cff,#d92989,#86d8ff,#9d7cff)`;
        opacity(linear, (1 - glide(span(p, .28, .36))) * envelope);
        opacity(radial, glide(span(p, .28, .36)) * (1 - glide(span(p, .58, .67))) * envelope);
        opacity(conic, glide(span(p, .58, .67)) * envelope);
        opacity(old, 1 - glide(span(p, .32, .58)));
      };
    },
    'line-carry-transition': ({ clip, old, live, accent }) => {
      const wire = canvas(clip);
      const path = svg(wire, 'path', { fill: 'none', stroke: accent, 'stroke-width': Math.max(3, short * .008), 'stroke-linejoin': 'miter' });
      const tip = svg(wire, 'circle', { fill: accent, r: short * .011 });
      return p => {
        const a = bezier(span(p, .21, .69), .65, 0, .35, 1);
        const draw = p < .69 ? mix(.04, .64, out(span(p, .03, .69))) : mix(.64, 1, glide(span(p, .69, .93)));
        const y = height * .61;
        const shift = width * a;
        const right = width * 1.83;
        set(path, { d: `M ${width * .15 - shift} ${y} H ${right - shift} V ${height * .28} H ${width * 1.18 - shift} V ${height * .79} H ${right - shift} V ${y}`, opacity: bookend(p) });
        const length = path.getTotalLength();
        set(path, { 'stroke-dasharray': `${length * draw} ${length}` });
        const head = path.getPointAtLength(length * draw);
        set(tip, { cx: head.x, cy: head.y, opacity: bookend(p) });
        transform(old, -shift, 0);
        live(`translate3d(${width - shift}px,0,0)`);
      };
    },
    'glitch-displace': ({ clip, old, next, live }) => {
      const weights = Array.from({ length: 16 }, (_, i) => .46 + hash(i * 5 + 12));
      const sum = weights.reduce((a, b) => a + b);
      let y = 0;
      const rows = weights.map((weight, i) => {
        const h = weight / sum;
        const panel = layer(clip, `inset:${y * 100}% 0 auto;height:${h * 100}%;overflow:hidden`);
        const strip = tileFace(panel, old, 0, y, 1, h);
        const tint = tileFace(panel, old, 0, y, 1, h, 'mix-blend-mode:screen;filter:hue-rotate(105deg) saturate(2)');
        const edge = layer(panel, 'inset:0 0 auto;height:1.5px;background:#dfffeebb');
        y += h;
        return { panel, strip, tint, edge, intensity: i % 5 === 0 ? .08 : i % 3 === 0 ? 1 : .47 };
      });
      const scans = [0, 1].map(() => layer(clip, 'inset:0 0 auto;height:1px;background:#fff7'));
      return p => {
        const q = p < .51 ? out(span(p, .09, .43)) : 1 - span(p, .55, .96);
        const useB = p >= .53;
        const tick = Math.floor(p * 29);
        opacity(old, useB ? 0 : 1);
        rows.forEach(({ panel, strip, tint, edge, intensity }, i) => {
          const noise = hash(i * 31 + tick * 7) * 2 - 1;
          const offset = Math.sign(noise) * Math.abs(noise) ** .6 * width * .074 * intensity * q;
          swap(strip, old, next, useB);
          swap(tint, old, next, useB);
          transform(panel, offset, 0);
          transform(tint, Math.sign(offset) * width * .008, 0);
          opacity(panel, Math.min(1, q * 4));
          opacity(tint, Math.min(.35, Math.abs(offset) / width * 6));
          opacity(edge, Math.abs(offset) > width * .017 ? q : 0);
        });
        scans.forEach((scan, i) => { scan.style.top = `${hash(tick * 13 + i + 48) * 100}%`; opacity(scan, q * .68); });
        live(`scale(${1 + .016 * q})`, `brightness(${1 + .28 * fade(p, .51, .53, .64)})`);
      };
    },
    'versus-slam': ({ clip, old, next, live, text, accent }) => {
      const left = poster(clip, old, 'clip-path:polygon(0 0,56% 0,44% 100%,0 100%)');
      const right = poster(clip, next, 'clip-path:polygon(56% 0,100% 0,100% 100%,44% 100%)');
      const stamp = label(clip, text || 'VS', `font-size:${short * .17}px;color:#fbf8f0;text-shadow:0 0 24px ${accent}`);
      const flash = layer(clip, 'background:#faf3e6');
      old.style.display = 'none';
      return p => {
        const arrival = span(p, 0, .46) ** 3;
        const hit = span(p, .46, 1);
        const shake = Math.sin(hit * 64) * Math.exp(-hit * 13) * short * .014;
        transform(left, -width * .64 * (1 - arrival) + shake, 0);
        transform(right, width * .64 * (1 - arrival) + shake, 0);
        opacity(left, bookend(p)); opacity(right, bookend(p));
        opacity(flash, p >= .46 ? (1 - span(p, .46, .62)) ** 3 * .85 : 0);
        transform(stamp, shake, 0, 1 + .8 * Math.exp(-hit * 12) * Math.cos(hit * 16));
        opacity(stamp, p < .46 ? 0 : 1 - span(p, .72, 1));
        live(`translate3d(${shake}px,0,0) scale(${1 + .025 * (1 - hit)})`);
      };
    },
    'letterform-zoom': ({ clip, old, live, x, y, text, accent }) => {
      const l = lens(clip, `${clip.id}-letter`);
      const word = text || 'I';
      const size = short * Math.min(.45, 1.2 / Array.from(word).length);
      const attrs = { x, y, 'dominant-baseline': 'central', 'text-anchor': 'middle', 'font-size': size, 'font-weight': 900, 'font-family': 'system-ui,sans-serif' };
      const cut = svg(l.mask, 'text', { ...attrs, fill: 'black' });
      const rim = svg(l.frame, 'text', { ...attrs, fill: 'none', stroke: accent, 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke' });
      cut.textContent = rim.textContent = word;
      old.style.mask = l.reference;
      return p => {
        const k = bezier(span(p, .13, .94), .6, 0, .85, .5);
        const scale = 30 ** k;
        const transformText = `translate(${x} ${y}) scale(${scale}) translate(${-x} ${-y})`;
        set(cut, { transform: transformText });
        set(rim, { transform: transformText, opacity: fade(p, 0, .25, .86) });
        opacity(old, 1 - span(p, .75, 1));
        live(`scale(${1 + .08 * fade(p, 0, .73, 1)})`, `brightness(${1 + .12 * fade(p, .68, .81, 1)})`);
      };
    },
    'white-flash-logo-simplify-cut': ({ clip, old, live, text, accent, x, y, reach }) => {
      const word = text || 'EDIT';
      const size = short * Math.min(.28, 1.25 / Array.from(word).length);
      const front = label(clip, word, `font-size:${size}px;color:transparent;background:conic-gradient(from 28deg,#faf2d6,#c6609c,#4fa6b5,#f8cf9b,#faf2d6);background-clip:text;text-shadow:0 0 25px #ffe6c044`);
      const flat = label(clip, word, `font-size:${size}px;color:${accent};text-shadow:0 1px 9px #20120d`);
      const flare = layer(clip, 'mix-blend-mode:screen');
      const white = layer(clip);
      return p => {
        const radial = span(p, .31, .51) ** 2;
        const power = p < .51 ? 1 : (1 - span(p, .56, .96)) ** 2.8;
        const radius = reach * radial * 1.17;
        white.style.background = `radial-gradient(circle at ${x}px ${y}px,#fff 0 ${radius * .93}px,transparent ${radius + 8}px)`;
        opacity(white, p < .28 ? 0 : power);
        old.style.filter = `brightness(${1 + .7 * span(p, .18, .5)})`;
        opacity(old, p < .51 ? 1 : 0);
        flare.style.background = `radial-gradient(ellipse ${100 * span(p, .18, .51)}% 4% at ${x}px ${y}px,#fff6d1,transparent)`;
        opacity(flare, fade(p, .2, .49, .64));
        opacity(front, p < .51 ? fade(p, 0, .21, .58) : 0);
        opacity(flat, p >= .51 ? 1 - span(p, .81, 1) : 0);
        live(`scale(${1 + .03 * (1 - out(span(p, .53, 1)))})`);
      };
    },
    'card-flip-reveal': ({ clip, old, next, live, accent }) => {
      const stage = layer(clip, `perspective:${short * 1.8}px;perspective-origin:center;background:linear-gradient(180deg,#07070a55,#09080af5)`);
      const cards = Array.from({ length: 3 }, (_, i) => {
        const card = layer(stage, `inset:17% auto 17% ${7.5 + i * 29}%;width:27%;transform-style:preserve-3d`);
        const front = layer(card, 'overflow:hidden;backface-visibility:hidden;border:1px solid #efe9ff66;border-radius:12px');
        const back = layer(card, 'overflow:hidden;backface-visibility:hidden;transform:rotateY(180deg);border:1px solid #efe9ff66;border-radius:12px');
        tileFace(front, old, i / 3, 0, 1 / 3, 1);
        tileFace(back, next, i / 3, 0, 1 / 3, 1);
        const light = layer(front, `background:linear-gradient(100deg,transparent,${accent}8c,transparent);mix-blend-mode:screen`);
        return { card, front, back, light };
      });
      return p => {
        cards.forEach(({ card, front, back, light }, i) => {
          const k = span(p, .05 + i * .11, .66 + i * .11);
          const angle = k < .13 ? -10 * out(k / .13)
            : k < .72 ? mix(-10, 194, glide(span(k, .13, .72)))
              : 180 + 14 * Math.exp(-span(k, .72, 1) * 5) * Math.cos(span(k, .72, 1) * 7);
          const side = Math.abs(Math.sin(angle * Math.PI / 180));
          card.style.transform = `rotateY(${angle}deg) scale(${1 + .055 * side})`;
          front.style.filter = back.style.filter = `brightness(${1 - .48 * side})`;
          opacity(light, side ** 6);
        });
        opacity(stage, Math.min(out(span(p, 0, .15)), 1 - glide(span(p, .8, 1))));
        opacity(old, 1 - span(p, .72, .97));
        live(`scale(${1 + .021 * fade(p, .6, .91, 1)})`);
      };
    },
    'card-flock-tumble': ({ clip, old, next, live, text, accent }) => {
      const stage = layer(clip, `perspective:${short * 1.7}px;perspective-origin:center;background:${glow('#0e1029')}`);
      const cards = Array.from({ length: 3 }, (_, i) => {
        const panel = layer(stage, `inset:21% auto auto 20%;width:60%;height:57%;overflow:hidden;border-radius:${short * .02}px;border:1px solid #fbf7fb74;box-shadow:0 15px 47px #0009`);
        poster(panel, i === 1 ? next : old);
        return panel;
      });
      const svgLayer = canvas(clip);
      const defs = svg(svgLayer, 'defs');
      const filter = svg(defs, 'filter', { id: `${clip.id}-smoke`, x: '-70%', width: '240%', y: '-70%', height: '240%' });
      svg(filter, 'feTurbulence', { type: 'fractalNoise', baseFrequency: .018, numOctaves: 3, seed: 31, result: 'smoke' });
      svg(filter, 'feDisplacementMap', { in: 'SourceGraphic', in2: 'smoke', scale: short * .095, xChannelSelector: 'R', yChannelSelector: 'B' });
      svg(filter, 'feGaussianBlur', { stdDeviation: short * .004 });
      const smoke = svg(svgLayer, 'ellipse', { cx: width / 2, cy: height / 2, fill: 'none', stroke: accent, filter: `url(#${clip.id}-smoke)` });
      const flash = layer(clip, `background:${glow('#fff4de')};mix-blend-mode:screen`);
      const title = text ? label(clip, text, 'color:#fbf4eb;text-shadow:0 9px 33px #07020a') : null;
      const spline = (a, b, c, d, t) => .5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (-a + 3 * b - 3 * c + d) * t ** 3);
      return p => {
        const crush = span(p, .54, .69) ** 2;
        const flight = span(p, 0, .47);
        const wake = out(span(p, .69, 1));
        cards.forEach((card, i) => {
          const dir = i - 1;
          const pose = (a, b, c) => flight < .5 ? spline(a, a, b, c, flight * 2) : spline(a, b, c, c, (flight - .5) * 2);
          const x = pose(dir * width * .68 + width * .17, dir * width * .33, dir * width * .16) * (1 - crush);
          const y = pose(height * .18, -height * .13 + i * height * .038, dir * height * .095) * (1 - crush);
          const spin = pose(-94 + i * 7, 38 - 25 * i, dir * -11) + span(p, .46, .62) * 11;
          card.style.transform = `translate3d(${x}px,${y}px,0) rotateX(${pose(26, 2, 8)}deg) rotateY(${spin}deg) rotateZ(${pose(dir * -42, dir * 18, dir * 6)}deg) scale(${mix(.94 + i * .04, .04, crush)})`;
          opacity(card, p < .689 ? out(span(p, 0, .12)) : 0);
        });
        const r = short * mix(.027, .56, wake);
        set(smoke, { rx: r, ry: r * .7, 'stroke-width': short * mix(.092, .025, wake), opacity: p < .67 ? 0 : (1 - span(p, .71, 1)) * .82 });
        opacity(flash, fade(p, .64, .69, .76) * .84);
        if (title) {
          opacity(title, span(p, .72, .81) * (1 - span(p, .93, 1)));
          transform(title, 0, 0, 1 + .22 * (1 - out(span(p, .72, .85))));
        }
        opacity(stage, fade(p, 0, .15, .91));
        opacity(old, 1 - span(p, .47, .74));
        live(`scale(${1 + .04 * fade(p, .54, .72, 1)})`);
      };
    },
    'mosaic-reframe': ({ clip, old, next, live }) => {
      const stage = layer(clip, 'background:#171313');
      const slots = [[0, 0, .63, .59], [.65, 0, .2, .28], [.86, 0, .14, .28], [.65, .31, .16, .28], [.83, .31, .17, .28],
        [0, .62, .18, .38], [.2, .62, .13, .17], [.2, .81, .13, .19], [.35, .62, .15, .38], [.52, .62, .14, .38], [.68, .62, .15, .38], [.85, .62, .15, .38]];
      const tiles = slots.map((_, i) => {
        const tile = layer(stage, `inset:auto;overflow:hidden;border-radius:${short * .009}px;box-shadow:0 4px 16px #0402028c`);
        return { tile, picture: poster(tile, old), grid: [i % 4 / 4, Math.floor(i / 4) / 3, .244, .325] };
      });
      return p => {
        tiles.forEach(({ tile, picture, grid }, i) => {
          const a = bezier(span(p, .09 + i * .007, .42 + i * .009), .75, 0, .15, 1);
          const b = bezier(span(p, .5 + i * .009, .82 + i * .012), .75, 0, .15, 1);
          const stream = [.035 + i * .058, .075 + i * .055, .305, .33];
          const [x, y, w, h] = grid.map((value, j) => mix(mix(value, slots[i][j], a), stream[j], b));
          tile.style.left = `${x * 100}%`; tile.style.top = `${y * 100}%`;
          tile.style.width = `${w * 100}%`; tile.style.height = `${h * 100}%`;
          tile.style.transform = `rotate(${(-15 + 3 * i) * b}deg)`;
          swap(picture, old, next, b > .35);
        });
        opacity(stage, out(span(p, 0, .14)) * (1 - glide(span(p, .75, 1))));
        opacity(old, 1 - span(p, .47, .82));
        live(`scale(${1 + .025 * fade(p, .42, .8, 1)})`);
      };
    },
    'blinds-slice': ({ clip, old, next, live }) => {
      const stage = layer(clip, `perspective:${width * .99}px;background:#1d1712`);
      const strips = Array.from({ length: 12 }, (_, i) => {
        const panel = layer(stage, `inset:0 auto 0 ${i / 12 * 100}%;width:${100 / 12}%;transform-style:preserve-3d`);
        const front = layer(panel, 'overflow:hidden;backface-visibility:hidden');
        const back = layer(panel, 'overflow:hidden;backface-visibility:hidden;transform:rotateY(180deg)');
        tileFace(front, old, i / 12, 0, 1 / 12, 1);
        tileFace(back, next, i / 12, 0, 1 / 12, 1);
        return { panel, front, back };
      });
      old.style.display = 'none';
      return p => {
        strips.forEach(({ panel, front, back }, i) => {
          const begin = .45 * (i / 11) ** .78;
          const t = span(p, begin, begin + .43);
          const angle = t < .74 ? out(t / .74) * 185 : 180 + 5 * Math.exp(-span(t, .74, 1) * 7);
          const light = Math.sin(angle * Math.PI / 180);
          panel.style.transform = `rotateY(${angle}deg)`;
          front.style.filter = back.style.filter = `brightness(${1 - .48 * Math.abs(light) + .22 * Math.max(0, Math.sin((angle + 55) * Math.PI / 180)) ** 8})`;
        });
        opacity(stage, 1 - span(p, .92, 1));
        live(`scale(${1 + .02 * fade(p, .44, .9, 1)})`);
      };
    },
  };

  for (const clip of clips) {
    const incoming = document.getElementById(clip.dataset.mengyangShotcraftIncoming);
    const outgoing = document.getElementById(clip.dataset.mengyangShotcraftOutgoing);
    const start = Number(clip.dataset.start), duration = Number(clip.dataset.duration);
    const staleCut = !incoming || !outgoing || !root.contains(incoming) || !root.contains(outgoing) ||
      Math.abs(Number(incoming.dataset.start) - start) > .001 || duration > Number(incoming.dataset.duration) + .001 ||
      Math.abs(Number(outgoing.dataset.start) + Number(outgoing.dataset.duration) - start) > .003;
    const staleSource = outgoing &&
      JSON.stringify(['src', 'data-media-start', 'data-duration', 'data-playback-rate'].map(name => outgoing.getAttribute(name))) !== clip.dataset.mengyangShotcraftSource;
    const key = clip.dataset.mengyangShotcraftMotion?.slice('shotcraft-'.length);
    const old = clip.querySelector('[data-shotcraft-outgoing-frame]') || clip.querySelector('img');
    const next = clip.querySelector('[data-shotcraft-incoming-frame]');
    if (staleCut || staleSource || !old || !renderers[key]) {
      clip.style.visibility = 'hidden';
      continue;
    }
    let settings = {};
    try { settings = JSON.parse(clip.dataset.shotcraftSettings || '{}') || {}; } catch { /* Earlier clips can omit preset options. */ }
    const x = width * (settings.anchorX ?? .5), y = height * (settings.anchorY ?? .5);
    const reach = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
    const original = { transform: incoming.style.transform, filter: incoming.style.filter };
    const live = (move = '', filter = '') => {
      incoming.style.transform = [move, original.transform === 'none' ? '' : original.transform].filter(Boolean).join(' ');
      incoming.style.filter = [filter, original.filter === 'none' ? '' : original.filter].filter(Boolean).join(' ');
    };
    const render = renderers[key]({ clip, old, next, live, x, y, reach, text: settings.text, accent: settings.accent || '#ffd8a2' });
    const progress = { value: 0 };
    const update = () => {
      const now = timeline.time();
      if (progress.value < .999999 && now >= start - .00001 && now < start + duration - .00001) {
        render(progress.value);
      } else {
        incoming.style.transform = original.transform;
        incoming.style.filter = original.filter;
        if (now < start && key === 'bottom-push-stack-wipe') transform(old, 0, 0);
      }
    };
    timeline.fromTo(progress, { value: 0 }, { value: 1, duration, ease: 'none', onUpdate: update, immediateRender: false }, start);
  }
}
