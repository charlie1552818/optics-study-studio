import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const encRoot = path.join(root, 'public', 'docs-enc');
const password = process.env.RESEARCH_STUDIO_PASS || '';
if (!password) {
  console.error('Set RESEARCH_STUDIO_PASS transiently to verify vault decryption.');
  process.exit(1);
}

const vault = JSON.parse(fs.readFileSync(path.join(encRoot, 'vault.json'), 'utf8'));
const salt = Buffer.from(vault.saltHex, 'hex');
const key = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), salt, vault.iterations, 32, 'sha256');

function decryptFile(fp) {
  const b = fs.readFileSync(fp);
  if (b.subarray(0, 4).toString('ascii') !== 'RSE1') throw new Error('Bad magic');
  const iv = b.subarray(24, 36);
  const ct = b.subarray(36, b.length - 16);
  const tag = b.subarray(b.length - 16);
  const dec = crypto.createDecipheriv('aes-256-gcm', key, iv);
  dec.setAuthTag(tag);
  return Buffer.concat([dec.update(ct), dec.final()]);
}

const auth = JSON.parse(decryptFile(path.join(encRoot, 'auth-check.enc')).toString('utf8'));
if (!auth.ok) throw new Error('Auth check failed');

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (e.name.endsWith('.pdf.enc')) out.push(p);
  }
  return out;
}

const encFiles = walk(encRoot);
let verifiedPdf = 0;
for (const fp of encFiles) {
  const plain = decryptFile(fp);
  if (!plain.subarray(0, 5).toString('ascii').startsWith('%PDF-')) {
    throw new Error(`Decrypted file is not a valid PDF: ${fp}`);
  }
  verifiedPdf++;
}

// Secret leak scan across src, scripts, index.html, dist (excluding docs-enc binary)
let leaks = 0;
function scanText(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (['node_modules', 'docs-enc', 'docs-source', '.git', 'pdfjs-cmaps', 'pdfjs-standard-fonts', 'pdfjs-wasm'].includes(e.name)) continue;
      scanText(p);
    } else if (/\.(ts|tsx|js|mjs|css|html|json|md)$/i.test(e.name)) {
      const txt = fs.readFileSync(p, 'utf8');
      if (txt.includes(password)) {
        console.error('SECRET LEAK IN:', p);
        leaks++;
      }
    }
  }
}
scanText(path.join(root, 'src'));
scanText(path.join(root, 'scripts'));
scanText(path.join(root, 'dist'));
scanText(path.join(root, 'public'));

console.log(`Vault decrypt check passed: ${verifiedPdf}/${encFiles.length} PDFs decrypted to valid %PDF-. Secret leaks: ${leaks}.`);
if (leaks > 0) process.exit(1);
