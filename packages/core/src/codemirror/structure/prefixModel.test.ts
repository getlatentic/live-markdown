// @vitest-environment jsdom
/** The prefixes `model/BlockPrefix.lean` proves right for notes of any length
 *  and depth: `block-prefix.tsv` is how its reader reads a note and how its
 *  printer writes it, `block-enter.tsv` what Enter in an item makes of one, and `block-paste.tsv`
 *  what a paste does. */

import type { EditorView } from "@codemirror/view";
import { expect, it } from "vitest";

import enters from "../../../model/block-enter.tsv?raw";
import pastes from "../../../model/block-paste.tsv?raw";
import readings from "../../../model/block-prefix.tsv?raw";
import { marked, mount, paste, press, unmount } from "../lineKeys/drive";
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

/** What each line of a note stands in, and its text, whatever its columns. */
const reading = (view: EditorView): string =>
  readSpan(view.state, 1, view.state.doc.lines).lines.map((line) => `${line.containers.map((container) => (container.kind === "quote" ? ">" : container.marker)).join(" ")}|${line.marks.size}|${line.text.trim()}`).join("\n");

it("takes the split back with Backspace, as the proved definition does", () => {
  // The marker goes first, then the indent it leaves, then the lines join.
  // Spaces past the marker's own are text and go one by one before that, so
  // the lines below such an item may keep a column that reads the same.
  const wrong = rowsOf(enters).flatMap(([before]) => {
    const note = before.join("\n");
    const spaces = / *(?=x‸y(?:\n|$))/.exec(note)![0].length;
    const view = mount(note);
    const was = reading(view);
    press(view, "Enter");
    for (let presses = 0; presses < 2 + spaces; presses++) press(view, "Backspace");
    const same = spaces === 1 ? marked(view) === note : reading(view) === was;
    const editor = marked(view);
    unmount(view);
    return same ? [] : [{ note, editor }];
  });
  expect(wrong).toEqual([]);
});

it("pastes in an item as the proved definition does", () => {
  const rows = rowsOf(pastes);
  let escaped = 0;
  const wrong = rows.flatMap(([before, text, after]) => {
    const view = mount(`${before.join("\n")}‸`);
    paste(view, { text: text.join("\n") });
    const made = view.state.doc.toString();
    unmount(view);
    // In an ordered list the editor's grammar reads `2. b` under a line of
    // text as an item, where CommonMark reads text: its marker is escaped.
    const plain = made.replace(/(\d)\\(?=[.)])/g, "$1");
    if (plain !== made) escaped += 1;
    return plain === after.join("\n") ? [] : [{ before, text, editor: made, proof: after.join("\n") }];
  });
  expect(rows.length).toBeGreaterThan(3000);
  expect(wrong).toEqual([]);
  expect(escaped).toBeLessThan(100);
}, 120_000);
