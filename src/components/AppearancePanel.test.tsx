import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEY, initAppearance } from "../lib/appearance";
import { AppearancePanel } from "./AppearancePanel";

const system = { reducedMotion: false };
let stop = () => {};

beforeEach(() => {
  localStorage.clear();
  system.reducedMotion = false;
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: q.includes("reduced-motion") ? system.reducedMotion : q.includes("dark"),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
});

const saved = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");

describe("AppearancePanel", () => {
  it("switches theme and accent at once and remembers them", async () => {
    stop = initAppearance();
    render(<AppearancePanel />);
    expect(screen.getByRole("radio", { name: /Dark glass/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Emerald" })).toBeChecked();

    await userEvent.click(screen.getByRole("radio", { name: /^Light/ }));
    await userEvent.click(screen.getByRole("radio", { name: "Violet" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.dataset.accent).toBe("violet");
    expect(saved()).toMatchObject({ theme: "light", accent: "violet" });
    expect(screen.getByRole("radio", { name: /^Light/ })).toBeChecked();
  });

  it("turns motion and transparency down", async () => {
    stop = initAppearance();
    render(<AppearancePanel />);
    await userEvent.click(screen.getByRole("checkbox", { name: /Reduce motion/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Reduce transparency/ }));
    expect(document.documentElement.dataset.motion).toBe("reduced");
    expect(document.documentElement.dataset.transparency).toBe("reduced");
    expect(saved()).toMatchObject({ reduceMotion: true, reduceTransparency: true });
  });

  it("shows motion as reduced, and says why, when Windows asks for it", () => {
    system.reducedMotion = true;
    stop = initAppearance();
    render(<AppearancePanel />);
    const motion = screen.getByRole("checkbox", { name: /Reduce motion/ });
    expect(motion).toBeChecked();
    expect(motion).toBeDisabled();
    expect(screen.getByText(/Windows has animation effects turned off/)).toBeInTheDocument();
  });
});
