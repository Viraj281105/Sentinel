import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { RepoWorktrees } from "../bindings/RepoWorktrees";
import { WorktreesPanel } from "./WorktreesPanel";

afterEach(() => clearMocks());

const repo: RepoWorktrees = {
  project: "D:\\Projects\\app",
  problem: null,
  worktrees: [
    {
      path: "D:\\Projects\\app-old",
      branch: "old",
      lastActivityMs: Date.UTC(2026, 5, 1),
      reason: "its branch old is merged into main",
      removalCommand: "git -C 'D:\\Projects\\app' worktree remove 'D:\\Projects\\app-old'",
    },
  ],
};

describe("WorktreesPanel", () => {
  it("looks only when asked, then shows the command and why it is offered", async () => {
    const calls: string[] = [];
    mockIPC((cmd) => {
      calls.push(cmd);
      return [repo];
    });
    render(<WorktreesPanel />);
    expect(calls).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Look for old worktrees" }));
    expect(await screen.findByText(/merged into main/)).toBeInTheDocument();
    expect(screen.getByText(/worktree remove 'D:\\Projects\\app-old'/)).toBeInTheDocument();
    expect(calls).toEqual(["stale_git_worktrees"]);
  });

  it("says plainly when there is nothing to remove", async () => {
    mockIPC(() => []);
    render(<WorktreesPanel />);
    await userEvent.click(screen.getByRole("button", { name: "Look for old worktrees" }));
    expect(await screen.findByText("No old worktrees")).toBeInTheDocument();
  });

  it("does not hide a project Git could not read", async () => {
    mockIPC(() => [{ project: "D:\\p", worktrees: [], problem: "not a git repository" }]);
    render(<WorktreesPanel />);
    await userEvent.click(screen.getByRole("button", { name: "Look for old worktrees" }));
    expect(await screen.findByText(/not a git repository/)).toBeInTheDocument();
  });

  it("offers no button that removes anything", async () => {
    mockIPC(() => [repo]);
    render(<WorktreesPanel />);
    await userEvent.click(screen.getByRole("button", { name: "Look for old worktrees" }));
    await screen.findByText(/merged into main/);
    expect(screen.queryByRole("button", { name: /remove|delete/i })).not.toBeInTheDocument();
  });
});
