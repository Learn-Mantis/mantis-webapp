// Builds the web app into dist/. On Vercel the Supabase values are already set
// under the old site's NEXT_PUBLIC_ names, so accept either.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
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
  const html = readFileSync('dist/index.html', 'utf8').replace(/href="\/(manifest\.json|icons\/)/g, `href="${base}/$1`);
  writeFileSync('dist/index.html', html);
  const manifest = readFileSync('dist/manifest.json', 'utf8').replace(/"(id|start_url|scope|src|url)": "\//g, `"$1": "${base}/`);
  writeFileSync('dist/manifest.json', manifest);
}
// Static hosts show 404.html for unknown paths: make it the app, so deep links open.
copyFileSync('dist/index.html', 'dist/404.html');
writeFileSync('dist/.nojekyll', '');
