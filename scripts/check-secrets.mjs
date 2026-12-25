// Local, read-only preflight. Report paths and object IDs only, never matching lines.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync } from 'node:fs';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}
const results = new Set();
const denied = /(?:^|\/)(?:\.env(?:\..+)?|[^/]*\.pem|[^/]*\.sqlite(?:3)?|[^/]*\.db)$/i;
function inspect(path, data, location) {
  if (denied.test(path) && !/^(?:.*\/)?\.env\.example$/.test(path)) results.add(location);
  const text = data
    .replaceAll('postgresql://USER:PASSWORD@HOST', '')
    .replaceAll('replace-with-a-long-random-secret', '');
  const key =
    /npg_[a-z0-9_-]{9,}|AIza[a-z0-9_-]{34,}|\bAQ\.[a-z0-9_-]{30,}|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|(?:ghp_|github_pat_|ev_)[a-z0-9_-]{15,}|postgres(?:ql)?:\/\/[^\s:@]+:[^\s@]+@|(?:GOOGLE_API_KEY|GEMINI_API_KEY|SARVAM_API_KEY|JWT_SECRET)[ \t]*=[ \t]*['"]?[a-z0-9_-]{20,}/i;
  if (key.test(text)) results.add(location);
}
try {
  const revisions = git('rev-list', '--all').trim().split('\n').filter(Boolean);
  const seen = new Set();
  // Include previous versions of deleted files and the current index.
  for (const revision of [...revisions, null]) {
    const files = revision ? git('ls-tree', '-rz', revision) : git('ls-files', '-s', '-z');
    for (const record of files.split('\0').filter(Boolean)) {
      const [meta, ...parts] = record.split('\t');
      const path = parts.join('\t');
      const object = meta.split(' ')[revision ? 2 : 1];
      if (meta.startsWith('160000 ') || seen.has(object + ':' + path)) continue;
      seen.add(object + ':' + path);
      inspect(path, git('cat-file', 'blob', object), (revision?.slice(0, 7) ?? 'index') + ' ' + path);
    }
  }
  // Never open ignored local credentials, the dataset, or reports. Don't follow symlinks.
  for (const file of git('ls-files', '--cached', '--others', '--exclude-standard', '-z').split('\0')) {
    if (file && existsSync(file) && lstatSync(file).isFile())
      inspect(file, readFileSync(file, 'utf8'), 'working tree ' + file);
  }
  if (results.size) {
    console.error('Review possible credentials or private files before publishing.');
    for (const location of results) console.error(location);
    process.exitCode = 1;
  } else {
    console.log(
      'No configured credential patterns found. Checked working tree, index and %d reachable commits.',
      revisions.length,
    );
  }
  if (git('rev-parse', '--is-shallow-repository').trim() === 'true')
    console.warn('Shallow clone. Only available history was checked.');
} catch {
  console.error('Credential scan incomplete. Run inside the repository root with Git installed.');
  process.exitCode = 2;
}
