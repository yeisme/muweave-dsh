# Spatial Reference Canvas & Agent Asset References v10 (muweave-bundle)

## ADDED Requirements

### Requirement: MuweaveMediaBlobRefV1 SHALL support backward-compatible optional aspectRatio and dominantTone metadata
`@yeisme/muweave-bundle` SHALL add optional `aspectRatio?: number` (`[0.1, 10]`) and `dominantTone?: MuweaveOklchToneV1` (`l ∈ [0,1]`, `c ∈ [0,0.4]`, `h ∈ [0,360)`) to `MuweaveMediaBlobRefV1`, validated by `consumer.ts` when present. `compiler.ts` SHALL derive dimensions in pure TS (PNG/JPEG/WebP headers) and non-orange low-chroma tones during `muweave-bundle sync`, never reading upstream SQLite files.

#### Scenario: Pure TS header parsing populates aspectRatio and non-orange dominantTone without upstream SQLite access
- **WHEN** `putCasBlob` writes PNG (`IHDR`), JPEG (`SOF0/SOF1/SOF2`), or WebP (`VP8/VP8L/VP8X`) CAS bytes during `muweave-bundle sync`, or `normalizeEikonaPayload` processes candidates with numeric `width`/`height`
- **THEN** `MuweaveMediaBlobRefV1` SHALL record `width`, `height`, `aspectRatio` clamped to `[0.1, 10]`, and a deterministic OKLCH `dominantTone` with `c <= 0.05` and hue outside `[30, 80]`, deleting `.muweave/` followed by `muweave-bundle sync` SHALL rebuild them identically, and older v1 bundles omitting these fields SHALL remain valid in `@yeisme/muweave-bundle/consumer`

### Requirement: Browser-safe Agent Reference codec SHALL format and parse canonical muweave://element URIs fail-closed
`@yeisme/muweave-bundle` SHALL export pure browser-safe `agent-ref.ts` (zero Node imports, re-exported by `consumer.ts` and `index.ts`) with `formatAgentRefUri`, `formatAgentRefLine`, `formatAgentRefsClipboard` (default `[MuWeaveRef ...]` single/Markdown list bounded by `maxBytes`, plus `uri_only`), and `parseAgentRefUris`, failing closed on credentials or host paths and excluding raw prompts and media tokens.

#### Scenario: Structured and URI-only agent link exports reject unsafe payloads and enforce byte budgets
- **WHEN** `formatAgentRefsClipboard` formats single or multi-select `MuweaveAgentRefV1` items in `structured` or `uri_only` mode (default `maxBytes = 32768`), or receives an item containing a host absolute path or plaintext API key
- **THEN** clean items SHALL produce deterministic redacted `[MuWeaveRef uri=muweave://element/... owner=... ref=... digest=...]` Markdown (reporting `includedCount` and `truncatedCount`) or bare `muweave://element/...` URIs round-trippable through `parseAgentRefUris`, whereas credential or host-path inputs SHALL fail closed with `{ ok: false, code: 'unsafe_payload' }`

### Requirement: Host RPC bus SHALL serve batched media grants and sanitized reference resolution on /api/muweave-dsh/rpc
`@yeisme/dsh-muweave-core` SHALL add read-only `media.token.issue_batch` (64-item cap, `muweave/batch_limit_exceeded` above cap, returning `{ grants, missing }` over `GET /api/muweave-dsh/media`) and `bundle.refs.resolve` (up to 64 `muweave://element/...` URIs resolved strictly from `.muweave/`, redacted) exclusively on `POST /api/muweave-dsh/rpc`, never via `ctx.connection.rpc.handle`.

#### Scenario: Batch media token issuance enforces 64-item cap and isolates missing CAS digests
- **WHEN** a client calls `media.token.issue_batch` with 65 items, or with a mix of existing and absent SHA-256 CAS digests
- **THEN** the 65-item request SHALL fail with `muweave/batch_limit_exceeded`, while a valid batch `<= 64` SHALL return short-TTL grants for existing blobs (validating `isSha256Digest`, `MEDIA_MIME_TYPES`, `sec-fetch-site`, and CAS existence) and place absent digests into `missing` without failing the whole batch

### Requirement: MCP server SHALL expose 23 tools including muweave_ref_resolve and dynamic element resources without job.approve
`@yeisme/dsh-muweave-core/src/mcp/server.ts` SHALL add the 23rd read-only tool `muweave_ref_resolve` backed by `bundle.refs.resolve` with ZERO `job.approve` exposure, preserve all 12 static `muweave://*` resources, advertise `muweave://element/{elementId}` via `resources/templates/list`, and resolve dynamic `muweave://element/...` URIs in `resources/read` with full redaction.

#### Scenario: MCP client resolves copied Agent Links via muweave_ref_resolve and dynamic element resource reads
- **WHEN** an MCP client calls `tools/list`, `resources/templates/list`, `muweave_ref_resolve` with pasted `[MuWeaveRef uri=muweave://element/...]` text, and `resources/read` for `muweave://element/<id>?artifact=<artifactId>`
- **THEN** `tools/list` SHALL expose 23 tools with zero `job.approve`, `resources/templates/list` SHALL include `muweave://element/{elementId}`, and both `muweave_ref_resolve` and `resources/read` SHALL return sanitized `.muweave/` metadata (`sourceRef`, `digest`, `linkedShots`, `fourAxes`) with zero host paths, credentials, or raw prompts
