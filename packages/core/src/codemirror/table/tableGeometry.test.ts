// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { destroyEditors, makeEditor } from "../core/editorTestHarness";
import { columnAt, pipes } from "./tableGeometry";

describe("table geometry from the parser", () => {
  afterEach(destroyEditors);

  it("pipes leaves out an escaped pipe and keeps the one after an escaped backslash", () => {
    const doc = "| x \\| y | a \\\\| b |\n|---|---|---|\n| 1 | 2 | 3 |";
    const view = makeEditor(doc, 0);
    const header = view.state.doc.line(1);
    expect(pipes(view.state, header).map((p) => p - header.from)).toEqual([0, 9, 15, 19]);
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
