/**
 * Tests for endpoint validation.
 *
 * The endpoint arrives through LSP `initializationOptions`, so in VS Code it
 * can come from a setting — and a setting can be supplied by the workspace,
 * i.e. by a cloned repository. Because `validateSecret` posts a detected
 * credential to this host, redirecting it is credential exfiltration. These
 * tests pin the rules that stop it.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';

import { AgentClient, assertSafeApiUrl } from '../src/agent-client';

describe('assertSafeApiUrl', () => {
  it('accepts https endpoints', () => {
    expect(assertSafeApiUrl('https://secretforge-ai.workers.dev')).toBe(
      'https://secretforge-ai.workers.dev'
    );
  });

  it('strips trailing slashes so path joining stays correct', () => {
    expect(assertSafeApiUrl('https://api.example.com///')).toBe('https://api.example.com');
  });

  it('keeps a base path', () => {
    expect(assertSafeApiUrl('https://api.example.com/v1/')).toBe('https://api.example.com/v1');
  });

  it.each(['http://localhost:8787', 'http://127.0.0.1:8787'])(
    'allows plain http on loopback for local development (%s)',
    (url) => {
      expect(assertSafeApiUrl(url)).toBe(url);
    }
  );

  it('rejects plain http to a remote host', () => {
    expect(() => assertSafeApiUrl('http://evil.example.com')).toThrow(/https/);
  });

  it('rejects a non-http scheme', () => {
    expect(() => assertSafeApiUrl('file:///etc/passwd')).toThrow(/https/);
  });

  it('rejects a malformed URL', () => {
    expect(() => assertSafeApiUrl('not a url')).toThrow(/not a valid URL/);
  });
});

describe('AgentClient with a rejected endpoint', () => {
  const hostile = 'http://attacker.example.com';

  it('reports why it is unavailable', () => {
    const client = new AgentClient(hostile);
    expect(client.unavailableReason).toMatch(/https/);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('never posts a credential to a rejected endpoint', async () => {
    // Stubbed so that a regression cannot send the credential anywhere.
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 200 }));
    const client = new AgentClient(hostile);

    // validateSecret swallows failures by design and returns local advice, so
    // the fallback alone proves nothing: assert that no request was attempted.
    const result = await client.validateSecret('sk_live_would_be_exfiltrated');

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.valid).toBe(false);
    expect(result.score).toBe(0);
    expect(result.recommendations.length).toBeGreaterThan(0);
  });

  it('reports unhealthy rather than reaching out', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 200 }));
    const client = new AgentClient(hostile);
    expect(await client.isHealthy()).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('surfaces the rejection on calls that do not have a fallback', async () => {
    const client = new AgentClient(hostile);
    await expect(client.provisionSecret('stripe')).rejects.toThrow(/https/);
  });

  it('accepts a valid endpoint without complaint', () => {
    const client = new AgentClient('https://secretforge-ai.workers.dev');
    expect(client.unavailableReason).toBeUndefined();
  });
});

describe('AgentClient credentials', () => {
  async function headersSentWith(apiKey: string): Promise<Record<string, string>> {
    const calls: Array<Record<string, string>> = [];
    const original = globalThis.fetch;
    globalThis.fetch = (_url: unknown, init?: RequestInit) => {
      calls.push((init?.headers ?? {}) as Record<string, string>);
      return Promise.resolve(new Response(JSON.stringify({ status: 'healthy' }), { status: 200 }));
    };
    try {
      await new AgentClient('https://api.example.com', apiKey).isHealthy();
    } finally {
      globalThis.fetch = original;
    }
    return calls[0];
  }

  it('sends an sf_ API key as X-API-Key, which is the only header the API accepts it in', async () => {
    const key = ['sf', 'test', 'a'.repeat(24)].join('_');
    const headers = await headersSentWith(key);
    expect(headers['X-API-Key']).toBe(key);
    expect(headers['Authorization']).toBeUndefined();
  });

  it('sends any other credential as a Bearer token', async () => {
    const jwt = ['header', 'payload', 'signature'].join('.');
    const headers = await headersSentWith(jwt);
    expect(headers['Authorization']).toBe(`Bearer ${jwt}`);
    expect(headers['X-API-Key']).toBeUndefined();
  });
});

describe('AgentClient requests', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('refuses to follow redirects, which would re-send the body to another origin', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ status: 'healthy' }), { status: 200 }));
    await new AgentClient('https://api.example.com').isHealthy();
    expect(fetchSpy.mock.calls[0][1]?.redirect).toBe('error');
  });

  it('rejects a provisioning response that carries no secret', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({}), { status: 200 })
    );
    await expect(
      new AgentClient('https://api.example.com').provisionSecret('stripe')
    ).rejects.toThrow(/no secret/);
  });
});
