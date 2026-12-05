import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONTS_DIR = path.join(__dirname, 'media', 'aesthetic-assets', 'fonts');
const HELPER_CACHE_DIR = path.join(os.homedir(), '.cache', 'heliu-native-tools');

function resolveFfmpegBin() {
  if (process.env.PRODUCER_FFMPEG_PATH) return process.env.PRODUCER_FFMPEG_PATH;
  const local = path.join(__dirname, 'media', 'ffmpeg', 'bin', 'ffmpeg');
  return local;
}

// ---------------------------------------------------------------------------
// 1. Cached Native macOS Swift Helpers (0 MB app bloat, compiled once, <250ms)
// ---------------------------------------------------------------------------

const FACE_DETECT_SWIFT = `
import Foundation
import Vision
import ImageIO

guard CommandLine.arguments.count >= 2 else {
  print("{\\"detected\\":false}")
  exit(0)
}
let imgUrl = URL(fileURLWithPath: CommandLine.arguments[1])
guard let src = CGImageSourceCreateWithURL(imgUrl as CFURL, nil),
      let cgImg = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
  print("{\\"detected\\":false}")
  exit(0)
}
let req = VNDetectFaceRectanglesRequest()
let handler = VNImageRequestHandler(cgImage: cgImg, options: [:])
do {
  try handler.perform([req])
  if let results = req.results, !results.isEmpty {
    let best = results.max(by: { ($0.boundingBox.width * $0.boundingBox.height) < ($1.boundingBox.width * $1.boundingBox.height) })!
    let b = best.boundingBox
    let x = Double(b.origin.x)
    let y = Double(1.0 - b.origin.y - b.height)
    let w = Double(b.width)
    let h = Double(b.height)
    print(String(format: "{\\"detected\\":true,\\"faceBox\\":{\\"x\\":%.4f,\\"y\\":%.4f,\\"w\\":%.4f,\\"h\\":%.4f}}", x, y, w, h))
    exit(0)
  }
} catch {}
print("{\\"detected\\":false}")
`;

const WEBKIT_SNAP_SWIFT = `
import Foundation
import AppKit
import WebKit

// Usage: heliu-webkit-snap <url_or_file_url> <out_png_path> <width> <height> <wait_ms> <scroll_y> [js_base64]
guard CommandLine.arguments.count >= 7 else {
  fputs("usage: heliu-webkit-snap <url> <out.png> <w> <h> <waitMs> <scrollY> [jsB64]\\n", stderr)
  exit(2)
}
let targetUrlStr = CommandLine.arguments[1]
let outPath = CommandLine.arguments[2]
let width = max(320, min(2560, Int(CommandLine.arguments[3]) ?? 1280))
let height = max(240, min(2560, Int(CommandLine.arguments[4]) ?? 720))
let waitMs = max(250, min(15000, Int(CommandLine.arguments[5]) ?? 1200))
let scrollY = max(0, Int(CommandLine.arguments[6]) ?? 0)
let jsB64 = CommandLine.arguments.count >= 8 ? CommandLine.arguments[7] : ""
let customJs = (!jsB64.isEmpty && Data(base64Encoded: jsB64) != nil) ? (String(data: Data(base64Encoded: jsB64)!, encoding: .utf8) ?? "") : ""

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

class SnapDelegate: NSObject, WKNavigationDelegate {
  let webView: WKWebView
  var finished = false
  init(_ wv: WKWebView) { self.webView = wv }

  func captureNow() {
    if finished { return }
    finished = true
    let cfg = WKSnapshotConfiguration()
    cfg.rect = CGRect(x: 0, y: 0, width: width, height: height)
    cfg.snapshotWidth = NSNumber(value: width)
    webView.takeSnapshot(with: cfg) { image, error in
      if let img = image,
         let tiff = img.tiffRepresentation,
         let rep = NSBitmapImageRep(data: tiff),
         let png = rep.representation(using: .png, properties: [:]) {
        do {
          try png.write(to: URL(fileURLWithPath: outPath))
          print("OK")
          exit(0)
        } catch {
          fputs("write failed: \\(error)\\n", stderr)
          exit(1)
        }
      } else {
        fputs("snapshot failed: \\(String(describing: error))\\n", stderr)
        exit(1)
      }
    }
  }

  func runPostLoad() {
    var script = ""
    if scrollY > 0 {
      script += "window.scrollTo(0, \\(scrollY));"
    }
    if !customJs.isEmpty {
      script += customJs
    }
    if !script.isEmpty {
      webView.evaluateJavaScript(script) { _, _ in
        DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(waitMs)) {
          self.captureNow()
        }
      }
    } else {
      DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(waitMs)) {
        self.captureNow()
      }
    }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    runPostLoad()
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    fputs("nav failed: \\(error)\\n", stderr)
    exit(1)
  }

  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    fputs("provisional nav failed: \\(error)\\n", stderr)
    exit(1)
  }
}

let config = WKWebViewConfiguration()
config.websiteDataStore = .nonPersistent()
let frame = CGRect(x: 0, y: 0, width: width, height: height)
let webView = WKWebView(frame: frame, configuration: config)
if targetUrlStr.hasPrefix("file://") {
  webView.setValue(false, forKey: "drawsBackground")
}
webView.customUserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15"

let window = NSWindow(contentRect: frame, styleMask: [.borderless], backing: .buffered, defer: false)
if targetUrlStr.hasPrefix("file://") {
  window.isOpaque = false
  window.backgroundColor = .clear
} else {
  window.isOpaque = true
  window.backgroundColor = .white
}
window.contentView = webView

let delegate = SnapDelegate(webView)
webView.navigationDelegate = delegate

if targetUrlStr.hasPrefix("file://"), let fileUrl = URL(string: targetUrlStr) {
  webView.loadFileURL(fileUrl, allowingReadAccessTo: fileUrl.deletingLastPathComponent())
} else if let url = URL(string: targetUrlStr) {
  webView.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 18))
} else {
  fputs("invalid url\\n", stderr)
  exit(2)
}

DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(22)) {
  if !delegate.finished {
    delegate.captureNow()
  }
}

app.run()
`;

