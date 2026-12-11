# sentinel-query

The strict query schema used by [Sentinel](https://github.com/Viraj281105/Sentinel) for
read-only questions over a saved disk analysis: folders or files by size, path text,
category and age.

Query text is treated as untrusted. It is accepted only if it is exactly one JSON object with
known fields, in range, with categories from a fixed vocabulary; anything else is an error.
Nothing is repaired, defaulted around or guessed.

Licensed under the Apache License 2.0. Copyright 2026 Viraj Jadhao. See the repository's
[NOTICE](https://github.com/Viraj281105/Sentinel/blob/main/NOTICE) and
[TRADEMARKS.md](https://github.com/Viraj281105/Sentinel/blob/main/TRADEMARKS.md).
