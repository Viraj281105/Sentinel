# sentinel-safety

The safety core of [Sentinel](https://github.com/Viraj281105/Sentinel), a Windows disk-space
tool for developers. It answers one question: **may this exact filesystem object be acted
upon?** Nothing in this crate changes the filesystem.

- Canonical Windows paths (`CanonicalPath`) and component-wise containment (`is_within`, never
  a string-prefix test).
- A protected-path set built from Windows known folders, plus fixed rules for Git data, SSH and
  cloud credentials, `.env` files, browser profiles, virtual disks and password databases.
- `Policy::validate` as the only way to get a `ValidatedTarget`, with identity revalidation
  (volume and file id) so a path swapped after the check is refused.

The rules are fuzzed against an independent oracle (`tests/fuzz.rs`). Windows only.

Licensed under the Apache License 2.0. Copyright 2026 Viraj Jadhao. See the repository's
[NOTICE](https://github.com/Viraj281105/Sentinel/blob/main/NOTICE) and
[TRADEMARKS.md](https://github.com/Viraj281105/Sentinel/blob/main/TRADEMARKS.md).
