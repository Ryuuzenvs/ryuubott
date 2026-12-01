import fs from 'node:fs';
import path from 'node:path';

const TARGETS = [
  'node_modules/zapo-js/dist/esm/auth/pairing/pairing-code-crypto.js',
  'node_modules/zapo-js/dist/auth/pairing/pairing-code-crypto.js',
];

const PATCH_MARKER = '/* PATCHED_RYUU_PAIRING */';

const REPLACEMENT_FN = `export function normalizeCustomPairingCode(input) {
    ${PATCH_MARKER}
    return String(input).replace(/-/g, '').toUpperCase();
}`;

export function patchZapoPairing() {
  for (const relPath of TARGETS) {
    const fullPath = path.resolve(process.cwd(), relPath);
    if (!fs.existsSync(fullPath)) continue;

    try {
      let content = fs.readFileSync(fullPath, 'utf8');
      if (content.includes(PATCH_MARKER)) continue;

      const fnRegex = /export function normalizeCustomPairingCode\(input\)\s*\{[\s\S]*?\n\}/;
      if (!fnRegex.test(content)) continue;

      content = content.replace(fnRegex, REPLACEMENT_FN);
      fs.writeFileSync(fullPath, content, 'utf8');
      console.log(`[patch-zapo] Berhasil patch ${relPath}`);
    } catch (err) {
      console.warn(`[patch-zapo] Gagal patch ${relPath}: ${err.message}`);
    }
  }
}

// Jalankan langsung jika dipanggil via CLI (mis. npm run postinstall)
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.url.replace('file://', ''));
if (isDirectRun) {
  patchZapoPairing();
}
