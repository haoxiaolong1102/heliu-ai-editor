#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  EXPECTED_DECRYPT_SERVICE, resolveDecryptServiceDir, validateDecryptServiceInstallation,
} from './decrypt-service.mjs';

async function availablePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.unref();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function fetchJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function verifyService(baseUrl) {
  const health = await fetchJson(`${baseUrl}/health`);
  if (health.status !== 'ok'
    || health.service !== EXPECTED_DECRYPT_SERVICE.service
    || health.version !== EXPECTED_DECRYPT_SERVICE.version
    || health.engine !== EXPECTED_DECRYPT_SERVICE.engine
    || health.wasm?.loaded !== true) throw new Error('健康检查身份或 WASM 状态不匹配');
  const info = await fetchJson(`${baseUrl}/api/info`);
  if (info.service !== EXPECTED_DECRYPT_SERVICE.infoService
    || info.version !== EXPECTED_DECRYPT_SERVICE.version
    || info.github !== EXPECTED_DECRYPT_SERVICE.infoGithub) {
    throw new Error('服务信息指纹不匹配，拒绝发送视频和 decode_key');
  }
}

function installIfMissing() {
  const setupScript = fileURLToPath(new URL('./setup-decrypt-service.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [setupScript], { stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    throw new Error(`解密服务自动安装失败: ${result.error?.message || `exit ${result.status}`}`);
  }
}

export async function startDecryptService(options = {}) {
  let serviceDir = resolveDecryptServiceDir();
  let installation;
  try {
    installation = validateDecryptServiceInstallation(serviceDir);
  } catch (error) {
    if (options.autoInstall === false) throw error;
    console.log('ℹ️ 首次使用：正在自动安装本地解密服务...');
    installIfMissing();
    serviceDir = resolveDecryptServiceDir();
    installation = validateDecryptServiceInstallation(serviceDir);
  }

  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [installation.serverPath], {
    cwd: installation.serviceDir,
    stdio: 'ignore',
    env: { ...process.env, PORT: String(port) },
  });
  let spawnError = null;
  child.once('error', error => { spawnError = error; });
  let stopped = false;
  const stop = () => {
    if (!stopped) child.kill();
    stopped = true;
  };
  const deadline = Date.now() + 90000;
  let lastError = '等待服务启动';
  while (Date.now() < deadline) {
    if (spawnError) throw new Error(`解密服务无法启动: ${spawnError.message}`);
    if (child.exitCode !== null) throw new Error(`解密服务异常退出 (code ${child.exitCode})`);
    try {
      await verifyService(baseUrl);
      return { apiUrl: `${baseUrl}/api/decrypt`, serviceDir: installation.serviceDir, stop };
    } catch (error) {
      lastError = error.message;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
  stop();
  throw new Error(`解密服务启动或身份校验超时: ${lastError}`);
}

const isCli = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isCli && process.argv.includes('--check')) {
  let session;
  try {
    session = await startDecryptService({ autoInstall: false });
    console.log(`✅ 解密服务真实启动检查通过: ${session.serviceDir}`);
  } catch (error) {
    console.error(`❌ 解密服务检查失败: ${error.message}`);
    process.exitCode = 1;
  } finally {
    session?.stop();
  }
}
