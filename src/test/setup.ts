import "@testing-library/jest-dom/vitest";
import { clearMocks } from "@tauri-apps/api/mocks";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";
import { forgetTabs } from "../lib/tabMemory";

// The first-run tour would cover every page under test; tests of the tour clear this.
beforeEach(() => localStorage.setItem("sentinel.tour.seen.v1", "1"));

afterEach(() => {
  forgetTabs();
  cleanup();
  clearMocks();
});
