# MuWeave DSH v11 Refocus (muweave-bundle)

## ADDED Requirements

### Requirement: Materialized bundle sync SHALL disable .pi/ and harness ingestion by default while preserving opt-in debug and explicit prune
`MuweaveCompileOptions` and `muweave-bundle sync` SHALL default `includeHarness` to `false` so neither `.pi/` files nor `harness.dsh_tool_artifact` entries are collected during normal creator workflows, while supporting explicit `--include-harness` and `--prune-harness` flags without mutating CAS media blobs or touching owner SQLite internals.

#### Scenario: Default bundle sync excludes harness artifacts and prune preserves CAS media
- **WHEN** `muweave-bundle sync` runs on a workspace containing `.pi/goals` and prior `harness.*` elements, first without flags and then with `--prune-harness`
- **THEN** default sync SHALL write `bindings.piIncludeWorkspace = false` and ingest zero new `harness.*` elements even if the previous manifest had `piIncludeWorkspace: true`, `--prune-harness` SHALL remove `harness.*` index entries while leaving CAS media files intact, and `--include-harness` SHALL continue to support explicit developer inspection

### Requirement: Media blob references SHALL track dominant tone provenance to prevent synthetic placeholder chart distortion
`MuweaveMediaBlobRefV1` SHALL include optional `toneSource?: "owner" | "digest_placeholder"` and `@yeisme/muweave-bundle/consumer` SHALL export `isDigestPlaceholderTone(blob)` so downstream charts (`C1`) distinguish real image tones from SHA-256 digest placeholders.

#### Scenario: Consumer detects both tagged and legacy digest-derived placeholder tones
- **WHEN** a bundle contains either a v11 `toneSource: "digest_placeholder"` blob or a legacy v10 blob whose `dominantTone` equals the deterministic SHA-256 fallback
- **THEN** `isDigestPlaceholderTone(blob)` SHALL return `true` in both cases and `compiler.ts` SHALL tag owner-supplied tones as `toneSource: "owner"`
