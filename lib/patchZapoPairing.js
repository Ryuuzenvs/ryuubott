//lib/patchZapoPairing.js
import fs from 'node:fs';
import path from 'node:path';

const PATCH_MARKER = '/* RYUU_ALLOW_ALL_PAIRING_CHARS */';

const CHAR_CHECK_LOOP_REGEX =
  /for \(let i = 0; i < stripped\.length; i \+= 1\) \{\s*if \(CUSTOM_ALLOWED_ALPHABET\.indexOf\(stripped\[i\]\) < 0\) \{\s*throw new Error\([^)]+\);\s*\}\s*\}/;

export function terapkanPatchPairingZapo() {
  const candidates = [
    path.resolve(process.cwd(), 'node_modules/zapo-js/dist/esm/auth/pairing/pairing-code-crypto.js'),
    path.resolve(process.cwd(), 'node_modules/zapo-js/dist/auth/pairing/pairing-code-crypto.js'),
  ];

  for (const targetPath of candidates) {
    if (!fs.existsSync(targetPath)) continue;

    try {
      const content = fs.readFileSync(targetPath, 'utf8');
      if (content.includes(PATCH_MARKER)) continue;

      if (!CHAR_CHECK_LOOP_REGEX.test(content)) {
        console.warn(`[patch-zapo] Pola loop karakter tidak ditemukan di ${targetPath}; lewati.`);
        continue;
      }

      const patched = content.replace(CHAR_CHECK_LOOP_REGEX, PATCH_MARKER);
      fs.writeFileSync(targetPath, patched, 'utf8');
      console.log(`[patch-zapo] Patch karakter pairing diterapkan pada ${targetPath}`);
    } catch (err) {
      console.error(`[patch-zapo] Gagal mempatch ${targetPath}:`, err?.message || err);
    }
  }
}
