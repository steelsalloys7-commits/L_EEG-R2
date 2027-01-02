import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

const source = resolve(process.argv[2] ?? 'dist');
const target = resolve(process.argv[3] ?? 'app/src/main/assets/dist');

function filesIn(root, dir = root) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return filesIn(root, path);
    if (!entry.isFile()) throw new Error(`Unexpected asset type: ${path}`);
    return [relative(root, path)];
  }).sort();
}

const sourceFiles = filesIn(source);
const targetFiles = filesIn(target);
if (JSON.stringify(sourceFiles) !== JSON.stringify(targetFiles)) {
  throw new Error('Android asset files differ from the Vite build');
}
for (const file of sourceFiles) {
  if (!readFileSync(join(source, file)).equals(readFileSync(join(target, file)))) {
    throw new Error(`Android asset differs from the Vite build: ${file}`);
  }
}

const html = readFileSync(join(target, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)];
if (!scripts.length) throw new Error('Android index.html has no script entry point');
const styles = [...html.matchAll(/<link\b(?=[^>]*\brel=["']stylesheet["'])[^>]*\bhref=["']([^"']+)["']/gi)];
for (const [, url] of [...scripts, ...styles]) {
  if (!url.startsWith('./')) throw new Error(`Non-relative asset entry: ${url}`);
  const path = resolve(target, url);
  if (!path.startsWith(target + sep) || !targetFiles.includes(relative(target, path))) {
    throw new Error(`Missing or invalid asset entry: ${url}`);
  }
}
console.log('[android-assets] Verified Vite entry points and synchronized asset contents');
