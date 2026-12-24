/**
 * @browser: a caret sent to the start of a line — Cmd-Left, Home, Ctrl-A, a
 * click at the left edge — rests at the line's text, never in front of its
 * hidden marker, where a letter would turn the marker into text.
 */

import { userEvent } from "@vitest/browser/context";
import { afterEach, describe, expect, it } from "vitest";

import { mount, unmount } from "../lineKeys/drive";

let view: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (view) unmount(view);
  view = null;
});

const settled = () => new Promise((resolve) => setTimeout(resolve, 60));

async function pressing(before: string, keys: string[]): Promise<string> {
  view = mount(before);
  view.focus();
  for (const key of keys) {
    await userEvent.keyboard(key);
    await settled();
  }
  return view.state.doc.toString();
}

const mac = /Mac/.test(navigator.platform);
const CMD_LEFT = "{Meta>}{ArrowLeft}{/Meta}";
const WORD_LEFT = mac ? "{Alt>}{ArrowLeft}{/Alt}" : "{Control>}{ArrowLeft}{/Control}";
const TO_LINE_START = mac ? [["Home", "{Home}"], ["Cmd-Left", CMD_LEFT], ["Ctrl-A", "{Control>}a{/Control}"]] : [["Home", "{Home}"]];

const LINES = [
  ["# He‸ad", "# ZHead"],
  ["- he‸ad", "- Zhead"],
  ["12. he‸ad", "12. Zhead"],
  ["- [ ] he‸ad", "- [ ] Zhead"],
  ["> he‸ad", "> Zhead"],
  ["- # He‸ad", "- # ZHead"],
  ["> # He‸ad", "> # ZHead"],
  ["- > he‸ad", "- > Zhead"],
  ["- a\n  - he‸ad", "- a\n  - Zhead"],
  ["- **he‸ad**", "- Z**head**"],
  ["he‸ad", "Zhead"],
];

describe.each(TO_LINE_START)("%s", (_name, key) => {
  it.each(LINES)("goes to the text of %j, and stays there", async (line, typed) => {
    expect(await pressing(`p\n\n${line}`, [key, "Z"])).toBe(`p\n\n${typed}`);
    unmount(view!);
    expect(await pressing(`p\n\n${line}`, [key, key, "Z"])).toBe(`p\n\n${typed}`);
  });

  it("goes in front of what only looks like a marker, in code", async () => {
    expect(await pressing("```\n- he‸ad\n```", [key, "Z"])).toBe("```\nZ- head\n```");
  });
});

it.each(LINES)("a click at the left edge of %j rests at its text", async (line, typed) => {
  view = mount(`p\n\n${line}`);
  view.focus();
  await settled();
  const rect = view.coordsAtPos(view.state.selection.main.head)!;
  const row = document.elementFromPoint(view.contentDOM.getBoundingClientRect().left + 1, (rect.top + rect.bottom) / 2)!;
  const box = row.getBoundingClientRect();
  await userEvent.click(row, { position: { x: 1, y: (rect.top + rect.bottom) / 2 - box.top } });
  await settled();
  await userEvent.keyboard("Z");
  expect(view.state.doc.toString()).toBe(`p\n\n${typed}`);
});

it("a caret already at the text of a marked line still leaves it word by word", async () => {
  expect(await pressing("one two\n# ‸Head", [WORD_LEFT, "Z"])).toBe("one twoZ\n# Head");
});

it("a letter typed as a note opens goes to the text of its first line", async () => {
  expect(await pressing("‸# Head", ["Z"])).toBe("# ZHead");
  unmount(view!);
  expect(await pressing("‸- [ ] task", ["Z"])).toBe("- [ ] Ztask");
});

it.each([
  ["{ArrowDown}", "‸p\n- item", "p\n- Zitem"],
  ["{ArrowDown}{ArrowDown}", "‸long\n- item\nlong", "long\n- item\nZlong"],
  ["{ArrowUp}", "# Head\n‸p", "# ZHead\np"],
  ["{ArrowLeft}", "one\n- ‸item", "oneZ\n- item"],
])("%s from %j ends at text", async (key, before, after) => {
  expect(await pressing(before, [key, "Z"])).toBe(after);
});

it.runIf(mac)("Ctrl-B at a line's text goes to the line above", async () => {
  expect(await pressing("one\n- ‸item", ["{Control>}b{/Control}", "Z"])).toBe("oneZ\n- item");
});

it("a selection back to the start of a line still takes its marker", async () => {
  await pressing("p\n\n# He‸ad", ["{Shift>}{Home}{/Shift}", "{Shift>}{Home}{/Shift}"]);
  expect(view!.state.selection.main.from).toBe(3);
});

it("Left from a nested item's indent goes to the line above, never right", async () => {
  expect(await pressing("- one\n ‸ - two", ["{ArrowLeft}", "Z"])).toBe("- oneZ\n  - two");
});

it("lines put at the very start of a note stay above its heading", () => {
  view = mount("‸## Head");
  view.dispatch({ changes: { from: 0, insert: "p\n\n" }, userEvent: "input.paste" });
  expect(view.state.doc.toString()).toBe("p\n\n## Head");
});
