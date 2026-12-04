// @vitest-environment jsdom
/**
 * The driver presses keys on the whole parsed note. CodeMirror parses for a
 * few milliseconds per transaction; on a busy machine that stops short, and a
 * rule reading the tree answers "plain text" past where it stops, so the same
 * key on the same note gave a different outcome from one run to the next.
 */
import { ParseContext, syntaxTree } from "@codemirror/language";
import { afterEach, expect, it } from "vitest";

import { marked, mount, press, unmount } from "./drive";
import type { EditorView } from "@codemirror/view";

const views: EditorView[] = [];
afterEach(() => views.splice(0).forEach(unmount));

/** Runs `make` with every parse round on a budget of a second or less (a
 *  transaction's own) stopping before it parses anything. */
function withShortParsesCut<T>(make: () => T): T {
  const context = ParseContext.prototype as unknown as { work: Work };
  const work = context.work;
  context.work = function (until, upto) {
    return typeof until === "number" && until < 1_000 ? work.call(this, () => true, upto) : work.call(this, until, upto);
  };
  try {
    return make();
  } finally {
    context.work = work;
  }
}

/** One round of parse work; CodeMirror marks the method internal. */
type Work = (this: ParseContext, until: unknown, upto?: number) => boolean;

it("presses a key on the whole tree when the editor's own parse stops short", () => {
  const note = "> said\n| A | B |\n| --- | --- |\n| 1 | 2 |\n  - ‸word text\nafter";
  const whole = mount(note);
  views.push(whole);
  press(whole, "Backspace");

  const cut = withShortParsesCut(() => {
    const view = mount(note);
    views.push(view);
    expect(syntaxTree(view.state).length).toBe(view.state.doc.length);
    press(view, "Backspace");
    return view;
  });
  expect(syntaxTree(cut.state).length).toBe(cut.state.doc.length);
  expect(marked(cut)).toBe(marked(whole));
});
