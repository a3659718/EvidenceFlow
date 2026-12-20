/**
 * Clears the end-to-end test's local database.
 *
 * The suite asserts on the seeded example project and then creates records of
 * its own, so it has to start from a known state. This only ever removes the
 * directory playwright.config.ts hands the test server.
 */
import { rm } from 'node:fs/promises';
import path from 'node:path';

const target = path.resolve(process.cwd(), '.evidenceflow', 'e2e');

await rm(target, { recursive: true, force: true });
console.log(`Cleared ${target}`);
