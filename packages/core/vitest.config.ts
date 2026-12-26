/**
 * Default tier: jsdom and node. Suites that need layout — geometry, caret,
 * click placement, contenteditable — end in `.browser.test.ts` and run in real
 * WebKit instead (`vitest.browser.config.ts`), because jsdom has no layout
 * engine and green-lights all of it silently.
 *
 * `environment: "node"` is the default; a suite that needs a DOM declares
 * `// @vitest-environment jsdom` at its top.
 */

import { defineConfig } from "vitest/config";

import { ByTime } from "./vitest.shards";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    setupFiles: ["vitest.setup.ts"],
    // The work guards build notes ten times larger and fuzz hundreds of
    // edits; on a loaded machine one can pass the 5 s default.
    testTimeout: 30_000,
    sequence: { sequencer: ByTime },
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/*.browser.test.ts",
    ],
  },
});
