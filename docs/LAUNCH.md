# Launching Sentinel as a developer product

A checklist for turning the repository into a public, free, open-source product that developers
find, trust and install. Written 2026-12-11. Items marked **you** need the maintainer's account,
money or judgement; the rest is in the repository already or can be done in a branch.

## 1. Decide before anything is public

- [ ] **The name (you).** "Sentinel" is already Microsoft Sentinel (a large security product),
      HashiCorp Sentinel and Alibaba Sentinel. Searches will bury the project, and the name
      policy in TRADEMARKS.md is weak against prior users. A distinctive name (check GitHub,
      crates.io, winget, a `.dev` domain and a trademark search in one sitting) is cheapest to
      change now. Renaming touches the product name, identifier `dev.sentinel.app`, crate names
      and the winget id.
- [ ] **Phase 1 of the roadmap: cleanup that actually frees space.** Today everything goes to a
      14-day quarantine on the same drive, so "free up space" does not free space until the
      purge. Launch reviews will notice. Ship it, or say it plainly on the README and site.
- [ ] **Code signing (you).** Unsigned installers trigger SmartScreen, which loses many
      first-time users. Free for open source: [SignPath Foundation](https://signpath.org/)
      (apply with the public repository; signing is then a step in `release.yml`). Paid:
      Azure Trusted Signing or an OV certificate.

## 2. Repository

- [x] Apache-2.0 licence, NOTICE, TRADEMARKS.md, CONTRIBUTING.md, SECURITY.md, CHANGELOG.md
- [x] Issue forms, pull request template, CODEOWNERS, Dependabot
- [x] Tag-driven, gated release workflow with SBOMs, provenance and winget manifests (RELEASING.md)
- [ ] **(you)** Repository settings from RELEASING.md: environments `release` and `crates`,
      tag ruleset, branch protection, private vulnerability reporting (already on), and the
      crates.io trusted publisher
- [ ] **(you)** About box: description, website, topics (`windows`, `disk-space`,
      `developer-tools`, `tauri`, `rust`, `cleanup`), social preview image (1280×640)
- [ ] Enable Discussions for questions, keep Issues for bugs
- [ ] A `CODE_OF_CONDUCT.md` (Contributor Covenant) before inviting contributors
- [ ] Label a handful of `good first issue`s (plugin manifests for more tools are ideal)

## 3. The README is the landing page

- [ ] A 10-second GIF at the top: analyze a drive → Free up space → quarantine → restore.
      Record it from `npm run dev` (mock data, no personal paths) at 1280×820.
- [ ] Three screenshots (Overview, Storage breakdown, Projects), light and dark
- [ ] Install in one line, once published: `winget install VirajJadhao.Sentinel`
- [ ] A short "Why not WinDirStat / WizTree / TreeSize?" section: developer-aware categories,
      reversible cleanup, no admin, no telemetry, audit log
- [ ] Badges: CI, latest release, licence

## 4. First release

- [ ] Everything under "Before tagging a version" in RELEASING.md, including the upgrade from a
      "Sentinel"-published install and the tour in the real window
- [ ] Ship as `v0.1.0-beta.1` first (a pre-release) and ask a few developers to try it
- [ ] Then `v0.1.0`, and submit the winget manifests from the release

## 5. Announce (you)

Lead with what is different (reversible, developer-aware, no telemetry), show the GIF, be
honest about what is not done. Answer every comment in the first day.

- [ ] Show HN ("Show HN: Sentinel – find and safely reclaim disk space on Windows dev machines")
- [ ] Reddit: r/rust (the Rust and Tauri side), r/Windows, r/programming, r/opensource
- [ ] dev.to or a blog post: how the protected-path policy and quarantine work
- [ ] This Week in Rust (submit the crates or the post), Tauri's Discord showcase
- [ ] A simple site (GitHub Pages from `docs/` is enough) with the GIF and the install line

## 6. After launch

- [ ] Triage issues weekly; tag releases often and small
- [ ] Watch `cargo audit` / `npm audit` (CI runs them; Dependabot proposes updates)
- [ ] GitHub Sponsors if people ask how to support it
- [ ] Keep the promise in the README: no telemetry. Ask users instead (Discussions polls)
