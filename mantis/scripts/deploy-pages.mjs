// Builds the web app and publishes it to GitHub Pages (the gh-pages branch):
//   npm run deploy:web   →  https://learn-mantis.github.io/mantis-webapp/
import { execSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const run = (cmd, opts = {}) => execSync(cmd, { stdio: 'inherit', ...opts });
const out = (cmd) => execSync(cmd).toString().trim();

run('node scripts/build-web.mjs', { env: { ...process.env, EXPO_BASE_URL: '/mantis-webapp' } });
const remote = out('git remote get-url origin');
const rev = out('git rev-parse --short HEAD');
const dir = mkdtempSync(join(tmpdir(), 'mantis-pages-'));
try {
  cpSync('dist', dir, { recursive: true });
  // One fresh commit each time: the branch only ever holds the current build.
  run('git init -q -b gh-pages', { cwd: dir });
  run('git config core.autocrlf false', { cwd: dir });
  run('git add -A', { cwd: dir });
  run(`git commit -q -m "Web app built from ${rev}"`, { cwd: dir });
  run(`git push -f "${remote}" gh-pages`, { cwd: dir });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
