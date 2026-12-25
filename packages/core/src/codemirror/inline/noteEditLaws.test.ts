// @vitest-environment jsdom
/** Backspace, typing, a paste and Enter over every selection of whole notes. */

import type { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";

import { paste, press, type } from "../lineKeys/drive";
import { changed, everyNote } from "./noteLaws";

vi.setConfig({ testTimeout: 180_000 });

const EDITS: Record<string, (view: EditorView) => void> = {
  "Backspace": (view) => void press(view, "Backspace"),
  "typing": (view) => type(view, "7"),
  "pasting bold": (view) => paste(view, { text: "**7**" }),
  "Enter": (view) => void press(view, "Enter"),
};

const signs = (drawn: string): string => drawn.replace(/[\w]/g, "").split("").sort().join("");

describe.each(Object.entries(EDITS))("%s over a selection of a note", (_name, edit) => {
  it("leaves the letters around it in their styles, and shows no marker", () => {
    const { wrong, all, still } = everyNote(edit, (before, after, taken) => {
      const [first] = taken;
      // In code a marker is text.
      const put = edit === EDITS["pasting bold"] && /InlineCode|FencedCode/.test(before.styles.get(first)!) ? 4 : 0;
      const [had, has] = [signs(before.drawn).length + put, signs(after.drawn).length];
      if (has > had) return `drawn ${after.drawn}`;
      // A sign that was text may find its pair, as when it is typed.
      if (has < had) return null;
      return changed(before, after, [...before.styles.keys()].filter((letter) => !taken.has(letter)));
    });
    // Only an edit that would leave one fence of a code block is refused.
    expect({ wrong, all }).toEqual({ wrong: [], all: 3504 });
    expect(still.filter((note) => !note.includes("```"))).toEqual([]);
    expect(still).toHaveLength(228);
  });
});
