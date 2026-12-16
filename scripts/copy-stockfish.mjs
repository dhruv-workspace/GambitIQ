import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'node_modules', 'stockfish', 'src');
const binDir = path.join(rootDir, 'node_modules', 'stockfish', 'bin');
const targetDir = path.join(rootDir, 'public', 'stockfish');

fs.mkdirSync(targetDir, { recursive: true });
// Clean old engine builds before copying the current version
for (const existing of fs.readdirSync(targetDir)) {
  if (/^stockfish.*\.(js|wasm)$/i.test(existing) || existing === 'manifest.json') {
    fs.unlinkSync(path.join(targetDir, existing));
  }
}

function copyIfExists(from, toName) {
  if (fs.existsSync(from)) {
    fs.copyFileSync(from, path.join(targetDir, toName));
    console.log(`[copy-stockfish] Copied ${path.basename(from)} -> public/stockfish/${toName}`);
    return true;
  }
  return false;
}

const searchDirs = [binDir, srcDir].filter((d) => fs.existsSync(d));
let foundJs = false;
let foundWasm = false;

for (const dir of searchDirs) {
  const files = fs.readdirSync(dir);
  // Prefer lite single-threaded build so it works on basic static hosting without COOP/COEP
  const liteSingleJs = files.find((f) => /stockfish.*lite.*single.*\.js$/i.test(f));
  const liteSingleWasm = files.find((f) => /stockfish.*lite.*single.*\.wasm$/i.test(f));
  if (liteSingleJs && !foundJs) {
    foundJs = copyIfExists(path.join(dir, liteSingleJs), liteSingleJs);
    fs.writeFileSync(
      path.join(targetDir, 'manifest.json'),
      JSON.stringify({ js: liteSingleJs, wasm: liteSingleWasm ?? null }, null, 2),
    );
  }
  if (liteSingleWasm && !foundWasm) {
    foundWasm = copyIfExists(path.join(dir, liteSingleWasm), liteSingleWasm);
  }
}

if (!foundJs || !foundWasm) {
  for (const dir of searchDirs) {
    const files = fs.readdirSync(dir);
    console.log(`[copy-stockfish] Available in ${path.relative(rootDir, dir)}:`, files.join(', '));
  }
  if (!foundJs) {
    console.warn('[copy-stockfish] WARNING: Could not find lite single-threaded stockfish JS file.');
  }
}
