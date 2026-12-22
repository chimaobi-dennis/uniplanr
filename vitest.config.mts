import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

const alias = { "@": path.resolve(import.meta.dirname, "src") };

// Two projects: component tests (*.test.tsx) run in jsdom with the design
// system setup; everything else is plain node.
export default defineConfig({
  plugins: [react()],
  resolve: { alias },
  test: {
    projects: [
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: "node",
          environment: "node",
          // PGlite tests spin up a real Postgres in WASM: give them room on a busy machine or CI runner.
          testTimeout: 30_000,
          hookTimeout: 120_000,
          include: ["src/**/*.test.ts", "tests/**/*.test.ts", "evals/**/*.test.ts"],
          exclude: ["tests/e2e/**", "node_modules/**"],
        },
      },
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: "dom",
          environment: "jsdom",
          globals: true,
          setupFiles: ["./src/components/test/setup.ts"],
          include: ["src/**/*.test.tsx"],
          css: false,
        },
      },
    ],
  },
});
