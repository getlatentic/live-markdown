// @vitest-environment jsdom
/**
 * The code block button on indented code: the fenced block holds the text the
 * indented one did, whatever mix of tabs and spaces its lines are indented by.
 * commonmark.js, which the editor does not use, reads both.
 */
import { type Node, Parser } from "commonmark";
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";

import { destroyEditors, makeEditor, text } from "../core/editorTestHarness";
import { blockCommands } from "./blockCommands";

/** The code blocks of `doc`: what each is in, and its text. */
function codeBlocks(doc: string): { container: string; fenced: boolean; code: string }[] {
  const found: { container: string; fenced: boolean; code: string }[] = [];
  const walker = new Parser().parse(doc).walker();
  for (let event = walker.next(); event; event = walker.next()) {
    const { node } = event;
    if (!event.entering || node.type !== "code_block") continue;
    const around: string[] = [];
    for (let up: Node | null = node.parent; up; up = up.parent) around.push(up.type);
    found.push({ container: around.join(" "), fenced: (node as unknown as { _isFenced: boolean })._isFenced, code: node.literal ?? "" });
  }
  return found;
}

function toggled(doc: string, at: number): string {
  const view = makeEditor(doc, at);
  blockCommands.toggleCodeBlock(view);
  return text(view);
}

afterEach(destroyEditors);

it.each([
  ["- p\n\n\t\ta\n      bcd"],
  ["1. p\n\n\t\ta\n       total = 1"],
  ["p\n\n>\t\tif x:\n>      return"],
  ["- p\n\n\t\ta\n      b\n      cdefgh"],
  ["- p\n\n      a\n    \tb"],
  ["- p\n\n      if x:\n    \treturn"],
  ["- p\n\n\t\ta"],
  [">\t\ta"],
  ["- p\n\n      a\n\n       \n      b"],
])("keeps the code of %j", (doc) => {
  const [before] = codeBlocks(doc);
  const after = codeBlocks(toggled(doc, doc.length));
  expect(after).toEqual([{ ...before, fenced: true }]);
});

it.each([
  ["-  -\tp\n\n            a"],
  ["- -\tp\n\n         a"],
  ["* >  1.\n  >         h"],
  ["- >   - p\n  >\n  >           a\n  >           b"],
])("keeps the code of %j, whose markers share a line", (doc) => {
  const [before] = codeBlocks(doc);
  expect(codeBlocks(toggled(doc, doc.length))).toEqual([{ ...before, fenced: true }]);
});

it("keeps the code under markers that share a line", () => {
  const gap = fc.constantFrom(" ", "  ", "   ", "\t");
  const marker = fc.constantFrom("-", "1.", "12.", ">");
  const markers = fc.array(fc.tuple(marker, gap), { minLength: 1, maxLength: 4 });
  const width = fc.integer({ min: 4, max: 9 });
  let checked = 0;
  fc.assert(
    fc.property(markers, fc.array(width, { minLength: 1, maxLength: 3 }), fc.boolean(), (marks, widths, tabs) => {
      const first = marks.map((parts) => parts.join("")).join("") + "p";
      // Continuation lines keep the quote marks where they stand and blank the item markers.
      const under = marks.map(([mark, space]) => (mark === ">" ? mark : " ".repeat(mark.length)) + space).join("");
      const lines = widths.map((n, i) => under + (tabs && i % 2 ? "\t".repeat(Math.ceil(n / 4)) : " ".repeat(n)) + `code${i}`);
      const doc = [first, under.trimEnd(), ...lines].join("\n");
      const before = codeBlocks(doc);
      if (before.length !== 1 || before[0].code.split("\n").length !== lines.length + 1) return;
      checked++;
      expect(codeBlocks(toggled(doc, doc.length)), JSON.stringify(doc)).toEqual([{ ...before[0], fenced: true }]);
    }),
    { numRuns: 2000, seed: 71 },
  );
  expect(checked).toBeGreaterThan(300);
});

