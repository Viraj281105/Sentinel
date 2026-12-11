# ADR 0005: Apache-2.0, a name and logo policy, and a named publisher

Status: accepted, 2026-12-11. The maintainer chose Apache-2.0 with a trademark policy, credited
as "Viraj Jadhao (Viraj281105)".

## Context

Sentinel was MIT-licensed with "Sentinel" as the installer's publisher. Before a public launch
the maintainer wanted to stay open source and free, but with their name attached and stricter
protection of the project's identity.

## Decisions

- **Licence: Apache License 2.0** (LICENSE, verbatim). Compared with MIT it adds an explicit
  patent grant, requires changed files to say so, and requires redistributors to keep
  **NOTICE**, which names the author. Section 6 already says the licence grants no rights to
  the project's name or marks.
- **TRADEMARKS.md** says what that means in practice: unchanged builds may use the name;
  forks and modified builds must use their own name, identifier, icon and publisher.
  It is a policy, not a registered trademark, and not legal advice.
- **Publisher "Viraj Jadhao"** in the installer, `Cargo.toml`, `package.json` and winget
  metadata. Tauri derives the installer's registry key from the publisher, so
  `installer-hooks.nsh` also reads the old key (`Software\Sentinel\Sentinel`) to find an earlier
  install folder and removes it after installing (`src/installer.test.ts`).
- Code released before 2026-12-11 stays available under MIT to whoever received it.

## Consequences

- The upgrade path from a "Sentinel"-published install has to be checked once by hand before
  the first release (docs/RELEASING.md).
- "Sentinel" is a crowded name (Microsoft Sentinel, HashiCorp Sentinel and others), which
  weakens any claim to it. docs/LAUNCH.md recommends deciding on the final name before launch;
  if it changes, the policy simply applies to the new name.
