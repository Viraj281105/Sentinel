import { mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { PreviewResponse } from "../bindings/PreviewResponse";
import { ProjectCleanup } from "./ProjectCleanup";

// IPC-boundary doubles only.
const A = "D:\\p\\a";
const B = "D:\\p\\b";
const response: PreviewResponse = {
  operationId: "op-p",
  auditSeq: 7,
  preview: {
    provider: {
      id: "project-artifacts",
      name: "Rebuildable folders in inactive projects",
      category: "developerDependencies",
      risk: "mediumRisk",
      description: "",
      onRemoval: "",
      minAgeDays: 90,
      canClean: true,
      rebuildable: true,
      perItemApproval: false,
      note: null,
      plugin: null,
    },
    dryRun: true,
    generatedAtMs: Date.UTC(2026, 9, 1),
    roots: [],
    items: [
      {
        path: `${A}\\node_modules`,
        kind: "folder",
        bytes: 1024,
        freeableBytes: 1024,
        files: 2,
        newestModifiedMs: null,
        decision: { state: "eligible" },
      },
    ],
    eligibleBytes: 1024,
    eligibleFiles: 2,
    eligibleItems: 1,
    incomplete: false,
  },
};

function backend(answer: () => unknown = () => response) {
  const calls: { cmd: string; args: unknown }[] = [];
  mockIPC((cmd, args) => {
    calls.push({ cmd, args });
    if (cmd === "project_cleanup_preview") return answer();
    throw new Error(`unexpected command ${cmd}`);
  });
  return calls;
}

const view = (projects: string[]) => (
  <ProjectCleanup projects={projects} bytes={1024} />
);
const preview = () =>
  userEvent.click(screen.getByRole("button", { name: "Preview cleanup" }));

describe("ProjectCleanup", () => {
  it("drops a preview once the projects it was made for change", async () => {
    backend();
    const { rerender } = render(view([A, B]));
    await preview();
    expect(await screen.findByText(/Nothing was changed/)).toBeInTheDocument();

    rerender(view([A]));
    expect(screen.queryByText(/Nothing was changed/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /to quarantine/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Preview cleanup" }),
    ).toBeEnabled();
  });

  it("keeps the preview when the same projects are only listed in another order", async () => {
    backend();
    const { rerender } = render(view([A, B]));
    await preview();
    await screen.findByText(/Nothing was changed/);
    // The page's sort order decides the order here.
    rerender(view([B, A]));
    expect(screen.getByText(/Nothing was changed/)).toBeInTheDocument();
  });

  it("ignores a preview that arrives after the projects changed", async () => {
    let release: (r: PreviewResponse) => void = () => {};
    backend(() => new Promise<PreviewResponse>((r) => (release = r)));
    const { rerender } = render(view([A, B]));
    await preview();
    rerender(view([A]));
    release(response);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/Nothing was changed/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Preview cleanup" }),
    ).toBeEnabled();
  });
});
