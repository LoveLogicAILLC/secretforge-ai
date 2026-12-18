import { describe, expect, it } from 'vitest';

import { secretLiteralRange } from '../src/replacement-range';

/** Apply the narrowed range to `text` and return the edited source. */
function replaceSecret(text: string, secret: string, replacement: string): string {
  const start = text.indexOf(secret);
  expect(start).toBeGreaterThanOrEqual(0);
  const range = secretLiteralRange(text, start, start + secret.length);
  return text.slice(0, range.start) + replacement + text.slice(range.end);
}

// Assembled at runtime so no credential-shaped literal is committed.
const token = ['sk', 'live', ''].join('_') + 'Zq7'.repeat(10);
const env = 'process.env.STRIPE_API_KEY';

describe('secretLiteralRange', () => {
  it('takes the quotes with a bare provider token', () => {
    expect(replaceSecret(`const k = "${token}";`, token, env)).toBe(`const k = ${env};`);
    expect(replaceSecret(`const k = '${token}';`, token, env)).toBe(`const k = ${env};`);
    expect(replaceSecret('const k = `' + token + '`;', token, env)).toBe(`const k = ${env};`);
  });

  it('leaves an unquoted token alone', () => {
    expect(replaceSecret(`API_KEY=${token}`, token, env)).toBe(`API_KEY=${env}`);
  });

  it('does not eat mismatched or one-sided quotes', () => {
    expect(replaceSecret(`say("${token}')`, token, env)).toBe(`say("${env}')`);
    expect(replaceSecret(`say("${token};`, token, env)).toBe(`say("${env};`);
  });

  it('keeps the left-hand side of an assignment match', () => {
    const generic = `api_key: "${'Ab9'.repeat(8)}"`;
    expect(replaceSecret(`const c = { ${generic} };`, generic, env)).toBe(
      `const c = { api_key: ${env} };`
    );

    const quotedKey = `"client_secret": "${'Cd4'.repeat(8)}"`;
    expect(replaceSecret(`{ ${quotedKey} }`, quotedKey, env)).toBe(`{ "client_secret": ${env} }`);
  });

  it('handles an unquoted AWS secret assignment', () => {
    const assignment = `aws_secret_access_key = ${'Ef5/'.repeat(10)}`;
    expect(replaceSecret(assignment, assignment, env)).toBe(`aws_secret_access_key = ${env}`);
  });

  it('is a no-op for text that is neither quoted nor an assignment', () => {
    const range = secretLiteralRange('abc', 0, 3);
    expect(range).toEqual({ start: 0, end: 3 });
  });
});
