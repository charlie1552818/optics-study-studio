import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');

if (!fs.existsSync(distDir)) {
  console.error('dist/ not found. Run `npm run build` first.');
  process.exit(1);
}

const runRoot = (args) =>
  execFileSync('git', args, { cwd: rootDir, stdio: 'inherit' });

const worktreeDir = path.join(os.tmpdir(), `optics-study-ghpages-${Date.now()}`);

try {
  // Remove stale local gh-pages branch if present
  try {
    execFileSync('git', ['branch', '-D', 'gh-pages'], { cwd: rootDir, stdio: 'ignore' });
  } catch {
    // ignore
  }

  // Create orphan worktree INSIDE the same git object store so git reuses all
  // already-pushed encrypted PDF blobs from origin/main without re-uploading!
  runRoot(['worktree', 'add', '--orphan', '-b', 'gh-pages', worktreeDir]);

  // Copy dist/ contents into worktree
  for (const entry of fs.readdirSync(distDir)) {
    fs.cpSync(path.join(distDir, entry), path.join(worktreeDir, entry), { recursive: true });
  }

  const runWt = (args) =>
    execFileSync('git', args, { cwd: worktreeDir, stdio: 'inherit' });

  runWt(['add', '-A']);
  runWt(['commit', '-m', `Deploy Optics Study Studio (${new Date().toISOString().slice(0, 10)})`]);
  runWt(['push', '-f', '--progress', 'origin', 'gh-pages']);
  console.log('Successfully deployed dist/ to gh-pages using shared blob store.');
} finally {
  try {
    execFileSync('git', ['worktree', 'remove', '--force', worktreeDir], {
      cwd: rootDir,
      stdio: 'ignore',
    });
  } catch {
    // ignore
  }
  fs.rmSync(worktreeDir, { recursive: true, force: true });
}
