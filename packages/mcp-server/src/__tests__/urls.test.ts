import { describe, expect, it } from 'vitest';

import { VALIDATION_FRAMEWORKS, buildValidateUrl } from '../urls.js';

describe('buildValidateUrl', () => {
  it('builds the validation URL for a plain id', () => {
    const url = buildValidateUrl('sec_123', 'SOC2');
    expect(url.origin).toBe('http://localhost:8787');
    expect(url.pathname).toBe('/api/secrets/sec_123/validate');
    expect(url.searchParams.get('framework')).toBe('SOC2');
  });

  it('keeps a hostile id inside a single path segment', () => {
    const url = buildValidateUrl('../../admin?x=1#frag', 'GDPR');
    expect(url.origin).toBe('http://localhost:8787');
    expect(url.pathname).toBe('/api/secrets/..%2F..%2Fadmin%3Fx%3D1%23frag/validate');
    expect([...url.searchParams.keys()]).toEqual(['framework']);
  });

  it('maps the advertised PCI_DSS value to the API spelling', () => {
    expect(buildValidateUrl('sec_1', 'PCI_DSS').searchParams.get('framework')).toBe('PCI-DSS');
  });

  it.each(VALIDATION_FRAMEWORKS.filter((f) => f !== 'PCI_DSS'))(
    'passes %s through',
    (framework) => {
      expect(buildValidateUrl('sec_1', framework).searchParams.get('framework')).toBe(framework);
    }
  );
});
