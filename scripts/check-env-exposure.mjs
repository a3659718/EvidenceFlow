#!/usr/bin/env node
/**
 * Fails the build if a secret could reach the browser bundle or the repository.
 *
 * Covers docs/SECURITY.md T13 (key leakage) and the acceptance criterion S12.
 * This runs everywhere (pre-commit and CI) and needs no external tooling.
 */
import { readFileSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const ROOT = process.cwd();

const SCAN_DIRS = ['src', 'tests', 'scripts', 'supabase', '.github'];
const SCAN_FILES = ['.env.example', 'next.config.ts', 'package.json'];
const SCAN_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.sql',
  '.yml',
  '.yaml',
  '.example',
]);

/** Public variables that are safe by design. */
const PUBLIC_ALLOWLIST = new Set(['NEXT_PUBLIC_SUPABASE_ANON_KEY']);

const RULES = [
  {
    id: 'public-secret-name',
    // A NEXT_PUBLIC_ variable whose name says it holds a credential.
    pattern: /NEXT_PUBLIC_[A-Z0-9_]*(KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL)[A-Z0-9_]*/g,
    message:
      'NEXT_PUBLIC_ variables are inlined into client bundles and must never hold credentials.',
    allow: (match) => PUBLIC_ALLOWLIST.has(match),
  },
  {
    id: 'service-role-key',
    pattern: /SUPABASE_SERVICE_ROLE_KEY\s*[:=]\s*["'][^"'\s]+["']/g,
    message: 'A service role key appears to be hardcoded.',
  },
  {
    id: 'openai-key',
    pattern: /\bsk-[A-Za-z0-9_-]{16,}\b/g,
    message: 'An OpenAI-style API key appears to be hardcoded.',
  },
  {
    id: 'anthropic-key',
    pattern: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g,
    message: 'An Anthropic API key appears to be hardcoded.',
  },
  {
    id: 'jwt',
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    message: 'A JWT appears to be hardcoded.',
  },
  {
    id: 'private-key-block',
    pattern: /-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/g,
    message: 'A private key block is present.',
  },
];

/** Lines carrying this marker are reviewed exceptions. */
const IGNORE_MARKER = 'check-env-exposure:allow';

async function* walk(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return; // directory does not exist yet (e.g. supabase/ before M2)
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.git')) continue;
      yield* walk(full);
    } else if (SCAN_EXTENSIONS.has(path.extname(entry.name)) || entry.name.startsWith('.env')) {
      yield full;
    }
  }
}

async function collectFiles() {
  const files = [];
  for (const dir of SCAN_DIRS) {
    for await (const file of walk(path.join(ROOT, dir))) files.push(file);
  }
  for (const file of SCAN_FILES) {
    const full = path.join(ROOT, file);
    try {
      if ((await stat(full)).isFile()) files.push(full);
    } catch {
      /* optional file */
    }
  }
  return files;
}

const findings = [];

for (const file of await collectFiles()) {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, index) => {
    if (line.includes(IGNORE_MARKER)) return;
    for (const rule of RULES) {
      rule.pattern.lastIndex = 0;
      for (const match of line.matchAll(rule.pattern)) {
        if (rule.allow?.(match[0])) continue;
        findings.push({
          file: path.relative(ROOT, file),
          line: index + 1,
          rule: rule.id,
          message: rule.message,
          excerpt: match[0].slice(0, 24),
        });
      }
    }
  });
}

if (findings.length > 0) {
  console.error('\nSecret exposure check failed:\n');
  for (const f of findings) {
    console.error(`  ${f.file}:${f.line}  [${f.rule}] ${f.message}`);
    console.error(`      matched: ${f.excerpt}…`);
  }
  console.error(
    `\n${findings.length} finding(s). Move the value to a server-only environment variable, ` +
      `or mark a reviewed false positive with a "${IGNORE_MARKER}" comment.\n`,
  );
  process.exit(1);
}

console.log('Secret exposure check passed.');
