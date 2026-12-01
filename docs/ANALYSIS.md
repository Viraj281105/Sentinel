# Static architecture analysis

Run on 2026-11-30 for the 0.1.0 release candidate with Archify Code Analysis (static: module graph,
coupling and per-function complexity; it does not run the code). The interactive workbenches are
generated locally and not committed (they are large and machine-specific); regenerate them with:

```powershell
$env:ARCHIFY_UPDATE_CHECK_DISABLED = '1'
node <archify>\bin\archify.mjs code-analysis prepare . --out docs\analysis --locale en --language rust
node <archify>\bin\archify.mjs code-analysis prepare . --out docs\analysis-frontend --locale en --language ts
```

## Rust workspace (86 files, adapter rust-syn)

0 errors, 5 warnings, 26 informational findings. Nothing blocks a release.

| Finding | Assessment |
|---|---|
| `query::run` (src-tauri/src/query.rs), cyclomatic complexity 34 over 217 lines | Maintenance signal. It is the read-only executor for structured queries; one branch per query kind and filter. Covered by tests; split per query kind after the release |
| `recognize` (crates/sentinel-devenv/src/lib.rs), complexity 32 over 216 lines | Maintenance signal. One branch per recognised toolchain; a table of recognisers would read better. After the release |
| `src-tauri/src/scans.rs`, 1,574 lines (threshold 1,500) | Analysis, saved tree, journal check and incremental update in one file. A candidate to split along those lines; not a defect |
| `sentinel-scanner` reached by 7 of the 13 other modules | Expected: it owns drive listing and the scan tree that every view builds on |
| `win::usn_other_handles` in `spikes/change-tracking`, nesting depth 6 | Throwaway spike code, not part of the product build |
| 5 "import cycles" | Rust `mod` declarations and `use crate::…` inside one crate (for example `lib.rs` ↔ `commands/*`). These are compile-time source links, not runtime import cycles; no action |
| 5 "internal leak" notes | Other crates import from submodules (`sentinel_scanner::scan::…`, `sentinel_safety::…`) rather than re-exports at the crate root. A style choice; re-exporting the public surface would narrow it |
| 18 informational complexity notes | Functions over the informational threshold; none above the warning thresholds other than those listed |

## Frontend (172 files, adapter typescript; tests and generated bindings excluded)

0 errors, 1 warning, 12 informational findings, no import cycles.

| Finding | Assessment |
|---|---|
| `src/components` holds 41% of the source lines (2,563 of 6,203, in 21 files) | Expected for a React app whose pages compose shared components; no single file stands out |
| 7 informational complexity notes, 4 "internal leak" notes | Below the warning thresholds; no action |

## Rerun after the interface redesign (2026-12-01)

Rust (79 files analysed): 0 errors, the same 5 warnings, 23 informational findings.
Frontend (178 files): 0 errors, 1 warning, 14 informational findings, no import cycles. The
warning is that `src/components` holds 45% of the analysed lines. A type-only cycle between
`src/lib` and `src/components`, introduced during the redesign, was found and removed.

## Decision

No refactoring in the release candidate. Changing working, tested code this late adds risk
for no user-visible gain; the three items above are recorded for after 0.1.0.
