// @vitest-environment jsdom
// Starting and leaving a sub-list through the editor's own bindings. An
// empty sub-item sits under its parent's text, where CommonMark won't let
// it start an item; the editor's dialect keeps it one (editorDialect.ts).
import { describe, expect, it } from "vitest";

import { marked, mount, press, unmount } from "../lineKeys/drive";

function after(doc: string, keys: Array<string | { key: string; shift: boolean }>): string[] {
  const view = mount(doc);
  try {
    return keys.map((key) => (press(view, key), marked(view)));
  } finally {
    unmount(view);
  }
}

const SHIFT_TAB = { key: "Tab", shift: true };

describe("an empty sub-item", () => {
  for (const [parent, item, nested] of [
    ["- one", "- ", "  - "],
    ["1. one", "2. ", "   1. "],
    ["- one", "1. ", "  1. "],
    ["1. one", "- ", "   - "],
  ]) {
    const doc = `${parent}\n${item}‸`, sub = `${parent}\n${nested}‸`;

    it(`under \`${parent}\` nests with Tab and comes back with Shift-Tab: ${item}`, () => {
      expect(after(doc, ["Tab", SHIFT_TAB])).toEqual([sub, doc]);
    });

    it(`under \`${parent}\` comes back with Enter: ${item}`, () => {
      expect(after(doc, ["Tab", "Enter"])).toEqual([sub, doc]);
    });

    it(`under \`${parent}\` loses its marker to Backspace: ${item}`, () => {
      expect(after(doc, ["Tab", "Backspace"])).toEqual([sub, `${parent}\n${" ".repeat(nested.length - item.length)}‸`]);
    });
  }
});