async function ensureSwiftHelper(name, source, frameworks) {
  await fs.mkdir(HELPER_CACHE_DIR, { recursive: true });
  const hash = crypto.createHash('sha1').update(source).digest('hex').slice(0, 10);
  const binPath = path.join(HELPER_CACHE_DIR, `${name}-${hash}`);
  try {
    await fs.access(binPath, fs.constants.X_OK);
    return binPath;
  } catch { /* compile once */ }
  const srcPath = path.join(HELPER_CACHE_DIR, `${name}-${hash}.swift`);
  await fs.writeFile(srcPath, source, 'utf8');
  const args = ['-O', srcPath, '-o', binPath];
  for (const fw of frameworks) args.push('-framework', fw);
  await exec('swiftc', args, { timeout: 60_000 });
  return binPath;
}

// ---------------------------------------------------------------------------
// 2. Apple Vision Face Safe-Zone Detector (physically blocks title-on-face!)
// ---------------------------------------------------------------------------

export async function detectSpeakerFaceZone(videoAbsPath, sampleSec = 1.5) {
  const ffmpeg = resolveFfmpegBin();
  const probes = [Math.max(0.2, sampleSec), Math.max(0.2, sampleSec) + 2.8, Math.max(0.2, sampleSec) + 6.5];
  let bin;
  try {
    bin = await ensureSwiftHelper('heliu-face-detect', FACE_DETECT_SWIFT, ['Vision', 'ImageIO']);
  } catch {
    return { detected: false, safeTopY: 0.08, safeLowerY: 0.72, recommendedTitleZone: 'top' };
  }
  for (const sec of probes) {
    const tmpPng = path.join(os.tmpdir(), `heliu-face-${crypto.randomBytes(6).toString('hex')}.jpg`);
    try {
      await exec(ffmpeg, [
        '-y', '-ss', String(sec), '-i', videoAbsPath,
        '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '3', tmpPng,
      ], { timeout: 12_000 });
      const { stdout } = await exec(bin, [tmpPng], { timeout: 10_000 });
      const parsed = JSON.parse(String(stdout || '{}').trim());
      if (parsed.detected && parsed.faceBox) {
        const fb = parsed.faceBox;
        // Generous headroom & chin clearance so NO title/callout ever overlaps the speaker's face!
        const headTop = Math.max(0, fb.y - fb.h * 0.38);
        const chinBottom = Math.min(1, fb.y + fb.h * 1.25);
        const topClearance = headTop;
        const bottomClearance = Math.max(0, 0.80 - chinBottom);
        const recommendedTitleZone = topClearance >= 0.14 ? 'top' : (bottomClearance >= 0.14 ? 'lower-chest' : 'top');
        return {
          detected: true,
          faceBox: fb,
          headTop: Number(headTop.toFixed(3)),
          chinBottom: Number(chinBottom.toFixed(3)),
          safeTopY: Number(Math.max(0.055, Math.min(0.16, headTop * 0.45)).toFixed(3)),
          safeLowerY: Number(Math.max(0.68, Math.min(0.76, chinBottom + 0.06)).toFixed(3)),
          recommendedTitleZone,
        };
      }
    } catch { /* try next probe */ } finally {
      await fs.rm(tmpPng, { force: true }).catch(() => {});
    }
  }
  return { detected: false, safeTopY: 0.08, safeLowerY: 0.72, recommendedTitleZone: 'top' };
}

