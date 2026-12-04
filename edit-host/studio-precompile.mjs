import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const format = 'mengyang.studio-bundle@1';
const studioVersion = '0.8.130';
const bundleName = /^index-[\w-]+\.js$/u;
const outputDirectory = 'studio-precompiled';
const digest = data => crypto.createHash('sha256').update(data).digest('hex');

async function pinnedStudioAssets(root) {
  const packageFile = path.join(root, 'node_modules/hyperframes/package.json');
  const manifest = JSON.parse(await fs.readFile(packageFile, 'utf8'));
  if (manifest.version !== studioVersion) throw new Error(`Studio precompile requires HyperFrames ${studioVersion}`);
  return path.join(path.dirname(packageFile), 'dist/studio/assets');
}

async function compilerIdentity(root) {
  const hash = crypto.createHash('sha256');
  for (const name of ['studio-localization.mjs', 'studio-product.mjs']) {
    hash.update(name).update('\0').update(await fs.readFile(path.join(root, name))).update('\0');
  }
  return hash.digest('hex');
}

export async function precompileStudioBundle(root = rootDir) {
  const assets = await pinnedStudioAssets(root);
  const sources = [];
  for (const name of await fs.readdir(assets)) {
    if (!bundleName.test(name)) continue;
    const source = await fs.readFile(path.join(assets, name));
    if (source.includes('onAddAssetToTimeline')) sources.push({ name, source });
  }
  if (sources.length !== 1) throw new Error('Pinned Studio main bundle is missing or ambiguous');
  const { name, source } = sources[0];
  const { localizeStudioBundle } = await import(pathToFileURL(path.join(root, 'studio-localization.mjs')));
  const { productStudioBundle } = await import(pathToFileURL(path.join(root, 'studio-product.mjs')));
  const script = productStudioBundle(localizeStudioBundle(source.toString('utf8')));
  const directory = path.join(root, outputDirectory);
  const manifest = { format, studioVersion, name, sourceSha256: digest(source),
    compilerSha256: await compilerIdentity(root), compiledSha256: digest(script) };
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(path.join(directory, name), script);
  await fs.writeFile(path.join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}

export async function loadPrecompiledStudioBundle(root = rootDir) {
  try {
    const directory = path.join(root, outputDirectory);
    const manifest = JSON.parse(await fs.readFile(path.join(directory, 'manifest.json'), 'utf8'));
    if (manifest.format !== format || manifest.studioVersion !== studioVersion || !bundleName.test(manifest.name)) return null;
    const assets = await pinnedStudioAssets(root);
    const [original, compiled, compilerSha256] = await Promise.all([
      fs.readFile(path.join(assets, manifest.name)),
      fs.readFile(path.join(directory, manifest.name)),
      compilerIdentity(root),
    ]);
    if (compilerSha256 !== manifest.compilerSha256 || digest(original) !== manifest.sourceSha256
      || digest(compiled) !== manifest.compiledSha256) return null;
    return { pathname: `/assets/${manifest.name}`, script: compiled.toString('utf8') };
  } catch {
    // Development and old bundles retain the pinned in-process transformer.
    return null;
  }
}

const cliPath = process.argv[1] && await fs.realpath(process.argv[1]).catch(() => null);
if (cliPath === fileURLToPath(import.meta.url)) {
  const artifact = await precompileStudioBundle();
  console.log(`Precompiled Studio ${artifact.studioVersion}: ${artifact.name}`);
}
