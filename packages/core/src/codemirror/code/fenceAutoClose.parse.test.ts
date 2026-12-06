/**
 * What the fence filter costs a key typed outside any fence: no parse. It
 * reads the tree only for a key on a line that can be a fence's own row, so
 * an ordinary key in a long paragraph leaves the paragraph to the editor's
 * one reparse, cut short or not.
 */
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorSelection, EditorState } from "@codemirror/state";
import { afterEach, describe, expect, it } from "vitest";

import { setParseBudget } from "../core/parseBudget";
import { parsed } from "../core/randomEdits";
import { fenceTypeAutoClose } from "./fenceAutoClose";

const parser = Object.getPrototypeOf(markdownLanguage.parser) as { parseInline(text: string, offset: number): unknown };

/** Characters handed to the inline parser while `run` runs. */
function inlineCharsParsed(run: () => void): number {
  const original = parser.parseInline;
  let chars = 0;
  parser.parseInline = function (text, offset) {
    chars += text.length;
    return original.call(this, text, offset);
  };
  try {
    run();
  } finally {
    parser.parseInline = original;
  }
  return chars;
}

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
});

describe("the fence filter, for a key in a long paragraph", () => {
  const pad = (i: number) => String(i).padStart(6, "0");
  const keys = (lines: number, extensions: unknown[]) => {
    const doc = Array.from({ length: lines }, (_, i) => `line ${pad(i)} of one paragraph with *emphasis*`).join("\n");
    let state = parsed(EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage }), ...(extensions as never[])] }));
    restore = setParseBudget("one chunk per transaction");
    let at = doc.indexOf(`line ${pad(lines >> 1)}`);
    return inlineCharsParsed(() => {
      for (let k = 0; k < 3; k++) {
        state = state.update({ changes: { from: at, insert: "x" }, selection: EditorSelection.cursor(at + 1), userEvent: "input.type" }).state;
        at += 1;
      }
    });
  };

  it("parses no more than the editor does without it", () => {
    expect(keys(2_000, [fenceTypeAutoClose])).toBe(keys(2_000, []));
  });
});
