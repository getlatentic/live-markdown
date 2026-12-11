// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { destroyEditors, makeEditor } from "../core/editorTestHarness";
import { columnAt, modelAt, pipes } from "./tableGeometry";

const DOC = "para\n\n| A | B |\n| --- | --- |\n| 1 | 2 |";
const TABLE_FROM = DOC.indexOf("| A");

describe("modelAt", () => {
  afterEach(destroyEditors);

  it("resolves the table from its own start boundary (keyboard entry + cell nav rely on this)", () => {
    // `resolveInner(pos, +1)` — a `0` side returns the gap before the table here.
    expect(modelAt(makeEditor(DOC, 0).state, TABLE_FROM)?.from).toBe(TABLE_FROM);
  });

  it("resolves the table from a position inside a cell", () => {
    expect(modelAt(makeEditor(DOC, 0).state, DOC.indexOf("1"))?.from).toBe(TABLE_FROM);
  });

  it("is null outside any table", () => {
    expect(modelAt(makeEditor(DOC, 0).state, 1)).toBeNull();
  });
});

describe("table geometry from the parser", () => {
  afterEach(destroyEditors);

  it("pipes leaves out an escaped pipe, and one after an escaped backslash", () => {
    // GFM splits the cells before reading escapes, so `\\|` is escaped too.
    const doc = "| x \\| y | a \\\\| b |\n|---|---|\n| 1 | 2 |";
    const view = makeEditor(doc, 0);
    const header = view.state.doc.line(1);
    expect(pipes(view.state, header).map((p) => p - header.from)).toEqual([0, 9, 19]);
  });

  it.each([
    ["an indent", "  | a | b |\n  | - | - |\n  | 1 | 2 |"],
    ["a quote", "> | a | b |\n> | - | - |\n> | 1 | 2 |"],
    ["a list marker", "- | a | b |\n  | - | - |\n  | 1 | 2 |"],
  ])("pipes finds a row that stands behind %s", (_name, doc) => {
    const view = makeEditor(doc, 0);
    expect(pipes(view.state, view.state.doc.line(1))).toEqual([2, 6, 10]);
  });

  it("columnAt counts cells in a table without outer pipes", () => {
    const doc = "a | b | c\n--|--|--\n1 | 2 | 3";
    const view = makeEditor(doc, 0);
    expect(["a", "b", "c", "1", "2", "3"].map((t) => columnAt(view.state, doc.indexOf(t)))).toEqual([0, 1, 2, 0, 1, 2]);
  });

  it("columnAt counts cells after an escaped pipe", () => {
    const doc = "| x \\| y | z |\n|---|---|\n| 1 | 2 |";
    const view = makeEditor(doc, 0);
    expect(columnAt(view.state, doc.indexOf("z"))).toBe(1);
  });
});
