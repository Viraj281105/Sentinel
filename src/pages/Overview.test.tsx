import { mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Drive } from "../bindings/Drive";
import type { DriveHistory } from "../bindings/DriveHistory";
import type { QuarantineContents } from "../bindings/QuarantineContents";
import type { RecoveryPlan } from "../bindings/RecoveryPlan";
import { Overview } from "./Overview";

// IPC-boundary doubles only.
const GB = 1024 ** 3;
const drive = (root: string, free: number, isSystem: boolean): Drive => ({
  root,
  kind: "fixed",
  label: null,
  fileSystem: "NTFS",
  isSystem,
  status: { state: "ready" },
  space: { totalBytes: 400 * GB, usedBytes: (400 - free) * GB, freeBytes: free * GB, availableBytes: free * GB, lowSpace: false },
});

const point = (d: number, free: number) => ({
  takenAtMs: Date.UTC(2026, 10, d),
  freeBytes: free * GB,
  totalBytes: 400 * GB,
});

const plan: RecoveryPlan = {
  generatedAtMs: 1,
  plan: {
    targetBytes: Number.MAX_SAFE_INTEGER,
    maxRisk: "safe",
    entries: [],
    plannedBytes: 7.6 * GB,
    reachesTarget: false,
    shortfallBytes: 1,
    availableBytes: 7.6 * GB,
    aboveCeilingBytes: 3 * GB,
    aboveCeilingItems: 4,
    notes: [],
  },
  considered: [
    { source: "npm-cache", name: "npm cache", risk: "safe", rebuildable: true, eligibleItems: 3, eligibleBytes: 5.6 * GB, note: null },
    { source: "temp", name: "Temporary files", risk: "safe", rebuildable: true, eligibleItems: 0, eligibleBytes: 0, note: "Stopped early." },
    { source: "risky", name: "Risky things", risk: "mediumRisk", rebuildable: true, eligibleItems: 4, eligibleBytes: 3 * GB, note: null },
  ],
};

const quarantine: QuarantineContents = {
  purgePaused: false,
  root: "C:\\q",
  problems: [],
  operations: [
    {
      version: 1,
      volume: "c:",
      seal: null,
      operationId: "op",
      provider: "npm-cache",
      user: "u",
      createdAtMs: 1,
      expiresAtMs: 2,
      entries: [
        { index: 0, originalPath: "C:\\a", kind: "folder", bytes: 2 * GB, files: 1, status: { state: "quarantined" } },
        { index: 1, originalPath: "C:\\b", kind: "folder", bytes: 5 * GB, files: 1, status: { state: "restored" } },
      ],
    },
  ],
};

function backend(opts: { history?: DriveHistory[]; historyFails?: boolean } = {}) {
  const calls: { cmd: string; args: unknown }[] = [];
  mockIPC((cmd, args) => {
    calls.push({ cmd, args });
    switch (cmd) {
      case "list_drives":
        return [drive("C:\\", 30, true), drive("D:\\", 360, false)];
      case "drive_trends":
        return [];
      case "growth_causes":
        return { state: "needsHistory" };
      case "drive_history":
        if (opts.historyFails) throw { kind: "database", message: "The history could not be read." };
        return opts.history ?? [{ root: "C:\\", points: [point(1, 40), point(5, 35)] }];
      case "protected_locations":
        return [{ path: "C:\\Windows", reason: "Windows" }];
      case "quarantine_contents":
        return quarantine;
      case "plan_recovery":
        return plan;
      default:
        throw new Error(`unexpected command ${cmd}`);
    }
  });
  return calls;
}

describe("Overview", () => {
  it("shows the Windows drive as a ring with its real share used", async () => {
    backend();
    render(<Overview onNavigate={() => {}} />);
    const ring = await screen.findByRole("meter", { name: "C: used space" });
    expect(ring).toHaveAttribute("aria-valuenow", "93");
    expect(ring).toHaveTextContent("93%");
  });

  it("ends the free-space trend at what the drive reports now", async () => {
    backend();
    render(<Overview onNavigate={() => {}} />);
    // Two saved readings plus the current one.
    expect(await screen.findByRole("img", { name: /Free space on C:.*3 readings/ })).toBeInTheDocument();
    expect(screen.getByTestId("scale-bottom")).toHaveTextContent("30.0 GB");
  });

  it("says why there is no trend yet instead of drawing one", async () => {
    backend({ history: [] });
    render(<Overview onNavigate={() => {}} />);
    expect(await screen.findByText(/A trend appears once Sentinel has recorded this drive/)).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Free space on/ })).not.toBeInTheDocument();
  });

  it("explains itself when the only reading was saved just now, as on a first launch", async () => {
    // Listing the drives records a reading, which can arrive after the page was opened.
    const justNow = { takenAtMs: Date.now() + 60_000, freeBytes: 30 * GB, totalBytes: 400 * GB };
    backend({ history: [{ root: "C:\\", points: [justNow] }] });
    render(<Overview onNavigate={() => {}} />);
    expect(await screen.findByText(/A trend appears once Sentinel has recorded this drive/)).toBeInTheDocument();
  });

  it("reports a history that cannot be read, and still shows the drive", async () => {
    backend({ historyFails: true });
    render(<Overview onNavigate={() => {}} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("history could not be read");
    expect(screen.getByRole("meter", { name: "C: used space" })).toBeInTheDocument();
  });

  it("measures reclaimable space only when asked, counting safe items", async () => {
    const calls = backend();
    const go = vi.fn();
    render(<Overview onNavigate={go} />);
    expect(await screen.findByText("Not measured yet")).toBeInTheDocument();
    expect(calls.some((c) => c.cmd === "plan_recovery")).toBe(false);

    await userEvent.click(screen.getByRole("button", { name: "Check what could be freed" }));
    expect(await screen.findByText("7.60 GB")).toBeInTheDocument();
    expect(calls.find((c) => c.cmd === "plan_recovery")?.args).toEqual({
      targetBytes: Number.MAX_SAFE_INTEGER,
      maxRisk: "safe",
    });
    expect(screen.getByText("npm cache")).toBeInTheDocument();
    expect(screen.queryByText("Risky things")).not.toBeInTheDocument();
    expect(screen.getByText(/Temporary files: Stopped early\./)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Open Cleanup" }));
    expect(go).toHaveBeenCalledWith("cleanup");
  });

  it("counts only what is still held in quarantine", async () => {
    backend();
    render(<Overview onNavigate={() => {}} />);
    expect(await screen.findByText(/2\.00 GB is held in quarantine/)).toBeInTheDocument();
  });
});
