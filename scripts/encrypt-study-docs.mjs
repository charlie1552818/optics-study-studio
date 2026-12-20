import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MAGIC = Buffer.from('RSE1', 'ascii');
const ITERATIONS = 210000;
const KEY_LEN = 32;
const SALT_LEN = 16;
const IV_LEN = 12;

const rootDir = process.cwd();
const sourceRoot = path.join(rootDir, 'docs-source', 'study');
const outRoot = path.join(rootDir, 'public', 'docs-enc');
const studyOutRoot = path.join(outRoot, 'study');
const vaultMetaPath = path.join(outRoot, 'vault.json');
const authCheckPath = path.join(outRoot, 'auth-check.enc');

const password = process.env.RESEARCH_STUDIO_PASS || '';
if (!password) {
  console.error('Missing RESEARCH_STUDIO_PASS environment variable.');
  process.exit(1);
}

if (!fs.existsSync(vaultMetaPath) || !fs.existsSync(authCheckPath)) {
  console.error('Missing base vault.json or auth-check.enc in public/docs-enc/.');
  process.exit(1);
}

const existingVault = JSON.parse(fs.readFileSync(vaultMetaPath, 'utf8'));
const salt = Buffer.from(existingVault.saltHex, 'hex');
const derivedKey = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), salt, ITERATIONS, KEY_LEN, 'sha256');

// Verify against existing auth-check.enc before touching anything
const authBytes = fs.readFileSync(authCheckPath);
const authIv = authBytes.subarray(8 + SALT_LEN, 8 + SALT_LEN + IV_LEN);
const authCt = authBytes.subarray(8 + SALT_LEN + IV_LEN, authBytes.length - 16);
const authTag = authBytes.subarray(authBytes.length - 16);
const dec = crypto.createDecipheriv('aes-256-gcm', derivedKey, authIv);
dec.setAuthTag(authTag);
const checkJson = JSON.parse(Buffer.concat([dec.update(authCt), dec.final()]).toString('utf8'));
if (!checkJson.ok) {
  console.error('Auth sentinel check failed.');
  process.exit(1);
}

function encryptBuffer(plainBuf) {
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv('aes-256-gcm', derivedKey, iv);
  const encrypted = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
  const tag = cipher.getAuthTag();
  const header = Buffer.alloc(4 + 4 + SALT_LEN + IV_LEN);
  MAGIC.copy(header, 0);
  header.writeUInt32BE(ITERATIONS, 4);
  salt.copy(header, 8);
  iv.copy(header, 8 + SALT_LEN);
  return Buffer.concat([header, encrypted, tag]);
}

function walkFiles(dir, ext) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, ext));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(ext)) {
      results.push(full);
    }
  }
  return results;
}

const pdfFiles = walkFiles(sourceRoot, '.pdf');
fs.mkdirSync(studyOutRoot, { recursive: true });

let newlyEncrypted = 0;
let skipped = 0;
let studyBytes = 0;

for (const srcFile of pdfFiles) {
  const rel = path.relative(sourceRoot, srcFile);
  const dstFile = path.join(studyOutRoot, `${rel}.enc`);
  fs.mkdirSync(path.dirname(dstFile), { recursive: true });
  if (fs.existsSync(dstFile)) {
    const srcStat = fs.statSync(srcFile);
    const dstStat = fs.statSync(dstFile);
    if (dstStat.size > 52 && dstStat.mtimeMs >= srcStat.mtimeMs) {
      studyBytes += dstStat.size;
      skipped += 1;
      continue;
    }
  }
  const plain = fs.readFileSync(srcFile);
  const enc = encryptBuffer(plain);
  fs.writeFileSync(dstFile, enc);
  studyBytes += enc.length;
  newlyEncrypted += 1;
}

const totalEncFiles = walkFiles(outRoot, '.pdf.enc');
const totalVaultBytes = totalEncFiles.reduce((acc, f) => acc + fs.statSync(f).size, 0);

fs.writeFileSync(
  vaultMetaPath,
  JSON.stringify(
    {
      version: 1,
      cipher: 'AES-256-GCM',
      kdf: 'PBKDF2-SHA256',
      iterations: ITERATIONS,
      saltHex: salt.toString('hex'),
      encryptedDocs: totalEncFiles.length,
    },
    null,
    2,
  ) + '\n',
);

console.log(
  `Study encryption done: ${pdfFiles.length} study PDFs (${newlyEncrypted} new, ${skipped} skipped, ${(studyBytes / (1024 * 1024)).toFixed(2)} MB). Total vault: ${totalEncFiles.length} encrypted PDFs (${(totalVaultBytes / (1024 * 1024)).toFixed(2)} MB).`,
);
