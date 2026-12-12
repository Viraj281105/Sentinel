import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { PreviewResponse } from "../bindings/PreviewResponse";
import { PreviewResult } from "./PreviewResult";

const item = (path: string) => ({
  path,
  kind: "folder" as const,
  bytes: 1000,
  freeableBytes: 1000,
  files: 3,
  newestModifiedMs: 1,
  decision: { state: "eligible" as const },
});

const response = (): PreviewResponse => ({
  operationId: "op",
  auditSeq: 1,
  preview: {
    provider: {
      id: "huggingface-models",
      name: "Hugging Face model cache",
      category: "packageCaches",
      risk: "mediumRisk",
      description: "d",
      onRemoval: "r",
      minAgeDays: 30,
      canClean: true,
      rebuildable: false,
      perItemApproval: true,
      note: null,
      plugin: null,
    },
    dryRun: true,
    generatedAtMs: 1,
    roots: [],
    items: [item("C:\\m\\models--a--b"), item("C:\\m\\models--c--d")],
    eligibleBytes: 2000,
    eligibleFiles: 6,
    eligibleItems: 2,
    incomplete: false,
  },
});

describe("PreviewResult", () => {
  it("per_item_requires_ticking_each_item", async () => {
    const onRun = vi
      .fn()
      .mockResolvedValue({ moved: [], skipped: [], operationId: "x" });
    render(
      <PreviewResult
        response={response()}
        providerName="Hugging Face model cache"
        onRun={onRun}
        onMoved={() => undefined}
        perItem
      />,
    );
    expect(screen.getByText(/Nothing is ticked for you/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Move .* to quarantine/ }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Move C:\\m\\models--c--d" }),
    );
    expect(
      screen.getByRole("button", { name: /Move 1 item to quarantine/ }),
    ).toBeInTheDocument();
  });
});
