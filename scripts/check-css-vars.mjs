import fs from 'node:fs';
import path from 'node:path';

const stylesDir = path.resolve(process.cwd(), 'src/styles');
const cssFiles = fs
  .readdirSync(stylesDir)
  .filter((f) => f.endsWith('.css'))
  .map((f) => path.join(stylesDir, f));

const definedVars = new Set();
const usages = [];

const defRe = /(--[a-zA-Z0-9_-]+)\s*:/g;
const varRe = /var\(\s*(--[a-zA-Z0-9_-]+)/g;

for (const file of cssFiles) {
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;
    while ((m = defRe.exec(line)) !== null) {
      definedVars.add(m[1]);
    }
    while ((m = varRe.exec(line)) !== null) {
      usages.push({ file: path.relative(process.cwd(), file), line: i + 1, name: m[1] });
    }
  }
}

const missing = usages.filter((u) => !definedVars.has(u.name));
if (missing.length > 0) {
  console.error(`CSS variable guard failed: ${missing.length} undefined var() reference(s):`);
  for (const m of missing) {
    console.error(`  ${m.file}:${m.line} -> ${m.name}`);
  }
  process.exit(1);
}

console.log(`CSS variable guard passed: ${usages.length} var() references, all defined (${definedVars.size} tokens).`);
