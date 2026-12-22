// @vitest-environment jsdom
import { syntaxTree } from "@codemirror/language";
import { type ChangeSpec, type EditorState } from "@codemirror/state";
import { afterEach, describe, expect, it } from "vitest";

import { destroyEditors, makeEditor } from "../core/editorTestHarness";
import {
  addColumnAfter,
  addColumnBefore,
  addRowAbove,
  addRowBelow,
  deleteColumn,
  deleteRow,
} from "./tableEditCommands";

/** Place the cursor at the first occurrence of `at`, run `cmd`, return the doc. */
function run(
  doc: string,
  at: string,
  cmd: (state: EditorState, pos: number) => ChangeSpec | null,
): string {
  const pos = doc.indexOf(at);
  const view = makeEditor(doc, pos);
  const change = cmd(view.state, pos);
  if (change) view.dispatch({ changes: change });
  return view.state.doc.toString();
}

describe("table structural commands", () => {
  afterEach(destroyEditors);

  it("addRowBelow appends an empty row after the current body row", () => {
    expect(run("| A | B |\n| --- | --- |\n| 1 | 2 |", "1", addRowBelow)).toBe(
      "| A | B |\n| --- | --- |\n| 1 | 2 |\n|  |  |",
    );
  });

  it("addRowBelow from the header inserts the first body row after the delimiter", () => {
    expect(run("| A | B |\n| --- | --- |\n| 1 | 2 |", "A", addRowBelow)).toBe(
      "| A | B |\n| --- | --- |\n|  |  |\n| 1 | 2 |",
    );
  });

  it("addRowAbove inserts an empty row above the current body row", () => {
    expect(run("| A | B |\n| --- | --- |\n| 1 | 2 |", "1", addRowAbove)).toBe(
      "| A | B |\n| --- | --- |\n|  |  |\n| 1 | 2 |",
    );
  });

  it("deleteRow removes the body row at the cursor", () => {
    expect(run("| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |", "1", deleteRow)).toBe(
      "| A | B |\n| --- | --- |\n| 3 | 4 |",
    );
  });

  it("deleteRow is a no-op on the header row", () => {
    const doc = "| A | B |\n| --- | --- |\n| 1 | 2 |";
    expect(run(doc, "A", deleteRow)).toBe(doc);
  });

  it("returns null when the cursor isn't in a table", () => {
    const view = makeEditor("just a paragraph", 2);
    expect(addRowBelow(view.state, 2)).toBeNull();
    expect(deleteRow(view.state, 2)).toBeNull();
  });

  it("a later line of dashes is a body row: addRowBelow extends the one table", () => {
    const doc = "| A |\n| --- |\n| 1 |\n| B |\n| --- |\n| 2 |";
    expect(run(doc, "2", addRowBelow)).toBe(
      "| A |\n| --- |\n| 1 |\n| B |\n| --- |\n| 2 |\n|  |",
    );
  });

  it("deleteColumn keeps a pipe after an escaped backslash inside its cell", () => {
    // GFM splits the cells before reading escapes, so `\\|` is an escaped
    // pipe there too, and the header has two cells.
    const doc = "| a \\\\| b | c |\n|---|---|\n| 1 | 2 |";
    expect(run(doc, "c", deleteColumn)).toBe("| a \\\\| b |\n|---|\n| 1 |");
  });

  it("deleteColumn keeps an escaped pipe inside its cell", () => {
    const doc = "| x \\| y | z |\n|---|---|\n| 1 | 2 |";
    expect(run(doc, "z", deleteColumn)).toBe("| x \\| y |\n|---|\n| 1 |");
  });

  describe("a table without outer pipes", () => {
    const doc = "a | b | c\n--|--|--\n1 | 2 | 3";

    it("deleteColumn removes the cursor's column, not its neighbour", () => {
      expect(run(doc, "a", deleteColumn)).toBe(" b | c\n--|--\n 2 | 3");
      expect(run(doc, "b", deleteColumn)).toBe("a | c\n--|--\n1 | 3");
      expect(run(doc, "c", deleteColumn)).toBe("a | b \n--|--\n1 | 2 ");
    });

    it("addColumnAfter on the last column adds a column with its outer pipe", () => {
      expect(run(doc, "c", addColumnAfter)).toBe("a | b | c |  |\n--|--|-- | --- |\n1 | 2 | 3 |  |");
    });

    it("addColumnBefore on the first column adds a column with its outer pipe", () => {
      expect(run(doc, "a", addColumnBefore)).toBe("|  | a | b | c\n| --- | --|--|--\n|  | 1 | 2 | 3");
    });

    it("deleting down to one column keeps the rows as table rows", () => {
      expect(run("a | b\n--|--\n1 | 2", "b", deleteColumn)).toBe("|a |\n|--|\n|1 |");
      expect(run("a | b\n--|--\n1 | 2", "a", deleteColumn)).toBe("| b|\n|--|\n| 2|");
    });
  });

  it("deleteColumn blanks a short row's only cell instead of deleting the row", () => {
    // Removing the line, or leaving a lone pipe, would end the table there
    // and turn the rows below into prose.
    expect(run("| a | b |\n|---|---|\n| x\n| y | z |", "a", deleteColumn)).toBe("| b |\n|---|\n| |\n| z |");
  });

  it("deleteColumn deletes the cell of a row written without pipes", () => {
    // GFM reads `x` as a row of the table, with one cell, under `a`.
    expect(run("| a | b |\n|---|---|\nx\n| y | z |", "a", deleteColumn)).toBe("| b |\n|---|\n| |\n| z |");
  });

  it("deleteColumn leaves every row a row of the same table", () => {
    const docs = [
      "| a | b |\n|---|---|\nx\n| y | z |",
      "a | b\n--|--\n1 | 2",
      "a | b | c\n--|--|--\n1 | 2 | 3",
      "| a | b |\n|---|---|\n| x\n| y | z |",
      "| a | b\n|---|---\n| 1 | 2",
      "a | b |\n--|--|\n1 | 2 |",
    ];
    for (const doc of docs) {
      for (const at of ["a", "b"]) {
        const after = run(doc, at, deleteColumn);
        const view = makeEditor(after, 0);
        const lines = after.split("\n").length;
        const tables: number[] = [];
        syntaxTree(view.state).iterate({ enter: (n) => { if (n.name === "Table") tables.push(view.state.doc.lineAt(n.to).number - view.state.doc.lineAt(n.from).number + 1); } });
        expect(tables, `${JSON.stringify(doc)} delete ${at} -> ${JSON.stringify(after)}`).toEqual([lines]);
      }
    }
  });

  it("addColumnAfter adds a column to the right of the cursor, in every row", () => {
    expect(run("| A | B |\n| --- | --- |\n| 1 | 2 |", "A", addColumnAfter)).toBe(
      "| A |  | B |\n| --- | --- | --- |\n| 1 |  | 2 |",
    );
  });

  it("addColumnBefore adds a column to the left of the cursor", () => {
    expect(run("| A | B |\n| --- | --- |\n| 1 | 2 |", "B", addColumnBefore)).toBe(
      "| A |  | B |\n| --- | --- | --- |\n| 1 |  | 2 |",
    );
  });

  it("deleteColumn removes the cursor's column from every row", () => {
    expect(
      run("| A | B | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |", "B", deleteColumn),
    ).toBe("| A | C |\n| --- | --- |\n| 1 | 3 |");
  });

  it("deleteColumn is a no-op on a single-column table", () => {
    const doc = "| A |\n| --- |\n| 1 |";
    expect(run(doc, "A", deleteColumn)).toBe(doc);
  });
});
