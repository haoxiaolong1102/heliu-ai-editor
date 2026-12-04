import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { userInfo } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

const exec = promisify(execFile);
const userHome = userInfo().homedir;
const cachedModel = 'mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit';
const voices = {
  dylan: 'Dylan', 'uncle-fu': 'Uncle_Fu', serena: 'Serena', vivian: 'Vivian',
  'edge-yunxi': 'zh-CN-YunxiNeural', 'edge-yunjian': 'zh-CN-YunjianNeural', 'edge-xiaoxiao': 'zh-CN-XiaoxiaoNeural',
};

async function executable(paths) {
  for (const candidate of paths.filter(Boolean)) {
    try {
      await fs.access(candidate, 1);
      return candidate;
    } catch (error) {
      if (!['EACCES', 'ENOENT'].includes(error.code)) throw error;
    }
  }
  return undefined;
}

async function command(program, args, env = process.env) {
  try {
    return await exec(program, args, { env, timeout: 95_000, maxBuffer: 256 * 1024 });
  } catch (error) {
    const detail = String(error.stderr || error.message).trim().split('\n').slice(-4).join(' ');
    throw new Error(`${path.basename(program)} 执行失败。${detail}`);
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    voice: { type: 'string', default: 'dylan' },
    text: { type: 'string' }, output: { type: 'string' },
    style: { type: 'string', default: '像在和朋友讲一个真实的故事，自然、克制、节奏清楚，避免播报腔。' },
    seconds: { type: 'string' },
  } });
  const { voice, text, output, style } = values;
  const requested = values.seconds === undefined ? null : Number(values.seconds);
  if (!Object.hasOwn(voices, voice)) throw new Error('请选择技能列出的音色');
  if (!text?.trim() || text.length > 650 || style.length > 300) throw new Error('每段提供 1–650 字的旁白和不超过 300 字的语气说明');
  if (!/^voice\/[\p{L}\p{N}._-]+\.wav$/u.test(output ?? '')) throw new Error('输出格式应为 voice/文件名.wav');
  if (requested !== null && (!Number.isFinite(requested) || requested < .4 || requested > 90)) throw new Error('目标时长须为 0.4–90 秒');

  const ffmpeg = await executable(['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg']);
  const ffprobe = await executable(['/opt/homebrew/bin/ffprobe', '/usr/local/bin/ffprobe', '/usr/bin/ffprobe']);
  if (!ffmpeg || !ffprobe) throw new Error('缺少 FFmpeg 或 FFprobe');
  const folder = path.join(process.cwd(), 'voice');
  await fs.mkdir(folder, { recursive: true });
  const info = await fs.lstat(folder);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('工程语音目录无效');
  const temporary = await fs.mkdtemp(path.join(folder, '.narration-'));
  const edge = voice.startsWith('edge-');
  try {
    const raw = path.join(temporary, edge ? 'raw.mp3' : 'raw.wav');
    if (edge) {
      const engine = await executable(['/opt/homebrew/bin/edge-tts', '/usr/local/bin/edge-tts', path.join(userHome, '.local/bin/edge-tts')]);
      if (!engine) throw new Error('当前机器未安装 Edge 语音命令');
      await command(engine, ['--voice', voices[voice], '--text', text, '--no-progress', '--write-media', raw]);
    } else {
      const python = await executable([
        process.env.MENGYANG_TTS_PYTHON,
        path.join(userHome, '.local/share/mengyang-voice/bin/python'),
      ]);
      const uv = await executable([path.join(userHome, '.local/bin/uv'), '/opt/homebrew/bin/uv']);
      if (!python && !uv) throw new Error('找不到本机 MLX Audio Python 环境');
      const helper = fileURLToPath(new URL('./qwen.py', import.meta.url));
      const dependencies = python ? [] : ['run', '--offline', '--no-project', '--python', '3.12', '--with', 'mlx-audio==0.4.8', '--with', 'soundfile', 'python'];
      const nativeModel = path.join(userHome, 'Library/Application Support/MengyangStudio/voice-models/qwen3-tts-customvoice-4bit');
      const model = await fs.stat(path.join(nativeModel, 'model.safetensors')).then(info => info.isFile(), () => false) ? nativeModel : cachedModel;
      await command(python || uv, [...dependencies, helper, '--speaker', voices[voice], '--model', model, '--style', style, '--text', text, '--output', raw], {
        ...process.env,
        UV_CACHE_DIR: path.join(userHome, '.cache/uv'),
        UV_PYTHON_INSTALL_DIR: path.join(userHome, '.local/share/uv/python'),
        HF_HOME: path.join(userHome, '.cache/huggingface'),
        HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1',
      });
    }

    const probe = async file => Number((await command(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file])).stdout.trim());
    const natural = await probe(raw);
    if (!Number.isFinite(natural) || natural <= .2) throw new Error('没有有效的配音长度');
    const speed = requested === null ? 1 : Math.max(1, natural / (requested - .015));
    if (speed > 1.3) throw new Error(`自然配音 ${natural.toFixed(2)} 秒，目标 ${requested} 秒。请留更长的说话空间。`);
    const filters = [];
    if (speed > 1) filters.push(`atempo=${speed.toFixed(6)}`);
    filters.push('highpass=f=65', 'loudnorm=I=-17:TP=-2:LRA=7');
    const rendered = path.join(temporary, 'final.wav');
    await command(ffmpeg, ['-nostdin', '-v', 'error', '-i', raw, '-af', filters.join(','), '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', rendered]);
    const seconds = await probe(rendered);
    if (requested !== null && seconds > requested + .04) throw new Error(`配音 ${seconds.toFixed(2)} 秒，无法放入 ${requested} 秒区间`);
    await fs.copyFile(rendered, output, 1);
    console.log(JSON.stringify({ engine: edge ? 'Edge 在线神经语音' : '本机 Qwen3-TTS', voice, output, seconds, naturalSeconds: natural, speed }));
  } finally {
    await fs.rm(temporary, { recursive: true });
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
