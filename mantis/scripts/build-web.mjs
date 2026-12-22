// Builds the web app into dist/. On Vercel the Supabase values are already set
// under the old site's NEXT_PUBLIC_ names, so accept either.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const env = { ...process.env };
const local = existsSync('.env.local') ? readFileSync('.env.local', 'utf8') : '';
for (const name of ['SUPABASE_URL', 'SUPABASE_ANON_KEY']) {
  const key = `EXPO_PUBLIC_${name}`;
  env[key] ||= process.env[`NEXT_PUBLIC_${name}`] ?? '';
  if (!env[key]) {
    delete env[key];
    if (!new RegExp(`^${key}=.+`, 'm').test(local)) {
      console.error(`Missing ${key} (or NEXT_PUBLIC_${name}).`);
      process.exit(1);
    }
  }
}
const { status } = spawnSync('npx expo export -p web --output-dir dist', { stdio: 'inherit', shell: true, env });
if (status) process.exit(status);

// Served under a sub-path (EXPO_BASE_URL=/mantis-webapp): files in public/ are
// copied as they are, so point their links there too.
const base = env.EXPO_BASE_URL ?? '';
if (base) {
  const html = readFileSync('dist/index.html', 'utf8').replace(/href="\/(manifest\.json|icons\/)/g, `href="${base}/$1`).replace("register('/sw.js')", `register('${base}/sw.js')`);
  writeFileSync('dist/index.html', html);
  const manifest = readFileSync('dist/manifest.json', 'utf8').replace(/"(id|start_url|scope|src|url)": "\//g, `"$1": "${base}/`);
  writeFileSync('dist/manifest.json', manifest);
}
// Everything the app needs to open offline: its code, and the fonts it uses.
const fonts = new Set([...readFileSync('src/app/_layout.tsx', 'utf8').matchAll(/\bGeist\w*_\d+\w+/g)].map((m) => m[0]));
const files = readdirSync('dist', { recursive: true })
  .map((f) => String(f).replaceAll('\\', '/'))
  .filter((f) => /^(_expo\/static|assets)\/.*\.\w+$/.test(f) && !f.endsWith('.map'))
  .filter((f) => !f.endsWith('.ttf') || fonts.has(f.split('/').pop().split('.')[0]))
  .sort();
const version = createHash('sha256').update(readFileSync('dist/index.html')).update(files.join()).digest('hex').slice(0, 12);
writeFileSync('dist/sw.js', readFileSync('dist/sw.js', 'utf8').replace('const FILES = []', `const FILES = ${JSON.stringify(files)}`).replace("const VERSION = 'dev'", `const VERSION = '${version}'`));
// Static hosts show 404.html for unknown paths: make it the app, so deep links open.
copyFileSync('dist/index.html', 'dist/404.html');
writeFileSync('dist/.nojekyll', '');
