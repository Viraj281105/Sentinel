import { mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { AuditEntry } from "../bindings/AuditEntry";
import type { AuditIntegrity } from "../bindings/AuditIntegrity";
import { Activity } from "./Activity";

// IPC-boundary doubles only.
function entry(seq: number): AuditEntry {
  return {
    seq,
    atMs: Date.UTC(2026, 8, 30, 12, 0),
    operationId: `op-${seq}0000000-aaaa`,
    kind: "preview",
    provider: "user-temp",
    user: "VIRAJ",
    items: seq,
    bytes: 1024 * 1024 * seq,
    policy: "Dry run of 'Temporary files for your account': only items unchanged for 7 days",
    approval: "notRequired",
    outcome: "noChanges",
    errors: seq === 2 ? ["C:\\Temp: access denied"] : [],
    details: {},
    hash: "ab".repeat(32),
  };
}

function mockBackend(integrity: AuditIntegrity, total = 3) {
  const calls: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "cleanup_providers")
      return [{ id: "user-temp", name: "Temporary files for your account" }];
    if (cmd === "audit_verify") return integrity;
    if (cmd === "audit_log") {
      calls.push(args);
      const { limit, before } = args as { limit: number; before: number | null };
      const start = before === null ? total : before - 1;
      const out: AuditEntry[] = [];
      for (let s = start; s >= 1 && out.length < limit; s--) out.push(entry(s));
      return out;
    }
    throw new Error(`unexpected command ${cmd}`);
  });
  return calls;
}

const intact: AuditIntegrity = { records: 3, intact: true, firstBadSeq: null, problem: null };

describe("Activity page", () => {
  it("says nothing is recorded yet instead of verifying zero entries", async () => {
    mockBackend({ records: 0, intact: true, firstBadSeq: null, problem: null }, 0);
    render(<Activity />);
    expect(await screen.findByText("Nothing has been recorded yet.")).toBeInTheDocument();
    expect(screen.queryByText(/all 0 entries/)).not.toBeInTheDocument();
  });

  it("speaks of a single entry in the singular", async () => {
    mockBackend({ records: 1, intact: true, firstBadSeq: null, problem: null }, 1);
    render(<Activity />);
    expect(await screen.findByText(/the one entry is intact/)).toBeInTheDocument();
  });

  it("shows verified history, newest first, with who, what and why", async () => {
    mockBackend(intact);
    render(<Activity />);
    expect(await screen.findByText(/all 3 entries are intact/)).toBeInTheDocument();
    const items = await screen.findAllByRole("listitem");
    expect(items[0]).toHaveTextContent("entry 3");
    expect(items[0]).toHaveTextContent("Dry run");
    expect(items[0]).toHaveTextContent("Nothing changed");
    expect(items[0]).toHaveTextContent("3 items (3.00 MB) would be moved to quarantine");
    expect(items[0]).toHaveTextContent("VIRAJ");
    expect(await screen.findAllByText(/Temporary files for your account/)).not.toHaveLength(0);
    expect(screen.getByText("C:\\Temp: access denied")).toBeInTheDocument();
  });

  it("warns loudly when the chain is broken", async () => {
    mockBackend({ records: 3, intact: false, firstBadSeq: 2, problem: "contents were changed after it was written" });
    render(<Activity />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "History has been altered: entry 2 contents were changed after it was written",
    );
  });

  it("pages backwards through older entries", async () => {
    const calls = mockBackend(intact, 60);
    render(<Activity />);
    await userEvent.click(await screen.findByRole("button", { name: "Load older entries" }));
    expect(await screen.findByText(/entry 1 ·/)).toBeInTheDocument();
    expect(calls).toEqual([
      { limit: 50, before: null },
      { limit: 50, before: 11 },
    ]);
    expect(screen.queryByRole("button", { name: "Load older entries" })).not.toBeInTheDocument();
  });

  it("explains an empty history", async () => {
    mockBackend({ records: 0, intact: true, firstBadSeq: null, problem: null }, 0);
    render(<Activity />);
    expect(await screen.findByText(/Nothing recorded yet/)).toBeInTheDocument();
  });
});

describe("Activity page, loading older entries", () => {
  /** Answers the first page at once and each older page with whatever `older` returns. */
  function backendWith(older: () => unknown) {
    const calls: unknown[] = [];
    mockIPC((cmd, args) => {
      if (cmd === "cleanup_providers") return [];
      if (cmd === "audit_verify") return intact;
      if (cmd === "audit_log") {
        calls.push(args);
        const { before } = args as { before: number | null };
        return before === null ? Array.from({ length: 50 }, (_, i) => entry(60 - i)) : older();
      }
      throw new Error(`unexpected command ${cmd}`);
    });
    return calls;
  }
  const button = () => screen.getByRole("button", { name: "Load older entries" });

  it("asks once, however often the button is pressed while it is loading", async () => {
    let release: (page: AuditEntry[]) => void = () => {};
    const calls = backendWith(() => new Promise<AuditEntry[]>((r) => (release = r)));
    render(<Activity />);
    await userEvent.dblClick(await screen.findByRole("button", { name: "Load older entries" }));
    expect(button()).toBeDisabled();
    expect(calls).toHaveLength(2);
    release([entry(10), entry(9)]);
    expect(await screen.findByText(/entry 9 ·/)).toBeInTheDocument();
    expect(screen.getAllByText(/entry 10 ·/)).toHaveLength(1);
  });

  it("forgets an earlier failure once a retry succeeds", async () => {
    let fail = true;
    backendWith(() => {
      if (fail) throw { kind: "database", message: "The history is busy." };
      return [entry(10)];
    });
    render(<Activity />);
    await userEvent.click(await screen.findByRole("button", { name: "Load older entries" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The history is busy.");
    fail = false;
    await userEvent.click(button());
    expect(await screen.findByText(/entry 10 ·/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
