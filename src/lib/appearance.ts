// How the app looks: theme, accent colour and the two comfort switches. Kept per Windows
// account in the webview's localStorage; nothing about it reaches the backend.
//
// `public/theme-boot.js` applies the same rules before the first paint, so there is no flash
// of the wrong theme. A test (appearance.test.ts) keeps the two the same.
import { invoke } from "@tauri-apps/api/core";
import { useSyncExternalStore } from "react";

export type Theme = "glass" | "light" | "system";
export type Accent = "emerald" | "cyan" | "azure" | "violet" | "pink";

export interface Appearance {
  theme: Theme;
  accent: Accent;
  reduceMotion: boolean;
  reduceTransparency: boolean;
}

/** What Windows asks for. */
export interface SystemPreferences {
  dark: boolean;
  reducedMotion: boolean;
  reducedTransparency: boolean;
}

/** What is written to the root element, where the stylesheet reads it. */
export interface ResolvedAppearance {
  theme: "glass" | "light";
  accent: Accent;
  motion: "full" | "reduced";
  transparency: "full" | "reduced";
}

export const STORAGE_KEY = "sentinel.appearance";

export const THEMES: { id: Theme; label: string; detail: string }[] = [
  { id: "glass", label: "Dark glass", detail: "Deep background, frosted panels" },
  { id: "light", label: "Light", detail: "Bright background" },
  { id: "system", label: "Follow Windows", detail: "Matches the Windows app mode" },
];

export const ACCENTS: { id: Accent; label: string }[] = [
  { id: "emerald", label: "Emerald" },
  { id: "cyan", label: "Cyan" },
  { id: "azure", label: "Azure" },
  { id: "violet", label: "Violet" },
  { id: "pink", label: "Pink" },
];

export const DEFAULT_APPEARANCE: Appearance = {
  theme: "glass",
  accent: "emerald",
  reduceMotion: false,
  reduceTransparency: false,
};

/** Read stored text, field by field: anything missing or unknown takes its default. */
export function parseAppearance(raw: string | null): Appearance {
  let v: Partial<Record<keyof Appearance, unknown>> = {};
  try {
    const parsed: unknown = JSON.parse(raw ?? "null");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) v = parsed;
  } catch {
    // Unreadable settings are the same as none.
  }
  return {
    theme: THEMES.find((t) => t.id === v.theme)?.id ?? DEFAULT_APPEARANCE.theme,
    accent: ACCENTS.find((a) => a.id === v.accent)?.id ?? DEFAULT_APPEARANCE.accent,
    reduceMotion: v.reduceMotion === true,
    reduceTransparency: v.reduceTransparency === true,
  };
}

export function resolveAppearance(a: Appearance, system: SystemPreferences): ResolvedAppearance {
  const theme = a.theme === "system" ? (system.dark ? "glass" : "light") : a.theme;
  return {
    theme,
    accent: a.accent,
    motion: a.reduceMotion || system.reducedMotion ? "reduced" : "full",
    transparency: a.reduceTransparency || system.reducedTransparency ? "reduced" : "full",
  };
}

export function applyAppearance(root: HTMLElement, r: ResolvedAppearance): void {
  root.dataset.theme = r.theme;
  root.dataset.accent = r.accent;
  root.dataset.motion = r.motion;
  root.dataset.transparency = r.transparency;
  // Native parts (select lists, scrollbars, checkboxes) follow this.
  root.style.colorScheme = r.theme === "light" ? "light" : "dark";
}

const QUERIES: Record<keyof SystemPreferences, string> = {
  dark: "(prefers-color-scheme: dark)",
  reducedMotion: "(prefers-reduced-motion: reduce)",
  reducedTransparency: "(prefers-reduced-transparency: reduce)",
};

const media = (q: string) => (typeof window.matchMedia === "function" ? window.matchMedia(q) : null);

function readSystem(): SystemPreferences {
  return {
    dark: media(QUERIES.dark)?.matches ?? true,
    reducedMotion: media(QUERIES.reducedMotion)?.matches ?? false,
    reducedTransparency: media(QUERIES.reducedTransparency)?.matches ?? false,
  };
}

function readStored(): Appearance {
  try {
    return parseAppearance(localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export interface AppearanceState {
  appearance: Appearance;
  system: SystemPreferences;
}

let state: AppearanceState | null = null;
const listeners = new Set<() => void>();

const current = (): AppearanceState => (state ??= { appearance: readStored(), system: readSystem() });

function publish(next: AppearanceState) {
  state = next;
  applyAppearance(document.documentElement, resolveAppearance(next.appearance, next.system));
  listeners.forEach((l) => l());
}

/** Apply the saved appearance and keep following Windows. Returns a function that stops. */
export function initAppearance(): () => void {
  rememberTheme(readStored().theme);
  publish({ appearance: readStored(), system: readSystem() });
  const onChange = () => publish({ ...current(), system: readSystem() });
  const queries = Object.values(QUERIES).map(media);
  queries.forEach((q) => q?.addEventListener("change", onChange));
  return () => queries.forEach((q) => q?.removeEventListener("change", onChange));
}

/** Tell the app which theme was chosen, so the window can paint in it before the page loads. */
function rememberTheme(theme: Theme): void {
  const internals = (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  if (!internals) return;
  invoke("set_theme_hint", { theme }).catch(() => undefined);
}

export function setAppearance(change: Partial<Appearance>): void {
  const appearance = { ...current().appearance, ...change };
  rememberTheme(appearance.theme);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appearance));
  } catch {
    // The choice still applies until the app is closed.
  }
  publish({ ...current(), appearance });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useAppearance(): AppearanceState {
  return useSyncExternalStore(subscribe, current);
}
