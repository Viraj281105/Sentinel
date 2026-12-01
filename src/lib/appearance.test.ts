import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import bootScript from "../../public/theme-boot.js?raw";
import {
  ACCENTS,
  DEFAULT_APPEARANCE,
  STORAGE_KEY,
  applyAppearance,
  initAppearance,
  parseAppearance,
  resolveAppearance,
  setAppearance,
  type SystemPreferences,
} from "./appearance";

const calm: SystemPreferences = { dark: true, reducedMotion: false, reducedTransparency: false };

/** Replace `matchMedia` (jsdom has none) with one that answers from `env` and can fire changes. */
function fakeMedia(env: SystemPreferences) {
  const listeners: (() => void)[] = [];
  const current = { ...env };
  const matches = (q: string) =>
    q.includes("color-scheme: dark")
      ? current.dark
      : q.includes("reduced-motion")
        ? current.reducedMotion
        : q.includes("reduced-transparency")
          ? current.reducedTransparency
          : false;
  vi.stubGlobal("matchMedia", (q: string) => ({
    get matches() {
      return matches(q);
    },
    addEventListener: (_: string, fn: () => void) => listeners.push(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.splice(listeners.indexOf(fn), 1),
  }));
  return (next: Partial<SystemPreferences>) => {
    Object.assign(current, next);
    [...listeners].forEach((l) => l());
  };
}

const attributes = () => {
  const { theme, accent, motion, transparency } = document.documentElement.dataset;
  return { theme, accent, motion, transparency, scheme: document.documentElement.style.colorScheme };
};

function clearRoot() {
  const root = document.documentElement;
  for (const a of ["data-theme", "data-accent", "data-motion", "data-transparency", "style"]) root.removeAttribute(a);
}

beforeEach(() => {
  localStorage.clear();
  clearRoot();
});
afterEach(() => vi.unstubAllGlobals());

describe("parseAppearance", () => {
  it("defaults to dark glass with the emerald accent", () => {
    expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    expect(DEFAULT_APPEARANCE).toEqual({ theme: "glass", accent: "emerald", reduceMotion: false, reduceTransparency: false });
  });

  it("keeps every valid field and replaces only the invalid ones", () => {
    expect(parseAppearance(JSON.stringify({ theme: "light", accent: "chartreuse", reduceMotion: true }))).toEqual({
      theme: "light",
      accent: "emerald",
      reduceMotion: true,
      reduceTransparency: false,
    });
  });

  it.each(["", "not json", "null", "[1,2]", '"light"'])("falls back to the default for %j", (raw) => {
    expect(parseAppearance(raw)).toEqual(DEFAULT_APPEARANCE);
  });
});

describe("resolveAppearance", () => {
  it("follows Windows only when asked to", () => {
    const light = { ...calm, dark: false };
    expect(resolveAppearance({ ...DEFAULT_APPEARANCE, theme: "system" }, light).theme).toBe("light");
    expect(resolveAppearance({ ...DEFAULT_APPEARANCE, theme: "system" }, calm).theme).toBe("glass");
    expect(resolveAppearance(DEFAULT_APPEARANCE, light).theme).toBe("glass");
    expect(resolveAppearance({ ...DEFAULT_APPEARANCE, theme: "light" }, calm).theme).toBe("light");
  });

  it("reduces motion and transparency when either Windows or the switch asks for it", () => {
    const asked = { ...DEFAULT_APPEARANCE, reduceMotion: true, reduceTransparency: true };
    expect(resolveAppearance(asked, calm)).toMatchObject({ motion: "reduced", transparency: "reduced" });
    const system = { ...calm, reducedMotion: true, reducedTransparency: true };
    expect(resolveAppearance(DEFAULT_APPEARANCE, system)).toMatchObject({ motion: "reduced", transparency: "reduced" });
    expect(resolveAppearance(DEFAULT_APPEARANCE, calm)).toMatchObject({ motion: "full", transparency: "full" });
  });
});

describe("the appearance in use", () => {
  it("is written to the root element, saved, and updated when Windows changes", () => {
    const change = fakeMedia(calm);
    const stop = initAppearance();
    expect(attributes()).toMatchObject({ theme: "glass", accent: "emerald", scheme: "dark" });

    setAppearance({ theme: "system", accent: "violet" });
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")).toMatchObject({ theme: "system", accent: "violet" });
    change({ dark: false });
    expect(attributes()).toMatchObject({ theme: "light", accent: "violet", scheme: "light" });
    change({ reducedMotion: true });
    expect(attributes().motion).toBe("reduced");
    stop();
  });

  it("still changes when storage cannot be written", () => {
    fakeMedia(calm);
    const stop = initAppearance();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    setAppearance({ theme: "light" });
    expect(attributes().theme).toBe("light");
    stop();
    vi.restoreAllMocks();
  });
});

// The boot script runs before any module, so it repeats the rules. This keeps the two the same.
describe("theme-boot.js", () => {
  const stored: (string | null)[] = [
    null,
    "garbage",
    ...(["glass", "light", "system", "neon"] as const).map((theme) => JSON.stringify({ theme })),
    ...ACCENTS.map((a) => JSON.stringify({ accent: a.id, reduceMotion: true })),
    JSON.stringify({ accent: "nope", reduceTransparency: true }),
  ];
  const environments: SystemPreferences[] = [
    calm,
    { dark: false, reducedMotion: true, reducedTransparency: false },
    { dark: false, reducedMotion: false, reducedTransparency: true },
  ];

  it("sets exactly what the app would set, for every stored value and system preference", () => {
    for (const env of environments) {
      for (const raw of stored) {
        fakeMedia(env);
        localStorage.clear();
        if (raw !== null) localStorage.setItem(STORAGE_KEY, raw);

        clearRoot();
        applyAppearance(document.documentElement, resolveAppearance(parseAppearance(raw), env));
        const expected = attributes();

        clearRoot();
        new Function(bootScript)();
        expect(attributes(), `${raw} ${JSON.stringify(env)}`).toEqual(expected);
      }
    }
  });

  it("survives storage and matchMedia being unavailable", () => {
    vi.stubGlobal("matchMedia", undefined);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    new Function(bootScript)();
    expect(attributes()).toMatchObject({ theme: "glass", accent: "emerald" });
    vi.restoreAllMocks();
  });

  it("is loaded by index.html before the app, and never inline (the CSP forbids inline scripts)", async () => {
    const html = (await import("../../index.html?raw")).default;
    expect(html.indexOf('<script src="/theme-boot.js"></script>')).toBeGreaterThan(-1);
    expect(html.indexOf("/theme-boot.js")).toBeLessThan(html.indexOf("/src/main.tsx"));
    expect(html).not.toMatch(/<script>(?!<\/script>)/);
  });
});
