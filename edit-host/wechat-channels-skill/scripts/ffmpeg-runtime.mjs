import { createRequire } from 'node:module';
import {
  existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { spawnSync } from 'node:child_process';

export const FALLBACK_FFMPEG_STATIC_VERSION = '5.3.0';

function verifyFfmpeg(command, run = spawnSync) {
  const result = run(command, ['-version'], { stdio: 'ignore' });
  return !result.error && result.status === 0;
}

function sharedRoot(homeDir) {
  return join(homeDir, '.local', 'share', 'wechat-channel-tools', 'ffmpeg');
}

function sharedBinary(root, loadModule) {
  try {
    const load = loadModule || createRequire(join(root, 'package.json'));
    return load('ffmpeg-static');
  } catch {
    return '';
  }
}

function pathEntryCandidates(env, platform) {
  const executable = platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  return String(env.PATH || '')
    .split(delimiter)
    .filter(Boolean)
    .map(entry => join(entry, executable));
}

function hasFilesystemEntry(path, inspect = lstatSync) {
  try {
    inspect(path);
    return true;
  } catch {
    return false;
  }
}

export function installSharedFfmpeg(options = {}) {
  const homeDir = options.homeDir || homedir();
  const root = options.sharedRoot || sharedRoot(homeDir);
  const run = options.spawn || spawnSync;
  const platform = options.platform || process.platform;
  const packagePath = join(root, 'package.json');
  mkdirSync(root, { recursive: true });

  if (existsSync(packagePath)) {
    let pkg;
    try { pkg = JSON.parse(readFileSync(packagePath, 'utf8')); } catch {
      throw new Error(`共享 FFmpeg 配置损坏: ${packagePath}`);
    }
    if (pkg.name !== 'wechat-channel-tools-ffmpeg') {
      throw new Error(`共享 FFmpeg 目录已被其他程序占用: ${root}`);
    }
  } else {
    writeFileSync(packagePath, JSON.stringify({
      name: 'wechat-channel-tools-ffmpeg',
      private: true,
      version: '1.0.0',
    }, null, 2) + '\n', { flag: 'wx' });
  }

  if (!options.silent) {
    console.log(`ℹ️ 首次使用：系统未找到 FFmpeg，正在安装用户级共享兜底版本到 ${root}...`);
  }
  const npmCommand = options.npmCommand || (platform === 'win32' ? 'npm.cmd' : 'npm');
  const result = run(npmCommand, [
    'install', '--save-exact', '--omit=dev', '--no-audit', '--no-fund',
    `ffmpeg-static@${FALLBACK_FFMPEG_STATIC_VERSION}`,
  ], { cwd: root, stdio: options.stdio || 'inherit' });
  if (result.error || result.status !== 0) {
    const detail = result.error?.message || `exit ${result.status}`;
    throw new Error(`共享 FFmpeg 自动安装失败: ${detail}`);
  }

  const binary = sharedBinary(root, options.loadSharedModule);
  if (!binary || !existsSync(binary) || !verifyFfmpeg(binary, run)) {
    throw new Error('共享 FFmpeg 安装结束后仍无法运行');
  }

  if (platform !== 'win32') {
    const binDir = join(homeDir, '.local', 'bin');
    const linkPath = join(binDir, 'ffmpeg');
    mkdirSync(binDir, { recursive: true });
    if (!hasFilesystemEntry(linkPath, options.lstat || lstatSync)) {
      symlinkSync(binary, linkPath);
    }
  }
  return binary;
}

export function resolveFfmpegPath(options = {}) {
  const env = options.env || process.env;
  const exists = options.exists || existsSync;
  const run = options.spawn || spawnSync;
  const platform = options.platform || process.platform;
  const homeDir = options.homeDir || homedir();

  if (env.FFMPEG_PATH) {
    if (!exists(env.FFMPEG_PATH) || !verifyFfmpeg(env.FFMPEG_PATH, run)) {
      throw new Error(`FFMPEG_PATH 不可执行: ${env.FFMPEG_PATH}`);
    }
    return env.FFMPEG_PATH;
  }

  for (const candidate of pathEntryCandidates(env, platform)) {
    if (exists(candidate) && verifyFfmpeg(candidate, run)) return candidate;
  }

  const root = options.sharedRoot || sharedRoot(homeDir);
  const shared = sharedBinary(root, options.loadSharedModule);
  if (shared && exists(shared) && verifyFfmpeg(shared, run)) return shared;

  if (options.autoInstall) {
    const install = options.installShared || installSharedFfmpeg;
    return install({ ...options, homeDir, sharedRoot: root });
  }
  throw new Error('找不到可用的 FFmpeg；请运行 node scripts/setup.mjs 自动安装共享兜底版本');
}

export function ensureFfmpegAvailable(options = {}) {
  return resolveFfmpegPath({ ...options, autoInstall: true });
}
