import { useEffect, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** Keeps Tab inside `box` while it is open, then puts focus back where it was. */
export function useModalFocus(box: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    // Where focus was, then everything around it, in case it is gone by the time this closes.
    const from: HTMLElement[] = [];
    for (let e = document.activeElement; e instanceof HTMLElement && e !== document.body; e = e.parentElement) {
      from.push(e);
    }
    function onKeyDown(e: globalThis.KeyboardEvent) {
      const dialog = box.current;
      if (e.key !== "Tab" || !dialog) return;
      const inside = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = inside[0];
      const last = inside[inside.length - 1];
      const at = document.activeElement;
      // A button that became disabled drops focus outside; bring it back in.
      const outside = !dialog.contains(at) || at === dialog;
      if (!first || !last) {
        e.preventDefault();
        dialog.focus();
      } else if (outside || at === (e.shiftKey ? first : last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const back = from.find((e) => e.isConnected);
      if (!back) return;
      // A surrounding block cannot take focus unless told it may.
      if (back !== from[0] && !back.hasAttribute("tabindex")) back.tabIndex = -1;
      back.focus();
    };
  }, [box]);
}
