import fs from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { failure } from './project-store.mjs';
import { FONTS_DIR } from './aesthetic-brain.mjs';

const execFileAsync = promisify(execFile);

function ffmpegBin() {
  return process.env.PRODUCER_FFMPEG_PATH || 'ffmpeg';
}

function ffprobeBin() {
  return process.env.PRODUCER_FFPROBE_PATH || 'ffprobe';
}

function sanitizeBaseName(name, fallback = 'pro_render') {
  const clean = String(name || fallback)
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[^a-zA-Z0-9_\u4e00-\u9fff-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return clean || fallback;
}

async function isExecutable(filePath) {
  try {
    const st = await fs.stat(filePath);
    return st.isFile() && Boolean(st.mode & 0o111);
  } catch {
    return false;
  }
}

async function whichBin(name) {
  const dirs = [
    ...(process.env.PATH || '').split(path.delimiter),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
  ].filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir, name);
    if (await isExecutable(candidate)) return candidate;
  }
  return null;
}

async function findBlender() {
  const candidates = [
    process.env.HELIU_BLENDER_PATH,
    '/Applications/Blender.app/Contents/MacOS/Blender',
    '/Volumes/拓展1t/Blender.app/Contents/MacOS/Blender',
    '/Applications/Blender/Blender.app/Contents/MacOS/Blender',
    await whichBin('blender'),
  ].filter(Boolean);

  for (const bin of candidates) {
    if (await isExecutable(bin)) {
      let version = 'installed';
      try {
        const { stdout } = await execFileAsync(bin, ['--version'], { timeout: 6000 });
        version = String(stdout || '').split('\n')[0]?.trim() || 'installed';
      } catch { /* ignore */ }
      return { installed: true, path: bin, version };
    }
  }
  return {
    installed: false,
    path: null,
    version: null,
    installHint: '尚未检测到本机 Blender。安装后（如放入 /Applications/Blender.app 或执行 brew install --cask blender），导演即可直接写 Python(bpy) 渲染 3D 片头与场景。',
  };
}

async function findAfterEffects() {
  const roots = ['/Applications', '/Volumes/拓展1t'];
  const foundApps = [];
  for (const root of roots) {
    const entries = await fs.readdir(root).catch(() => []);
    for (const name of entries) {
      if (/^Adobe After Effects/i.test(name)) {
        foundApps.push(path.join(root, name));
      }
    }
  }
  foundApps.sort().reverse(); // Prefer newest year (e.g. 2026 > 2025 > 2024)
  for (const dir of foundApps) {
    const aerender = path.join(dir, 'aerender');
    const entries = await fs.readdir(dir).catch(() => []);
    const appBundle = entries.find(e => e.endsWith('.app'));
    if (await isExecutable(aerender)) {
      return {
        installed: true,
        aerenderPath: aerender,
        appPath: appBundle ? path.join(dir, appBundle) : null,
        version: path.basename(dir),
      };
    }
  }
  const pathAerender = process.env.HELIU_AERENDER_PATH || await whichBin('aerender');
  if (pathAerender && await isExecutable(pathAerender)) {
    return { installed: true, aerenderPath: pathAerender, appPath: null, version: 'aerender CLI' };
  }
  return {
    installed: false,
    aerenderPath: null,
    appPath: null,
    version: null,
    installHint: '尚未检测到本机 Adobe After Effects（/Applications/Adobe After Effects */aerender）。安装 AE 后即可直接执行 ExtendScript(.jsx) 与无头 aerender 渲染。',
  };
}

async function findManim() {
  const bin = process.env.HELIU_MANIM_PATH || await whichBin('manim');
  if (bin) {
    let version = 'installed';
    try {
      const { stdout } = await execFileAsync(bin, ['--version'], { timeout: 6000 });
      version = String(stdout || '').trim().split('\n')[0] || 'installed';
    } catch { /* ignore */ }
    return { installed: true, path: bin, version };
  }
  return {
    installed: false,
    path: null,
    version: null,
    installHint: '可选安装 Manim（pip install manim）用于数学公式与信息图动画渲染。',
  };
}

