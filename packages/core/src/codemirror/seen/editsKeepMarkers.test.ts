// @vitest-environment jsdom
/**
 * Every edit, on every kind of line, from every place a caret can rest: no
 * marker comes into view and no text is lost. `model/seen-exceptions.tsv`
 * lists the edits that still break this, and is only to get shorter: a row
 * that `vitest -u` adds is a new bug.
 */

import { expect, it } from "vitest";

import { CARET, marked, mount, unmount } from "../lineKeys/drive";
import { EDITS, type Edit } from "./edits";
import { caretCanRest, seen } from "./seen";

const LINES = [
  "", "word", "a **bold** z", "a *it* z", "a `co` z", "a ~~st~~ z", "a [li](u) z",
  "# Head", "# ", "# **bold**", "# a *it* z", "# a [li](u) z", "- item", "- ", "- **bold**", "- a *it* z", "- a `co` z", "- a [link](u) z", "- ***both***", "- [**li**nk](u)", "- [ ] **ta sk**", "1. **bold**", "1. item", "1. ", "- [ ] task", "- [ ] ",
  "> quoted", "> ", "> - item", "> # Head", "- # Head", "- > item", "- > **bold**", "> # **Head**", "> - **bold**",
];
const AROUND: readonly [above: string, below: string][] = [["", ""], ["para\n\n", "\n\nend"], ["- above\n", "\n- below"], ["> above\n", "\n> below"]];

const exceptions: string[] = [];

/** The document after `edit`, when it breaks the rule. Null when it keeps it
 *  or a caret cannot rest where the document has it. */
function broken(edit: Edit, before: string): string | null {
  const view = mount(before);
  try {
    if (!caretCanRest(view)) return null;
    const was = seen(view);
    edit.run(view);
    return edit.allows(was, seen(view)) ? null : marked(view);
  } finally {
    unmount(view);
  }
}

function* documents(): Generator<string> {
  for (const [above, below] of AROUND) {
    for (const line of LINES) {
      for (let at = 0; at <= line.length; at++) yield above + line.slice(0, at) + CARET + line.slice(at) + below;
    }
  }
}

it.each(EDITS.map((edit) => [edit.name, edit] as const))("%s, on every line and from every place", (name, edit) => {
  let kept = 0;
  for (const before of documents()) {
    const after = broken(edit, before);
    if (after === null) kept++;
    else exceptions.push([name, JSON.stringify(before), JSON.stringify(after)].join("\t"));
  }
  expect(kept).toBeGreaterThan(0);
}, 30_000);

it("no edit shows a marker or loses text, but those listed", async () => {
  await expect(`${["edit\tbefore\tafter", ...exceptions].join("\n")}\n`).toMatchFileSnapshot("../../../model/seen-exceptions.tsv");
});
