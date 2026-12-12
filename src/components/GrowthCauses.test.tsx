import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Cause } from "../bindings/Cause";
import type { GrowthCauses as Answer } from "../bindings/GrowthCauses";
import { GrowthCauses } from "./GrowthCauses";

afterEach(() => clearMocks());

const GB = 1024 ** 3;

const cause = (over: Partial<Cause> = {}): Cause => ({
  kind: { type: "projectArtifact", project: "app", ecosystem: "rust" },
  label: "target in project app",
  path: "D:\\Projects\\app\\target",
  direction: "grew",
  bytes: 22 * GB,
  shareOfGrowth: 0.9,
  regrowth: { bytesPerWeek: 6 * GB, basis: 4 },
  rebuild: { kind: "rebuild", text: "The next cargo build compiles it again." },
  cleanup: { providerId: "cargo-incremental", project: "D:\\Projects\\app" },
  ...over,
});

const ready = (causes: Cause[], unexplainedBytes = 0): Answer => ({
  state: "ready",
  root: "D:\\",
  sinceMs: Date.UTC(2026, 11, 5),
  netChangeBytes: 24 * GB,
  causes,
  unexplainedBytes,
});

describe("GrowthCauses", () => {
  it("says what grew, what it is, how fast it returns and what it costs to get back", async () => {
    mockIPC(() => ready([cause()]));
    render(<GrowthCauses onNavigate={() => {}} />);
    expect(await screen.findByText("What grew since Dec 5, 2026")).toBeInTheDocument();
    expect(screen.getByText(/rust build output of project app/)).toBeInTheDocument();
    expect(screen.getByText(/comes back at about 6\.00 GB a week, from 4 analyses/)).toBeInTheDocument();
    expect(screen.getByText(/The next cargo build compiles it again/)).toBeInTheDocument();
  });

  it("does not claim a rate without history", async () => {
    mockIPC(() => ready([cause({ regrowth: null })]));
    render(<GrowthCauses onNavigate={() => {}} />);
    expect(await screen.findByText(/Not enough history yet/)).toBeInTheDocument();
    expect(screen.queryByText(/comes back at about/)).not.toBeInTheDocument();
  });

  it("says a second analysis is needed after the first ever", async () => {
    mockIPC(() => ({ state: "needsHistory" }) satisfies Answer);
    render(<GrowthCauses onNavigate={() => {}} />);
    expect(await screen.findByText(/analysed this drive once/)).toBeInTheDocument();
  });

  it("shows nothing when nothing grew", async () => {
    mockIPC(() => ready([]));
    const { container } = render(<GrowthCauses onNavigate={() => {}} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });

  it("shows nothing when there is no analysis at all", async () => {
    mockIPC(() => {
      throw { kind: "notFound", message: "There is no analysis yet." };
    });
    const { container } = render(<GrowthCauses onNavigate={() => {}} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });

  it("states growth it cannot attribute instead of hiding it", async () => {
    mockIPC(() => ready([cause()], 3 * GB));
    render(<GrowthCauses onNavigate={() => {}} />);
    expect(await screen.findByText(/3\.00 GB more of the growth is spread over smaller folders/)).toBeInTheDocument();
  });

  it("opens the page that holds the safe cleanup", async () => {
    mockIPC(() => ready([cause(), cause({ path: "C:\\npm", cleanup: { providerId: "npm-cache", project: null } })]));
    const go = vi.fn();
    render(<GrowthCauses onNavigate={go} />);
    const buttons = await screen.findAllByRole("button", { name: "Open where this is cleaned" });
    const [first, second] = buttons;
    await userEvent.click(first as HTMLElement);
    await userEvent.click(second as HTMLElement);
    expect(go).toHaveBeenNthCalledWith(1, "projects");
    expect(go).toHaveBeenNthCalledWith(2, "cleanup");
  });

  it("offers no cleanup button for a folder it does not recognise", async () => {
    mockIPC(() =>
      ready([cause({ kind: { type: "other", category: null }, cleanup: null, regrowth: null })]),
    );
    render(<GrowthCauses onNavigate={() => {}} />);
    await screen.findByText(/a folder Sentinel does not recognise/);
    expect(screen.queryByRole("button", { name: "Open where this is cleaned" })).not.toBeInTheDocument();
  });
});
