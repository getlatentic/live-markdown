// @vitest-environment jsdom
/** A selection of hidden markers alone, as Shift-ArrowRight makes at the edge
 *  of bold: the reader sees a caret there. */

import type { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { marked, mount, type, unmount } from "../lineKeys/drive";
import { formatCommands } from "./formatCommands";

const { toggleBold, toggleItalic, toggleInlineCode } = formatCommands;

/** `command`, then a letter typed. */
function after(before: string, command: (view: EditorView) => boolean): string {
  const view = mount(before);
  try {
    command(view);
    type(view, "Z");
    return marked(view);
  } finally {
    unmount(view);
  }
}

describe("a selection that holds no letter", () => {
  const PLACES = ["`ab`**cd«**»", "**cd«**» e", "a «**»cd**", "a [bc«](u)» d", "*ab«*» **cd**"];

  it.each(PLACES.flatMap((place) => [toggleBold, toggleItalic, toggleInlineCode].map((command) => [place, command] as const)))("is a caret to the buttons: %s %#", (before, command) => {
    expect(after(before, command)).toBe(after(before.replace("«", "").replace("»", "‸"), command));
  });

  it("on one line of several leaves that line as it is", () => {
    const view = mount("- a **b«**\n- cd»");
    toggleItalic(view);
    expect(marked(view)).toBe("- a **b**\n- *«cd»*");
    unmount(view);
  });
});