async function findDaVinciResolve() {
  const p = '/Applications/DaVinci Resolve/DaVinci Resolve.app';
  const st = await fs.stat(p).catch(() => null);
  return { installed: Boolean(st?.isDirectory()), path: st?.isDirectory() ? p : null };
}

export async function detectProVideoTools() {
  const [blender, afterEffects, manim, resolve] = await Promise.all([
    findBlender(),
    findAfterEffects(),
    findManim(),
    findDaVinciResolve(),
  ]);
  return {
    blender,
    afterEffects,
    manim,
    davinciResolve: resolve,
    codeMotionEngine: {
      installed: true,
      version: `Node ${process.versions.node} + VideoToolbox FFmpeg`,
      capabilities: ['ffmpeg-filter', 'node-frames', 'open-source-cjk-fonts'],
    },
    summary: [
      `内置代码动效引擎：就绪（无需外装，立即可写代码生成 1080p/4K 动效）`,
      `Blender 3D：${blender.installed ? `已连通（${blender.version}）` : '未安装'}`,
      `After Effects：${afterEffects.installed ? `已连通（${afterEffects.version}）` : '未安装'}`,
      `Manim：${manim.installed ? `已连通（${manim.version}）` : '未安装'}`,
    ].join('；'),
  };
}

async function probeMediaMeta(filePath) {
  try {
    const { stdout } = await execFileAsync(ffprobeBin(), [
      '-v', 'error', '-show_entries', 'format=duration:stream=width,height',
      '-of', 'json', filePath,
    ], { timeout: 8000 });
    const parsed = JSON.parse(stdout || '{}');
    const st = (parsed.streams || []).find(s => s.width && s.height) || {};
    return {
      duration: Math.max(0.2, Number(parsed.format?.duration) || 3),
      width: Number(st.width) || 1920,
      height: Number(st.height) || 1080,
    };
  } catch {
    return { duration: 3, width: 1920, height: 1080 };
  }
}

