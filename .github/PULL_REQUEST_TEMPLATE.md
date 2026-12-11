## What this changes

## How it was checked

- [ ] `npm run typecheck`, `npm run lint`, `npm test`
- [ ] `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`
- [ ] For interface changes: checked in the running app (light and dark)
- [ ] For anything that removes files: the safety model still holds (docs/SAFETY_MODEL.md)
- [ ] CHANGELOG.md updated under `## [Unreleased]`

By opening this pull request you agree that your contribution is licensed under the Apache
License 2.0, as section 5 of the licence says.
