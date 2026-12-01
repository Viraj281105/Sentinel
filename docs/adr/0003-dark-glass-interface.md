# ADR 0003: The "Dark glass" interface

Status: accepted, 2026-12-01. The maintainer chose the direction ("Dark glass") from a
mock-up; the decisions below are how it was built.

## Context

The first release needed a modern interface with theme settings, better typography and clean
animation, without loosening the honesty constraints (ARCHITECTURE.md, section 5), the strict
Content Security Policy (`default-src 'self'`) or the rule that Sentinel uses no network. A
tool that waits in the notification area must also stay cheap when idle.

## Decisions

**Tokens, then primitives.** Colours are CSS variables switched by attributes on `<html>` and
exposed to Tailwind with `@theme inline` (`src/index.css`). Pages are built from
`src/components/ui.tsx`; they name neither a theme nor a palette colour.

**Themes.** Dark glass (default), Light and Follow Windows; five accents; switches for reduced
motion and reduced transparency, which are also on whenever Windows asks for them
(`prefers-reduced-motion`, `prefers-reduced-transparency`). The choice lives in
`localStorage`: it is per Windows account, harmless to lose and needs no backend. A small
classic script, `public/theme-boot.js`, applies it before the first paint (the CSP forbids
inline scripts). It repeats the rules of `src/lib/appearance.ts`, and a test keeps them equal.

**Contrast is tested, not eyeballed.** `src/styles.test.ts` composites each translucent
surface over the canvas and its glows and checks WCAG AA for every theme, accent and
transparency setting.

**"Frosted" without cost.** Panels are translucent over two still background glows. Real
`backdrop-filter` blur is used only where something is behind the surface (dialogs): blurring
a smooth gradient looks the same as not blurring it and costs GPU time while scrolling.

**Fonts.** Geist and Geist Mono (variable, upright only), from the npm packages
`@fontsource-variable/geist` and `@fontsource-variable/geist-mono` 5.3.0, SIL Open Font
License 1.1 (texts shipped in `public/licenses/`). Chosen for clear digits with tabular
figures and a matching monospace for the paths that fill this app. The files are bundled;
Vite is told never to inline a font, because the CSP refuses `data:` fonts. Scripts Geist
does not cover fall back to Segoe UI and Cascadia Mono.

**Motion with CSS only; no animation library.** Entrances, the sliding sidebar highlight,
dialogs, bars and the ring need only keyframes and transitions on `opacity` and `transform`
(and the ring's stroke). Nothing animates while idle: loading spinners and skeletons run only
while work is in progress. A library would add weight and a per-frame JavaScript cost for
effects the browser already does. **Numbers are never counted up**: the intermediate values
would be numbers Sentinel never measured.

**Charts show only real readings.**
- The used-space ring is the drive's capacity figures.
- The free-space trend needed the saved capacity readings, which no command returned, so a
  read-only command `drive_history` was added (last 30 days; no new permission). The line is
  spaced by time, has no filled area because its scale does not start at zero, prints both
  ends of the scale, offers the readings as a table, and is not drawn from fewer than two
  points.
- "Reclaimable space" is measured only when asked: it runs the read-only recovery planner at
  safe risk over the cleanup folders, which reads the disk, so it does not run at start-up.
  Until then it says "Not measured yet".

**Ready-made searches** replace the removed assistant (ADR 0001): fixed queries in
`src/lib/readySearches.json`, run by the existing `query_saved_analysis`. A Rust test checks
every one against the query schema and the real category list.

**Confirmation dialogs** are drawn by one `Dialog` primitive attached to `document.body`. It
keeps Tab inside itself and returns focus on closing (to the surrounding block when the button
that opened it is gone); where focus starts and what closes it stay with the caller. The
redesign itself changed nothing the safety flows say or do.

## Consequences

- No colour or surface class belongs in a page; add a token or a primitive instead.
- A new accent needs both theme variants, and the contrast test covers it automatically.
- About 150 KB of font files are embedded in the application.
- The window's own background colour and title-bar theme are Windows window settings, outside
  the web page; they are not set by this change.
