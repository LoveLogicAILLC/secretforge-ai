import { afterEach, describe, expect, it } from 'vitest';

import {
  SECRET_ID_PATTERN,
  VALIDATION_FRAMEWORKS,
  apiBase,
  buildRotateUrl,
  buildValidateUrl,
} from '../urls.js';

const UUID = '3f2b8c1e-9a47-4d65-8e0b-1c2d3e4f5a6b';

describe('secret id pattern', () => {
  it('accepts the UUIDs the API issues', () => {
    expect(SECRET_ID_PATTERN.test(UUID)).toBe(true);
  });

  it.each(['', '.', '..', '../admin', 'a/b', 'a?x=1', 'a#f', 'a b', 'a%2e', 'x'.repeat(129)])(
    'rejects %j',
    (id) => {
      expect(SECRET_ID_PATTERN.test(id)).toBe(false);
    }
  );
});

describe('buildValidateUrl', () => {
  it('builds the validation URL for a plain id', () => {
    const url = buildValidateUrl(UUID, 'SOC2');
    expect(url.origin).toBe('http://localhost:8787');
    expect(url.pathname).toBe(`/api/secrets/${UUID}/validate`);
    expect(url.searchParams.get('framework')).toBe('SOC2');
  });

  it('refuses ids that could rewrite the path or query', () => {
    for (const id of ['..', '.', '../../admin?x=1#frag']) {
      expect(() => buildValidateUrl(id, 'GDPR')).toThrow('Invalid secret id');
    }
  });

  it('maps the advertised PCI_DSS value to the API spelling', () => {
    expect(buildValidateUrl(UUID, 'PCI_DSS').searchParams.get('framework')).toBe('PCI-DSS');
  });

  it.each(VALIDATION_FRAMEWORKS.filter((f) => f !== 'PCI_DSS'))(
    'passes %s through',
    (framework) => {
      expect(buildValidateUrl(UUID, framework).searchParams.get('framework')).toBe(framework);
    }
  );
});

describe('buildRotateUrl', () => {
  it('builds the rotate URL', () => {
    const url = buildRotateUrl(UUID);
    expect(url.origin).toBe('http://localhost:8787');
    expect(url.pathname).toBe(`/api/secrets/${UUID}/rotate`);
  });

  it('refuses a dot-segment id that would collapse to /api/rotate', () => {
    expect(() => buildRotateUrl('..')).toThrow('Invalid secret id');
  });
});

describe('API base', () => {
  const original = process.env.SECRETFORGE_API;
  afterEach(() => {
    if (original === undefined) delete process.env.SECRETFORGE_API;
    else process.env.SECRETFORGE_API = original;
  });

  it('defaults to localhost', () => {
    delete process.env.SECRETFORGE_API;
    expect(apiBase()).toBe('http://localhost:8787');
  });

  it('honors SECRETFORGE_API, as the README documents, and drops trailing slashes', () => {
    process.env.SECRETFORGE_API = 'https://api.example.com//';
    expect(apiBase()).toBe('https://api.example.com');
    expect(buildRotateUrl(UUID).origin).toBe('https://api.example.com');
  });
});
