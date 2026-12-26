// @vitest-environment jsdom
/** One line of a note, however it is selected, pasted or dropped at any place
 *  inside the text of another, gives it its words: no marker, no line break. */
import type { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { excerpt } from "../inline/excerpt";
import { mount, paste, unmount } from "../lineKeys/drive";
import { copiedFrom } from "./copiedFrom";

/** Lines whose text is `Qq`, each with the lines around it. */
const SOURCES = ["Qq\nz", "# Qq\nz", "### Qq\n\nz", "- Qq\n- z", "* Qq", "3. Qq\n4. z", "- [ ] Qq\n- z", "- [x] Qq", "- y\n  - Qq\n- z", "- y\n  Qq\n- z", "1. y\n   1. Qq\n2. z", "- y\n  - [ ] Qq"];
/** Lines whose text is `abc`. */
const TARGETS = ["abc", "k\nabc\nl", "# abc", "- abc\n- k", "- k\n  - abc", "- k\n  abc\n- l", "5. abc\n6. k", "- [ ] abc", "> abc", "> - abc\n> - k", "**abc** k", "*abc*\nk", "[abc](u)"];
const WAYS = { "its text": "text", "with its marker": "marker", "with its line break": "whole" } as const;

function selection(note: string, way: (typeof WAYS)[keyof typeof WAYS], base = 0): { from: number; to: number } | null {
  const text = note.indexOf("Qq", base);
  const end = text + 2;
  if (way === "text") return { from: text, to: end };
  const from = note.lastIndexOf("\n", text) + 1;
  if (way === "marker") return { from, to: end };
  return end < note.length ? { from, to: end + 1 } : null;
}

const select = (view: EditorView, { from, to }: { from: number; to: number }) => view.dispatch({ selection: { anchor: from, head: to } });

/** Each source, target and place in the target's text. */
function* cases(way: (typeof WAYS)[keyof typeof WAYS]) {
  for (const source of SOURCES) {
    if (!selection(source, way)) continue;
    for (const target of TARGETS) {
      for (const offset of [1, 2]) {
        const at = target.indexOf("abc") + offset;
        yield { source, target, at, expected: `${target.slice(0, at)}Qq${target.slice(at)}` };
      }
    }
  }
}

describe.each(Object.entries(WAYS))("a line selected %s", (_name, way) => {
  it("joins the text it is pasted in", () => {
    const wrong: unknown[] = [];
    let all = 0;
    for (const { source, target, at, expected } of cases(way)) {
      all += 1;
      const { from, to } = selection(source, way)!;
      let view = mount(`${source}‸`);
      const clip = { text: excerpt(view.state, from, to), from: copiedFrom(view.state, from, to) };
      unmount(view);
      view = mount(`${target.slice(0, at)}‸${target.slice(at)}`);
      paste(view, clip);
      const after = view.state.doc.toString();
      if (after !== expected) wrong.push({ source, target, at, after });
      unmount(view);
    }
    expect(all).toBeGreaterThan(200);
    expect({ count: wrong.length, first: wrong.slice(0, 6) }).toEqual({ count: 0, first: [] });
  });

  it.each(["move.drop", "input.drop"])("joins the text it is dropped in (%s)", (userEvent) => {
    const wrong: unknown[] = [];
    for (const { source, target, at, expected } of cases(way)) {
      const note = `${target}\n\n---\n\n${source}`;
      const view = mount(`${note}‸`);
      const range = selection(note, way, target.length)!;
      select(view, range);
      const insert = { from: at, insert: note.slice(range.from, range.to) };
      const changes = view.state.changes(userEvent === "move.drop" ? [range, insert] : insert);
      view.dispatch({ changes, selection: { anchor: changes.mapPos(at, -1), head: changes.mapPos(at, 1) }, userEvent });
      const after = view.state.doc.toString();
      const { from, to } = view.state.selection.main;
      const isRight = after.startsWith(`${expected}\n\n---\n`) && view.state.sliceDoc(from, to) === "Qq" && after.split("Qq").length === (userEvent === "move.drop" ? 2 : 3);
      if (!isRight) wrong.push({ source, target, at, after, selected: view.state.sliceDoc(from, to) });
      unmount(view);
    }
    expect({ count: wrong.length, first: wrong.slice(0, 6) }).toEqual({ count: 0, first: [] });
  });
});
