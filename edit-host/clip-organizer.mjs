import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

function runQuiet(cmd, args, opts = {}) {
  if (process.platform === 'darwin') {
    return execFileAsync('/usr/bin/nice', ['-n', '15', cmd, ...args], {
      maxBuffer: 8 * 1024 * 1024,
      timeout: 30_000,
      windowsHide: true,
      ...opts,
    });
  }
  return execFileAsync(cmd, args, {
    maxBuffer: 8 * 1024 * 1024,
    timeout: 30_000,
    windowsHide: true,
    ...opts,
  });
}

async function probeOneClip(absFile, kind, ffprobeBin) {
  if (kind === 'image') {
    try {
      const { stdout } = await runQuiet(ffprobeBin, [
        '-v', 'error', '-select_streams', 'v:0',
        '-show_entries', 'stream=width,height',
        '-of', 'json', absFile,
      ], { timeout: 8000 });
      const st = JSON.parse(stdout || '{}')?.streams?.[0] || {};
      return {
        duration: 3.0,
        width: Number(st.width) || 1920,
        height: Number(st.height) || 1080,
        fps: 30,
        hasAudio: false,
        createdAt: null,
      };
    } catch {
      return { duration: 3.0, width: 1920, height: 1080, fps: 30, hasAudio: false, createdAt: null };
    }
  }
  try {
    const { stdout } = await runQuiet(ffprobeBin, [
      '-v', 'error',
      '-show_entries', 'format=duration:format_tags=creation_time:stream=codec_type,width,height,r_frame_rate:stream_tags=rotate:side_data=rotation',
      '-of', 'json', absFile,
    ], { timeout: 10_000 });
    const parsed = JSON.parse(stdout || '{}');
    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const vs = streams.find(s => s.codec_type === 'video') || {};
    const hasAudio = streams.some(s => s.codec_type === 'audio');
    const rw = Number(vs.width) || 1920;
    const rh = Number(vs.height) || 1080;
    const rotTag = Number(vs.tags?.rotate || 0);
    const rotSide = Number((vs.side_data_list || []).find(sd => sd?.rotation !== undefined)?.rotation || 0);
    const rot = Math.abs(rotTag || rotSide) % 180;
    const width = rot === 90 ? rh : rw;
    const height = rot === 90 ? rw : rh;
    let fps = 30;
    if (typeof vs.r_frame_rate === 'string' && vs.r_frame_rate.includes('/')) {
      const [n, d] = vs.r_frame_rate.split('/').map(Number);
      if (n > 0 && d > 0) fps = Math.round((n / d) * 100) / 100;
    }
    return {
      duration: Math.max(0.2, Math.round((Number(parsed.format?.duration) || 3) * 100) / 100),
      width,
      height,
      fps,
      hasAudio,
      createdAt: parsed.format?.tags?.creation_time || null,
    };
  } catch {
    return { duration: 3.0, width: 1920, height: 1080, fps: 30, hasAudio: true, createdAt: null };
  }
}

async function extractClipKeyframes(absFile, kind, duration, cacheDir, cacheKey, ffmpegBin) {
  const outPaths = [];
  if (kind === 'image') {
    const out = path.join(cacheDir, `${cacheKey}_0.jpg`);
    const exists = await fs.stat(out).then(s => s.size > 200).catch(() => false);
    if (!exists) {
      await runQuiet(ffmpegBin, [
        '-y', '-v', 'error', '-i', absFile,
        '-vf', 'scale=192:108:force_original_aspect_ratio=increase,crop=192:108',
        '-q:v', '5', '-frames:v', '1', out,
      ], { timeout: 12_000 }).catch(() => {});
    }
    if (await fs.stat(out).then(s => s.size > 100).catch(() => false)) outPaths.push(out);
    return outPaths;
  }

  const fracs = duration >= 1.5 ? [0.15, 0.5, 0.85] : [0.5];
  for (let i = 0; i < fracs.length; i++) {
    const out = path.join(cacheDir, `${cacheKey}_${i}.jpg`);
    const exists = await fs.stat(out).then(s => s.size > 200).catch(() => false);
    if (!exists) {
      const ts = Math.max(0, Math.min(Math.max(0, duration - 0.1), duration * fracs[i]));
      await runQuiet(ffmpegBin, [
        '-y', '-v', 'error', '-ss', ts.toFixed(3), '-i', absFile,
        '-vf', 'scale=192:108:force_original_aspect_ratio=increase,crop=192:108',
        '-q:v', '5', '-frames:v', '1', out,
      ], { timeout: 12_000 }).catch(() => {});
    }
    if (await fs.stat(out).then(s => s.size > 100).catch(() => false)) outPaths.push(out);
  }
  return outPaths;
}

