// @vitest-environment jsdom
/**
 * Every selection of notes with a code block, under every edit that puts
 * something in its place. Each letter is a different one, so each can be
 * found in the parser's tree afterwards: those outside the selection are in
 * the kind of block, the quotes and the items they were in.
 */

import type { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";

import { parseWhole } from "../core/editorTestHarness";
import { treeAt } from "../core/treeAt";
import { marked, mount, paste, press, type, unmount } from "../lineKeys/drive";
import { replaceAcross } from "./replaceAcross";

vi.setConfig({ testTimeout: 120_000 });

const CODE = ["```\n_\n_\n```", "~~~ X\n_\n\n_\n~~~", "> ```\n> _\n> _\n> ```", "- _\n  ```\n  _\n  ```\n  _", "1. - _\n\n     ```\n     _\n     ```", "- ```\n  _\n  ```\n- _"];
const OTHERS = ["_\n_", "# _", "- _\n  - _\n    _\n- _", "3. _\n4. _", "> _\n> _", "| _ | _ |\n| - | - |\n| _ | _ |", "<div>\n_\n</div>", "- [ ] _", "[_]: _", "_\n==="];

/** Each `_` a letter of its own. */
function lettered(note: string): string {
  let next = 0;
  return note.replace(/_/g, () => String.fromCharCode(97 + next++));
}

const BLOCK = /^(?:Paragraph|Task|(?:ATX|Setext)Heading\d|FencedCode|CodeBlock|Table|HTMLBlock|LinkReference|Blockquote|ListItem)$/;

function homes(view: EditorView): Map<string, string> {
  const doc = view.state.doc.toString();
  const tree = treeAt(view.state, doc.length);
  const found = new Map<string, string>();
  for (let at = 0; at < doc.length; at++) {
    if (!/[a-l]/.test(doc[at])) continue;
    const names: string[] = [];
    for (let node = tree.resolveInner(at, 1); node.parent; node = node.parent) if (BLOCK.test(node.name)) names.push(node.name.replace("Task", "Paragraph"));
    found.set(doc[at], names.join(" in "));
  }
  return found;
}

const EDITS: Record<string, (view: EditorView) => void> = {
  "Backspace": (view) => void press(view, "Backspace"),
  "a typed letter": (view) => type(view, "Z"),
  "two pasted lines": (view) => paste(view, { text: "Z\nZ" }),
  "Enter": (view) => void press(view, "Enter"),
};

function* notes(): Generator<string> {
  for (const code of CODE) {
    for (const other of [...OTHERS, ...CODE]) {
      yield `${code}\n\n${other}`;
      yield `${other}\n\n${code}`;
    }
  }
  for (const other of OTHERS) yield `_\n\n${other}\n\n${CODE[0]}\n_`;
}

/** An item whose own line goes leaves the items in it a level further out,
 *  and HTML or a link's definition cut in two is text. */
const isKept = (was: string, is: string | undefined): boolean =>
  is === was || /^(?:HTMLBlock|LinkReference)/.test(was) || (is !== undefined && was.replace(" in ListItem", "") === is);

describe.each(Object.entries(EDITS))("%s over a selection with an end in a code block", (_name, edit) => {
  it("leaves every other letter in the block it was in", () => {
    const wrong: string[] = [];
    let [all, refused] = [0, 0];
    for (const note of notes()) {
      const doc = lettered(note);
      const start = mount(`${doc}‸`);
      const before = homes(start);
      const { state } = start;
      for (let from = 0; from < doc.length; from++) {
        for (let to = from + 1; to <= doc.length; to++) {
          // One place in a line's marks is as good as another.
          if (!/[a-l\n]/.test(doc[from]) && from > 0 && !/[a-l\n]/.test(doc[from - 1])) continue;
          if (!/[a-l\n]/.test(doc[to - 1]) && !/[a-l\n]/.test(doc[to] ?? "\n")) continue;
          if (!doc.slice(from, to).includes("\n") || !replaceAcross(state, from, to)) continue;
          all += 1;
          if (all % 23) continue;
          const text = `${doc.slice(0, from)}«${doc.slice(from, to)}»${doc.slice(to)}`;
          const view = mount(text);
          edit(view);
          parseWhole(view);
          const after = homes(view);
          if (view.state.doc.toString() === doc) {
            if (replaceAcross(state, from, to) === "refused") refused += 1;
          }
          else {
            const lost = [...before].filter(([letter, home]) => !doc.slice(from, to).includes(letter) && !isKept(home, after.get(letter)));
            if (lost.length > 0) wrong.push(`${JSON.stringify(text)} -> ${JSON.stringify(marked(view))}: ${lost.map(([letter, home]) => `${letter} was ${home}, is ${after.get(letter)}`).join("; ")}`);
          }
          unmount(view);
        }
      }
      unmount(start);
    }
    expect(wrong.slice(0, 60)).toEqual([]);
  });
});
