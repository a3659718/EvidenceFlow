/**
 * An in-memory stand-in for `next/headers`.
 *
 * The server suites call services directly, with no HTTP request around them,
 * so `cookies()` would throw. Stubbing it with a real jar is what lets the
 * integration tests drive the whole unlock mechanism — set a password, read
 * the cookie the service issued, present it on the next query — rather than
 * stopping at the service boundary and trusting the rest.
 *
 * Only the few methods the application uses are implemented; anything else
 * should fail loudly rather than quietly return undefined.
 */
const jar = new Map<string, string>();
const headerValues = new Map<string, string>([['user-agent', 'vitest']]);

/** Clears the jar between tests, as a new browser session would. */
export function __resetCookies(): void {
  jar.clear();
}

export function __getCookie(name: string): string | undefined {
  return jar.get(name);
}

export function __setHeader(name: string, value: string): void {
  headerValues.set(name.toLowerCase(), value);
}

interface SetOptions {
  maxAge?: number;
}

export function cookies(): Promise<{
  get(name: string): { name: string; value: string } | undefined;
  getAll(): { name: string; value: string }[];
  set(name: string, value: string, options?: SetOptions): void;
  delete(name: string): void;
}> {
  return Promise.resolve({
    get(name) {
      const value = jar.get(name);
      return value === undefined ? undefined : { name, value };
    },
    getAll() {
      return [...jar].map(([name, value]) => ({ name, value }));
    },
    set(name, value, options) {
      // An expired or emptied cookie is gone as far as the next request is
      // concerned, which is what the tests are asserting against.
      if (value === '' || options?.maxAge === 0) {
        jar.delete(name);
        return;
      }
      jar.set(name, value);
    },
    delete(name) {
      jar.delete(name);
    },
  });
}

export function headers(): Promise<Headers> {
  return Promise.resolve(new Headers(Object.fromEntries(headerValues)));
}