async function stitchContactSheetMac(sheetClips, outPath) {
  const payloadFile = outPath + '.json';
  await fs.writeFile(payloadFile, JSON.stringify({ clips: sheetClips, outPath }), 'utf8');
  const swiftCode = `
import Foundation
import CoreGraphics
import CoreText
import ImageIO
import UniformTypeIdentifiers

let jsonPath = CommandLine.arguments[1]
let data = try Data(contentsOf: URL(fileURLWithPath: jsonPath))
let root = try JSONSerialization.jsonObject(with: data) as! [String: Any]
let clips = root["clips"] as! [[String: Any]]
let outPath = root["outPath"] as! String

let cols = 2
let rows = max(1, Int(ceil(Double(clips.count) / Double(cols))))
let pad: CGFloat = 14
let headerH: CGFloat = 28
let thumbW: CGFloat = 192
let thumbH: CGFloat = 108
let thumbGap: CGFloat = 4
let cellW: CGFloat = thumbW * 3 + thumbGap * 2 + 12
let cellH: CGFloat = headerH + thumbH + 10
let W = Int(pad * 2 + CGFloat(cols) * cellW + CGFloat(cols - 1) * pad)
let H = Int(pad * 2 + CGFloat(rows) * cellH + CGFloat(rows - 1) * pad)

let cs = CGColorSpaceCreateDeviceRGB()
let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W * 4, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
ctx.setFillColor(CGColor(colorSpace: cs, components: [0.07, 0.08, 0.10, 1.0])!)
ctx.fill(CGRect(x: 0, y: 0, width: W, height: H))

let font = CTFontCreateWithName("PingFangSC-Semibold" as CFString, 13.5, nil)

for (idx, clip) in clips.enumerated() {
    let col = idx % cols
    let row = idx / cols
    let x = pad + CGFloat(col) * (cellW + pad)
    // Flip Y for top-down layout in CoreGraphics (origin bottom-left)
    let yTop = pad + CGFloat(row) * (cellH + pad)
    let yBottom = CGFloat(H) - yTop - cellH

    // Cell card background
    ctx.setFillColor(CGColor(colorSpace: cs, components: [0.12, 0.13, 0.16, 1.0])!)
    ctx.fill(CGRect(x: x, y: yBottom, width: cellW, height: cellH))
    ctx.setStrokeColor(CGColor(colorSpace: cs, components: [0.25, 0.27, 0.33, 1.0])!)
    ctx.setLineWidth(1.0)
    ctx.stroke(CGRect(x: x + 0.5, y: yBottom + 0.5, width: cellW - 1, height: cellH - 1))

    // Label text
    let title = clip["header"] as? String ?? ""
    let attrs: [NSAttributedString.Key: Any] = [
        NSAttributedString.Key(rawValue: kCTFontAttributeName as String): font,
        NSAttributedString.Key(rawValue: kCTForegroundColorAttributeName as String): CGColor(colorSpace: cs, components: [0.96, 0.96, 0.98, 1.0])!
    ]
    let line = CTLineCreateWithAttributedString(NSAttributedString(string: title, attributes: attrs))
    ctx.saveGState()
    ctx.textMatrix = .identity
    ctx.textPosition = CGPoint(x: x + 8, y: yBottom + thumbH + 13)
    CTLineDraw(line, ctx)
    ctx.restoreGState()

    // Draw up to 3 keyframes
    let frames = clip["frames"] as? [String] ?? []
    for fIdx in 0..<3 {
        let fx = x + 6 + CGFloat(fIdx) * (thumbW + thumbGap)
        let fy = yBottom + 5
        let rect = CGRect(x: fx, y: fy, width: thumbW, height: thumbH)
        let srcPath = fIdx < frames.count ? frames[fIdx] : frames.last
        if let p = srcPath,
           let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: p) as CFURL, nil),
           let img = CGImageSourceCreateImageAtIndex(src, 0, nil) {
            ctx.draw(img, in: rect)
        } else {
            ctx.setFillColor(CGColor(colorSpace: cs, components: [0.05, 0.05, 0.07, 1.0])!)
            ctx.fill(rect)
        }
    }
}

let outImg = ctx.makeImage()!
let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: outPath) as CFURL, UTType.jpeg.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(dest, outImg, [kCGImageDestinationLossyCompressionQuality: 0.80] as CFDictionary)
CGImageDestinationFinalize(dest)
`;
  try {
    await execFileAsync('/usr/bin/swift', ['-', payloadFile], {
      input: swiftCode,
      timeout: 30_000,
      maxBuffer: 4 * 1024 * 1024,
    });
  } catch {
    // Fallback: write swift to temp file and run
    const swFile = outPath + '.swift';
    await fs.writeFile(swFile, swiftCode, 'utf8');
    try {
      await execFileAsync('/usr/bin/swift', [swFile, payloadFile], { timeout: 30_000 });
    } finally {
      await fs.rm(swFile, { force: true }).catch(() => {});
    }
  } finally {
    await fs.rm(payloadFile, { force: true }).catch(() => {});
  }
}

