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
  // Fetch remote gh-pages so we commit incrementally on top of existing encrypted PDF blobs
  let hasRemoteGhPages = false;
  try {
    execFileSync('git', ['fetch', 'origin', 'gh-pages:refs/remotes/origin/gh-pages'], {
      cwd: rootDir,
      stdio: 'ignore',
    });
    hasRemoteGhPages = true;
  } catch {
    hasRemoteGhPages = false;
  }

  try {
    execFileSync('git', ['branch', '-D', 'gh-pages'], { cwd: rootDir, stdio: 'ignore' });
  } catch {
    // ignore
  }

  if (hasRemoteGhPages) {
    runRoot(['worktree', 'add', '-b', 'gh-pages', worktreeDir, 'origin/gh-pages']);
    // Remove old files except .git and docs-enc (we sync docs-enc selectively to preserve mtimes/hashes)
    for (const entry of fs.readdirSync(worktreeDir)) {
      if (entry === '.git' || entry === 'docs-enc') continue;
      fs.rmSync(path.join(worktreeDir, entry), { recursive: true, force: true });
    }
    for (const entry of fs.readdirSync(distDir)) {
      if (entry === 'docs-enc') {
        // Only copy changed/new files in docs-enc
        const syncEnc = (srcD, dstD) => {
          fs.mkdirSync(dstD, { recursive: true });
          for (const e of fs.readdirSync(srcD, { withFileTypes: true })) {
            const sp = path.join(srcD, e.name);
            const dp = path.join(dstD, e.name);
            if (e.isDirectory()) {
              syncEnc(sp, dp);
            } else if (!fs.existsSync(dp) || fs.statSync(dp).size !== fs.statSync(sp).size) {
              fs.copyFileSync(sp, dp);
            }
          }
        };
        syncEnc(path.join(distDir, 'docs-enc'), path.join(worktreeDir, 'docs-enc'));
      } else {
        fs.cpSync(path.join(distDir, entry), path.join(worktreeDir, entry), { recursive: true });
      }
    }
  } else {
    runRoot(['worktree', 'add', '--orphan', '-b', 'gh-pages', worktreeDir]);
    for (const entry of fs.readdirSync(distDir)) {
      fs.cpSync(path.join(distDir, entry), path.join(worktreeDir, entry), { recursive: true });
    }
  }

  const runWt = (args) =>
    execFileSync('git', args, { cwd: worktreeDir, stdio: 'inherit' });

  runWt(['add', '-A']);
  const status = execFileSync('git', ['status', '--porcelain'], {
    cwd: worktreeDir,
    encoding: 'utf8',
  }).trim();
  if (!status) {
    console.log('No changes to deploy to gh-pages.');
  } else {
    runWt(['commit', '-m', `Deploy Optics Study Studio (${new Date().toISOString().slice(0, 10)})`]);
    runWt(['push', '--progress', 'origin', 'gh-pages']);
    console.log('Successfully deployed incremental delta to gh-pages.');
  }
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
