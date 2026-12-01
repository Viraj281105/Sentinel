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
  build: { target: "es2022" },
  test: {
    environment: "jsdom",
    // .claude holds other checkouts of this repository (git worktrees).
    exclude: [...configDefaults.exclude, ".claude/**"],
    setupFiles: ["./src/test/setup.ts"],
  },
});