function buildBuiltinBlenderPreset(preset) {
  if (preset === '3d-orbital-ring') {
    return `import os, math, bpy
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in [i.identifier for i in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE'
W = int(os.environ.get('HELIU_WIDTH', '1920'))
H = int(os.environ.get('HELIU_HEIGHT', '1080'))
FPS = int(os.environ.get('HELIU_FPS', '30'))
FRAMES = int(os.environ.get('HELIU_FRAMES', '90'))
scene.render.resolution_x = W
scene.render.resolution_y = H
scene.render.fps = FPS
scene.frame_start = 1
scene.frame_end = FRAMES
scene.render.filepath = os.environ['HELIU_OUTPUT_PATH']
scene.render.image_settings.file_format = 'FFMPEG'
scene.render.ffmpeg.format = 'MPEG4'
scene.render.ffmpeg.codec = 'H264'
scene.world = bpy.data.worlds.new('World')
scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs[0].default_value = (0.02, 0.025, 0.035, 1)
bpy.ops.mesh.primitive_torus_add(major_radius=1.6, minor_radius=0.14, major_segments=64, minor_segments=24)
ring = bpy.context.active_object
ring.rotation_euler = (0.5, 0.0, 0.0)
ring.keyframe_insert(data_path='rotation_euler', frame=1)
ring.rotation_euler = (0.5 + math.tau, math.tau * 0.5, 0.0)
ring.keyframe_insert(data_path='rotation_euler', frame=FRAMES)
bpy.ops.object.light_add(type='AREA', location=(3, -3, 4))
bpy.context.active_object.data.energy = 320
bpy.ops.object.camera_add(location=(0, -5.2, 0.4), rotation=(math.radians(86), 0, 0))
scene.camera = bpy.context.active_object
bpy.ops.render.render(animation=True)
`;
  }
  // Default: sleek 3D metallic monolith title stage
  return `import os, math, bpy
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
engines = [i.identifier for i in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
scene.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in engines else 'BLENDER_EEVEE'
W = int(os.environ.get('HELIU_WIDTH', '1920'))
H = int(os.environ.get('HELIU_HEIGHT', '1080'))
FPS = int(os.environ.get('HELIU_FPS', '30'))
FRAMES = int(os.environ.get('HELIU_FRAMES', '90'))
TITLE = os.environ.get('HELIU_TITLE', 'HELIU STUDIO')
scene.render.resolution_x = W
scene.render.resolution_y = H
scene.render.fps = FPS
scene.frame_start = 1
scene.frame_end = FRAMES
scene.render.filepath = os.environ['HELIU_OUTPUT_PATH']
scene.render.image_settings.file_format = 'FFMPEG'
scene.render.ffmpeg.format = 'MPEG4'
scene.render.ffmpeg.codec = 'H264'
scene.world = bpy.data.worlds.new('World')
scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs[0].default_value = (0.025, 0.028, 0.036, 1)
bpy.ops.object.text_add(location=(0, 0, 0), rotation=(math.radians(90), 0, 0))
txt = bpy.context.active_object
txt.data.body = TITLE
txt.data.align_x = 'CENTER'
txt.data.align_y = 'CENTER'
txt.data.extrude = 0.16
txt.data.bevel_depth = 0.02
mat = bpy.data.materials.new('Chrome')
mat.use_nodes = True
bsdf = mat.node_tree.nodes.get('Principled BSDF')
if bsdf:
    bsdf.inputs['Metallic'].default_value = 0.92
    bsdf.inputs['Roughness'].default_value = 0.18
txt.data.materials.append(mat)
bpy.ops.object.light_add(type='AREA', location=(4, -4, 3))
bpy.context.active_object.data.energy = 450
bpy.ops.object.camera_add(location=(-1.4, -7.2, 0.5), rotation=(math.radians(86), 0, math.radians(-10)))
cam = bpy.context.active_object
scene.camera = cam
cam.keyframe_insert(data_path='location', frame=1)
cam.keyframe_insert(data_path='rotation_euler', frame=1)
cam.location = (1.4, -6.2, 0.2)
cam.rotation_euler = (math.radians(88), 0, math.radians(10))
cam.keyframe_insert(data_path='location', frame=FRAMES)
bpy.ops.render.render(animation=True)
`;
}