it("puts the caret in the code, past the marks of its container", () => {
  const view = makeEditor("p\n\n> qc", 3);
  blockCommands.toggleCodeBlock(view);
  expect(text(view).slice(view.state.selection.main.head)).toBe("qc\n> ```");
});

it("fences the whole of a fenced block the selection ends in", () => {
  const doc = "p\n\n```\nx\n```";
  const view = makeEditor(doc, 0);
  view.dispatch({ selection: { anchor: 0, head: doc.indexOf("x") + 1 } });
  blockCommands.toggleCodeBlock(view);
  expect(text(view)).toBe("````\np\n\n```\nx\n```\n````");
});

it("fences an item whose text starts with code whole, marker and all", () => {
  expect(toggled("-     a\n      b", 7)).toBe("```\n-     a\n      b\n```");
});

it("keeps the code under any indent", () => {
  const indent = fc.array(fc.constantFrom(" ", "  ", "    ", "\t"), { minLength: 1, maxLength: 5 }).map((parts) => parts.join(""));
  const line = fc.oneof({ weight: 6, arbitrary: fc.tuple(indent, fc.constantFrom("a", "bcd", "x = 1", "\tz")).map((parts) => parts.join("")) }, { weight: 1, arbitrary: fc.constantFrom("", " ", "      ") });
  const container = fc.constantFrom(["", ""], ["- p\n\n", ""], ["1. p\n\n", ""], ["10. p\n\n", ""], ["- p\n  - q\n\n", ""], ["", ">"], ["", "> "], ["", "> > "], ["> - p\n>\n", "> "]);
  let checked = 0;
  fc.assert(
    fc.property(container, fc.array(line, { minLength: 1, maxLength: 4 }), fc.nat(), ([above, prefix], lines, pick) => {
      const doc = above + lines.map((each) => prefix + each).join("\n");
      const before = codeBlocks(doc);
      // Only a document whose lines all read as one block of code.
      if (before.length !== 1 || before[0].code.split("\n").length !== lines.length + 1) return;
      checked++;
      const lineStart = above.length + lines.slice(0, pick % lines.length).reduce((sum, each) => sum + prefix.length + each.length + 1, 0);
      const at = lineStart + (prefix + lines[pick % lines.length]).length;
      expect(codeBlocks(toggled(doc, at)), JSON.stringify(doc)).toEqual([{ ...before[0], fenced: true }]);
    }),
    { numRuns: 3000, seed: 71 },
  );
  expect(checked).toBeGreaterThan(500);
});

describe("a selection of several lines", () => {
  it.each([
    ["leaves a quote", "> «q\n\np»\n\nend", "```\n> q\n\np\n```\n\nend"],
    ["leaves an item", "- a\n\n«\t\tcode\n\n# »h\n\nend", "- a\n\n```\n\t\tcode\n\n# h\n```\n\nend"],
    ["leaves the inner quote", "> > «q\n> p»\n\nend", "> ```\n> > q\n> p\n> ```\n\nend"],
    ["ends at the start of a line", "«p\n\n»```\nx\n```", "```\np\n```\n\n```\nx\n```"],
    ["ends on a blank line below a quote", "«> q\n»\nend", "> ```\n> q\n> ```\n\nend"],
  ])("that %s is fenced as one block", (_name, marked, fenced) => {
    const [from, to] = [marked.indexOf("«"), marked.indexOf("»") - 1];
    const view = makeEditor(marked.replace(/[«»]/g, ""), 0);
    view.dispatch({ selection: { anchor: from, head: to } });
    blockCommands.toggleCodeBlock(view);
    expect(text(view)).toBe(fenced);
    const blocks = codeBlocks(text(view));
    expect(blocks.filter((block) => block.fenced && block.code === "")).toEqual([]);
    expect(blocks.some((block) => block.code.includes("end"))).toBe(false);
  });

  it("fences a paragraph line indented as far as code", () => {
    expect(codeBlocks(toggled("a\n    code", 10))).toEqual([{ container: "document", fenced: true, code: "    code\n" }]);
  });
});
