// @vitest-environment jsdom
/**
 * How far opening a note, and a key pressed near its top, parse it. Every
 * budgeted parse stops after one chunk, as it does on a busy machine, so what
 * remains is the parsing done without a budget: drawing must do none past the
 * viewport, and a key none past the block it edits. Neither may grow with the
 * length of the note below.
 */
import { ParseContext } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { markdownDecorationsPlugin } from "./codemirror/core/plugin";
import { mergeExtensions } from "./codemirror/extensions";
import { builtInModules, editingSurface } from "./editorSurface";

type Work = (this: ParseContext & { treeLen: number }, until: unknown, upto?: number) => boolean;
const context = ParseContext.prototype as unknown as { work: Work };
const work = context.work;
const views: EditorView[] = [];
/** The furthest any parse has been known right since the last reset. An edit
 *  starts its document's parse again, so the state after a key cannot tell. */
let reached = 0;

beforeEach(() => {
  context.work = function (until, upto) {
    try {
      return work.call(this, typeof until === "number" && until < 1000 ? () => true : until, upto);
    } finally {
      reached = Math.max(reached, this.treeLen);
    }
  };
});
afterEach(() => {
  context.work = work;
  for (const view of views.splice(0)) {
    view.destroy();
    view.dom.parentElement?.remove();
  }
});

function open(doc: string, caret: number): EditorView {
  const merged = mergeExtensions(builtInModules());
  const view = new EditorView({
    parent: document.body.appendChild(document.createElement("div")),
    state: EditorState.create({
      doc,
      selection: EditorSelection.cursor(caret),
      extensions: [...editingSurface(merged.grammar), markdownDecorationsPlugin, ...merged.extensions],
    }),
  });
  views.push(view);
  return view;
}

/** How far opening `doc` parsed it. */
function parsedOpening(doc: string, caret: number): number {
  reached = 0;
  open(doc, caret);
  return reached;
}

/** How far `key` parsed the document of `view`. */
function parsedByKey(view: EditorView, key: string): number {
  reached = 0;
  runScopeHandlers(view, new KeyboardEvent("keydown", { key }), "editor");
  return reached;
}

const filler = (paragraphs: number): string => Array.from({ length: paragraphs }, (_, i) => `Paragraph ${i} with some ordinary words.`).join("\n\n");
const SHORT = filler(2000);
const LONG = filler(20000);

/** A first screen, followed by the rest of the list it starts. */
const items = (marker: string, count: number): string => Array.from({ length: count }, (_, i) => `${marker} item ${i}`).join("\n");

const FIRST_SCREENS: [string, string, string][] = [
  ["a list continuation line", "- item\n  continued under the item\n", "-"],
  ["a horizontal rule with the caret in it", "* -‸--\n", "*"],
  ["a horizontal rule", "‸* ---\n", "*"],
];

describe("opening a note parses only what is drawn", () => {
  it.each(FIRST_SCREENS)("with %s on the first screen of a long list", (_, head, marker) => {
    const caret = Math.max(0, head.indexOf("‸"));
    const top = head.replace("‸", "");
    const short = parsedOpening(top + items(marker, 2000), caret);
    const long = parsedOpening(top + items(marker, 20000), caret);
    expect(long).toBe(short);
    expect(long).toBeLessThan(items(marker, 2000).length);
  });
});

describe("a key near the top parses only the block it edits", () => {
  const head = "intro\n\n- one\n- two\n- three\n\n";
  const caret = head.indexOf("two") + 3;

  it.each(["ArrowRight", "ArrowLeft", "Enter", "Backspace", "Delete"])("%s", (key) => {
    const [short, long] = [SHORT, LONG].map((below) => parsedByKey(open(head + below, caret), key));
    expect(long).toBe(short);
    expect(long).toBeLessThan(head.length + 4096);
  });
});
