export interface OffsetRange {
  start: number;
  end: number;
}

const QUOTES = '"\'`';

/** Leading `name =` / `"name":` part of an assignment, which the generic patterns include. */
const ASSIGNMENT_PREFIX = /^["']?[A-Za-z0-9_-]*["']?\s*[:=]\s*/;

/**
 * Narrow a detected secret's span to the code a quick fix should replace: the string literal that
 * holds the secret, quotes included.
 *
 * Detection ranges are not the right edit range as they stand. Provider-prefixed keys match the
 * bare token, so replacing the range keeps the surrounding quotes and yields the string
 * `"process.env.X"` instead of an environment lookup. The generic and AWS-secret patterns match the
 * whole `name = "value"` assignment, so replacing the range would also delete the left-hand side.
 */
export function secretLiteralRange(text: string, start: number, end: number): OffsetRange {
  const prefix = ASSIGNMENT_PREFIX.exec(text.slice(start, end));
  if (prefix) {
    return { start: start + prefix[0].length, end };
  }

  const before = text[start - 1];
  if (before !== undefined && QUOTES.includes(before) && text[end] === before) {
    return { start: start - 1, end: end + 1 };
  }

  return { start, end };
}
