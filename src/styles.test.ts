// WCAG AA contrast for every theme and accent, computed from the tokens in index.css. The
// surfaces are translucent, so each colour is checked against what it is really painted over:
// the canvas, the canvas under each background glow, and a panel on any of those.
import { describe, expect, it } from "vitest";
import css from "./index.css?raw";
import { ACCENTS } from "./lib/appearance";

type Rgb = [number, number, number];
type Rgba = [number, number, number, number];

function parseColour(v: string): Rgba {
  const hex = /^#([0-9a-f]{6})$/i.exec(v)?.[1];
  if (hex) {
    const n = parseInt(hex, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const m = /^rgb\((\d+) (\d+) (\d+)(?: \/ ([\d.]+))?\)$/.exec(v);
  if (!m) throw new Error(`not a colour this test understands: ${v}`);
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
}

/** The `--s-*` declarations of the rule with exactly this selector. */
function block(selector: string): Record<string, string> {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) =>
    (m[1] ?? "")
      .split(",")
      .map((s) => s.trim())
      .includes(selector),
  );
  if (rules.length === 0) throw new Error(`no rule for ${selector}`);
  const out: Record<string, string> = {};
  for (const r of rules) for (const d of (r[2] ?? "").matchAll(/--s-([\w-]+):\s*([^;]+);/g)) out[d[1] ?? ""] = (d[2] ?? "").trim();
  return out;
}

const over = ([r, g, b, a]: Rgba, [R, G, B]: Rgb): Rgb => [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a)];

function luminance([r, g, b]: Rgb): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const THEMES = ["glass", "light"] as const;
const cases = THEMES.flatMap((theme) =>
  ACCENTS.flatMap((a) => [false, true].map((solid) => ({ theme, accent: a.id, solid }))),
);

describe.each(cases)("$theme theme, $accent accent, reduced transparency $solid", ({ theme, accent, solid }) => {
  const tokens: Record<string, string> = {
    ...block(`:root`),
    ...(theme === "light" ? block(`:root[data-theme="light"]`) : {}),
    ...block(theme === "light" ? `:root[data-theme="light"][data-accent="${accent}"]` : `:root[data-accent="${accent}"]`),
    ...(solid
      ? block(theme === "light" ? `:root[data-theme="light"][data-transparency="reduced"]` : `:root[data-transparency="reduced"]`)
      : {}),
  };
  const c = (name: string): Rgba => {
    const v = tokens[name];
    if (v === undefined) throw new Error(`token --s-${name} is missing`);
    return parseColour(v);
  };
  const canvas = over(c("canvas"), [0, 0, 0]);
  const glowA = over(c("glow-a"), canvas);
  const backdrops = [canvas, glowA, over(c("glow-b"), canvas), over(c("glow-b"), glowA)];
  const panels = backdrops.map((b) => over(c("surface"), b));
  const insets = panels.map((p) => over(c("surface-2"), p));
  const raised = backdrops.map((b) => over(c("raised"), b));
  const rail = backdrops.map((b) => over(c("rail"), b));
  const everywhere = [...backdrops, ...panels, ...insets, ...raised, ...rail];
  const worst = (fg: string, bgs: Rgb[]) => Math.min(...bgs.map((bg) => contrast(over(c(fg), bg), bg)));

  it.each(["ink", "ink-2", "ink-3", "accent", "warn", "danger"])("%s text is readable on every surface", (name) => {
    expect(worst(name, everywhere)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ["accent", "accent-soft"],
    ["warn", "warn-soft"],
    ["danger", "danger-soft"],
    ["ink", "warn-soft"],
    ["ink", "accent-soft"],
    ["ink", "danger-soft"],
  ])("%s text is readable on %s", (fg, tint) => {
    expect(worst(fg, [...panels, ...insets, ...raised].map((p) => over(c(tint), p)))).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ["on-accent", "accent-fill"],
    ["on-accent", "accent-hover"],
    ["on-warn", "warn-fill"],
    ["on-warn", "warn-hover"],
  ])("%s on %s is readable", (fg, fill) => {
    expect(worst(fg, panels.map((p) => over(c(fill), p)))).toBeGreaterThanOrEqual(4.5);
  });

  // WCAG 1.4.11: control outlines, focus rings and chart marks need 3:1.
  it.each(["control", "accent", "neutral"])("%s outlines and marks stand out", (name) => {
    expect(worst(name, everywhere)).toBeGreaterThanOrEqual(3);
  });

  it.each(["accent", "warn"])("a %s meter stands out from its track", (name) => {
    expect(worst(name, panels.map((p) => over(c("track"), p)))).toBeGreaterThanOrEqual(3);
  });
});
