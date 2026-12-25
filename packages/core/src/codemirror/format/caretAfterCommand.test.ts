// @vitest-environment jsdom
/**
 * After any format button, on any kind of line, with the caret anywhere on
 * it, a bare caret does not rest in front of a hidden marker, and pressing
 * the button again does not leave it there either.
 */

import { undo } from "@codemirror/commands";
import type { Command, EditorView } from "@codemirror/view";
import { afterEach, expect, it } from "vitest";

import { textStartFrom } from "../core/textStart";
import { CARET, marked, mount, unmount } from "../lineKeys/drive";
import { blockCommands } from "./blockCommands";
import { formatCommands } from "./formatCommands";

let view: EditorView | null = null;

afterEach(() => {
  if (view) unmount(view);
  view = null;
});

const LINES = ["", "word", "# Head", "# ", "- item", "- ", "1. item", "1. ", "- [ ] task", "- [ ] ", "> quoted", "> ", "> - item", "> # Head", "- # Head", "- > item", "    code"];
const AROUND: [string, string][] = [["", ""], ["para\n\n", "\n\nend"], ["- above\n", ""], ["- above\n  ", ""], ["> above\n", ""], ["```\n", "\n```"]];

const commands: [string, Command][] = [...Object.entries(blockCommands), ...Object.entries(formatCommands)];

/** Where the caret is, when that is in front of a marker. */
function inFront(editor: EditorView): string | null {
  const { empty, head } = editor.state.selection.main;
  const start = empty ? textStartFrom(editor.state, head) : null;
  return start !== null && start !== head ? marked(editor) : null;
}

it.each(commands)("%s leaves no caret in front of a marker", (_name, command) => {
  const wrong: string[] = [];
  for (const [above, below] of AROUND) {
    for (const line of LINES) {
      for (let at = 0; at <= line.length; at++) {
        const before = above + line.slice(0, at) + CARET + line.slice(at) + below;
        view = mount(before);
        if (inFront(view) === null) {
          for (const [step, run] of [["once", command], ["twice", command], ["undone", undo]] as const) {
            run(view);
            const found = inFront(view);
            if (found) wrong.push(`${JSON.stringify(before)} ${step}: ${JSON.stringify(found)}`);
          }
        }
        unmount(view);
        view = null;
      }
    }
  }
  expect(wrong.length, `${wrong.length} wrong\n${wrong.slice(0, 6).join("\n")}`).toBe(0);
});
