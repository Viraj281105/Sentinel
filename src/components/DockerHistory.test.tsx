import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { DockerPoint } from "../bindings/DockerPoint";
import { DockerHistory } from "./DockerHistory";

afterEach(() => clearMocks());

const GB = 1024 ** 3;
const point = (atMs: number, over: Partial<DockerPoint> = {}): DockerPoint => ({
  atMs,
  imagesBytes: 20 * GB,
  containersBytes: GB,
  volumesBytes: 2 * GB,
  buildCacheBytes: 2 * GB,
  diskBytes: 40 * GB,
  topImages: [{ name: "postgres:16", bytes: 5 * GB }],
  ...over,
});

describe("DockerHistory", () => {
  it("chart_shows_gap_between_disk_and_used", async () => {
    mockIPC(() => [point(1_000), point(2_000)]);
    render(<DockerHistory />);
    expect(await screen.findByText(/space a prune cannot give back/)).toHaveTextContent("15.0 GB");
    expect(screen.getByText("postgres:16")).toBeInTheDocument();
  });

  it("shows no gap when a figure was not reported", async () => {
    mockIPC(() => [point(1_000, { volumesBytes: null })]);
    render(<DockerHistory />);
    expect(await screen.findByText(/no gap to show/)).toBeInTheDocument();
  });

  it("says plainly when there is no history yet", async () => {
    mockIPC(() => []);
    render(<DockerHistory />);
    expect(await screen.findByText("No history yet")).toBeInTheDocument();
  });
});
