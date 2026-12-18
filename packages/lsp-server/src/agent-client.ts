/**
 * Client for the SecretForge AI backend (Cloudflare Workers).
 *
 * Every method degrades gracefully: the LSP must keep detecting secrets and
 * offering local fixes even when the backend is unreachable.
 */

import { ValidationResult, ProvisionedSecret } from './types';

const REQUEST_TIMEOUT_MS = 10_000;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * Validates the configured endpoint before anything is sent to it.
 *
 * The endpoint arrives through LSP `initializationOptions`, which the editor
 * integration controls. `validateSecret` posts a detected credential to this
 * host, so the integration must never take the endpoint from a workspace, i.e.
 * from a cloned repository. The VS Code extension enforces that by declaring
 * `secretforge.apiUrl` and `secretforge.apiKey` with `"scope": "machine"`.
 *
 * This function enforces only the transport: https, or plain http for
 * loopback so `wrangler dev` still works. It does NOT restrict which https
 * host is trusted; that is the integration's job. Other editors must likewise
 * read the endpoint from user-level configuration only.
 */
export function assertSafeApiUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`SecretForge endpoint is not a valid URL: ${raw}`);
  }

  if (url.protocol === 'https:') {
    return url.origin + url.pathname.replace(/\/+$/, '');
  }

  if (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname)) {
    return url.origin + url.pathname.replace(/\/+$/, '');
  }

  throw new Error(
    `SecretForge endpoint must use https (got ${url.protocol}//${url.hostname}); ` +
      'plain http is allowed only for localhost'
  );
}

export class AgentClient {
  private readonly apiUrl: string;
  private readonly apiKey?: string;
  /** Set when the endpoint failed validation; no request is ever attempted. */
  private readonly rejectedReason?: string;

  constructor(apiUrl: string, apiKey?: string) {
    this.apiKey = apiKey;

    try {
      this.apiUrl = assertSafeApiUrl(apiUrl);
    } catch (error) {
      // Detection and the env-var fix are local, so a rejected endpoint
      // disables only the AI-backed calls rather than the whole server.
      this.apiUrl = '';
      this.rejectedReason = error instanceof Error ? error.message : String(error);
    }
  }

  /** Why the endpoint was rejected, if it was. */
  get unavailableReason(): string | undefined {
    return this.rejectedReason;
  }

  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.apiKey) {
      // The API accepts a JWT as `Authorization: Bearer` and a `sf_` API key
      // only as `X-API-Key` (middleware/auth.ts), so route by credential kind.
      if (this.apiKey.startsWith('sf_')) {
        headers['X-API-Key'] = this.apiKey;
      } else {
        headers['Authorization'] = `Bearer ${this.apiKey}`;
      }
    }
    return headers;
  }

  /** Turns a non-2xx response into an Error carrying whatever detail it gave. */
  private static async toError(response: Response): Promise<Error> {
    const detail = await response.text().catch(() => '');
    return new Error(`${response.status} ${response.statusText} ${detail}`.trim());
  }

  /** An aborted fetch surfaces as AbortError; report it as the timeout it is. */
  private static rethrow(error: unknown): never {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('SecretForge API request timed out');
    }
    throw error;
  }

  /**
   * Joins an internal API path onto the validated endpoint and refuses any
   * result that would leave the configured origin. Paths are fixed strings in
   * this class; dynamic segments are encoded by the caller.
   */
  private resolveTarget(path: string): string {
    if (!path.startsWith('/')) {
      throw new Error(`SecretForge API path must be absolute: ${path}`);
    }
    const base = new URL(this.apiUrl);
    const target = new URL(`${this.apiUrl}${path}`);
    if (target.origin !== base.origin) {
      throw new Error('SecretForge API request would leave the configured endpoint');
    }
    return target.toString();
  }

  private async request<T>(
    path: string,
    options: { method?: string; body?: unknown } = {}
  ): Promise<T> {
    if (this.rejectedReason) {
      throw new Error(this.rejectedReason);
    }

    const target = this.resolveTarget(path);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      // The host was validated by assertSafeApiUrl and resolveTarget pins every
      // request to that origin, so the URL is not attacker-controlled here.
      // nosemgrep: rules_lgpl_javascript_ssrf_rule-node-ssrf
      const response = await fetch(target, {
        method: options.method ?? 'GET',
        headers: this.buildHeaders(),
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller.signal,
        // A redirect would re-send the body (a detected secret) to another origin.
        redirect: 'error',
      });

      if (!response.ok) {
        throw await AgentClient.toError(response);
      }

      return (await response.json()) as T;
    } catch (error) {
      AgentClient.rethrow(error);
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Ask the backend to assess a detected credential. Falls back to generic
   * local advice when the backend cannot be reached.
   */
  async validateSecret(secret: string): Promise<ValidationResult> {
    try {
      return await this.request<ValidationResult>('/api/verification/validate-secret', {
        method: 'POST',
        body: { secret },
      });
    } catch {
      return {
        valid: false,
        score: 0,
        recommendations: [
          'Move this credential into an environment variable',
          'Rotate it — assume it is compromised once committed',
          'Purge it from git history before publishing the repository',
        ],
      };
    }
  }

  async provisionSecret(service: string, environment = 'development'): Promise<ProvisionedSecret> {
    const result = await this.request<{ secret: ProvisionedSecret }>('/api/secrets', {
      method: 'POST',
      body: { service, environment, userId: 'lsp-user' },
    });
    if (!result?.secret?.id) {
      throw new Error('SecretForge API returned no secret');
    }
    return result.secret;
  }

  async askAgent(agent: string, question: string): Promise<string> {
    const result = await this.request<{ answer?: string; result?: string }>(
      `/api/agent/${encodeURIComponent(agent)}`,
      {
        method: 'POST',
        body: { action: 'answer_query', payload: { question } },
      }
    );
    return result.answer ?? result.result ?? 'No response from agent.';
  }

  async isHealthy(): Promise<boolean> {
    try {
      const result = await this.request<{ status: string }>('/health');
      return result.status === 'healthy' || result.status === 'degraded';
    } catch {
      return false;
    }
  }
}
