/** @browser: selections from one block into another, replaced with real keys,
 *  as `model/LeafBlocks.lean` proves they leave the note, and fences typed
 *  inside a code block. */

import { userEvent } from "@vitest/browser/context";
import { expect, it } from "vitest";

import edits from "../../../model/leaf-edits.tsv?raw";
import { marked, mount, unmount } from "../lineKeys/drive";

const noteOf = (cell: string): string => cell.split("\\n").join("\n");

/** The document once it is `expected`, or what it is after a wait. */
async function settled(read: () => string, expected: string): Promise<string> {
  for (let waited = 0; read() !== expected && waited < 300; waited += 10) await new Promise((resume) => setTimeout(resume, 10));
  return read();
}

it("replaces a selection across blocks as the proved definition does", async () => {
  // One in eleven: every pair of blocks, and each kind of place in them.
  const rows = edits.trimEnd().split("\n").filter((_, i) => i % 11 === 0);
  const wrong: string[] = [];
  for (const row of rows) {
    const [cell, start, end, text, after] = row.split("\t");
    const note = noteOf(cell);
    const at = (place: string): number => {
      const [line, letter] = place.split(" ").map(Number);
      return note.split("\n").slice(0, line).reduce((sum, { length }) => sum + length + 1, letter);
    };
    const before = `${note.slice(0, at(start))}«${note.slice(at(start), at(end))}»${note.slice(at(end))}`;
    const view = mount(before);
    view.focus();
    await userEvent.keyboard(text || "{Backspace}");
    const made = await settled(() => view.state.doc.toString(), noteOf(after));
    if (made !== noteOf(after)) wrong.push(`${JSON.stringify(before)} ${text} -> ${JSON.stringify(made)}, not ${JSON.stringify(noteOf(after))}`);
    unmount(view);
  }
  expect(wrong.join("\n")).toBe("");
  expect(rows.length).toBeGreaterThan(250);
}, 120_000);

it.each([
  ["a fence typed in code", "```\na\n‸\n```\n\nb", "```", "````\na\n```‸\n````\n\nb"],
  ["Enter from text into code", "a«b\n\n```\nc»d\n```", "{Enter}", "a\n‸\n```\nd\n```"],
  ["typing after Enter from text into code", "a«b\n\n```\nc»d\n```", "{Enter}z", "a\nz‸\n```\nd\n```"],
  ["Backspace twice after a cut into code", "ab«c\n\n```\nd»e\n```", "{Backspace}{Backspace}", "a‸\n```\ne\n```"],
  ["Backspace back to one line in a quoted list", "> 1. x‸y", "{Enter}{Backspace}{Backspace}{Backspace}", "> 1. x‸y"],
])("%s", async (_name, before, keys, expected) => {
  const view = mount(before);
  view.focus();
  await userEvent.keyboard(keys);
  expect(await settled(() => marked(view), expected)).toBe(expected);
  unmount(view);
});
