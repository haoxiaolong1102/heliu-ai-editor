// 凭据加载模块 — 密钥不落 scripts/config.json，放 ~/.config/wechat-single-video/credentials.json
// 优先级：环境变量 > 新路径凭据文件 > 旧版内部路径（兼容）

import { existsSync, readFileSync, statSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

export const DEFAULT_CREDENTIALS_PATH = join(
  homedir(),
  '.config',
  'wechat-single-video',
  'credentials.json',
);

// 兼容旧版内部路径：新路径不存在时回退（内部机器已有 ~/.config/boss-workshop/... 的 key）
export const LEGACY_CREDENTIALS_PATH = join(
  homedir(),
  '.config',
  'boss-workshop',
  'wechat-single-video',
  'credentials.json',
);

const ENV_MAP = {
  tikhub_api_key: 'TIKHUB_API_KEY',
  dashscope_api_key: 'DASHSCOPE_API_KEY',
};

function readPrivateFile(filePath) {
  if (!existsSync(filePath)) return {};

  const mode = statSync(filePath).mode & 0o777;
  if ((mode & 0o077) !== 0) {
    throw new Error(`私有凭据文件权限过宽 (${mode.toString(8)})：请执行 chmod 600 "${filePath}"`);
  }

  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf-8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('顶层必须是 JSON 对象');
    }
    return parsed;
  } catch (error) {
    throw new Error(`无法读取私有凭据文件 ${filePath}: ${error.message}`);
  }
}

export function loadCredentials(required = []) {
  const filePath = process.env.WECHAT_SINGLE_VIDEO_CREDENTIALS_FILE || DEFAULT_CREDENTIALS_PATH;
  // 新路径不存在且未指定 env 时，回退读旧版内部路径
  const legacyFile = process.env.WECHAT_SINGLE_VIDEO_CREDENTIALS_FILE
    ? null
    : LEGACY_CREDENTIALS_PATH;
  const fileValues = { ...readPrivateFile(legacyFile) };
  Object.assign(fileValues, readPrivateFile(filePath));
  const credentials = {};

  for (const [key, envName] of Object.entries(ENV_MAP)) {
    const envValue = process.env[envName];
    credentials[key] = envValue !== undefined && envValue !== ''
      ? envValue
      : (fileValues[key] ?? '');
  }

  const missing = required.filter(key => !credentials[key]);
  if (missing.length > 0) {
    const envHints = missing.map(key => ENV_MAP[key]).filter(Boolean).join(', ');
    throw new Error(
      `缺少必要凭据: ${missing.join(', ')}。请设置环境变量 ${envHints}，`
      + `或配置权限为 600 的私有文件 ${filePath}`,
    );
  }

  return credentials;
}
