const DEFAULT_API_BASE = 'http://localhost:8787';

/** API endpoint: `SECRETFORGE_API` when set (as the README documents), else localhost. */
export function apiBase(): string {
  return (process.env.SECRETFORGE_API || DEFAULT_API_BASE).replace(/\/+$/, '');
}

/** Frameworks the `validate_security` tool advertises. */
export const VALIDATION_FRAMEWORKS = ['SOC2', 'GDPR', 'HIPAA', 'PCI_DSS'] as const;

export type ValidationFramework = (typeof VALIDATION_FRAMEWORKS)[number];

/**
 * Secret ids the API issues are UUIDs. Restricting ids to a plain token alphabet keeps them a
 * single, literal path segment: `encodeURIComponent` leaves `.` untouched, so without this an id
 * of `..` would collapse the path (`/api/secrets/../rotate` becomes `/api/rotate`).
 */
export const SECRET_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function secretUrl(secretId: string, action: string): URL {
  if (!SECRET_ID_PATTERN.test(secretId)) {
    throw new Error('Invalid secret id');
  }
  return new URL(`${apiBase()}/api/secrets/${encodeURIComponent(secretId)}/${action}`);
}

/** URL of the rotate endpoint for a secret. */
export function buildRotateUrl(secretId: string): URL {
  return secretUrl(secretId, 'rotate');
}

/**
 * Build the compliance-validation URL for a secret.
 *
 * The framework is set through URLSearchParams, so it cannot add query parameters. The tool
 * advertises `PCI_DSS`, but the API only accepts `PCI-DSS`, so that one value is mapped.
 */
export function buildValidateUrl(secretId: string, framework: ValidationFramework): URL {
  const url = secretUrl(secretId, 'validate');
  url.searchParams.set('framework', framework === 'PCI_DSS' ? 'PCI-DSS' : framework);
  return url;
}