// ---------------------------------------------------------------------------
// 3. Built-in macOS WebKit Browser Capture (Control & Screenshot Web Pages)
// ---------------------------------------------------------------------------

function sanitizePublicUrl(raw) {
  const s = String(raw || '').trim();
  const u = new URL(s);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('仅支持 http/https 公开网页链接');
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local')) {
    throw new Error('不允许截取本机环回地址');
  }
  return u.href;
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function fontFaceCss() {
  const fonts = [
    { name: 'HeliuSans', file: 'SourceHanSansCN-Medium.otf', fmt: 'opentype' },
    { name: 'HeliuSerif', file: 'SourceHanSerifCN-Medium.otf', fmt: 'opentype' },
    { name: 'HeliuKai', file: 'LXGWWenKai-Regular.ttf', fmt: 'truetype' },
    { name: 'HeliuSmiley', file: 'SmileySans-Oblique.ttf', fmt: 'truetype' },
  ];
  const rules = [];
  for (const f of fonts) {
    const abs = path.join(FONTS_DIR, f.file);
    try {
      await fs.access(abs);
      rules.push(`@font-face { font-family: '${f.name}'; src: url('file://${abs}') format('${f.fmt}'); font-weight: 100 900; }`);
    } catch { /* fallback to system PingFang SC */ }
  }
  return rules.join('\n');
}

