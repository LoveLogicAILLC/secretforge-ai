/**
 * Pattern performance guard. The language server scans every open document on
 * each change, so a pattern with super-linear backtracking lets one long line
 * stall the whole editor. Inputs are generated at runtime, not committed.
 */

import { describe, it, expect } from 'vitest';

import { SECRET_PATTERNS } from '../src/patterns';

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
});
