import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { configDefaults } from "vitest/config";

// Tauri expects a fixed dev port and must not have its console output cleared.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**", "**/target/**", "**/.claude/**"] },
  },
  build: {
    target: "es2022",
    // The CSP (default-src 'self') refuses data: fonts, so font files are never inlined,
    // however small a subset is.
    assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
  },
  test: {
    environment: "jsdom",
    // .claude holds other checkouts of this repository (git worktrees).
    // scripts/release has its own node:test suite (node --test scripts/release/release.test.mjs).
    exclude: [...configDefaults.exclude, ".claude/**", "scripts/**"],
    setupFiles: ["./src/test/setup.ts"],
    // styles.test.ts reads the stylesheet as text; without this Vitest hands it an empty one.
    css: { include: [/index\.css/] },
  },
});
