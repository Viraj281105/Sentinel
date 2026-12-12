import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { Manifest } from "../bindings/Manifest";
import type { QuarantineContents } from "../bindings/QuarantineContents";
import { QuarantinePanel } from "./QuarantinePanel";

afterEach(() => clearMocks());

const op: Manifest = {
  version: 1,
  volume: "d:",
  seal: null,
  operationId: "op-1",
  provider: "project-artifacts",
  user: "u",
  createdAtMs: Date.now(),
  expiresAtMs: Date.now() + 14 * 86_400_000,
  entries: [
    { index: 0, originalPath: "D:\\p\\node_modules", kind: "folder", bytes: 5_000_000, files: 10, status: { state: "quarantined" } },
  ],
};

function backend(paused: boolean) {
  const calls: { cmd: string; args: unknown }[] = [];
  let contents: QuarantineContents = { purgePaused: paused, root: "C:\\q", operations: [op], problems: [] };
  mockIPC((cmd, args) => {
    calls.push({ cmd, args });
    if (cmd === "quarantine_contents") return contents;
    if (cmd === "quarantine_purge") {
      contents = { ...contents, operations: [] };
      return { entriesPurged: 1, bytesPurged: 5_000_000, freeGainedBytes: 5_000_000, errors: [] };
    }
    throw new Error(`unexpected ${cmd}`);
  });
  return calls;
}

describe("QuarantinePanel delete now", () => {
  it("asks for the typed word, deletes the operation, and reports the measured gain", async () => {
    const calls = backend(false);
    render(<QuarantinePanel version={0} />);
    await userEvent.click(await screen.findByRole("button", { name: /Delete now/ }));
    const confirm = screen.getByRole("button", { name: "Delete now" });
    expect(confirm).toBeDisabled();
    await userEvent.type(screen.getByRole("textbox"), "DELETE");
    await userEvent.click(confirm);
    expect(await screen.findByText(/Deleted 1 item/)).toBeInTheDocument();
    expect(calls).toContainEqual({ cmd: "quarantine_purge", args: { operationId: "op-1", confirmation: "DELETE" } });
    expect(await screen.findByText("Nothing is in quarantine.")).toBeInTheDocument();
  });

  it("says deleting expired items is paused when the clock went back", async () => {
    backend(true);
    render(<QuarantinePanel version={0} />);
    expect(await screen.findByText(/clock reads earlier than it did/)).toBeInTheDocument();
  });
});
