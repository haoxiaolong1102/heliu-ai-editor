#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { ensureFfmpegAvailable } from './ffmpeg-runtime.mjs';

const MIN_NODE_MAJOR = 18;
const major = Number(process.versions.node.split('.')[0]);
if (major < MIN_NODE_MAJOR) {
  console.error(`❌ 需要 Node.js >= ${MIN_NODE_MAJOR}，当前为 ${process.versions.node}`);
  process.exit(1);
}

console.log('\n🚀 视频号单条视频 Skill 首次安装');
console.log(`  Node.js: ${process.versions.node}`);

try {
  console.log(`✅ FFmpeg 可用: ${ensureFfmpegAvailable()}`);

  const decryptSetup = fileURLToPath(new URL('./setup-decrypt-service.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [decryptSetup], { stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    const detail = result.error?.message || `exit ${result.status}`;
    throw new Error(`解密服务安装失败: ${detail}`);
  }
  console.log('\n✅ 所有运行依赖安装并验证完成，可以开始配置 Key 和使用 Skill。');
} catch (error) {
  console.error(`\n❌ 首次安装失败: ${error.message}`);
  process.exit(1);
}
