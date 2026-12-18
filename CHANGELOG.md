# Changelog

All notable changes to this repository are documented in this file.

## Unreleased

### Added

- `@secretforge/lsp-server`: a Language Server Protocol server that detects hard-coded secrets in
  any LSP-capable editor (diagnostics, quick fixes, hover, env-var completion), plus the
  `secretforge-ai` VS Code extension that bundles it.
- `AGENTS.md`: a short guide to this repository's rules for AI agents and contributors.
- `NPM_PUBLISHING_GUIDE.md` and `CLOUDFLARE_SETUP.md`: publishing and Cloudflare deployment guides,
  verified against the current code.
- npm metadata (description, keywords, license, repository, `files`) and a regular `LICENSE` file for
  `@secretforge/shared`, `@secretforge/cli` and `@secretforge/mcp-server`. `@secretforge/shared` is a
  runtime dependency of the CLI, so it must be published first.

### Changed

- **Breaking:** the CLI now requires Node.js `>=22.12.0` (`commander@15`). `ora@9` requires
  Node.js 20 or newer. The README and `WARP.md` prerequisites were updated to match.
- CLI dependency upgrades: `commander` `^12.0.0` to `^15.0.0`, `ora` `^8.0.1` to `^9.4.1`,
  `vitest` and `@vitest/coverage-v8` `^1.0.0` to `^4.1.0`. `inquirer@13` ships its own types, so
  `@types/inquirer` is not needed.
- `@secretforge/shield-action`: `@anthropic-ai/sdk` `^0.80.0` to `^0.128.0`.
- The CLI's `init` command uses the `select` prompt type for the environment choice
  (the `list` type was renamed in `inquirer@13`).

### Fixed

- `secretforge request` and the `init` provisioning flow validate the API response, report HTTP
  failures, and stop the spinner on error. They no longer write the API's `[ENCRYPTED]`
  placeholder into `.env.local` as if it were a credential.
- `.env.local` is the file the provisioned key is written to; the success message now says so.
- The MCP server's `create_secret` tool reads the new secret's ID from `response.secret.id`; it
  previously reported `undefined`. HTTP failures are now surfaced.
- The MCP server's `search_documentation` and `validate_security` tools now validate their input
  with Zod. `validate_security` builds its request URL with an encoded path segment and `URLSearchParams` (a crafted secret id or framework could
  previously rewrite the path or add query parameters), and maps the advertised `PCI_DSS` value to
  the API's `PCI-DSS`, which previously always returned HTTP 400.
  Secret ids are restricted to a plain token alphabet (the API issues UUIDs), so an id of `..` can no
  longer collapse the request path.
- The language server's "Replace with process.env.X" and "Provision a managed key" quick fixes replace
  the whole string literal. They previously replaced only the matched span, which left the quotes
  around provider keys (producing the string `"process.env.X"`) and deleted the left-hand side of
  `name = "value"` matches.
- The VS Code extension registers its three commands even when the language server bundle is missing
  (they now explain the problem instead of failing with "command not found"), and scans `*.env`
  files such as `prod.env` that "Scan workspace" already opened.
- `pnpm deploy` is a pnpm built-in and fails for the API package; the docs now use
  `pnpm run deploy`.
- `@secretforge/api` compiles again (25 TypeScript errors). Handlers read request bodies through a
  new `getValidated(c, schema)` helper typed by the route's Zod schema, `:id` path parameters go
  through `requireParam`, the CORS preflight returns `c.body(null, 204)`, and `SecretAgent` uses the
  `agents` `state` property with an explicit state type instead of the removed `getState()`.
- `@secretforge/web` builds again: the landing page imported `lucide-react` and `@/components/ui/*`
  files that were never committed. Added `lucide-react`, the `tailwindcss-animate` plugin the
  Tailwind config already required, and small dependency-free `Badge`, `Button`, `Card` and `Input`
  components. The `Github` brand icon (removed in `lucide-react` 1.x) was replaced by `GitBranch`.
- `@secretforge/shield-action`'s test script no longer fails when there are no test files.
- `@secretforge/lsp-server`: the Generic API Key pattern no longer backtracks quadratically on long
  alphanumeric runs (a single 40k-character line stalled the server for about 2 seconds); a test
  generates such inputs at runtime and fails on the old pattern. The client now sends `sf_` API keys
  as `X-API-Key`, the only header the API accepts them in, and other credentials as a Bearer token.
- `@secretforge/lsp-server`: requests no longer follow redirects (a 307/308 would re-send a detected
  secret to another origin), a provisioning response without a secret is rejected before the file is
  edited, and the placeholder filter judges the literal rather than the variable name, so
  `TODOIST_API_KEY = "..."` is no longer dropped. The package now ships its `LICENSE` and a
  `repository` entry.
- `@secretforge/mcp-server`: the `secretforge-mcp` binary has a `#!/usr/bin/env node` shebang so a
  global install runs, and the `validate_security` framework list is defined once.
- `@secretforge/api`: rotating a generated secret with a caller-supplied `value` now marks it
  `imported` (KV and D1). Previously it stayed `generated`, so a later rotation without a value
  passed the guard and overwrote the real credential with a random one.
- `@secretforge/mcp-server`: `rotate_secret` sends the JSON body the API requires and reports a
  rejected request instead of "rotated successfully"; `validate_security` and `search_documentation`
  throw on HTTP errors; the `SECRETFORGE_API` endpoint override the README documents now works.
- `@secretforge/lsp-server`: no "Replace with process.env" action is offered for a private key (its
  diagnostic covers only the BEGIN line), "Provision" is only offered when the service is known,
  `ENCRYPTED PRIVATE KEY` headers and `secret_key` style names are detected, a provisioning edit the
  editor did not apply is reported as a failure, and the rotate command no longer claims a rotation
  it did not perform. The package no longer exposes a `main` entry that would start the stdio
  server on import.
- `@secretforge/vscode-extension`: restarts are serialized so two servers cannot run at once, a
  failed start no longer prevents the commands from registering, and "Scan workspace" says when it
  stopped at its 200-file limit.
- Docs: the root README deploys with `pnpm --filter @secretforge/api run deploy`, and
  `CLOUDFLARE_SETUP.md` says which wrangler file is read and that `ANTHROPIC_API_KEY` is unused.
- `secretforge request` reports a non-JSON provisioning response as an invalid response and only
  reports success once `.env.local` has been written.

### Security

- `@secretforge/api` is marked `"private": true` so the Cloudflare Worker cannot be published to npm
  by accident; it is deployed with `wrangler`.

### Known limitations

- `@secretforge/lsp-server`'s `validateSecret` and `askAgent` call `/api/verification/validate-secret`
  and `/api/agent/<name>`, which the API does not implement (it has `GET /api/secrets/:id/validate`
  and the SSE `POST /api/agent/chat`). `validateSecret` falls back to local advice; `askAgent` reports
  the failure to the user. The backend contract still needs to be agreed. The VS Code extension build does not yet bundle the
  language server into `server/`, so it runs from a monorepo checkout only.
- The legacy `secretforge` binary (`packages/cli/src/index.ts`: `chat`, `request`, `rotate`,
  `list`) does not send credentials, so against the authenticated API its provisioning commands
  fail with an HTTP 401 until CLI authentication is added. The `sf` binary (`init`, `add`, `list`,
  `inject`, `export`, `scan`, `hook`) works against the local vault and is unaffected.
