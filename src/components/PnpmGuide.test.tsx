import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PNPM_COMMAND, PnpmGuide } from "./PnpmGuide";

describe("PnpmGuide", () => {
  it("pnpm_panel_shows_command_and_remeasures", async () => {
    const onRemeasure = vi.fn();
    render(<PnpmGuide onRemeasure={onRemeasure} />);
    expect(screen.getByText(PNPM_COMMAND)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /I ran it/ }));
    expect(onRemeasure).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Measuring again/)).toBeInTheDocument();
  });

  it("says so when the command cannot be copied", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.reject(new Error("no")) },
      configurable: true,
    });
    render(<PnpmGuide onRemeasure={() => undefined} />);
    await userEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(await screen.findByText(/could not be copied/)).toBeInTheDocument();
  });
});
