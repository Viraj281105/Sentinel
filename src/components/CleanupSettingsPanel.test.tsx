import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { Preferences } from "../bindings/Preferences";
import { CleanupSettingsPanel } from "./CleanupSettingsPanel";

const base: Preferences = { lowSpaceAlerts: false, runInBackground: false, startWithWindows: false, idleDays: 90, alertFreePercent: 10, alertGrowthGbPerDay: null, scanSchedule: "off" };

afterEach(() => clearMocks());

describe("CleanupSettingsPanel", () => {
  it("shows the saved idle period and saves a new one", async () => {
    const saved: Preferences[] = [];
    mockIPC((cmd, args) => {
      if (cmd === "preferences") return base;
      if (cmd === "set_preferences") {
        const p = (args as { preferences: Preferences }).preferences;
        saved.push(p);
        return p;
      }
      throw new Error(`unexpected ${cmd}`);
    });
    render(<CleanupSettingsPanel />);
    const select = await screen.findByRole("combobox");
    expect(select).toHaveValue("90");
    await userEvent.selectOptions(select, "30");
    expect(saved).toEqual([{ ...base, idleDays: 30 }]);
    expect(await screen.findByRole("combobox")).toHaveValue("30");
  });

  it("still shows a saved value that is not one of the usual choices", async () => {
    mockIPC((cmd) => (cmd === "preferences" ? { ...base, idleDays: 45 } : null));
    render(<CleanupSettingsPanel />);
    expect(await screen.findByRole("option", { name: "45 days" })).toBeInTheDocument();
  });
});
