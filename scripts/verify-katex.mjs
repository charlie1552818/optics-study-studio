import fs from 'node:fs';
import path from 'node:path';
import katex from 'katex';

const root = process.cwd();
const dataset = JSON.parse(fs.readFileSync(path.join(root, 'public', 'mock-exams.json'), 'utf8'));
const catText = fs.readFileSync(path.join(root, 'src', 'data', 'pdfCatalog.generated.ts'), 'utf8');
const m = catText.match(/export const PDF_CATALOG: PdfCatalogDoc\[\] = (\[[\s\S]*?\]);/);
if (!m) {
  console.error('Could not parse PDF_CATALOG');
  process.exit(1);
}
const catalog = JSON.parse(m[1]);
const byId = Object.fromEntries(catalog.map((d) => [d.id, d]));

let formulas = 0;
let katexErrors = 0;
let missingFiles = 0;

for (const doc of catalog) {
  const rel = doc.pdfUrl.replace(/^\.\//, '');
  const full = path.join(root, 'public', rel);
  if (!fs.existsSync(full)) {
    console.error('MISSING ENC FILE:', doc.id, full);
    missingFiles++;
  }
}

for (const q of dataset.questions) {
  const texts = [
    q.title,
    q.stemMarkdown,
    q.answerMarkdown,
    ...q.options.map((o) => o.text),
    ...q.provenance.map((p) => p.whyRelevant),
  ];
  for (const t of texts) {
    const re = /\$\$([\s\S]*?)\$\$|\$([^$\n]+?)\$/g;
    let match;
    while ((match = re.exec(t)) !== null) {
      formulas++;
      const tex = match[1] !== undefined ? match[1] : match[2];
      const disp = match[1] !== undefined;
      try {
        katex.renderToString(tex, { displayMode: disp, throwOnError: true, strict: 'ignore' });
      } catch (err) {
        katexErrors++;
        console.error('KATEX ERR:', q.id, err.message, '| TEX:', tex.slice(0, 100));
      }
    }
  }
  for (const p of q.provenance) {
    const doc = byId[p.docId];
    if (!doc) {
      console.error('UNKNOWN DOC:', q.id, p.docId);
      missingFiles++;
    } else if (p.page < 1 || p.page > doc.pages) {
      console.error('PAGE OOB:', q.id, p.docId, p.page, doc.pages);
      missingFiles++;
    }
  }
}

console.log(
  `Verified ${dataset.questions.length} questions, ${formulas} KaTeX formulas (${katexErrors} errors), ${catalog.length} encrypted PDFs on disk (${missingFiles} missing/OOB).`,
);
if (katexErrors > 0 || missingFiles > 0) process.exit(1);
