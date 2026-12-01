# ADR 0001: Remove the AI assistant

Status: accepted, 2026-12-01 (maintainer's decision). Supersedes the Phase 8 AI policy
(`docs/AI_POLICY.md`, removed; in git history up to commit `8b6303e`).

## Context

Sentinel had an optional assistant that turned a typed question into a read-only search over a
saved analysis, using a model running on the same computer (Ollama). It required each person to
install Ollama, download a model and configure an address, and it had never been run against a
real model. The maintainer wants Sentinel to work as installed, with nothing to configure.

A hosted model with a key built into the app (for example Groq) was considered and rejected:

- A key shipped in a desktop program can be extracted by anyone who has the program; all users
  would share its limits, and abuse would be charged to the maintainer.
- Doing it safely needs a server run by the maintainer, with abuse protection and a privacy
  policy.
- It contradicts what Sentinel promises: nothing about the computer is sent anywhere.

## Decision

Remove the assistant: its page, settings, commands, the Ollama provider, the redactor and the
translation step. Keep the strict query schema as the `sentinel-query` crate, because the
read-only search behind "folders nothing has changed in" uses it. Searches people commonly want
are offered as ready-made one-click searches instead.

## Consequences

- Sentinel contains no network client. There is nothing to configure.
- No free-text questions.
- Settings rows the assistant saved in an existing database are left unused and harmless.
- Adding any model again needs a new decision and a threat-model review (the removed rows T6 to
  T8 and T22 describe what that review must cover).
