/**
 * Pattern performance guard. The language server scans every open document on
 * each change, so a pattern with super-linear backtracking lets one long line
 * stall the whole editor. Inputs are generated at runtime, not committed.
 */

import { describe, it, expect } from 'vitest';

import { SECRET_PATTERNS, shouldReport } from '../src/patterns';

describe('SECRET_PATTERNS', () => {
  it.each([
    ['a long alphanumeric run', 'a'.repeat(60_000)],
    ['a long identifier-like run', 'api_key_'.repeat(8_000)],
    ['a long run of quotes', '"'.repeat(60_000)],
  ])('scans %s in linear-ish time', (_name, input) => {
    for (const { regex } of SECRET_PATTERNS) {
      regex.lastIndex = 0;
      const started = performance.now();
      input.match(new RegExp(regex.source, regex.flags));
      expect(performance.now() - started).toBeLessThan(250);
    }
  });

  it('still finds a keyed assignment preceded by an identifier prefix', () => {
    const generic = SECRET_PATTERNS.find((p) => p.type === 'Generic API Key');
    expect(generic).toBeDefined();
    const line = `const MY_SERVICE_API_KEY = "${'x'.repeat(24)}";`;
    const match = new RegExp(generic!.regex.source, generic!.regex.flags).exec(line);
    expect(match?.[1]).toBe('x'.repeat(24));
  });

  it('judges placeholders on the literal, not on the variable name', () => {
    const generic = SECRET_PATTERNS.find((p) => p.type === 'Generic API Key')!;
    const value = ['k9Zq', 'W3xT', 'p7Lm', 'R2vB', 'n8Yc', 'D4sH'].join('');
    const named = (name: string) =>
      new RegExp(generic.regex.source, generic.regex.flags).exec(`${name} = "${value}"`)!;

    // `todo` and `example` appear in the name, not in the credential.
    expect(shouldReport(generic, named('TODOIST_API_KEY'))).toBe(true);
    expect(shouldReport(generic, named('EXAMPLE_API_KEY'))).toBe(true);

    const placeholder = new RegExp(generic.regex.source, generic.regex.flags).exec(
      `API_KEY = "your-key-goes-here-1234"`
    )!;
    expect(shouldReport(generic, placeholder)).toBe(false);
  });

  it('catches secret_key style names as well as bare secret', () => {
    const generic = SECRET_PATTERNS.find((p) => p.type === 'Generic Secret')!;
    const value = ['k9Zq', 'W3xT', 'p7Lm', 'R2vB', 'n8Yc', 'D4sH'].join('');
    for (const name of ['secret', 'SECRET_KEY', 'client_secret', 'secretKey']) {
      const match = new RegExp(generic.regex.source, generic.regex.flags).exec(
        `${name} = "${value}"`
      );
      expect(match?.[1], name).toBe(value);
    }
  });

  it('matches the header of an encrypted private key', () => {
    const header = ['-----BEGIN ENCRYPTED', ' PRIVATE KEY-----'].join('');
    const pem = SECRET_PATTERNS.find((p) => p.type === 'Private Key')!;
    expect(new RegExp(pem.regex.source, pem.regex.flags).test(header)).toBe(true);
  });
});
