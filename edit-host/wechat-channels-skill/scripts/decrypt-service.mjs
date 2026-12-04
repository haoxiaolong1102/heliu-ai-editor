import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';

export const DECRYPT_REPOSITORY_URL = 'https://github.com/Evil0ctal/WeChat-Channels-Video-File-Decryption.git';
export const AUDITED_DECRYPT_COMMIT = '799a131834ccc6ac69d1fbfa8c30350c4f718ccb';
export const EXPECTED_DECRYPT_SERVICE = Object.freeze({
  packageName: 'wechat-decrypt-api-playwright',
  service: 'wechat-decrypt-api',
  infoService: 'WeChat Channels Video Decryption API',
  version: '2.1.0',
  engine: 'playwright',
  packageRepository: DECRYPT_REPOSITORY_URL,
  infoGithub: 'https://github.com/Evil0ctal/WeChat-Channels-Video-File-Decryption',
});

export function sharedDecryptServiceDir(home = homedir()) {
  return join(home, '.local', 'share', 'wechat-channel-tools',
    'WeChat-Channels-Video-File-Decryption', 'api-service');
}

export function compatibleDecryptServiceDirs(home = homedir()) {
  return [
    join(home, '.wechat-decrypt-service', 'api-service'),
    join(home, 'wechat-decrypt-service', 'api-service'),
  ];
}

export function resolveDecryptServiceDir(options = {}) {
  const env = options.env || process.env;
  const home = options.home || homedir();
  const pathExists = options.exists || existsSync;
  if (env.WECHAT_DECRYPT_SERVICE_DIR) return env.WECHAT_DECRYPT_SERVICE_DIR;
  const shared = sharedDecryptServiceDir(home);
  if (pathExists(shared)) return shared;
  for (const candidate of compatibleDecryptServiceDirs(home)) {
    if (pathExists(candidate)) return candidate;
  }
  return shared;
}

export function decryptRepositoryDir(serviceDir) {
  return basename(serviceDir) === 'api-service' ? dirname(serviceDir) : serviceDir;
}

export function validateDecryptServiceInstallation(serviceDir, options = {}) {
  const requireDependencies = options.requireDependencies !== false;
  for (const relativePath of [
    'package.json', 'server.js', 'worker.html', join('wechat_files', 'wasm_video_decode.wasm'),
  ]) {
    if (!existsSync(join(serviceDir, relativePath))) {
      throw new Error(`解密服务缺少 ${relativePath}: ${serviceDir}`);
    }
  }
  const pkg = JSON.parse(readFileSync(join(serviceDir, 'package.json'), 'utf-8'));
  const repositoryUrl = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
  if (pkg.name !== EXPECTED_DECRYPT_SERVICE.packageName || pkg.version !== EXPECTED_DECRYPT_SERVICE.version) {
    throw new Error(`解密服务版本不匹配: ${pkg.name || 'unknown'}@${pkg.version || 'unknown'}`);
  }
  if (repositoryUrl !== EXPECTED_DECRYPT_SERVICE.packageRepository) {
    throw new Error('解密服务仓库标识不匹配');
  }
  if (requireDependencies && !existsSync(join(serviceDir, 'node_modules'))) {
    throw new Error(`解密服务依赖未安装: ${serviceDir}/node_modules`);
  }
  const resolvedServiceDir = realpathSync(serviceDir);
  const serverPath = realpathSync(join(resolvedServiceDir, 'server.js'));
  if (!serverPath.startsWith(resolvedServiceDir + sep)) throw new Error('解密服务入口不在预期目录内');
  return { serviceDir: resolvedServiceDir, serverPath, package: pkg };
}