export async function renderHtmlToPng(htmlContent, outPngPath, width = 1280, height = 720, waitMs = 450) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'heliu-card-'));
  const htmlPath = path.join(tmpDir, 'card.html');
  try {
    await fs.writeFile(htmlPath, htmlContent, 'utf8');
    const bin = await ensureSwiftHelper('heliu-webkit-snap', WEBKIT_SNAP_SWIFT, ['AppKit', 'WebKit']);
    await exec(bin, [`file://${htmlPath}`, outPngPath, String(width), String(height), String(waitMs), '0'], { timeout: 25_000 });
    return outPngPath;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function captureBrowserScreenshot({
  url,
  outPngPath,
  width = 1280,
  height = 720,
  waitMs = 1800,
  scrollY = 0,
  jsScript = '',
  frameStyle = 'macos-window',
  caption = '',
}) {
  const safeUrl = sanitizePublicUrl(url);
  const bin = await ensureSwiftHelper('heliu-webkit-snap', WEBKIT_SNAP_SWIFT, ['AppKit', 'WebKit']);
  const jsB64 = jsScript ? Buffer.from(String(jsScript), 'utf8').toString('base64') : '';

  if (frameStyle === 'raw') {
    await exec(bin, [safeUrl, outPngPath, String(width), String(height), String(waitMs), String(scrollY), jsB64], { timeout: 30_000 });
    return { url: safeUrl, width, height };
  }

  // Capture raw webpage first, then frame inside a sleek macOS frosted glass browser mockup!
  const rawTmp = path.join(os.tmpdir(), `heliu-webraw-${crypto.randomBytes(6).toString('hex')}.png`);
  try {
    await exec(bin, [safeUrl, rawTmp, String(width), String(height), String(waitMs), String(scrollY), jsB64], { timeout: 30_000 });
    const imgBuf = await fs.readFile(rawTmp);
    const dataUri = `data:image/png;base64,${imgBuf.toString('base64')}`;
    const hostLabel = new URL(safeUrl).hostname.replace(/^www\./, '');
    const fontsCss = await fontFaceCss();
    const wrappedHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
      ${fontsCss}
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: transparent; display: flex; align-items: center; justify-content: center; font-family: 'HeliuSans', 'PingFang SC', sans-serif; }
      .shell {
        width: ${Math.round(width * 0.90)}px;
        border-radius: 18px;
        overflow: hidden;
        background: #141720;
        border: 1.5px solid rgba(255,255,255,0.16);
        box-shadow: 0 28px 70px rgba(0,0,0,0.62), 0 0 0 1px rgba(255,255,255,0.06) inset;
      }
      .bar {
        height: 40px;
        padding: 0 16px;
        background: linear-gradient(180deg, #232836 0%, #191d28 100%);
        border-bottom: 1px solid rgba(255,255,255,0.09);
        display: flex; align-items: center; gap: 10px;
      }
      .dots { display: flex; gap: 7px; }
      .dot { width: 11px; height: 11px; border-radius: 50%; }
      .r { background: #ff5f57; } .y { background: #febc2e; } .g { background: #28c840; }
      .addr {
        margin-left: 8px; flex: 1; height: 24px; border-radius: 7px;
        background: rgba(255,255,255,0.07); color: rgba(255,255,255,0.78);
        font-size: 13px; display: flex; align-items: center; justify-content: center;
        letter-spacing: 0.02em;
      }
      .shot { display: block; width: 100%; height: ${Math.round(height * 0.78)}px; object-fit: cover; object-position: top; }
      .foot {
        padding: 10px 18px; background: rgba(15,18,26,0.92); color: #f4f4f5;
        font-size: 16px; font-weight: 600; display: flex; align-items: center; justify-content: space-between;
      }
      .badge { font-size: 12px; color: #d4f075; background: rgba(212,240,117,0.12); padding: 3px 9px; border-radius: 99px; }
    </style></head><body>
      <div class="shell">
        <div class="bar">
          <div class="dots"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span></div>
          <div class="addr">🔒 ${escapeHtml(hostLabel)}</div>
        </div>
        <img class="shot" src="${dataUri}" />
        ${caption ? `<div class="foot"><span>${escapeHtml(caption)}</span><span class="badge">实拍网页证据</span></div>` : ''}
      </div>
    </body></html>`;
    await renderHtmlToPng(wrappedHtml, outPngPath, width, height, 350);
    return { url: safeUrl, width, height, framed: true };
  } finally {
    await fs.rm(rawTmp, { force: true }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// 4. Web Image Search & Download (Wikimedia Commons + Openverse — No CAPTCHA)
// ---------------------------------------------------------------------------

export async function searchWebVisualImage(query) {
  const q = String(query || '').trim();
  if (!q) throw new Error('请提供搜索关键词');

  // 1) Try Openverse CC/Public-Domain Image API first (fast, high-res photography & illustrations)
  try {
    const ovUrl = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=8`;
    const r = await fetch(ovUrl, { headers: { 'User-Agent': 'HeliuStudio/2.0' }, signal: AbortSignal.timeout(9000) });
    if (r.ok) {
      const json = await r.json();
      const hit = (json.results || []).find(item =>
        item.url && /\.(jpg|jpeg|png|webp)(\?|$)/i.test(item.url) && (item.width || 0) >= 640 && (item.height || 0) >= 400
      );
      if (hit) {
        return {
          imageUrl: hit.url,
          title: hit.title || q,
          source: 'Openverse',
          license: hit.license || 'CC',
          width: hit.width || 1280,
          height: hit.height || 720,
        };
      }
    }
  } catch { /* fallback to Wikimedia */ }

  // 2) Fallback: Wikimedia Commons API (great for software logos, real devices, concepts, places)
  const wmUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=1280&format=json`;
  const r2 = await fetch(wmUrl, { headers: { 'User-Agent': 'HeliuStudio/2.0 (video-editor)' }, signal: AbortSignal.timeout(9000) });
  if (r2.ok) {
    const json = await r2.json();
    const pages = Object.values(json?.query?.pages || {});
    for (const p of pages) {
      const info = p?.imageinfo?.[0];
      if (!info) continue;
      if (!/^image\/(jpeg|png|webp)$/i.test(info.mime || '')) continue;
      const dl = info.thumburl || info.url;
      if (dl && (info.width || 0) >= 480) {
        return {
          imageUrl: dl,
          title: String(p.title || q).replace(/^File:/i, ''),
          source: 'Wikimedia Commons',
          license: 'CC / Public Domain',
          width: info.thumbwidth || info.width || 1280,
          height: info.thumbheight || info.height || 720,
        };
      }
    }
  }
  throw new Error(`未在免版权图库检索到「${q}」的高清图片，建议改用英文关键词、传入具体官网 URL 截屏，或用 edit_render_motion_card 直接生成设计信息卡。`);
}

// ---------------------------------------------------------------------------
// 5. High-Taste Editorial Motion Card Studio (Remotion/EVA-grade HTML→PNG/MP4)
// ---------------------------------------------------------------------------

export async function buildEditorialCardHtml(spec = {}) {
  const W = Math.max(480, Math.min(1920, Number(spec.width) || 1080));
  const H = Math.max(480, Math.min(1920, Number(spec.height) || 1920));
  const isPortrait = H > W;
  const template = String(spec.template || 'hero-stat');
  const accent = /^#[0-9a-f]{3,8}$/i.test(String(spec.accent || '')) ? spec.accent : '#d4f075';
  const fontsCss = await fontFaceCss();

  if (template === 'custom-html' && spec.html) {
    const raw = String(spec.html);
    if (/<html[\s>]/i.test(raw)) return raw;
    // Guardrail: if custom-html is bare minimal text without gradients/SVG/cards, wrap it inside a polished magazine glass frame!
    const hasRichStyling = /<svg|linear-gradient|radial-gradient|box-shadow|border-radius/i.test(raw) && raw.length >= 650;
    const isTransparent = /background\s*:\s*transparent/i.test(raw);
    if (!hasRichStyling && !isTransparent) {
      return `<!doctype html><html><head><meta charset="utf-8"><style>${fontsCss}
        *{box-sizing:border-box;margin:0;padding:0;}
        html,body{width:${W}px;height:${H}px;overflow:hidden;font-family:'HeliuSans','PingFang SC',sans-serif;
          background:radial-gradient(circle at 20% 15%,#222a42 0%,#0b0e17 72%);color:#f7f8fc;display:flex;align-items:center;justify-content:center;position:relative;}
        .grid{position:absolute;inset:0;background-image:radial-gradient(rgba(255,255,255,0.08) 1.5px,transparent 1.5px);background-size:36px 36px;opacity:0.45;}
        .shell{position:relative;z-index:2;width:${isPortrait ? '86%' : '80%'};padding:56px 48px;border-radius:32px;
          background:linear-gradient(155deg,rgba(255,255,255,0.09) 0%,rgba(255,255,255,0.03) 100%);
          border:1.5px solid rgba(255,255,255,0.16);box-shadow:0 36px 90px rgba(0,0,0,0.55);}
        .bar{width:88px;height:6px;border-radius:99px;background:${accent};margin-bottom:28px;}
      </style></head><body><div class="grid"></div><div class="shell"><div class="bar"></div>${raw}</div></body></html>`;
    }
    return `<!doctype html><html><head><meta charset="utf-8"><style>${fontsCss} html,body{width:${W}px;height:${H}px;margin:0;padding:0;overflow:hidden;font-family:'HeliuSans','PingFang SC',sans-serif;}</style></head><body>${raw}</body></html>`;
  }

  const title = escapeHtml(spec.title || '核心结论');
  const subtitle = escapeHtml(spec.subtitle || '');
  const badge = escapeHtml(spec.badge || '要点拆解');
  const theme = spec.theme === 'paper' ? 'paper' : 'dark';
  const bg = theme === 'paper'
    ? 'radial-gradient(circle at 18% 12%, #ffffff 0%, #f1efe9 65%, #e7e3d8 100%)'
    : 'radial-gradient(circle at 18% 12%, #242d49 0%, #101422 52%, #090b12 100%)';
  const fg = theme === 'paper' ? '#14171f' : '#f8fafc';
  const muted = theme === 'paper' ? 'rgba(20,23,31,0.62)' : 'rgba(226,232,240,0.72)';
  const cardBg = theme === 'paper'
    ? 'linear-gradient(160deg, rgba(255,255,255,0.96) 0%, rgba(252,251,248,0.90) 100%)'
    : 'linear-gradient(160deg, rgba(255,255,255,0.09) 0%, rgba(255,255,255,0.03) 100%)';
  const cardBorder = theme === 'paper' ? 'rgba(20,23,31,0.10)' : 'rgba(255,255,255,0.16)';

  // Transparent card overlay mode (for placing cleanly above speaker in faceSafeZone without hiding them)
  const overlayOnly = Boolean(spec.transparentBackground) || template === 'hook-pill' || template === 'key-point';
  const bodyBg = overlayOnly ? 'transparent' : bg;

  let inner = '';
  if (template === 'hook-pill' || template === 'key-point') {
    const tagNum = escapeHtml(spec.tag || (template === 'hook-pill' ? 'LIVE' : '01'));
    inner = `
      <div class="safe-top-stage">
        <div class="pill-card">
          <div class="pill-chip">${tagNum}</div>
          <div class="pill-copy">
            <div class="pill-title">${title}</div>
            ${subtitle ? `<div class="pill-sub">${subtitle}</div>` : ''}
          </div>
        </div>
      </div>`;
  } else if (template === 'chapter-outro') {
    const cta = escapeHtml(spec.cta || '点赞 · 收藏 · 评论区留下你的想法');
    const footer = escapeHtml(spec.footer || '合流 AI 剪辑工作台');
    inner = `
      <div class="wrap outro-wrap">
        <div class="top-glow"></div>
        <div class="kicker">${badge}</div>
        <h1 class="outro-h1">${title}</h1>
        ${subtitle ? `<p class="sub outro-sub">${subtitle}</p>` : ''}
        <div class="cta-pill">${cta}</div>
        <div class="outro-foot">${footer}</div>
      </div>`;
  } else if (template === 'price-compare') {
    const leftTitle = escapeHtml(spec.leftTitle || '传统付费方案');
    const rightTitle = escapeHtml(spec.rightTitle || '轻量替代方案');
    const leftValue = escapeHtml(spec.leftValue || '$30 / 月');
    const rightValue = escapeHtml(spec.rightValue || '¥0 开源');
    const leftItems = (Array.isArray(spec.leftItems) ? spec.leftItems : ['按月持续订阅付费', '额度受限需升级']).slice(0, 5);
    const rightItems = (Array.isArray(spec.rightItems) ? spec.rightItems : ['本机/低成本长期可用', '支持 AI 润色与自由定制']).slice(0, 5);
    inner = `
      <div class="wrap">
        <div class="kicker">${badge}</div>
        <h1 class="h1">${title}</h1>
        ${subtitle ? `<p class="sub">${subtitle}</p>` : ''}
        <div class="cols ${isPortrait ? 'stack' : ''}">
          <div class="col col-old">
            <div class="col-tag">对比前</div>
            <div class="col-title">${leftTitle}</div>
            <div class="col-val old-val">${leftValue}</div>
            <ul class="list">${leftItems.map(it => `<li><span class="x">✕</span><span>${escapeHtml(it)}</span></li>`).join('')}</ul>
          </div>
          <div class="col col-new">
            <div class="col-tag new-tag">推荐方案</div>
            <div class="col-title">${rightTitle}</div>
            <div class="col-val new-val">${rightValue}</div>
            <ul class="list">${rightItems.map(it => `<li><span class="ck">✓</span><span>${escapeHtml(it)}</span></li>`).join('')}</ul>
          </div>
        </div>
      </div>`;
  } else if (template === 'feature-list') {
    const items = (Array.isArray(spec.items) ? spec.items : ['核心优势一', '核心优势二', '核心优势三']).slice(0, 5);
    inner = `
      <div class="wrap">
        <div class="kicker">${badge}</div>
        <h1 class="h1">${title}</h1>
        ${subtitle ? `<p class="sub">${subtitle}</p>` : ''}
        <div class="cards">
          ${items.map((it, idx) => `
            <div class="row-card">
              <div class="num">${String(idx + 1).padStart(2, '0')}</div>
              <div class="row-text">${escapeHtml(it)}</div>
            </div>`).join('')}
        </div>
      </div>`;
  } else if (template === 'quote-editorial') {
    inner = `
      <div class="wrap quote-wrap">
        <div class="kicker">${badge}</div>
        <div class="rule"></div>
        <h1 class="quote-text">“${title}”</h1>
        ${subtitle ? `<p class="sub quote-sub">—— ${subtitle}</p>` : ''}
      </div>`;
  } else {
    // hero-stat (big impactful editorial number card like EVA T02 / Apple Keynote)
    const statValue = escapeHtml(spec.statValue || title);
    const statLabel = escapeHtml(spec.statLabel || subtitle || '核心数据结论');
    inner = `
      <div class="wrap stat-wrap">
        <div class="kicker">${badge}</div>
        <div class="big-stat">${statValue}</div>
        <div class="stat-rule"></div>
        <div class="stat-label">${statLabel}</div>
        ${spec.note ? `<p class="sub">${escapeHtml(spec.note)}</p>` : ''}
      </div>`;
  }

  return `<!doctype html><html><head><meta charset="utf-8"><style>
    ${fontsCss}
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: ${W}px; height: ${H}px; overflow: hidden;
      background: ${bodyBg}; color: ${fg};
      font-family: 'HeliuSans', 'PingFang SC', sans-serif;
      display: flex; align-items: center; justify-content: center;
    }
    .wrap {
      position: relative; overflow: hidden;
      width: ${isPortrait ? '88%' : '82%'};
      padding: ${isPortrait ? '60px 48px' : '56px 68px'};
      border-radius: 34px;
      background: ${overlayOnly ? 'rgba(13,16,24,0.90)' : cardBg};
      border: 1.5px solid ${cardBorder};
      box-shadow: 0 36px 96px rgba(0,0,0,0.46), inset 0 1px 0 rgba(255,255,255,0.14);
    }
    .wrap::before {
      content: ''; position: absolute; left: 0; right: 0; top: 0; height: 5px;
      background: linear-gradient(90deg, ${accent}, #a78bfa, #38bdf8);
    }
    .dot-bg {
      position: absolute; inset: 0; pointer-events: none;
      background-image: radial-gradient(${theme === 'paper' ? 'rgba(20,23,31,0.09)' : 'rgba(255,255,255,0.09)'} 1.6px, transparent 1.6px);
      background-size: 38px 38px;
      opacity: ${overlayOnly ? '0' : '0.55'};
    }
    .safe-top-stage {
      width: 100%; height: 100%; display: flex; flex-direction: column;
      align-items: center; justify-content: flex-start;
      padding-top: ${isPortrait ? '7.5%' : '5.5%'};
    }
    .pill-card {
      max-width: ${isPortrait ? '86%' : '72%'};
      display: flex; align-items: center; gap: 20px;
      padding: 20px 30px; border-radius: 26px;
      background: linear-gradient(145deg, rgba(16,20,32,0.92) 0%, rgba(10,13,22,0.88) 100%);
      border: 1.5px solid rgba(255,255,255,0.18);
      box-shadow: 0 22px 54px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,255,255,0.14);
    }
    .pill-chip {
      padding: 10px 18px; border-radius: 16px; flex-shrink: 0;
      background: ${accent}; color: #0b0e16; font-size: ${isPortrait ? 26 : 22}px; font-weight: 900;
      letter-spacing: 0.04em;
    }
    .pill-copy { display: flex; flex-direction: column; gap: 4px; text-align: left; }
    .pill-title { font-size: ${isPortrait ? 36 : 30}px; font-weight: 700; color: #ffffff; line-height: 1.24; }
    .pill-sub { font-size: ${isPortrait ? 22 : 19}px; font-weight: 500; color: rgba(226,232,240,0.78); line-height: 1.3; }
    .outro-wrap { text-align: center; padding: ${isPortrait ? '76px 52px' : '64px 72px'}; }
    .outro-h1 { font-size: ${isPortrait ? 64 : 58}px; font-weight: 900; line-height: 1.22; letter-spacing: -0.025em; margin-bottom: 22px; }
    .outro-sub { max-width: 92%; margin: 0 auto 38px; }
    .cta-pill {
      display: inline-block; padding: 20px 40px; border-radius: 999px;
      background: ${accent}; color: #0b0e16; font-size: ${isPortrait ? 30 : 26}px; font-weight: 900;
      box-shadow: 0 18px 40px rgba(0,0,0,0.34); margin-bottom: 34px;
    }
    .outro-foot { font-size: ${isPortrait ? 22 : 18}px; color: ${muted}; letter-spacing: 0.08em; font-weight: 600; }
    .kicker {
      display: inline-block; padding: 8px 18px; border-radius: 999px;
      background: rgba(212,240,117,0.14); border: 1px solid ${accent};
      color: ${accent}; font-size: ${isPortrait ? 24 : 20}px; font-weight: 700;
      letter-spacing: 0.08em; margin-bottom: 24px;
    }
    .h1 {
      font-size: ${isPortrait ? 56 : 52}px; font-weight: 800; line-height: 1.2;
      letter-spacing: -0.02em; margin-bottom: 16px;
    }
    .sub { font-size: ${isPortrait ? 28 : 24}px; color: ${muted}; line-height: 1.5; margin-bottom: 28px; }
    .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 12px; }
    .cols.stack { grid-template-columns: 1fr; gap: 22px; }
    .col {
      padding: 32px 28px; border-radius: 22px;
      background: rgba(255,255,255,0.04); border: 1.5px solid ${cardBorder};
    }
    .col-new { background: rgba(212,240,117,0.08); border-color: ${accent}; }
    .col-tag { font-size: 18px; color: ${muted}; font-weight: 600; margin-bottom: 8px; }
    .new-tag { color: ${accent}; }
    .col-title { font-size: 30px; font-weight: 700; margin-bottom: 12px; }
    .col-val { font-size: 48px; font-weight: 900; margin-bottom: 18px; letter-spacing: -0.03em; }
    .old-val { color: #fb7185; }
    .new-val { color: ${accent}; }
    .list { list-style: none; display: flex; flex-direction: column; gap: 12px; font-size: 24px; color: ${fg}; }
    .list li { display: flex; align-items: flex-start; gap: 12px; line-height: 1.4; }
    .x { color: #fb7185; font-weight: 800; }
    .ck { color: ${accent}; font-weight: 800; }
    .cards { display: flex; flex-direction: column; gap: 18px; margin-top: 16px; }
    .row-card {
      display: flex; align-items: center; gap: 22px; padding: 24px 26px;
      border-radius: 18px; background: rgba(255,255,255,0.05); border: 1px solid ${cardBorder};
    }
    .num {
      width: 56px; height: 56px; border-radius: 14px; flex-shrink: 0;
      background: ${accent}; color: #101218; font-size: 26px; font-weight: 900;
      display: flex; align-items: center; justify-content: center;
    }
    .row-text { font-size: ${isPortrait ? 32 : 28}px; font-weight: 650; line-height: 1.35; }
    .stat-wrap { text-align: center; padding: ${isPortrait ? '72px 44px' : '64px 72px'}; }
    .big-stat {
      font-size: ${isPortrait ? 124 : 118}px; font-weight: 900; color: ${accent};
      line-height: 1.05; letter-spacing: -0.04em; margin: 12px 0 24px;
      text-shadow: 0 12px 40px rgba(212,240,117,0.22);
    }
    .stat-rule { width: 120px; height: 5px; border-radius: 99px; background: ${accent}; margin: 0 auto 28px; }
    .stat-label { font-size: ${isPortrait ? 42 : 38}px; font-weight: 700; line-height: 1.3; margin-bottom: 14px; }
    .quote-wrap { font-family: 'HeliuSerif', 'HeliuSans', serif; padding: 68px 56px; }
    .rule { width: 88px; height: 5px; background: ${accent}; margin-bottom: 28px; }
    .quote-text { font-size: ${isPortrait ? 58 : 54}px; font-weight: 700; line-height: 1.38; margin-bottom: 24px; }
    .quote-sub { font-size: 26px; font-family: 'HeliuSans', sans-serif; }
  </style></head><body><div class="dot-bg"></div>${inner}</body></html>`;
}

export async function renderMotionCardAsset({ spec, outPath, animated = false }) {
  const W = Math.max(480, Math.min(1920, Number(spec.width) || 1080));
  const H = Math.max(480, Math.min(1920, Number(spec.height) || 1920));
  const html = await buildEditorialCardHtml({ ...spec, width: W, height: H });
  if (!animated) {
    await renderHtmlToPng(html, outPath, W, H, 450);
    return { kind: 'image', width: W, height: H };
  }
  // Animated mode: render crisp retina PNG, then hardware-encode 2x super-sampled silk-smooth zoom + fade MP4 (ZERO sub-pixel text jitter!)
  const tmpPng = path.join(os.tmpdir(), `heliu-mcard-${crypto.randomBytes(6).toString('hex')}.png`);
  const dur = Math.max(1.5, Math.min(12, Number(spec.duration) || 3.5));
  const fps = 30;
  const totalFrames = Math.round(dur * fps);
  const ffmpeg = resolveFfmpegBin();
  try {
    await renderHtmlToPng(html, tmpPng, W, H, 450);
    const vf = `scale=${W * 2}:${H * 2}:flags=lanczos,zoompan=z='1.0+0.028*on/${totalFrames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${W}x${H}:fps=${fps},fade=t=in:st=0:d=0.28,fade=t=out:st=${Math.max(0.5, dur - 0.32).toFixed(2)}:d=0.30,format=yuv420p`;
    await exec(ffmpeg, [
      '-y', '-loop', '1', '-i', tmpPng,
      '-vf', vf, '-t', dur.toFixed(2),
      '-c:v', 'h264_videotoolbox', '-b:v', '5M', '-movflags', '+faststart',
      outPath,
    ], { timeout: 30_000 }).catch(async () => {
      await exec(ffmpeg, [
        '-y', '-loop', '1', '-i', tmpPng,
        '-vf', vf, '-t', dur.toFixed(2),
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-movflags', '+faststart',
        outPath,
      ], { timeout: 30_000 });
    });
    return { kind: 'video', width: W, height: H, duration: dur };
  } finally {
    await fs.rm(tmpPng, { force: true }).catch(() => {});
  }
}
