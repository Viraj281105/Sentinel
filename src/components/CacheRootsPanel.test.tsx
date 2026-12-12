import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { CacheRoots } from "../bindings/CacheRoots";
import { CacheRootsPanel } from "./CacheRootsPanel";

afterEach(() => clearMocks());

const view = { kind: "npm", path: "D:\\npm-cache", source: "environment variable npm_config_cache", approved: false, problem: null };

describe("CacheRootsPanel", () => {
  it("shows nothing when no setting moves a cache", async () => {
    mockIPC(() => ({ suggestions: [], approved: [] }) satisfies CacheRoots);
    const { container } = render(<CacheRootsPanel />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });

  it("offers a suggestion, approves the exact folder, then can forget it", async () => {
    const calls: string[] = [];
    mockIPC((cmd, args) => {
      calls.push(`${cmd}:${(args as { path?: string } | undefined)?.path ?? ""}`);
      if (cmd === "cache_roots") return { suggestions: [view], approved: [] };
      if (cmd === "cache_root_approve") return { suggestions: [], approved: [{ ...view, approved: true }] };
      if (cmd === "cache_root_forget") return { suggestions: [], approved: [] };
      throw new Error(`unexpected ${cmd}`);
    });
    render(<CacheRootsPanel />);
    expect(await screen.findByText("D:\\npm-cache")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    await userEvent.click(await screen.findByRole("button", { name: "Forget" }));
    expect(calls).toContain("cache_root_approve:D:\\npm-cache");
    expect(calls).toContain("cache_root_forget:D:\\npm-cache");
  });

  it("cannot approve a folder that fails its checks, and says why", async () => {
    mockIPC(() => ({ suggestions: [{ ...view, problem: "it is a link" }], approved: [] }));
    render(<CacheRootsPanel />);
    expect(await screen.findByText(/Cannot be used: it is a link/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
  });
});
