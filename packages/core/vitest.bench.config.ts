/**
 * `pnpm bench`: the timing run in `bench/timing.bench.ts`, in the same WebKit
 * as the browser tier. It reports milliseconds and asserts nothing; the work
 * budget runs with the browser tests.
 */

import { defineConfig } from "vitest/config";

import browser from "./vitest.browser.config";

export default defineConfig({
  ...browser,
  test: { ...browser.test, include: ["bench/timing.bench.ts"] },
});
