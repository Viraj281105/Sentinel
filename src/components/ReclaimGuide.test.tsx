import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { ReclaimGuide as Guide } from "../bindings/ReclaimGuide";
import { ReclaimGuide } from "./ReclaimGuide";

afterEach(() => clearMocks());

const GB = 1024 ** 3;

const guide: Guide = {
  steps: [
    {
      title: "Stop WSL",
      command: "wsl --shutdown",
      needsAdmin: false,
      stopsRunningDistros: true,
      why: "A disk file cannot shrink while a distribution has it open.",
      risk: "Stops every running distribution.",
    },
    {
      title: "Shrink a Docker Desktop disk",
      command: "Optimize-VHD -Path 'C:\\d\\docker_data.vhdx' -Mode Full",
      needsAdmin: true,
      stopsRunningDistros: true,
      why: "Compacting returns the empty space.",
      risk: "Edits the disk file directly.",
    },
    { title: "Start again", command: "", needsAdmin: false, stopsRunningDistros: false, why: "Open Docker.", risk: "None." },
  ],
  expectedGainBytes: 25 * GB,
  warnings: ["Docker volumes can hold databases and other data that exists nowhere else."],
  reason: null,
  disks: [{ path: "C:\\d\\docker_data.vhdx", bytes: 40 * GB }],
};

function backend(after: number, calls: { cmd: string; args: unknown }[] = []) {
  mockIPC((cmd, args) => {
    calls.push({ cmd, args });
    if (cmd === "reclaim_guide") return guide;
    if (cmd === "reclaim_remeasure") {
      const a = args as { beforeBytes: number };
      return { beforeBytes: a.beforeBytes, afterBytes: after, gainedBytes: Math.max(0, a.beforeBytes - after) };
    }
    throw new Error(`unexpected ${cmd}`);
  });
  return calls;
}

describe("ReclaimGuide", () => {
  it("shows each step with its command, its warnings and who it needs", async () => {
    backend(40 * GB);
    render(<ReclaimGuide />);
    expect(await screen.findByText("wsl --shutdown")).toBeInTheDocument();
    expect(screen.getByText("Needs administrator")).toBeInTheDocument();
    expect(screen.getAllByText("Stops running distributions")).toHaveLength(2);
    expect(screen.getByText(/volumes can hold databases/)).toBeInTheDocument();
    expect(screen.getByText(/about/)).toHaveTextContent("25.0 GB");
    expect(screen.getAllByRole("button", { name: "Copy" })).toHaveLength(2);
  });

  it("reports a zero gain plainly", async () => {
    backend(40 * GB);
    render(<ReclaimGuide />);
    await userEvent.click(await screen.findByRole("button", { name: /measure now/ }));
    expect(await screen.findByRole("status")).toHaveTextContent("same size as before");
  });

  it("reports the real gain and sends the steps the person says they ran", async () => {
    const calls = backend(12 * GB);
    render(<ReclaimGuide />);
    await userEvent.click((await screen.findAllByLabelText("I ran this step"))[0] as HTMLElement);
    await userEvent.click(screen.getByRole("button", { name: /measure now/ }));
    expect(await screen.findByRole("status")).toHaveTextContent("28.0 GB returned to your drive");
    const sent = calls.find((c) => c.cmd === "reclaim_remeasure");
    expect(sent?.args).toEqual({ beforeBytes: 40 * GB, stepsRan: ["Stop WSL"] });
  });

  it("explains instead of showing empty steps when there is nothing to shrink", async () => {
    mockIPC(() => ({ steps: [], expectedGainBytes: null, warnings: [], reason: "Neither Docker nor any WSL distribution was found, so there is nothing to shrink.", disks: [] }) satisfies Guide);
    render(<ReclaimGuide />);
    expect(await screen.findByText(/nothing to shrink/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /measure now/ })).not.toBeInTheDocument();
  });

  it("shows no estimate when Docker's figures are missing", async () => {
    mockIPC(() => ({ ...guide, expectedGainBytes: null }) satisfies Guide);
    render(<ReclaimGuide />);
    await screen.findByText("wsl --shutdown");
    expect(screen.queryByText(/could shrink by about/)).not.toBeInTheDocument();
  });
});
