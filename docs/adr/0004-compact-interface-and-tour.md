# ADR 0004: A compact interface and a first-run tour

Status: accepted, 2026-12-11. The maintainer asked for less scrolling, much less text, more
icons and charts, and a guide for new users, and chose "tabs inside pages" over merging pages.

## Context

After ADR 0003 every page was one long column: Storage measured 3,098 px at 1280×820 and 657
visible words, Cleanup 1,585 px. Most of that was explanation that a returning user no longer
needs, shown in full every time.

## Decisions

**Keep the ten pages; split each into tabs.** Navigation stays as it was (people already know
where things are) but the sidebar groups the pages under *Disk*, *Developer* and *Records*.
Inside a page, `SectionTabs` (`src/components/ui.tsx`) renders only the chosen tab and remembers
it for the session. Tabs follow the WAI-ARIA tabs pattern (arrow keys, `aria-controls`).

**Numbers first.** A page opens with a `StatStrip` of up to four `StatTile`s, each an icon, a
label, one value and an optional hint.

**Explanations move into (i) tips.** `InfoTip` holds the long text behind a button beside a
heading (never inside it, so headings keep a clean accessible name). The text is always in the
accessibility tree through `aria-describedby`, so screen-reader users lose nothing. Safety
statements that decide what a person does next, such as "Nothing is removed without your
confirmation", stay visible.

**Charts follow the dataviz rules.** Category breakdowns use a thin segmented bar with five
named series in a fixed order plus "Other" in neutral, and meter lists; no donut. Series
colours are tokens per theme (`--s-series-1..5`). Every chart has a text equivalent.

**A tour on first start.** Eight steps (`src/components/Tour.tsx`) spotlight the sidebar groups
and key pages and move between pages as they go. It is a modal dialog: Escape or *Skip* ends
it, arrow keys move. It runs once (`localStorage`, `sentinel.tour.seen.v1`) and Settings →
About and the sidebar can replay it.

## Consequences

- Page heights at 1280×820 dropped to 820–951 px; Storage shows 280 words.
- A browser-only mock backend (`src/dev/mockBackend.ts`, loaded only in `vite dev` outside
  Tauri) makes the interface reviewable without Windows data. It is never in a build.
- Tests open tabs before asserting; `forgetTabs()` resets tab memory between tests.
- Not yet checked in the real window or with a screen reader.