export async function runBlenderRender(workDir, options = {}) {
  const info = await findBlender();
  if (!info.installed || !info.path) {
    throw failure('pro_app_not_installed', info.installHint, 422);
  }
  const width = Math.max(320, Math.min(3840, Math.round(Number(options.width) || 1920)));
  const height = Math.max(320, Math.min(3840, Math.round(Number(options.height) || 1080)));
  const fps = Math.max(12, Math.min(60, Math.round(Number(options.fps) || 30)));
  const duration = Math.max(0.5, Math.min(30, Number(options.duration) || 3));
  const frames = Math.max(1, Math.round(duration * fps));

  const outDir = path.join(workDir, 'assets', 'pro-renders');
  await fs.mkdir(outDir, { recursive: true });
  const stamp = Date.now().toString(36);
  const base = sanitizeBaseName(options.outputName || options.preset || 'blender_3d', 'blender_3d');
  const scriptPath = path.join(outDir, `${base}_${stamp}.py`);
  const relOut = `assets/pro-renders/${base}_${stamp}.mp4`;
  const absOut = path.join(workDir, relOut);

  const scriptSource = typeof options.script === 'string' && options.script.trim()
    ? options.script
    : buildBuiltinBlenderPreset(options.preset || '3d-monolith-title');
  await fs.writeFile(scriptPath, scriptSource, 'utf8');

  const env = {
    ...process.env,
    HELIU_OUTPUT_PATH: absOut,
    HELIU_WIDTH: String(width),
    HELIU_HEIGHT: String(height),
    HELIU_FPS: String(fps),
    HELIU_FRAMES: String(frames),
    HELIU_DURATION: String(duration),
    HELIU_TITLE: String(options.title || 'HELIU'),
    HELIU_SUBTITLE: String(options.subtitle || ''),
    HELIU_TRANSPARENT: options.transparent ? '1' : '0',
    HELIU_FONTS_DIR: FONTS_DIR,
  };

  try {
    await execFileAsync(info.path, ['-b', '--factory-startup', '--python', scriptPath], {
      env,
      timeout: 300_000,
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (err) {
    throw failure('blender_render_failed', `Blender 渲染失败：${String(err?.stderr || err?.message || '').slice(-400)}`, 500);
  }

  // Blender sometimes appends frame numbers when filepath lacks exact ffmpeg lock; detect either exact or prefixed file
  let finalRel = relOut;
  let st = await fs.stat(absOut).catch(() => null);
  if (!st?.isFile()) {
    const entries = await fs.readdir(outDir).catch(() => []);
    const matched = entries.find(e => e.startsWith(`${base}_${stamp}`) && /\.(mp4|mov|mkv)$/i.test(e));
    if (matched) {
      finalRel = `assets/pro-renders/${matched}`;
      st = await fs.stat(path.join(workDir, finalRel)).catch(() => null);
    }
  }
  if (!st?.isFile() || st.size === 0) {
    throw failure('blender_output_missing', 'Blender 脚本已运行结束，但未在 HELIU_OUTPUT_PATH 产出有效视频文件。请检查 bpy 渲染输出路径配置。', 500);
  }

  const meta = await probeMediaMeta(path.join(workDir, finalRel));
  return {
    engine: 'blender',
    version: info.version,
    src: finalRel,
    scriptFile: `assets/pro-renders/${path.basename(scriptPath)}`,
    label: `Blender 3D · ${options.label || base}`,
    kind: 'video',
    size: st.size,
    ...meta,
  };
}

export async function runAfterEffectsRender(workDir, options = {}) {
  const info = await findAfterEffects();
  if (!info.installed) {
    throw failure('pro_app_not_installed', info.installHint, 422);
  }
  const outDir = path.join(workDir, 'assets', 'pro-renders');
  await fs.mkdir(outDir, { recursive: true });
  const stamp = Date.now().toString(36);
  const base = sanitizeBaseName(options.outputName || options.compName || 'ae_comp', 'ae_comp');
  const rawOut = path.join(outDir, `${base}_${stamp}_raw.mov`);
  const relMp4 = `assets/pro-renders/${base}_${stamp}.mp4`;
  const absMp4 = path.join(workDir, relMp4);

  if (options.mode === 'jsx' && typeof options.jsxScript === 'string' && options.jsxScript.trim()) {
    if (!info.appPath) {
      throw failure('ae_gui_missing', '已检测到 aerender，但未找到 Adobe After Effects.app 以执行 ExtendScript (.jsx)。', 422);
    }
    const jsxPath = path.join(outDir, `${base}_${stamp}.jsx`);
    const preamble = [
      `var HELIU_OUTPUT_PATH = ${JSON.stringify(rawOut)};`,
      `var HELIU_WIDTH = ${Math.round(Number(options.width) || 1920)};`,
      `var HELIU_HEIGHT = ${Math.round(Number(options.height) || 1080)};`,
      `var HELIU_FPS = ${Math.round(Number(options.fps) || 30)};`,
      `var HELIU_DURATION = ${Number(options.duration) || 3};`,
    ].join('\n');
    await fs.writeFile(jsxPath, `${preamble}\n${options.jsxScript}`, 'utf8');
    const appleScript = `tell application ${JSON.stringify(info.appPath)} to DoScriptFile (POSIX file ${JSON.stringify(jsxPath)})`;
    try {
      await execFileAsync('/usr/bin/osascript', ['-e', appleScript], { timeout: 300_000, maxBuffer: 8 * 1024 * 1024 });
    } catch (err) {
      throw failure('ae_jsx_failed', `After Effects 脚本执行失败：${String(err?.stderr || err?.message || '').slice(-400)}`, 500);
    }
  } else {
    if (!options.aepPath || !options.compName) {
      throw failure('ae_args_missing', 'aerender 模式需要提供本地 .aep 工程路径（aepPath）和合成名称（compName）。', 400);
    }
    const args = ['-project', String(options.aepPath), '-comp', String(options.compName), '-output', rawOut];
    if (options.renderSettings) args.push('-RStemplate', String(options.renderSettings));
    if (options.outputModule) args.push('-OMtemplate', String(options.outputModule));
    try {
      await execFileAsync(info.aerenderPath, args, { timeout: 300_000, maxBuffer: 16 * 1024 * 1024 });
    } catch (err) {
      throw failure('aerender_failed', `aerender 无头渲染失败：${String(err?.stderr || err?.message || '').slice(-400)}`, 500);
    }
  }

  const rawStat = await fs.stat(rawOut).catch(() => null);
  if (!rawStat?.isFile() || rawStat.size === 0) {
    throw failure('ae_output_missing', 'After Effects 已执行但未在指定输出路径生成视频文件。', 500);
  }
  // Normalize AE intermediate MOV to crisp hardware H.264 MP4 for zero-lag NLE preview
  const vCodec = process.platform === 'darwin'
    ? ['-c:v', 'h264_videotoolbox', '-b:v', '10M', '-allow_sw', '1']
    : ['-c:v', 'libx264', '-crf', '18'];
  await execFileAsync(ffmpegBin(), [
    '-y', '-v', 'error', '-i', rawOut, '-pix_fmt', 'yuv420p', ...vCodec,
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', absMp4,
  ], { timeout: 120_000 });
  await fs.rm(rawOut, { force: true }).catch(() => {});

  const st = await fs.stat(absMp4);
  const meta = await probeMediaMeta(absMp4);
  return {
    engine: 'after-effects',
    version: info.version,
    src: relMp4,
    label: `AE · ${options.label || base}`,
    kind: 'video',
    size: st.size,
    ...meta,
  };
}

/**
 * Built-in Coder Video Engine (ZERO external apps required, works 100% offline right now!).
 * Modes:
 * - 'ffmpeg-filter': runs a custom FFmpeg lavfi + filter_complex generative graphics/kinetic typography graph.
 * - 'node-frames': runs a clean local Node ESM script with HELIU_OUTPUT_PATH / HELIU_FFMPEG_PATH / HELIU_WIDTH / HELIU_HEIGHT / HELIU_FPS / HELIU_FRAMES to stream procedural RGBA video into hardware FFmpeg.
 * - 'manim': runs Manim Python scene if installed.
 */
export async function runCodeMotionRender(workDir, options = {}) {
  const mode = ['ffmpeg-filter', 'node-frames', 'manim'].includes(options.mode) ? options.mode : 'ffmpeg-filter';
  const width = Math.max(320, Math.min(3840, Math.round(Number(options.width) || 1920)));
  const height = Math.max(320, Math.min(3840, Math.round(Number(options.height) || 1080)));
  const fps = Math.max(15, Math.min(60, Math.round(Number(options.fps) || 30)));
  const duration = Math.max(0.5, Math.min(20, Number(options.duration) || 3));
  const frames = Math.max(1, Math.round(duration * fps));

  const outDir = path.join(workDir, 'assets', 'pro-renders');
  await fs.mkdir(outDir, { recursive: true });
  const stamp = Date.now().toString(36);
  const base = sanitizeBaseName(options.outputName || `code_${mode}`, 'code_motion');
  const relMp4 = `assets/pro-renders/${base}_${stamp}.mp4`;
  const absMp4 = path.join(workDir, relMp4);
  const vCodec = process.platform === 'darwin'
    ? ['-c:v', 'h264_videotoolbox', '-b:v', '9M', '-allow_sw', '1']
    : ['-c:v', 'libx264', '-crf', '19'];

  if (mode === 'manim') {
    const manim = await findManim();
    if (!manim.installed || !manim.path) {
      throw failure('pro_app_not_installed', manim.installHint, 422);
    }
    const pyPath = path.join(outDir, `${base}_${stamp}.py`);
    const sceneName = String(options.sceneName || 'HeliuScene').replace(/[^a-zA-Z0-9_]/g, '') || 'HeliuScene';
    if (!options.code || typeof options.code !== 'string') {
      throw failure('code_missing', 'manim 模式需要提供 Python 场景代码（code）。', 400);
    }
    await fs.writeFile(pyPath, options.code, 'utf8');
    await execFileAsync(manim.path, ['-qh', '--media_dir', outDir, '-o', path.basename(absMp4), pyPath, sceneName], {
      timeout: 240_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    // Locate rendered mp4 inside manim media tree and move to absMp4
    async function findMp4(dir) {
      const ents = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const e of ents) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          const hit = await findMp4(full);
          if (hit) return hit;
        } else if (e.name === path.basename(absMp4)) return full;
      }
      return null;
    }
    const produced = await findMp4(path.join(outDir, 'videos'));
    if (!produced) throw failure('manim_output_missing', 'Manim 未生成目标视频文件。', 500);
    await fs.rename(produced, absMp4);
  } else if (mode === 'node-frames') {
    if (!options.code || typeof options.code !== 'string') {
      throw failure('code_missing', 'node-frames 模式需要提供 Node 渲染脚本（code）。', 400);
    }
    const scriptPath = path.join(outDir, `${base}_${stamp}.mjs`);
    await fs.writeFile(scriptPath, options.code, 'utf8');
    await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [scriptPath], {
        cwd: outDir,
        env: {
          ...process.env,
          HELIU_OUTPUT_PATH: absMp4,
          HELIU_FFMPEG_PATH: ffmpegBin(),
          HELIU_FONTS_DIR: FONTS_DIR,
          HELIU_WIDTH: String(width),
          HELIU_HEIGHT: String(height),
          HELIU_FPS: String(fps),
          HELIU_FRAMES: String(frames),
          HELIU_DURATION: String(duration),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stderr = '';
      child.stderr.on('data', d => { stderr += d.toString(); });
      const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('代码动效脚本超时（>120s）')); }, 120_000);
      child.on('error', err => { clearTimeout(timer); reject(err); });
      child.on('close', code => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(failure('code_motion_failed', `代码动效渲染失败：${stderr.slice(-400)}`, 500));
      });
    });
  } else {
    // mode === 'ffmpeg-filter': safe, ultra-fast VideoToolbox procedural video generator
    const filter = typeof options.ffmpegFilter === 'string' && options.ffmpegFilter.trim()
      ? options.ffmpegFilter.trim()
      : `color=c=0x0b0d12:s=${width}x${height}:r=${fps}:d=${duration},format=yuv420p`;
    const args = [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${duration}`,
      '-filter_complex', `${filter}[vout]`,
      '-map', '[vout]', '-map', '0:a',
      '-t', duration.toFixed(4),
      '-r', String(fps), '-pix_fmt', 'yuv420p',
      ...vCodec, '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
      absMp4,
    ];
    try {
      await execFileAsync(ffmpegBin(), args, { timeout: 120_000, maxBuffer: 12 * 1024 * 1024 });
    } catch (err) {
      throw failure('ffmpeg_motion_failed', `代码动效滤镜执行失败：${String(err?.stderr || err?.message || '').slice(-400)}`, 500);
    }
  }

  const st = await fs.stat(absMp4).catch(() => null);
  if (!st?.isFile() || st.size === 0) {
    throw failure('code_motion_output_missing', '代码动效脚本已执行，但未在 HELIU_OUTPUT_PATH 生成有效 MP4 文件。', 500);
  }
  const meta = await probeMediaMeta(absMp4);
  return {
    engine: mode,
    src: relMp4,
    label: `代码动效 · ${options.label || base}`,
    kind: 'video',
    size: st.size,
    ...meta,
  };
}
