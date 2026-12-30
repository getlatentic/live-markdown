// @vitest-environment jsdom

/** Bugs that take more than one step to see. */

import { history } from "@codemirror/commands";
import { afterEach, describe, expect, it } from "vitest";

import { richCopy } from "../clipboard/copyRich";
import { formExtension, htmlExtension, mathExtension } from "../extensions";
import { formatCommands } from "../format/formatCommands";
import { marked, mount, paste, type, unmount } from "../lineKeys/drive";
import { copied } from "./perform";

let view: ReturnType<typeof mount>;
afterEach(() => unmount(view));

const open = (note: string) => (view = mount(note, [formExtension, htmlExtension, mathExtension, { name: "test", version: "1.0.0", extensions: [history(), richCopy] }]));

describe("the code button pressed twice gives the text back", () => {
  it.each(["«\\# a»", "«\\- a»", "«\\> a»", "«1\\. a»", "a «\\$x$» d", "a «\\*b\\* c» d", "- «\\[ ] a»", "| «x \\| y» | e |\n| - | - |"])("%s", (note) => {
    open(note);
    formatCommands.toggleInlineCode(view);
    formatCommands.toggleInlineCode(view);
    expect(marked(view)).toBe(note);
  });
});

describe("a space at an edge of an address goes outside it", () => {
  it.each([
    ["x <http://ab.c‸> y", "x <http://ab.c> ‸ y"],
    ["x <‸http://ab.c> y", "x  ‸<http://ab.c> y"],
  ])("%s", (note, after) => {
    open(note);
    type(view, " ");
    expect(marked(view)).toBe(after);
  });
});

describe("indented code copied by whole lines", () => {
  it.each(["    > npm test\n    ok", "    - a\n    b"])("stays code: %j", (code) => {
    open(`«${code}»`);
    const clip = copied(view);
    unmount(view);
    open("‸");
    paste(view, clip);
    expect(view.state.doc.toString()).toBe(code);
  });
});
