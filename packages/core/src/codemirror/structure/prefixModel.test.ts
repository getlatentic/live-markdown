// @vitest-environment jsdom
/** The prefixes `model/BlockPrefix.lean` proves right for notes of any length
 *  and depth: `block-prefix.tsv` is how its reader reads a note and how its
 *  printer writes it, `block-enter.tsv` what Enter in an item makes of one. */

import { expect, it } from "vitest";

import enters from "../../../model/block-enter.tsv?raw";
import readings from "../../../model/block-prefix.tsv?raw";
import { mount, press, unmount } from "../lineKeys/drive";
import type { ModelLine } from "./model";
import { printLine } from "./print";
import { readSpan } from "./read";

const rowsOf = (table: string) => table.trimEnd().split("\n").map((row) => row.split("\t").map((cell) => cell.split("\\n")));

const shown = ({ containers, marks, text }: ModelLine): string =>
  `${containers.map((container) => (container.kind === "quote" ? ">" : `${container.indent}${container.marker}${container.padding}`)).join(" ")}|${marks.size}|${text}`;

it("reads and writes a line's quotes and items as the proved definitions do", () => {
  const rows = rowsOf(readings);
  const wrong: unknown[] = [];
  for (const [note, read, written] of rows) {
    const view = mount(`‸${note.join("\n")}`);
    const { state } = view;
    unmount(view);
    readSpan(state, 1, note.length).lines.forEach((line, i) => {
      // The tree ends an item at its last text: an empty line below is in none.
      if (line.text === "") return;
      if (shown(line) !== read[i]) wrong.push({ note, line: i, editor: shown(line), proof: read[i] });
      else if (line.written === line.containers.length && printLine({ ...line, source: null, spelled: null }) !== written[i]) wrong.push({ note, line: i, editor: printLine({ ...line, source: null, spelled: null }), proof: written[i] });
    });
  }
  expect(rows.length).toBeGreaterThan(1000);
  expect(wrong).toEqual([]);
});

it("splits an item as the proved definition does", () => {
  const rows = rowsOf(enters);
  const wrong = rows.flatMap(([before, after]) => {
    const view = mount(before.join("\n"));
    press(view, "Enter");
    const made = view.state.doc.toString();
    unmount(view);
    return made === after.join("\n") ? [] : [{ before, editor: made, proof: after.join("\n") }];
  });
  expect(rows.length).toBeGreaterThan(200);
  expect(wrong).toEqual([]);
});
