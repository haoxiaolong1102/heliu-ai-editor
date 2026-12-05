import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONTS_DIR = path.join(__dirname, 'media', 'aesthetic-assets', 'fonts');
const HELPER_CACHE_DIR = path.join(os.homedir(), '.cache', 'heliu-native-tools');

function resolveFfmpegBin() {
  if (process.env.PRODUCER_FFMPEG_PATH && existsSync(process.env.PRODUCER_FFMPEG_PATH)) {
    return process.env.PRODUCER_FFMPEG_PATH;
  }
  const candidates = [
    path.join(__dirname, 'media', 'ffmpeg', 'bin', 'ffmpeg'),
    '/opt/homebrew/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return 'ffmpeg';
}

// Preserve exact canvas aspect ratio (e.g. 4K vertical 2160x3840 -> 1080x1920, NEVER square-clamped!)
export function normalizeCardDimensions(rawW, rawH) {
  let w = Number(rawW) || 1080;
  let h = Number(rawH) || 1920;
  if (!Number.isFinite(w) || w <= 0) w = 1080;
  if (!Number.isFinite(h) || h <= 0) h = 1920;
  const maxSide = Math.max(w, h);
  if (maxSide > 1920) {
    const scale = 1920 / maxSide;
    w = Math.round(w * scale);
    h = Math.round(h * scale);
  }
  const minSide = Math.min(w, h);
  if (minSide < 480) {
    const scale = 480 / minSide;
    w = Math.round(w * scale);
    h = Math.round(h * scale);
  }
  // Ensure even dimensions for H.264 / yuv420p
  w = Math.max(480, Math.round(w / 2) * 2);
  h = Math.max(480, Math.round(h / 2) * 2);
  return { W: w, H: h };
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
  webView.loadFileURL(fileUrl, allowingReadAccessTo: URL(fileURLWithPath: "/"))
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

// Frame-by-frame deterministic HTML+CSS+SVG+Spring renderer (pipes raw BGRA8888 frames directly to FFmpeg)
// Zero external Playwright/Chromium install required — uses Apple's GPU-accelerated WKWebView with TRUE alpha channel!
const WEBKIT_MOTION_SWIFT = `
import Foundation
import AppKit
import WebKit
import CoreGraphics

// Usage: heliu-webkit-motion <file_url> <width> <height> <fps> <total_frames> <transparent:0|1>
guard CommandLine.arguments.count >= 7 else {
  fputs("usage: heliu-webkit-motion <file_url> <w> <h> <fps> <frames> <transparent>\\n", stderr)
  exit(2)
}
let targetUrlStr = CommandLine.arguments[1]
let width = max(320, min(1920, Int(CommandLine.arguments[2]) ?? 1080))
let height = max(240, min(1920, Int(CommandLine.arguments[3]) ?? 1920))
let fps = max(10, min(60, Int(CommandLine.arguments[4]) ?? 30))
let totalFrames = max(1, min(900, Int(CommandLine.arguments[5]) ?? 90))
let isTransparent = CommandLine.arguments[6] == "1"

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)

let colorSpace = CGColorSpaceCreateDeviceRGB()
let bytesPerRow = width * 4
let frameByteCount = bytesPerRow * height
let bitmapInfo = CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue
var pixelBuf = [UInt8](repeating: 0, count: frameByteCount)
let stdoutHandle = FileHandle.standardOutput

class MotionDelegate: NSObject, WKNavigationDelegate {
  let webView: WKWebView
  var currentFrame = 0
  var started = false
  let cfg = WKSnapshotConfiguration()

  init(_ wv: WKWebView) {
    self.webView = wv
    self.cfg.rect = CGRect(x: 0, y: 0, width: width, height: height)
    self.cfg.snapshotWidth = NSNumber(value: width)
  }

  var hasCachedFrame = false

  func stepFrame() {
    if currentFrame >= totalFrames {
      exit(0)
    }
    let t = Double(currentFrame) / Double(fps)
    let js = "if (typeof window.isHoldFrame === 'function' && window.isHoldFrame(\\(String(format: "%.6f", t)))) { 'HOLD'; } else { if (typeof window.renderAt === 'function') { window.renderAt(\\(String(format: "%.6f", t))); void document.body.offsetHeight; } 'RENDER'; }"
    webView.evaluateJavaScript(js) { res, _ in
      if let flag = res as? String, flag == "HOLD", self.hasCachedFrame {
        let data = Data(bytes: pixelBuf, count: frameByteCount)
        do {
          try stdoutHandle.write(contentsOf: data)
        } catch {
          fputs("stdout write failed at hold frame \\(self.currentFrame): \\(error)\\n", stderr)
          exit(1)
        }
        self.currentFrame += 1
        self.stepFrame()
        return
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(4)) {
        self.captureFrame()
      }
    }
  }

  func captureFrame() {
    webView.takeSnapshot(with: cfg) { image, error in
      guard let img = image,
            let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
        fputs("frame \\(self.currentFrame) snapshot failed: \\(String(describing: error))\\n", stderr)
        exit(1)
      }
      pixelBuf.withUnsafeMutableBytes { rawPtr in
        guard let base = rawPtr.baseAddress,
              let ctx = CGContext(data: base, width: width, height: height, bitsPerComponent: 8,
                                  bytesPerRow: bytesPerRow, space: colorSpace, bitmapInfo: bitmapInfo) else {
          fputs("cgcontext init failed\\n", stderr)
          exit(1)
        }
        ctx.clear(CGRect(x: 0, y: 0, width: width, height: height))
        ctx.interpolationQuality = .high
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: width, height: height))
      }
      if isTransparent {
        // Un-premultiply semi-transparent pixels so FFmpeg straight-alpha overlay has ZERO dark fringe on glass/shadows!
        var i = 0
        while i < frameByteCount {
          let a = Int(pixelBuf[i + 3])
          if a > 0 && a < 255 {
            pixelBuf[i]     = UInt8(min(255, (Int(pixelBuf[i])     * 255 + (a >> 1)) / a))
            pixelBuf[i + 1] = UInt8(min(255, (Int(pixelBuf[i + 1]) * 255 + (a >> 1)) / a))
            pixelBuf[i + 2] = UInt8(min(255, (Int(pixelBuf[i + 2]) * 255 + (a >> 1)) / a))
          }
          i += 4
        }
      }
      let data = Data(bytes: pixelBuf, count: frameByteCount)
      do {
        try stdoutHandle.write(contentsOf: data)
      } catch {
        fputs("stdout write failed at frame \\(self.currentFrame): \\(error)\\n", stderr)
        exit(1)
      }
      self.hasCachedFrame = true
      self.currentFrame += 1
      self.stepFrame()
    }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    if started { return }
    started = true
    // Allow @font-face CJK fonts to finish loading before frame 0
    let fontWaitJs = "(document.fonts && document.fonts.ready) ? document.fonts.ready.then(() => true) : true"
    webView.evaluateJavaScript(fontWaitJs) { _, _ in
      DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(160)) {
        self.stepFrame()
      }
    }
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
if isTransparent {
  webView.setValue(false, forKey: "drawsBackground")
}
let window = NSWindow(contentRect: frame, styleMask: [.borderless], backing: .buffered, defer: false)
window.isOpaque = !isTransparent
window.backgroundColor = isTransparent ? .clear : .black
window.contentView = webView

let delegate = MotionDelegate(webView)
webView.navigationDelegate = delegate

if let fileUrl = URL(string: targetUrlStr) {
  webView.loadFileURL(fileUrl, allowingReadAccessTo: URL(fileURLWithPath: "/"))
} else {
  fputs("invalid file url\\n", stderr)
  exit(2)
}

DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(90)) {
  fputs("motion render timeout\\n", stderr)
  exit(3)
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

export async function renderHtmlToMotionVideo({
  htmlContent,
  outPath,
  width = 1080,
  height = 1920,
  fps = 30,
  duration = 3.2,
  transparent = false,
}) {
  const { W, H } = normalizeCardDimensions(width, height);
  const safeFps = Math.max(15, Math.min(30, Math.round(Number(fps) || 30)));
  const safeDur = Math.max(0.6, Math.min(12, Number(duration) || 3.2));
  const totalFrames = Math.max(12, Math.round(safeDur * safeFps));
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'heliu-motion-'));
  const htmlPath = path.join(tmpDir, 'scene.html');
  const ffmpeg = resolveFfmpegBin();

  try {
    await fs.writeFile(htmlPath, htmlContent, 'utf8');
    const bin = await ensureSwiftHelper('heliu-webkit-motion', WEBKIT_MOTION_SWIFT, ['AppKit', 'WebKit', 'CoreGraphics']);
    const ffArgs = transparent
      ? [
          '-y', '-v', 'error',
          '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${W}x${H}`, '-r', String(safeFps), '-i', 'pipe:0',
          '-c:v', 'qtrle', '-pix_fmt', 'argb',
          outPath,
        ]
      : [
          '-y', '-v', 'error',
          '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${W}x${H}`, '-r', String(safeFps), '-i', 'pipe:0',
          '-vf', 'format=yuv420p',
          ...(process.platform === 'darwin'
            ? ['-c:v', 'h264_videotoolbox', '-b:v', '7M', '-allow_sw', '1']
            : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18']),
          '-movflags', '+faststart',
          outPath,
        ];

    await new Promise((resolvePromise, rejectPromise) => {
      const swiftProc = spawn(bin, [`file://${htmlPath}`, String(W), String(H), String(safeFps), String(totalFrames), transparent ? '1' : '0'], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const ffProc = spawn(ffmpeg, ffArgs, {
        stdio: ['pipe', 'ignore', 'pipe'],
      });
      let swiftErr = '';
      let ffErr = '';
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        try { swiftProc.kill('SIGKILL'); } catch {}
        try { ffProc.kill('SIGKILL'); } catch {}
        rejectPromise(err);
      };
      const timer = setTimeout(() => fail(new Error('WebKit motion render timeout (>90s)')), 92_000);

      swiftProc.stderr.on('data', d => { swiftErr += d.toString(); });
      ffProc.stderr.on('data', d => { ffErr += d.toString(); });
      swiftProc.stdout.pipe(ffProc.stdin);
      ffProc.stdin.on('error', () => { /* ignore EPIPE if ffmpeg exits early */ });

      let swiftCode = null;
      let ffCode = null;
      const checkDone = () => {
        if (swiftCode === null || ffCode === null) return;
        clearTimeout(timer);
        if (settled) return;
        settled = true;
        if (swiftCode !== 0 || ffCode !== 0) {
          rejectPromise(new Error(`motion render failed (swift=${swiftCode}, ffmpeg=${ffCode}): ${(swiftErr || ffErr).slice(-400)}`));
        } else {
          resolvePromise();
        }
      };
      swiftProc.on('error', fail);
      ffProc.on('error', fail);
      swiftProc.on('close', code => { swiftCode = code; checkDone(); });
      ffProc.on('close', code => { ffCode = code; checkDone(); });
    });

    return { kind: 'video', width: W, height: H, duration: safeDur, hasAlpha: transparent };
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
  const { W, H } = normalizeCardDimensions(spec.width, spec.height);
  const isPortrait = H > W;
  const dur = Math.max(0.8, Math.min(12, Number(spec.duration) || 3.5));
  const template = String(spec.template || 'hero-stat');
  const accent = /^#[0-9a-f]{3,8}$/i.test(String(spec.accent || '')) ? spec.accent : '#d4f075';
  const fontsCss = await fontFaceCss();

  if (template === 'custom-html' && spec.html) {
    const raw = String(spec.html);
    if (/<html[\s>]/i.test(raw)) return raw;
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

  const overlayOnly = Boolean(spec.transparentBackground) || template === 'hook-pill' || template === 'key-point';
  const bodyBg = overlayOnly ? 'transparent' : bg;

  let inner = '';
  if (template === 'hook-pill' || template === 'key-point') {
    const tagNum = escapeHtml(spec.tag || (template === 'hook-pill' ? 'LIVE' : '01'));
    inner = `
      <div class="safe-top-stage">
        <div class="pill-card" data-anim="pill">
          <div class="pill-sheen"></div>
          <div class="pill-chip" data-anim="pop" data-delay="0.06">${tagNum}</div>
          <div class="pill-copy">
            <div class="pill-title" data-anim="rise" data-delay="0.11">${title}</div>
            ${subtitle ? `<div class="pill-sub" data-anim="rise" data-delay="0.19">${subtitle}</div>` : ''}
          </div>
        </div>
      </div>`;
  } else if (template === 'chapter-outro') {
    const cta = escapeHtml(spec.cta || '点赞 · 收藏 · 评论区留下你的想法');
    const footer = escapeHtml(spec.footer || '合流 AI 剪辑工作台');
    inner = `
      <div class="wrap outro-wrap" data-anim="card">
        <div class="top-bar" data-anim="bar" data-delay="0.05"></div>
        <div class="kicker" data-anim="pop" data-delay="0.08">${badge}</div>
        <h1 class="outro-h1" data-anim="rise" data-delay="0.16">${title}</h1>
        ${subtitle ? `<p class="sub outro-sub" data-anim="rise" data-delay="0.26">${subtitle}</p>` : ''}
        <div class="cta-pill" data-anim="pop" data-delay="0.36">${cta}</div>
        <div class="outro-foot" data-anim="fade" data-delay="0.46">${footer}</div>
      </div>`;
  } else if (template === 'price-compare') {
    const leftTitle = escapeHtml(spec.leftTitle || '传统付费方案');
    const rightTitle = escapeHtml(spec.rightTitle || '轻量替代方案');
    const leftValue = escapeHtml(spec.leftValue || '$30 / 月');
    const rightValue = escapeHtml(spec.rightValue || '¥0 开源');
    const leftItems = (Array.isArray(spec.leftItems) ? spec.leftItems : ['按月持续订阅付费', '额度受限需升级']).slice(0, 5);
    const rightItems = (Array.isArray(spec.rightItems) ? spec.rightItems : ['本机/低成本长期可用', '支持 AI 润色与自由定制']).slice(0, 5);
    inner = `
      <div class="wrap" data-anim="card">
        <div class="top-bar" data-anim="bar" data-delay="0.05"></div>
        <div class="kicker" data-anim="pop" data-delay="0.08">${badge}</div>
        <h1 class="h1" data-anim="rise" data-delay="0.15">${title}</h1>
        ${subtitle ? `<p class="sub" data-anim="rise" data-delay="0.22">${subtitle}</p>` : ''}
        <div class="cols ${isPortrait ? 'stack' : ''}">
          <div class="col col-old" data-anim="rise" data-delay="0.28">
            <div class="col-tag">对比前</div>
            <div class="col-title">${leftTitle}</div>
            <div class="col-val old-val">${leftValue}</div>
            <ul class="list">${leftItems.map(it => `<li><span class="x">✕</span><span>${escapeHtml(it)}</span></li>`).join('')}</ul>
          </div>
          <div class="col col-new" data-anim="rise" data-delay="0.40">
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
      <div class="wrap" data-anim="card">
        <div class="top-bar" data-anim="bar" data-delay="0.05"></div>
        <div class="kicker" data-anim="pop" data-delay="0.08">${badge}</div>
        <h1 class="h1" data-anim="rise" data-delay="0.15">${title}</h1>
        ${subtitle ? `<p class="sub" data-anim="rise" data-delay="0.22">${subtitle}</p>` : ''}
        <div class="cards">
          ${items.map((it, idx) => `
            <div class="row-card" data-anim="rise" data-delay="${(0.28 + idx * 0.13).toFixed(2)}">
              <div class="num">${String(idx + 1).padStart(2, '0')}</div>
              <div class="row-text">${escapeHtml(it)}</div>
            </div>`).join('')}
        </div>
      </div>`;
  } else if (template === 'quote-editorial') {
    inner = `
      <div class="wrap quote-wrap" data-anim="card">
        <div class="top-bar" data-anim="bar" data-delay="0.05"></div>
        <div class="kicker" data-anim="pop" data-delay="0.08">${badge}</div>
        <div class="rule" data-anim="bar" data-delay="0.14"></div>
        <h1 class="quote-text" data-anim="rise" data-delay="0.20">“${title}”</h1>
        ${subtitle ? `<p class="sub quote-sub" data-anim="rise" data-delay="0.32">—— ${subtitle}</p>` : ''}
      </div>`;
  } else {
    const statValue = escapeHtml(spec.statValue || title);
    const statLabel = escapeHtml(spec.statLabel || subtitle || '核心数据结论');
    inner = `
      <div class="wrap stat-wrap" data-anim="card">
        <div class="top-bar" data-anim="bar" data-delay="0.05"></div>
        <div class="kicker" data-anim="pop" data-delay="0.08">${badge}</div>
        <div class="big-stat" data-anim="count" data-delay="0.16" data-final="${statValue}">${statValue}</div>
        <div class="stat-rule" data-anim="bar" data-delay="0.24"></div>
        <div class="stat-label" data-anim="rise" data-delay="0.30">${statLabel}</div>
        ${spec.note ? `<p class="sub" data-anim="fade" data-delay="0.40">${escapeHtml(spec.note)}</p>` : ''}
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
      position: relative;
    }
    .ambient-orb {
      position: absolute; width: ${Math.round(W * 0.95)}px; height: ${Math.round(W * 0.95)}px;
      border-radius: 50%; pointer-events: none;
      background: radial-gradient(circle, ${accent}28 0%, ${accent}0e 36%, transparent 70%);
      top: -14%; right: -18%;
      display: ${overlayOnly ? 'none' : 'block'};
    }
    .wrap {
      position: relative; overflow: hidden; z-index: 2;
      width: ${isPortrait ? '88%' : '82%'};
      padding: ${isPortrait ? '60px 48px' : '56px 68px'};
      border-radius: 34px;
      background: ${overlayOnly ? 'rgba(13,16,24,0.92)' : cardBg};
      border: 1.5px solid ${cardBorder};
      box-shadow: 0 36px 96px rgba(0,0,0,0.46), inset 0 1px 0 rgba(255,255,255,0.14);
      will-change: transform, opacity;
    }
    .top-bar {
      position: absolute; left: 0; right: 0; top: 0; height: 6px;
      background: linear-gradient(90deg, ${accent}, #a78bfa, #38bdf8);
      transform-origin: left center;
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
      padding-top: ${isPortrait ? '7.2%' : '5.2%'};
    }
    .pill-card {
      position: relative; overflow: hidden;
      max-width: ${isPortrait ? '88%' : '72%'};
      display: flex; align-items: center; gap: 20px;
      padding: 20px 30px; border-radius: 26px;
      background: linear-gradient(145deg, rgba(14,18,30,0.94) 0%, rgba(9,12,20,0.90) 100%);
      border: 1.5px solid rgba(255,255,255,0.20);
      box-shadow: 0 22px 54px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,255,255,0.16);
      will-change: transform, opacity;
    }
    .pill-sheen {
      position: absolute; top: 0; bottom: 0; width: 120px; pointer-events: none;
      background: linear-gradient(105deg, transparent 0%, rgba(255,255,255,0.18) 50%, transparent 100%);
      transform: translateX(-220px);
    }
    .pill-chip {
      padding: 10px 18px; border-radius: 16px; flex-shrink: 0;
      background: ${accent}; color: #0b0e16; font-size: ${isPortrait ? 26 : 22}px; font-weight: 900;
      letter-spacing: 0.04em;
    }
    .pill-copy { display: flex; flex-direction: column; gap: 4px; text-align: left; }
    .pill-title { font-size: ${isPortrait ? 36 : 30}px; font-weight: 700; color: #ffffff; line-height: 1.24; }
    .pill-sub { font-size: ${isPortrait ? 22 : 19}px; font-weight: 500; color: rgba(226,232,240,0.80); line-height: 1.3; }
    .outro-wrap { text-align: center; padding: ${isPortrait ? '76px 52px' : '64px 72px'}; }
    .outro-h1 { font-size: ${isPortrait ? 62 : 56}px; font-weight: 900; line-height: 1.22; letter-spacing: -0.025em; margin-bottom: 22px; }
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
      font-size: ${isPortrait ? 54 : 50}px; font-weight: 800; line-height: 1.2;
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
      font-size: ${isPortrait ? 120 : 114}px; font-weight: 900; color: ${accent};
      line-height: 1.05; letter-spacing: -0.04em; margin: 12px 0 24px;
      text-shadow: 0 12px 40px rgba(212,240,117,0.22);
    }
    .stat-rule { width: 120px; height: 5px; border-radius: 99px; background: ${accent}; margin: 0 auto 28px; transform-origin: center; }
    .stat-label { font-size: ${isPortrait ? 42 : 38}px; font-weight: 700; line-height: 1.3; margin-bottom: 14px; }
    .quote-wrap { font-family: 'HeliuSerif', 'HeliuSans', serif; padding: 68px 56px; }
    .rule { width: 88px; height: 5px; background: ${accent}; margin-bottom: 28px; transform-origin: left center; }
    .quote-text { font-size: ${isPortrait ? 56 : 52}px; font-weight: 700; line-height: 1.38; margin-bottom: 24px; }
    .quote-sub { font-size: 26px; font-family: 'HeliuSans', sans-serif; }
  </style></head><body><div class="dot-bg"></div><div class="ambient-orb"></div>${inner}
  <script>
    (() => {
      const DUR = ${dur.toFixed(3)};
      const clamp01 = v => v < 0 ? 0 : (v > 1 ? 1 : v);
      const easeOutExpo = p => p >= 1 ? 1 : 1 - Math.pow(2, -10 * p);
      const spring = (t, delay = 0) => {
        const x = t - delay;
        if (x <= 0) return 0;
        if (x > 1.2) return 1;
        return 1 - Math.exp(-8.2 * x) * Math.cos(11.5 * x);
      };
      const nodes = [...document.querySelectorAll('[data-anim]')];
      const orb = document.querySelector('.ambient-orb');
      const sheen = document.querySelector('.pill-sheen');
      const maxDelay = nodes.reduce((m, el) => Math.max(m, Number(el.getAttribute('data-delay') || 0)), 0);
      const holdStart = Math.min(DUR * 0.65, maxDelay + 1.05);
      const holdEnd = Math.max(holdStart, DUR - Math.min(0.36, DUR * 0.2));
      window.isHoldFrame = (t) => t > holdStart && t < holdEnd;

      window.renderAt = (t) => {
        const exitLen = Math.min(0.32, DUR * 0.18);
        const exitP = t > DUR - exitLen ? clamp01((t - (DUR - exitLen)) / exitLen) : 0;
        const exitE = exitP * exitP;
        const outAlpha = 1 - exitE;

        if (orb) {
          orb.style.transform = \`translate(\${(Math.sin(t * 0.9) * 28).toFixed(1)}px, \${(Math.cos(t * 0.7) * 20).toFixed(1)}px) scale(\${(1 + Math.sin(t * 0.6) * 0.05).toFixed(3)})\`;
        }
        if (sheen) {
          const sp = clamp01((t - 0.35) / 0.75);
          sheen.style.transform = \`translateX(\${(-220 + sp * 1150).toFixed(1)}px)\`;
          sheen.style.opacity = sp > 0 && sp < 1 ? '1' : '0';
        }

        for (const el of nodes) {
          const kind = el.getAttribute('data-anim');
          const delay = Number(el.getAttribute('data-delay') || 0);
          const p = clamp01((t - delay) / 0.42);
          const e = easeOutExpo(p);
          const s = spring(t, delay);

          if (kind === 'pill') {
            const floatY = t > 0.45 ? Math.sin((t - 0.45) * 2.1) * 2.5 : 0;
            const y = (1 - s) * -32 + floatY - exitE * 24;
            const sc = 0.91 + 0.09 * s - exitE * 0.04;
            el.style.opacity = (clamp01(p * 1.9) * outAlpha).toFixed(4);
            el.style.transform = \`translate3d(0, \${y.toFixed(2)}px, 0) scale(\${sc.toFixed(4)})\`;
          } else if (kind === 'card') {
            const y = (1 - e) * 34 - exitE * 18;
            const sc = 0.955 + 0.045 * e + Math.sin(t * 0.5) * 0.004 - exitE * 0.025;
            el.style.opacity = (clamp01(p * 2.2) * outAlpha).toFixed(4);
            el.style.transform = \`translate3d(0, \${y.toFixed(2)}px, 0) scale(\${sc.toFixed(4)})\`;
          } else if (kind === 'bar') {
            const bp = clamp01((t - delay) / 0.52);
            el.style.transform = \`scaleX(\${easeOutExpo(bp).toFixed(4)})\`;
            el.style.opacity = outAlpha.toFixed(4);
          } else if (kind === 'pop') {
            const sc = 0.72 + 0.28 * s;
            el.style.opacity = (clamp01(p * 2.4) * outAlpha).toFixed(4);
            el.style.transform = \`scale(\${sc.toFixed(4)})\`;
          } else if (kind === 'rise') {
            const y = (1 - e) * 30;
            el.style.opacity = (clamp01(p * 1.9) * outAlpha).toFixed(4);
            el.style.transform = \`translate3d(0, \${y.toFixed(2)}px, 0)\`;
          } else if (kind === 'count') {
            const raw = el.getAttribute('data-final') || '';
            const cp = clamp01((t - delay) / 0.78);
            const ce = easeOutExpo(cp);
            const m = raw.match(/^([^0-9.-]*)(-?[0-9]+(?:\\.[0-9]+)?)(.*)$/);
            if (m) {
              const target = Number(m[2]);
              const decimals = (m[2].split('.')[1] || '').length;
              el.textContent = m[1] + (target * ce).toFixed(decimals) + m[3];
            }
            const sc = 0.86 + 0.14 * s;
            el.style.opacity = (clamp01(p * 2.2) * outAlpha).toFixed(4);
            el.style.transform = \`scale(\${sc.toFixed(4)})\`;
          } else {
            el.style.opacity = (e * outAlpha).toFixed(4);
          }
        }
      };
    })();
  </script></body></html>`;
}

// ---------------------------------------------------------------------------
// 6. EVA Video Style & Renoise Kinetic Alpha Overlay Renderer (True WebKit 30fps!)
// ---------------------------------------------------------------------------

export async function buildEvaOrRenoiseOverlayHtml({
  preset = 'eva-t01-keyword',
  text = '',
  accent = '#d4ff2e',
  width = 1080,
  height = 1920,
  duration = 2.6,
}) {
  const { W, H } = normalizeCardDimensions(width, height);
  const isPortrait = H > W;
  const shortSide = Math.min(W, H);
  const dur = Math.max(0.6, Math.min(12, Number(duration) || 2.6));
  const safeAccent = /^#[0-9a-f]{3,8}$/i.test(String(accent || '')) ? accent : '#d4ff2e';
  const fontsCss = await fontFaceCss();
  const lines = String(text || '').split('\n').map(s => s.trim()).filter(Boolean);
  const mainLine = escapeHtml(lines[0] || '重点内容');
  const subLine = escapeHtml(lines[1] || '');
  const px = (f) => `${Math.max(12, Math.round(shortSide * f))}px`;

  let bodyHtml = '';
  let customCss = '';
  let mode = 'eva-pop';

  if (preset === 'eva-t01-keyword') {
    mode = 'eva-pop';
    customCss = `
      .stage{position:absolute;left:6%;top:${isPortrait ? '9%' : '10%'};max-width:${isPortrait ? '84%' : '46%'};}
      .box{display:inline-flex;align-items:center;gap:14px;padding:${px(0.016)} ${px(0.032)};border-radius:14px;
        background:#d4ff2e;color:#0b0b0d;font-size:${px(0.052)};font-weight:900;line-height:1.18;
        box-shadow:0 16px 40px rgba(0,0,0,0.45);letter-spacing:-0.01em;}
      .dot{width:14px;height:14px;border-radius:50%;background:#0b0b0d;flex-shrink:0;}`;
    bodyHtml = `<div class="stage"><div class="box" data-anim="pop"><span class="dot"></span><span>${mainLine}</span></div></div>`;
  } else if (preset === 'eva-t13-chapter') {
    mode = 'eva-chapter';
    customCss = `
      .stage{position:absolute;left:6%;top:${isPortrait ? '11%' : '12%'};max-width:${isPortrait ? '84%' : '48%'};}
      .box{position:relative;overflow:hidden;padding:${px(0.018)} ${px(0.030)};border-radius:0 16px 16px 0;
        background:linear-gradient(108deg,rgba(42,44,242,0.95) 0%,rgba(17,22,98,0.92) 100%);
        color:#f8fafc;font-size:${px(0.042)};font-weight:800;letter-spacing:0.03em;
        box-shadow:0 18px 46px rgba(17,22,98,0.48);border-left:8px solid #22e3ff;}
      .k{font-size:${px(0.020)};color:#22e3ff;letter-spacing:0.14em;margin-bottom:4px;font-weight:800;}`;
    bodyHtml = `<div class="stage"><div class="box" data-anim="slide-x"><div class="k">CHAPTER</div><div>${mainLine}</div></div></div>`;
  } else if (preset === 'eva-t08-highlight') {
    mode = 'eva-highlight';
    customCss = `
      .stage{position:absolute;left:6%;right:6%;bottom:${isPortrait ? '22%' : '20%'};display:flex;justify-content:center;}
      .box{position:relative;padding:${px(0.018)} ${px(0.032)};border-radius:16px;background:rgba(15,18,32,0.90);
        border:1.5px solid rgba(255,255,255,0.16);color:#f8fafc;font-size:${px(0.044)};font-weight:800;
        box-shadow:0 18px 44px rgba(0,0,0,0.45);}
      .hl{position:relative;z-index:2;padding:0 6px;}
      .hl-bar{position:absolute;left:24px;right:24px;bottom:14px;height:14px;border-radius:6px;background:rgba(212,255,46,0.45);transform-origin:left center;z-index:1;}`;
    bodyHtml = `<div class="stage"><div class="box" data-anim="rise"><div class="hl-bar" data-anim="bar" data-delay="0.16"></div><span class="hl">${mainLine}</span></div></div>`;
  } else if (preset === 'eva-t10-hud') {
    mode = 'eva-hud';
    customCss = `
      .stage{position:absolute;left:6%;top:${isPortrait ? '10%' : '10%'};max-width:${isPortrait ? '84%' : '46%'};}
      .box{padding:${px(0.018)} ${px(0.028)};background:rgba(7,25,39,0.90);border:1.5px solid #22e3ff;
        border-radius:10px;color:#22e3ff;font-size:${px(0.038)};font-weight:800;letter-spacing:0.06em;
        box-shadow:0 0 32px rgba(34,227,255,0.28);}
      .tag{font-size:${px(0.018)};opacity:0.75;margin-bottom:4px;}`;
    bodyHtml = `<div class="stage"><div class="box" data-anim="pop"><div class="tag">SYS // TELEMETRY</div><div>${mainLine}</div></div></div>`;
  } else if (preset === 'eva-t15-learning' || preset === 'eva-t23-steps') {
    const bgHex = preset === 'eva-t15-learning' ? '#ffdf80' : '#ffafce';
    customCss = `
      .stage{position:absolute;left:6%;top:${isPortrait ? '12%' : '12%'};max-width:${isPortrait ? '84%' : '48%'};}
      .box{padding:${px(0.022)} ${px(0.030)};border-radius:20px;background:${bgHex};color:#151320;
        border:3px solid #151320;box-shadow:10px 10px 0 #151320;font-size:${px(0.044)};font-weight:900;line-height:1.25;}`;
    bodyHtml = `<div class="stage"><div class="box" data-anim="pop">${mainLine}</div></div>`;
  } else if (preset === 'rn-lower-third') {
    customCss = `
      .stage{position:absolute;left:6%;bottom:${isPortrait ? '19%' : '14%'};max-width:${isPortrait ? '84%' : '52%'};}
      .box{display:flex;align-items:stretch;gap:18px;padding:18px 28px 18px 18px;border-radius:18px;
        background:linear-gradient(135deg,rgba(14,18,28,0.92),rgba(10,13,22,0.86));
        border:1.5px solid rgba(255,255,255,0.16);box-shadow:0 20px 48px rgba(0,0,0,0.48);}
      .accent{width:8px;border-radius:8px;background:${safeAccent};transform-origin:top center;}
      .name{font-size:${px(0.042)};font-weight:800;color:#ffffff;line-height:1.2;}
      .sub{font-size:${px(0.024)};color:rgba(226,232,240,0.82);margin-top:4px;font-weight:500;}`;
    bodyHtml = `<div class="stage"><div class="box" data-anim="slide-x"><div class="accent" data-anim="bar-y" data-delay="0.06"></div><div><div class="name" data-anim="rise" data-delay="0.10">${mainLine}</div>${subLine ? `<div class="sub" data-anim="rise" data-delay="0.18">${subLine}</div>` : ''}</div></div></div>`;
  } else if (preset === 'rn-rolling-counter') {
    customCss = `
      .stage{position:absolute;left:6%;top:${isPortrait ? '10%' : '11%'};max-width:${isPortrait ? '86%' : '48%'};}
      .box{padding:24px 34px;border-radius:24px;background:rgba(12,16,26,0.92);border:1.5px solid rgba(255,255,255,0.18);
        box-shadow:0 24px 56px rgba(0,0,0,0.48);}
      .val{font-size:${px(0.088)};font-weight:900;color:${safeAccent};line-height:1.05;letter-spacing:-0.03em;}
      .sub{font-size:${px(0.028)};color:#e2e8f0;margin-top:6px;font-weight:600;}`;
    bodyHtml = `<div class="stage"><div class="box" data-anim="pop"><div class="val" data-anim="count" data-delay="0.08" data-final="${mainLine}">${mainLine}</div>${subLine ? `<div class="sub" data-anim="rise" data-delay="0.18">${subLine}</div>` : ''}</div></div>`;
  } else if (preset === 'rn-step-progress') {
    const steps = String(text || '步骤一|步骤二|步骤三').split(/[|｜,，]/).map(s => s.trim()).filter(Boolean).slice(0, 5);
    customCss = `
      .stage{position:absolute;left:5%;right:5%;top:${isPortrait ? '8.5%' : '8%'};display:flex;justify-content:center;}
      .bar{display:flex;align-items:center;gap:12px;padding:14px 20px;border-radius:999px;
        background:rgba(12,16,26,0.92);border:1.5px solid rgba(255,255,255,0.18);box-shadow:0 20px 48px rgba(0,0,0,0.45);}
      .step{padding:8px 18px;border-radius:999px;font-size:${px(0.025)};font-weight:800;color:rgba(226,232,240,0.75);}
      .step.active{background:${safeAccent};color:#0b0e16;}`;
    bodyHtml = `<div class="stage"><div class="bar" data-anim="rise">${steps.map((s, i) => `<div class="step ${i === 0 ? 'active' : ''}" data-anim="pop" data-delay="${(0.08 + i * 0.08).toFixed(2)}">${escapeHtml(s)}</div>`).join('')}</div></div>`;
  } else {
    // eva-t21-quote, rn-kinetic-headline, rn-pointer-callout, editorial quote
    customCss = `
      .stage{position:absolute;left:6%;right:6%;top:${isPortrait ? '10%' : '12%'};display:flex;justify-content:flex-start;}
      .box{max-width:${isPortrait ? '96%' : '58%'};padding:${px(0.022)} ${px(0.030)};border-radius:20px;
        background:rgba(12,15,24,0.88);border-left:6px solid ${safeAccent};border-top:1px solid rgba(255,255,255,0.14);
        border-right:1px solid rgba(255,255,255,0.10);border-bottom:1px solid rgba(255,255,255,0.10);
        box-shadow:0 22px 54px rgba(0,0,0,0.46);}
      .q{font-family:${preset === 'eva-t21-quote' ? "'HeliuSerif','HeliuSans',serif" : "'HeliuSans','PingFang SC',sans-serif"};
        font-size:${px(0.044)};font-weight:800;color:#f8fafc;line-height:1.28;}
      .s{font-size:${px(0.024)};color:rgba(226,232,240,0.78);margin-top:8px;}`;
    bodyHtml = `<div class="stage"><div class="box" data-anim="slide-x"><div class="q" data-anim="rise" data-delay="0.08">${mainLine}</div>${subLine ? `<div class="s" data-anim="rise" data-delay="0.16">${subLine}</div>` : ''}</div></div>`;
  }

  return `<!doctype html><html><head><meta charset="utf-8"><style>
    ${fontsCss}
    *{box-sizing:border-box;margin:0;padding:0;}
    html,body{width:${W}px;height:${H}px;overflow:hidden;background:transparent;font-family:'HeliuSans','PingFang SC',sans-serif;position:relative;}
    ${customCss}
  </style></head><body>${bodyHtml}
  <script>
    (() => {
      const DUR = ${dur.toFixed(3)};
      const clamp01 = v => v < 0 ? 0 : (v > 1 ? 1 : v);
      const easeOutExpo = p => p >= 1 ? 1 : 1 - Math.pow(2, -10 * p);
      const spring = (t, delay = 0) => {
        const x = t - delay;
        if (x <= 0) return 0;
        if (x > 1.2) return 1;
        return 1 - Math.exp(-8.5 * x) * Math.cos(12 * x);
      };
      const nodes = [...document.querySelectorAll('[data-anim]')];
      const maxDelay = nodes.reduce((m, el) => Math.max(m, Number(el.getAttribute('data-delay') || 0)), 0);
      const holdStart = Math.min(DUR * 0.65, maxDelay + 0.95);
      const holdEnd = Math.max(holdStart, DUR - Math.min(0.32, DUR * 0.22));
      window.isHoldFrame = (t) => t > holdStart && t < holdEnd;
      window.renderAt = (t) => {
        const exitLen = Math.min(0.28, DUR * 0.2);
        const exitP = t > DUR - exitLen ? clamp01((t - (DUR - exitLen)) / exitLen) : 0;
        const exitE = exitP * exitP;
        const outAlpha = 1 - exitE;
        for (const el of nodes) {
          const kind = el.getAttribute('data-anim');
          const delay = Number(el.getAttribute('data-delay') || 0);
          const p = clamp01((t - delay) / 0.36);
          const e = easeOutExpo(p);
          const s = spring(t, delay);
          if (kind === 'pop') {
            const sc = 0.72 + 0.28 * s - exitE * 0.08;
            const y = (1 - s) * -16 - exitE * 14;
            el.style.opacity = (clamp01(p * 2.4) * outAlpha).toFixed(4);
            el.style.transform = \`translate3d(0, \${y.toFixed(2)}px, 0) scale(\${sc.toFixed(4)})\`;
          } else if (kind === 'slide-x') {
            const x = (1 - e) * -46 - exitE * 28;
            el.style.opacity = (clamp01(p * 2.2) * outAlpha).toFixed(4);
            el.style.transform = \`translate3d(\${x.toFixed(2)}px, 0, 0)\`;
          } else if (kind === 'rise') {
            const y = (1 - e) * 24 - exitE * 12;
            el.style.opacity = (clamp01(p * 2.1) * outAlpha).toFixed(4);
            el.style.transform = \`translate3d(0, \${y.toFixed(2)}px, 0)\`;
          } else if (kind === 'bar') {
            el.style.transform = \`scaleX(\${easeOutExpo(clamp01((t - delay) / 0.45)).toFixed(4)})\`;
            el.style.opacity = outAlpha.toFixed(4);
          } else if (kind === 'bar-y') {
            el.style.transform = \`scaleY(\${easeOutExpo(clamp01((t - delay) / 0.40)).toFixed(4)})\`;
            el.style.opacity = outAlpha.toFixed(4);
          } else if (kind === 'count') {
            const raw = el.getAttribute('data-final') || '';
            const ce = easeOutExpo(clamp01((t - delay) / 0.75));
            const m = raw.match(/^([^0-9.-]*)(-?[0-9]+(?:\\.[0-9]+)?)(.*)$/);
            if (m) {
              const target = Number(m[2]);
              const dec = (m[2].split('.')[1] || '').length;
              el.textContent = m[1] + (target * ce).toFixed(dec) + m[3];
            }
            el.style.opacity = (clamp01(p * 2.2) * outAlpha).toFixed(4);
          }
        }
      };
    })();
  </script></body></html>`;
}

export async function renderOverlayMotionAsset({
  preset,
  text,
  accent,
  width = 1080,
  height = 1920,
  duration = 2.6,
  outPath,
  fps = 30,
}) {
  const html = await buildEvaOrRenoiseOverlayHtml({ preset, text, accent, width, height, duration });
  return renderHtmlToMotionVideo({
    htmlContent: html,
    outPath,
    width,
    height,
    fps,
    duration,
    transparent: true,
  });
}

export async function renderMotionCardAsset({ spec, outPath, animated = false }) {
  const { W, H } = normalizeCardDimensions(spec.width, spec.height);
  const template = String(spec.template || 'hero-stat');
  const overlayOnly = Boolean(spec.transparentBackground) || template === 'hook-pill' || template === 'key-point';
  const dur = Math.max(1.2, Math.min(12, Number(spec.duration) || 3.5));
  const html = await buildEditorialCardHtml({ ...spec, width: W, height: H, duration: dur });

  if (!animated) {
    await renderHtmlToPng(html, outPath, W, H, 450);
    return { kind: 'image', width: W, height: H, hasAlpha: overlayOnly };
  }

  // True frame-by-frame WebKit Spring Motion Renderer!
  // Transparent overlays (hook-pill / key-point) render as TRUE RGBA Alpha .mov;
  // Full-screen cards (quote-editorial / feature-list / stat / compare / outro) render as crisp 30fps .mp4!
  const targetOut = overlayOnly && !outPath.endsWith('.mov')
    ? outPath.replace(/\.[^.]+$/, '.mov')
    : outPath;
  try {
    const res = await renderHtmlToMotionVideo({
      htmlContent: html,
      outPath: targetOut,
      width: W,
      height: H,
      fps: 30,
      duration: dur,
      transparent: overlayOnly,
    });
    return { ...res, actualOutPath: targetOut };
  } catch (err) {
    // Graceful fallback if swiftc unavailable on non-macOS: crisp PNG + simple fade without zoompan cropping!
    const tmpPng = path.join(os.tmpdir(), `heliu-mcard-${crypto.randomBytes(6).toString('hex')}.png`);
    const ffmpeg = resolveFfmpegBin();
    try {
      await renderHtmlToPng(html, tmpPng, W, H, 450);
      const vf = overlayOnly
        ? `format=rgba,fade=t=in:st=0:d=0.25:alpha=1,fade=t=out:st=${Math.max(0.4, dur - 0.28).toFixed(2)}:d=0.26:alpha=1`
        : `fade=t=in:st=0:d=0.28,fade=t=out:st=${Math.max(0.4, dur - 0.30).toFixed(2)}:d=0.28,format=yuv420p`;
      await exec(ffmpeg, [
        '-y', '-loop', '1', '-i', tmpPng,
        '-vf', vf, '-t', dur.toFixed(2), '-r', '30',
        ...(overlayOnly ? ['-c:v', 'qtrle', '-pix_fmt', 'argb'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-movflags', '+faststart']),
        targetOut,
      ], { timeout: 30_000 });
      return { kind: 'video', width: W, height: H, duration: dur, hasAlpha: overlayOnly, actualOutPath: targetOut };
    } finally {
      await fs.rm(tmpPng, { force: true }).catch(() => {});
    }
  }
}
