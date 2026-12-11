// The tab each page last showed, so leaving a page and coming back keeps your place.
// Kept for the session only.
export const lastTab = new Map<string, string>();

/** For tests: forget every remembered tab. */
export function forgetTabs() {
  lastTab.clear();
}
