import { ChangeSet, RangeSet } from "@codemirror/state";
import { Decoration, type DecorationSet } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { TableRuns } from "./tableRuns";

/** Tables five characters long, one every ten, each referring to the labels given for it. */
function tables(
  count: number,
  references: (index: number) => string[],
): DecorationSet {
  return RangeSet.of(
    Array.from({ length: count }, (_, i) =>
      Decoration.replace({
        block: true,
        references: new Set(references(i)),
      }).range(i * 10, i * 10 + 5),
    ),
  );
}

describe("tables in runs by the labels they refer to", () => {
  it("finds a table an edit put where a run began, when the edit deleted that start", () => {
    // Runs start at tables 0, 64 and 128. One edit replaces tables 63 and 64,
    // and with them the start of the second run, by two tables that refer
    // to the same labels the other way round.
    const before = tables(130, (i) => (i === 63 ? ["lab"] : []));
    const changes = ChangeSet.of(
      { from: 630, to: 645, insert: "x".repeat(15) },
      1_300,
    );
    const after = tables(130, (i) => (i === 64 ? ["lab"] : []));
    const runs = TableRuns.of(before).after(
      after,
      changes,
      [{ from: 630, to: 645 }],
      false,
    );
    expect(runs.referring(after, new Set(["lab"]))).toEqual([
      { from: 640, to: 645 },
    ]);
  });

  it("keeps one run for the text left after an edit deletes every table", () => {
    const before = tables(300, () => []);
    const runs = TableRuns.of(before);
    expect(runs.count).toBe(5);
    const after = runs.after(
      RangeSet.empty,
      ChangeSet.of({ from: 0, to: 3_000, insert: "text" }, 3_000),
      [],
      false,
    );
    expect(after.count).toBe(1);
  });
});
