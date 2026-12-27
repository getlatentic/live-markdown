// @vitest-environment jsdom
/** Text dropped at the hidden hashes a heading ends in. In front of them and
 *  behind them look the same, and the browser can report either. */

import { describe, expect, it } from "vitest";

import { marked, mount, unmount } from "../lineKeys/drive";

const HEADING = "# c #";

describe.each([["in front of the hashes", 3], ["behind them", HEADING.length]])("a drop %s", (_where, offset) => {
  it.each([
    ["whole lines go under the heading", "«- x\n- y\n»\n# c #", "\n# c #\n«- x\n- y»"],
    ["a word goes on with its text", "a «x»\n\n# c #", "a \n\n# c«x» #"],
  ])("%s", (_what, before, after) => {
    const view = mount(before);
    const { from, to } = view.state.selection.main;
    const at = view.state.doc.length - HEADING.length + offset;
    view.dispatch({ changes: [{ from, to }, { from: at, insert: view.state.sliceDoc(from, to) }], userEvent: "move.drop" });
    expect(marked(view)).toBe(after);
    unmount(view);
  });
});
