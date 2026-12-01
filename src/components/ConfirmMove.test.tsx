import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ConfirmMove } from "./ConfirmMove";

/** A page with something behind the dialog and a button that opens it, as the previews do. */
function Page({ busy = false, onConfirm }: { busy?: boolean; onConfirm?: () => void }) {
  const [open, setOpen] = useState(false);
  const [moved, setMoved] = useState(false);
  return (
    <div data-testid="preview">
      <button type="button">Behind the dialog</button>
      {/* After a move the button that opened the dialog is gone. */}
      {!moved && (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Move 1 item…
          </button>
        </div>
      )}
      {open && (
        <ConfirmMove
          providerName="Temporary files"
          items={[{ path: "C:\\Temp\\a", bytes: 1024, kind: "file" }]}
          busy={busy}
          onCancel={() => setOpen(false)}
          onConfirm={() => {
            onConfirm?.();
            setMoved(true);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

const opener = () => screen.getByRole("button", { name: "Move 1 item…" });
const open = () => userEvent.click(opener());
const focusIsInDialog = () => screen.getByRole("dialog").contains(document.activeElement);

describe("ConfirmMove focus", () => {
  it("starts on Cancel", async () => {
    render(<Page />);
    await open();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  it.each([false, true])("keeps Tab inside the dialog (shift: %s)", async (shift) => {
    render(<Page />);
    await open();
    const visited = new Set<Element | null>();
    for (let i = 0; i < 7; i++) {
      await userEvent.tab({ shift });
      expect(focusIsInDialog()).toBe(true);
      visited.add(document.activeElement);
    }
    // The item list (so it can be scrolled), Cancel and Move to quarantine.
    expect(visited.size).toBe(3);
  });

  it("keeps Tab inside while moving, when both buttons are disabled", async () => {
    render(<Page busy />);
    await open();
    for (let i = 0; i < 3; i++) {
      await userEvent.tab();
      expect(focusIsInDialog()).toBe(true);
    }
  });

  it.each([
    ["Escape", () => userEvent.keyboard("{Escape}")],
    ["Cancel", () => userEvent.click(screen.getByRole("button", { name: "Cancel" }))],
  ])("returns focus to the button that opened it after %s", async (_, close) => {
    render(<Page />);
    await open();
    await close();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener()).toHaveFocus();
  });

  it("returns focus in strict mode too, where effects run twice", async () => {
    render(
      <StrictMode>
        <Page />
      </StrictMode>,
    );
    await open();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(opener()).toHaveFocus();
  });

  it("leaves focus where the opener was when the move removed it", async () => {
    const confirm = vi.fn();
    render(<Page onConfirm={confirm} />);
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Move to quarantine" }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByTestId("preview")).toHaveFocus();
  });
});
