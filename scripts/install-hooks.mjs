#!/usr/bin/env node
/**
 * Point git at the tracked hooks directory.
 *
 * Runs from the `prepare` script so a fresh clone gets the pre-commit guard
 * without any extra dependency (no husky). Silently does nothing when there is
 * no git repository, e.g. in CI installs from a tarball.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

if (!existsSync(path.join(process.cwd(), '.git'))) {
  process.exit(0);
}

try {
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], {
    stdio: 'ignore',
  });

  // POSIX shells need the executable bit; a no-op on Windows.
  for (const file of readdirSync('.githooks')) {
    chmodSync(path.join('.githooks', file), 0o755);
  }

  console.log('Git hooks installed (core.hooksPath = .githooks).');
} catch {
  console.warn('Could not configure git hooks; skipping.');
}
