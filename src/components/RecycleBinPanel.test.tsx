import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { RecycleBinPanel } from "./RecycleBinPanel";

afterEach(() => clearMocks());

const drive = (root: string, kind: string) => ({
  root,
  kind,
  label: null,
  fileSystem: "NTFS",
  space: null,
  isSystem: false,
  status: "ready",
});

describe("RecycleBinPanel", () => {
  it("empty_requires_typed_word_and_only_fixed_drives_are_offered", async () => {
    const calls: string[] = [];
    mockIPC((cmd, args) => {
      calls.push(cmd);
      if (cmd === "list_drives")
        return [drive("D:\\", "fixed"), drive("E:\\", "removable")];
      if (cmd === "recycle_bin_status") return { items: 2, bytes: 2048 };
      if (cmd === "recycle_bin_empty") {
        expect((args as { confirmation: string }).confirmation).toBe("EMPTY");
        return { items: 2, bytes: 2048 };
      }
      return null;
    });
    render(<RecycleBinPanel />);
    expect(
      await screen.findByRole("button", { name: "Check D:" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Check E:" }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check D:" }));
    const button = await screen.findByRole("button", {
      name: "Empty the bin of D:",
    });
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByRole("textbox"), "EMPTY");
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(
      await screen.findByText(/Emptied the bin of D:/),
    ).toBeInTheDocument();
    expect(calls).toContain("recycle_bin_empty");
  });
});
