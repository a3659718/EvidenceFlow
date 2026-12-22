/**
 * Fails if any source file is being silently ignored by git.
 *
 * This exists because it happened. `.gitignore` carried `evidence/` — an
 * unanchored rule meant to stop real evidence being committed — and it also
 * matched `src/app/api/evidence/` and the project's evidence route. Those
 * files lived happily on the developer's machine, `git status` reported a
 * clean tree, every local test passed, and the repository simply did not
 * contain part of the application. CI was the only thing that noticed, and
 * only because it builds from a fresh checkout.
 *
 * A rule that protects you by deleting your work needs a guard of its own.
 */
import { execFileSync } from 'node:child_process';

/** Directories that hold code, fixtures or configuration — never data. */
const SOURCE_DIRS = ['src', 'tests', 'supabase', 'scripts', 'docs', '.github'];

/**
 * Paths that are ignored on purpose and are not source. Keep this empty if you
 * can: every entry is a place where the check can no longer help.
 */
const ALLOWED = [];

function ignoredPaths() {
  const output = execFileSync(
    'git',
    ['status', '--ignored=matching', '--porcelain', '--', ...SOURCE_DIRS],
    { encoding: 'utf8' },
  );

  return output
    .split('\n')
    .filter((line) => line.startsWith('!! '))
    .map((line) => line.slice(3).trim())
    .filter((path) => path && !ALLOWED.some((allowed) => path.startsWith(allowed)));
}

const offenders = ignoredPaths();

if (offenders.length > 0) {
  console.error('Source paths are being ignored by git:\n');
  for (const path of offenders) {
    let rule = '';
    try {
      rule = execFileSync('git', ['check-ignore', '-v', path], { encoding: 'utf8' }).trim();
    } catch {
      rule = '(could not determine the rule)';
    }
    console.error(`  ${path}\n    ${rule}`);
  }
  console.error(
    '\nThese files are not in the repository. A fresh checkout — CI, a colleague,' +
      '\na deployment — will not have them. Anchor the .gitignore rule to where the' +
      '\ndata actually lives (a leading "/" limits it to the repository root).',
  );
  process.exit(1);
}

console.log(`No ignored source paths under ${SOURCE_DIRS.join(', ')}.`);
