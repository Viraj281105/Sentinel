# Community plugins

Declarative cleanup types for tools Sentinel does not cover itself. Each file is a plugin
manifest (see [docs/PLUGIN_AUTHORING.md](../../docs/PLUGIN_AUTHORING.md)) that you can import in
Sentinel under Plugins. Sentinel shows what the file would do, and you approve it, before it is used.

## Rules for a contribution

1. One tool per file, named `<tool>.plugin.json`, with the id `community.<tool>`.
2. Name the exact child folders. Never `*` for a folder that holds anything but a cache.
3. Risk is `lowRisk` unless the contents cost real time or data to get back.
4. `onRemoval` must say what the person will notice and what is *not* stored in the folder.
5. A plugin cannot ask for immediate deletion: plugin items always go to quarantine first.
6. `cargo test -p sentinel-plugins --test community` must pass; it validates every file here.
7. Say in the pull request how you checked that the tool makes the folder again.

## Status

The two examples here were written from the documented layout of each app's data folder. They have
**not** been measured on a real machine by the maintainer, so treat them as examples until someone
records a check in the pull request that adds or changes them.
