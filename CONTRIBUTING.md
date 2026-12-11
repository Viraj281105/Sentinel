# Contributing to Sentinel

Thanks for helping. Sentinel moves files on people's computers, so changes are held to the
safety model in [docs/SAFETY_MODEL.md](docs/SAFETY_MODEL.md) first and everything else second.

## Before you start

- For anything bigger than a small fix, open an issue first so we can agree on the approach.
- Security problems go through private reporting ([SECURITY.md](SECURITY.md)), never an issue.

## Working on it

Set-up and the full list of checks are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). For
interface work, `npm run dev` in a normal browser serves the app against a built-in mock
backend, so you can see every page without a Windows analysis.

Before opening a pull request, run what CI runs:

```powershell
npm run typecheck; npm run lint; npm test
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Add a line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md) for anything a user would
notice.

## Licence

Sentinel is under the [Apache License 2.0](LICENSE). By contributing you agree that your
contribution is licensed under it (section 5). Please do not use the Sentinel name or logo for
a fork; see [TRADEMARKS.md](TRADEMARKS.md).
