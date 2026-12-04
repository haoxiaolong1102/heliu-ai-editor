#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  AUDITED_DECRYPT_COMMIT, DECRYPT_REPOSITORY_URL, decryptRepositoryDir,
  resolveDecryptServiceDir, validateDecryptServiceInstallation,
} from './decrypt-service.mjs';

const scriptDir = dirname(fileURLToPath(import.meta.url));

function optionValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : null;
}
const checkOnly = process.argv.includes('--check');
const planOnly = process.argv.includes('--plan');
const targetOverride = optionValue('--target');
if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log('用法: node scripts/setup-decrypt-service.mjs [--plan|--check] [--target <api-service目录>]');
  console.log('  --plan    只显示来源、目标目录和当前状态，不修改系统');
  console.log('  --check   只验证现有安装并真实启动健康检查');
  console.log('  --target  自定义 api-service 安装目录');
  process.exit(0);
}
if (process.argv.includes('--target') && !targetOverride) {
  console.error('❌ --target 缺少目录参数');
  process.exit(2);
}
const serviceDir = targetOverride || resolveDecryptServiceDir();
if (basename(serviceDir) !== 'api-service') {
  console.error('❌ --target 必须指向名为 api-service 的服务目录');
  process.exit(2);
}
const repositoryDir = decryptRepositoryDir(serviceDir);

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd, stdio: options.capture ? 'pipe' : 'inherit',
    encoding: 'utf-8', env: options.env || process.env,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`${command} 执行失败: ${result.error?.message || result.stderr?.trim() || `exit ${result.status}`}`);
  }
  return result.stdout?.trim() || '';
}
const validateSource = () => validateDecryptServiceInstallation(serviceDir, { requireDependencies: false });
const validateComplete = () => validateDecryptServiceInstallation(serviceDir);
function runtimeCheck() {
  run(process.execPath, [join(scriptDir, 'decrypt-runtime.mjs'), '--check'], {
    env: { ...process.env, WECHAT_DECRYPT_SERVICE_DIR: serviceDir },
  });
}
function statusLabel() {
  try { validateComplete(); return '已安装（文件和依赖完整）'; } catch {}
  try { validateSource(); return '源码已存在，但依赖尚未完整安装'; } catch {}
  return existsSync(repositoryDir) ? '目标目录已存在，但不是受支持的完整源码' : '尚未安装';
}

console.log('\n🔐 微信视频号共享解密服务安装器');
console.log(`  官方来源: ${DECRYPT_REPOSITORY_URL}`);
console.log(`  审核提交: ${AUDITED_DECRYPT_COMMIT}`);
console.log(`  安装目录: ${serviceDir}`);
console.log(`  当前状态: ${statusLabel()}`);
if (planOnly) process.exit(0);
if (checkOnly) {
  try { validateComplete(); runtimeCheck(); console.log('\n✅ 解密服务安装与运行检查通过'); }
  catch (error) { console.error(`\n❌ 解密服务检查失败: ${error.message}`); process.exit(1); }
  process.exit(0);
}
try { validateComplete(); runtimeCheck(); console.log('\n✅ 解密服务已经安装且可用'); process.exit(0); } catch {}

let sourceReady = false;
try { validateSource(); sourceReady = true; } catch {}
if (!sourceReady && existsSync(repositoryDir) && readdirSync(repositoryDir).length > 0) {
  console.error(`\n❌ 目标目录非空且无法验证，拒绝覆盖: ${repositoryDir}`);
  process.exit(1);
}
let temporaryRepository = null;
try {
  run('git', ['--version'], { capture: true });
  run('npm', ['--version'], { capture: true });
  if (!sourceReady) {
    mkdirSync(dirname(repositoryDir), { recursive: true });
    temporaryRepository = `${repositoryDir}.installing-${process.pid}`;
    run('git', ['clone', DECRYPT_REPOSITORY_URL, temporaryRepository]);
    run('git', ['checkout', '--detach', AUDITED_DECRYPT_COMMIT], { cwd: temporaryRepository });
    if (run('git', ['rev-parse', 'HEAD'], { cwd: temporaryRepository, capture: true }) !== AUDITED_DECRYPT_COMMIT) {
      throw new Error('解密服务审核提交校验失败');
    }
    validateDecryptServiceInstallation(join(temporaryRepository, 'api-service'), { requireDependencies: false });
    renameSync(temporaryRepository, repositoryDir);
    temporaryRepository = null;
  }
  run('npm', ['install', '--omit=dev'], { cwd: serviceDir });
  const playwright = join(serviceDir, 'node_modules', '.bin', process.platform === 'win32' ? 'playwright.cmd' : 'playwright');
  run(playwright, ['install', 'chromium'], { cwd: serviceDir });
  validateComplete();
  runtimeCheck();
  console.log(`\n✅ 解密服务首次安装完成: ${serviceDir}`);
} catch (error) {
  if (temporaryRepository && existsSync(temporaryRepository)) rmSync(temporaryRepository, { recursive: true, force: true });
  console.error(`\n❌ 解密服务安装失败: ${error.message}`);
  process.exit(1);
}