/**
 * Batch visually catalog all video/image assets in the media pool.
 * Generates labeled 3-frame-per-clip visual Contact Sheets (12 clips per sheet, up to 3 sheets = 36 clips per batch)
 * so the multimodal AI Director can SEE and UNDERSTAND 10-150 messy clips and reorder them logically!
 */
export async function batchCatalogMediaPool(workDir, doc, ffmpegBin, ffprobeBin, sourcePath, options = {}) {
  const allVisualMedia = (doc.media || []).filter(m => m.kind === 'video' || m.kind === 'image');
  const clipsPerSheet = 12;
  const maxSheetsPerCall = Math.max(1, Math.min(3, Number(options.maxSheets) || 3)); // <=3 images stays safely within 4-image model limit
  const batchSize = clipsPerSheet * maxSheetsPerCall; // 36 clips per call
  const batchIndex = Math.max(0, Math.floor(Number(options.batchIndex) || 0));
  const startIdx = batchIndex * batchSize;
  const slice = allVisualMedia.slice(startIdx, startIdx + batchSize);

  const cacheDir = path.join(workDir, '.catalog-cache');
  await fs.mkdir(cacheDir, { recursive: true });

  const cataloged = new Array(slice.length);
  let cursor = 0;
  const worker = async () => {
    while (true) {
      const i = cursor++;
      if (i >= slice.length) break;
      const item = slice[i];
      const globalNum = startIdx + i + 1;
      const absFile = sourcePath(workDir, item.file);
      const st = await fs.stat(absFile).catch(() => null);
      if (!st?.isFile()) {
        cataloged[i] = { index: globalNum, file: item.file, label: item.label, kind: item.kind, missing: true, frames: [] };
        continue;
      }
      const cacheKey = crypto.createHash('sha1').update(`${item.file}|${st.size}|${Math.trunc(st.mtimeMs)}`).digest('hex').slice(0, 16);
      const meta = await probeOneClip(absFile, item.kind, ffprobeBin);
      const frames = await extractClipKeyframes(absFile, item.kind, meta.duration, cacheDir, cacheKey, ffmpegBin);
      const orient = meta.width >= meta.height ? '横屏' : '竖屏';
      const shortName = String(item.label || path.basename(item.file)).slice(0, 30);
      cataloged[i] = {
        index: globalNum,
        file: item.file,
        label: item.label || path.basename(item.file),
        kind: item.kind,
        duration: meta.duration,
        width: meta.width,
        height: meta.height,
        orientation: orient,
        fps: meta.fps,
        hasAudio: meta.hasAudio,
        createdAt: meta.createdAt,
        sizeMB: Math.round((st.size / (1024 * 1024)) * 10) / 10,
        sortOrder: item.sortOrder ?? null,
        sceneTag: item.sceneTag ?? null,
        usable: item.usable ?? true,
        header: `#${String(globalNum).padStart(2, '0')}  ${shortName}  (${meta.duration}s · ${orient})`,
        frames,
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, Math.max(1, slice.length)) }, () => worker()));

  const images = [];
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'heliu-sheet-'));
  try {
    for (let s = 0; s < cataloged.length; s += clipsPerSheet) {
      const group = cataloged.slice(s, s + clipsPerSheet).filter(c => c && !c.missing);
      if (!group.length) continue;
      const sheetPath = path.join(tmpDir, `sheet_${s}.jpg`);
      await stitchContactSheetMac(group, sheetPath);
      const buf = await fs.readFile(sheetPath).catch(() => null);
      if (buf && buf.length > 0) {
        const firstNo = group[0].index;
        const lastNo = group[group.length - 1].index;
        images.push({
          mimeType: 'image/jpeg',
          data: buf.toString('base64'),
          label: `素材接触表 #${String(firstNo).padStart(2, '0')}-#${String(lastNo).padStart(2, '0')}（每格依次为前/中/后 3 帧）`,
        });
      }
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }

  const hasMore = startIdx + slice.length < allVisualMedia.length;
  return {
    totalVisualClips: allVisualMedia.length,
    batchIndex,
    batchRange: slice.length ? [startIdx + 1, startIdx + slice.length] : [0, 0],
    hasMore,
    ...(hasMore ? { nextBatchIndex: batchIndex + 1 } : {}),
    clips: cataloged.map(({ frames, header, ...publicItem }) => publicItem),
    images,
    guidance: allVisualMedia.length === 0
      ? '当前素材池为空，请先让用户拖入或导入视频/图片素材。'
      : '请仔细观察上面接触表中每个编号 (#01, #02...) 的前/中/后三帧画面内容，对照用户文案或合理叙事逻辑（如装修：毛坯现状→拆改→水电→泥瓦→木工→油漆→软装成品对比），识别废片（剧烈晃动/拍地/模糊），然后调用 edit_organize_media_pool 将所有素材重命名为「01_场景_景别」并按正确叙事顺序重排！',
  };
}

