// @vitest-environment jsdom
/**
 * Records the line-key machine: what Backspace, Enter, Tab, Shift-Tab, Delete,
 * a typed marker, the arrow keys, word deletion, the formatting shortcuts and
 * a paste do on every kind of line, under every kind of line, with the caret
 * at each place. Runs for `pnpm record:keys` only, after a change that is
 * meant; the parts (`parts.ts`) compare the editor with what is recorded.
 */
import { describe, expect, it } from "vitest";

import { checkLineKeys } from "./check";
import { HOST } from "./hostExample";

describe.runIf(import.meta.env.RECORD_LINE_KEYS)("record the line keys", () => {
  it("of the editor", { timeout: 1_800_000 }, async () => {
    const report = await checkLineKeys();
    await expect(report.table).toMatchFileSnapshot("../../../model/line-keys.tsv");
    await expect(report.tla).toMatchFileSnapshot("../../../model/LineKeysRules.tla");
    await expect(`${report.uncovered.join("\n")}\n`).toMatchFileSnapshot("../../../model/line-keys.uncovered.tsv");
  });

  it("of the editor with a host's module", { timeout: 1_800_000 }, async () => {
    const report = await checkLineKeys(HOST);
    await expect(report.table).toMatchFileSnapshot("../../../model/host-example/line-keys.tsv");
    await expect(report.tla).toMatchFileSnapshot("../../../model/host-example/LineKeysRules.tla");
  });
});
