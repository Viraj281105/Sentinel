import { mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../App";

const SEEN = "sentinel.tour.seen.v1";

function backend() {
  // Every page the tour visits may ask for data; an empty answer is enough here.
  mockIPC(
    (cmd) => {
      if (cmd === "scan_status") return { running: null, last: null };
      if (cmd === "growth_causes") return { state: "needsHistory" };
      if (cmd === "quarantine_contents") return { root: "C:\\q", operations: [], problems: [] };
      if (cmd === "preferences") return { lowSpaceAlerts: false, runInBackground: false, startWithWindows: false, idleDays: 90 };
      if (cmd === "app_info")
        return { version: "0.1.0", debugBuild: false, logDir: "C:\\l", databasePath: null, databaseError: null };
      return [];
    },
    { shouldMockEvents: true },
  );
}

describe("first-run tour", () => {
  it("opens by itself the first time, walks through the steps and is remembered once skipped", async () => {
    localStorage.removeItem(SEEN);
    backend();
    const { unmount } = render(<App />);
    const dialog = await screen.findByRole("dialog", { name: "Welcome to Sentinel" });
    expect(dialog).toHaveFocus();
    expect(screen.getByRole("img", { name: "Step 1 of 8" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(await screen.findByRole("dialog", { name: "Start with your disk" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Next/ }));
    // The tour shows the page it talks about.
    expect(await screen.findByRole("dialog", { name: "Clean up, reversibly" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cleanup" })).toHaveAttribute("aria-current", "page");
    await userEvent.click(screen.getByRole("button", { name: "Previous step" }));
    expect(await screen.findByRole("dialog", { name: "Start with your disk" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(localStorage.getItem(SEEN)).toBe("1");

    unmount();
    render(<App />);
    await screen.findByRole("heading", { name: "Overview" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("can be taken again from the sidebar, and Escape ends it", async () => {
    backend();
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: "Take the tour" }));
    expect(await screen.findByRole("dialog", { name: "Welcome to Sentinel" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps Tab inside the card and gives focus back when it ends", async () => {
    backend();
    render(<App />);
    const opener = screen.getByRole("button", { name: "Take the tour" });
    await userEvent.click(opener);
    const dialog = await screen.findByRole("dialog", { name: "Welcome to Sentinel" });
    for (let i = 0; i < 5; i++) {
      await userEvent.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(opener).toHaveFocus();
  });

  it("ends with a button that closes it on the last step", async () => {
    backend();
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: "Take the tour" }));
    for (let i = 0; i < 7; i++) await userEvent.click(await screen.findByRole("button", { name: /Next/ }));
    expect(await screen.findByRole("dialog", { name: "You're ready" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Storage" })).toHaveAttribute("aria-current", "page");
    await userEvent.click(screen.getByRole("button", { name: "Get started" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