/**
 * Apply the AI Director's semantic renaming, sorting, tagging & reject-marking plan to doc.media.
 */
export function applyMediaOrganizationPlan(doc, plan = {}) {
  const incomingItems = Array.isArray(plan.items) ? plan.items : [];
  const byFile = new Map();
  for (const raw of incomingItems) {
    const file = String(raw?.file || '').trim();
    if (!file) continue;
    byFile.set(file, {
      file,
      order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : 999,
      newLabel: String(raw.newLabel || '').trim().slice(0, 64),
      sceneTag: String(raw.sceneTag || '').trim().slice(0, 24),
      scriptLine: String(raw.scriptLine || '').trim().slice(0, 120),
      usable: raw.usable !== false,
      aiNote: String(raw.reason || raw.aiNote || '').trim().slice(0, 120),
      suggestedTrim: raw.suggestedTrim && Number.isFinite(Number(raw.suggestedTrim.start)) && Number.isFinite(Number(raw.suggestedTrim.end))
        ? {
            start: Math.max(0, Math.round(Number(raw.suggestedTrim.start) * 100) / 100),
            end: Math.max(0.2, Math.round(Number(raw.suggestedTrim.end) * 100) / 100),
          }
        : undefined,
    });
  }

  const existing = Array.isArray(doc.media) ? doc.media : [];
  const enriched = existing.map((item, idx) => {
    const match = byFile.get(item.file);
    if (!match) {
      return {
        ...item,
        sortOrder: item.sortOrder ?? (500 + idx),
      };
    }
    const orderNum = match.usable ? Math.max(1, Math.round(match.order)) : 900 + idx;
    const prefix = match.usable ? `${String(orderNum).padStart(2, '0')}_` : '废片_';
    const rawName = match.newLabel || item.label || path.basename(item.file);
    const cleanLabel = /^(?:\d{2}_|废片_)/.test(rawName) ? rawName : `${prefix}${rawName}`;
    return {
      ...item,
      label: cleanLabel,
      sortOrder: match.usable ? orderNum : undefined,
      sceneTag: match.sceneTag || undefined,
      scriptLine: match.scriptLine || undefined,
      usable: match.usable,
      aiNote: match.aiNote || undefined,
      suggestedTrim: match.suggestedTrim,
      _rank: orderNum,
    };
  });

  // Sort usable items first by ascending sortOrder, then non-visual audio/unranked, then rejects at bottom
  enriched.sort((a, b) => {
    const ra = a.usable === false ? 10000 + (a._rank || 0) : (a._rank ?? a.sortOrder ?? 5000);
    const rb = b.usable === false ? 10000 + (b._rank || 0) : (b._rank ?? b.sortOrder ?? 5000);
    return ra - rb;
  });

  // Re-normalize sequential 01, 02, 03... numbers cleanly for usable visual clips
  let seq = 1;
  const finalMedia = enriched.map(item => {
    const { _rank, ...clean } = item;
    if ((clean.kind === 'video' || clean.kind === 'image') && byFile.has(clean.file) && clean.usable !== false) {
      clean.sortOrder = seq;
      const stripped = String(clean.label || '').replace(/^\d{2}_/, '');
      clean.label = `${String(seq).padStart(2, '0')}_${stripped}`;
      seq++;
    }
    return clean;
  });

  const usableCount = finalMedia.filter(m => (m.kind === 'video' || m.kind === 'image') && m.usable !== false && m.sortOrder).length;
  const rejectedCount = finalMedia.filter(m => m.usable === false).length;
  const mediaPlan = {
    storyArcSummary: String(plan.storyArcSummary || '已按文案与叙事逻辑完成看片重命名与排序').slice(0, 320),
    organizedAt: new Date().toISOString(),
    usableCount,
    rejectedCount,
  };

  return { media: finalMedia, mediaPlan };
}
