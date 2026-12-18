const API_BASE = 'http://localhost:8787';

/** Frameworks the `validate_security` tool advertises. */
export const VALIDATION_FRAMEWORKS = ['SOC2', 'GDPR', 'HIPAA', 'PCI_DSS'] as const;

export type ValidationFramework = (typeof VALIDATION_FRAMEWORKS)[number];

/**
 * Build the compliance-validation URL for a secret.
 *
 * The secret id is encoded as a single path segment and the framework is set through
 * URLSearchParams, so neither can alter the path or add query parameters. The tool advertises
 * `PCI_DSS`, but the API only accepts `PCI-DSS`, so that one value is mapped.
 */
export function buildValidateUrl(secretId: string, framework: ValidationFramework): URL {
  const url = new URL(`${API_BASE}/api/secrets/${encodeURIComponent(secretId)}/validate`);
  url.searchParams.set('framework', framework === 'PCI_DSS' ? 'PCI-DSS' : framework);
  return url;
}
