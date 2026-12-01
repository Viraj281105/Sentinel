import { mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { QueryResult } from "../bindings/QueryResult";
import { ReadyMadeSearches } from "./ReadyMadeSearches";

// IPC-boundary doubles only.
const MB = 1024 ** 2;
const item = (path: string, mb: number) => ({
  path,
  bytes: mb * MB,
  files: 3,
  lastChangedMs: Date.UTC(2025, 0, 5),
  classification: null,
});
const result = (over: Partial<QueryResult> = {}): QueryResult => ({
  scanId: 7,
  root: "D:\\",
  finishedAtMs: Date.UTC(2026, 9, 10),
  target: "folders",
  description: "Folders, largest first, up to 200",
  matches: 2,
  items: [item("D:\\Data", 900), item("D:\\Data\\sub", 800)],
  uniqueBytes: 900 * MB,
  moreThanShown: false,
  notApplied: [],
  notes: ["Folders smaller than 1048576 bytes were not stored in this analysis, so they cannot match."],
  ...over,
});

function backend(answer: () => unknown = () => result()) {
  const calls: { scanId: number; query: unknown }[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== "query_saved_analysis") throw new Error(`unexpected command ${cmd}`);
    const a = args as { scanId: number; queryJson: string };
    calls.push({ scanId: a.scanId, query: JSON.parse(a.queryJson) });
    return answer();
  });
  return calls;
}

const press = (name: RegExp) => userEvent.click(screen.getByRole("button", { name }));

describe("ReadyMadeSearches", () => {
  it.each([
    [/^Biggest folders/, { target: "folders", sort: "sizeDesc", limit: 200 }],
    [/^Biggest files/, { target: "files", sort: "sizeDesc", limit: 50 }],
    [/^Untouched for 6 months/, { target: "folders", olderThanDays: 180, sort: "sizeDesc", limit: 200 }],
    [/^Developer dependencies/, { target: "folders", categories: ["developerDependencies"], sort: "sizeDesc", limit: 200 }],
    [/^Package caches/, { target: "folders", categories: ["packageCaches"], sort: "sizeDesc", limit: 200 }],
    [/^Build output/, { target: "folders", categories: ["buildArtifacts"], sort: "sizeDesc", limit: 200 }],
  ])("%s asks one fixed question with one click", async (name, query) => {
    const calls = backend();
    render(<ReadyMadeSearches scanId={7} />);
    expect(calls).toHaveLength(0);
    await press(name);
    expect(await screen.findByText("D:\\Data")).toBeInTheDocument();
    expect(calls).toEqual([{ scanId: 7, query }]);
  });

  it("shows what was asked, the notes, and which button asked", async () => {
    backend();
    render(<ReadyMadeSearches scanId={7} />);
    await press(/^Biggest folders/);
    expect(await screen.findByText(/Folders, largest first, up to 200/)).toBeInTheDocument();
    expect(screen.getByText(/were not stored in this analysis/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Biggest folders/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /^Biggest files/ })).toHaveAttribute("aria-pressed", "false");
  });

  it("lists outermost folders only, but every file", async () => {
    backend();
    render(<ReadyMadeSearches scanId={7} />);
    await press(/^Developer dependencies/);
    expect(await screen.findByText("D:\\Data")).toBeInTheDocument();
    expect(screen.queryByText("D:\\Data\\sub")).not.toBeInTheDocument();
  });

  it("shows a part that could not be applied ahead of the results", async () => {
    backend(() =>
      result({ notApplied: [{ field: "olderThanDays", reason: "This analysis has no record of when folders last changed." }] }),
    );
    render(<ReadyMadeSearches scanId={7} />);
    await press(/^Untouched/);
    const note = await screen.findByRole("note");
    expect(note).toHaveTextContent("Not applied: This analysis has no record");
    expect(note.compareDocumentPosition(screen.getByText("D:\\Data")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("says nothing matched rather than leaving a blank", async () => {
    backend(() => result({ matches: 0, items: [], uniqueBytes: 0 }));
    render(<ReadyMadeSearches scanId={7} />);
    await press(/^Package caches/);
    expect(await screen.findByText(/matched, 0 bytes in total/)).toBeInTheDocument();
  });

  it("reports a failure and drops the earlier answer", async () => {
    let fail = false;
    backend(() => {
      if (fail) throw { kind: "notFound", message: "There is no saved analysis to query." };
      return result();
    });
    render(<ReadyMadeSearches scanId={7} />);
    await press(/^Biggest folders/);
    await screen.findByText("D:\\Data");
    fail = true;
    await press(/^Biggest files/);
    expect(await screen.findByRole("alert")).toHaveTextContent("no saved analysis");
    expect(screen.queryByText("D:\\Data")).not.toBeInTheDocument();
  });

  it("takes no further click while a search is running", async () => {
    let release: (r: QueryResult) => void = () => {};
    const calls = backend(() => new Promise<QueryResult>((r) => (release = r)));
    render(<ReadyMadeSearches scanId={7} />);
    await press(/^Biggest folders/);
    expect(screen.getByRole("button", { name: /^Biggest files/ })).toBeDisabled();
    await press(/^Biggest files/);
    expect(calls).toHaveLength(1);
    release(result());
    expect(await screen.findByText("D:\\Data")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Biggest files/ })).toBeEnabled();
  });
});
