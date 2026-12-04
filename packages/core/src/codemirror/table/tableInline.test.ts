// @vitest-environment jsdom
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ParseContext, syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { type SyntaxNode } from "@lezer/common";
import { afterEach, describe, expect, it } from "vitest";

import { destroyEditors, makeEditor } from "../core/editorTestHarness";
import { renderInlineCell } from "./tableInline";

/** Render the first `TableCell` (the header cell) of a one-column table. */
function renderFirstCell(cell: string): string {
  const view = makeEditor(`| ${cell} |\n| --- |\n| x |`, 0);
  let html: string | null = null;
  syntaxTree(view.state).iterate({
    enter(node) {
      if (node.name === "TableCell" && html === null) {
        html = renderInlineCell(view.state, node.node);
      }
    },
  });
  return html ?? "";
}

describe("renderInlineCell", () => {
  afterEach(destroyEditors);

  it("styles bold, italic, and code with the editor's own mark classes", () => {
    expect(renderFirstCell("**b**")).toBe('<span class="cm-strong">b</span>');
    expect(renderFirstCell("*i*")).toBe('<span class="cm-emphasis">i</span>');
    expect(renderFirstCell("`c`")).toBe('<span class="cm-inline-code">c</span>');
  });

  it("styles strikethrough with the editor's mark class — hidden marks in the body too, so cells match", () => {
    expect(renderFirstCell("~~s~~")).toBe('<span class="cm-strikethrough">s</span>');
  });

  it("renders a link as an anchor carrying its URL and the link class", () => {
    expect(renderFirstCell("[label](http://example.com)")).toBe(
      '<a href="http://example.com" class="cm-link">label</a>',
    );
  });

  it("renders mixed inline content with the plain-text gaps intact", () => {
    expect(renderFirstCell("a **b** c `d`")).toBe(
      'a <span class="cm-strong">b</span> c <span class="cm-inline-code">d</span>',
    );
  });

  it("renders nested markup (a link inside bold)", () => {
    expect(renderFirstCell("**[t](u)**")).toBe(
      '<span class="cm-strong"><a href="u" class="cm-link">t</a></span>',
    );
  });

  it("entity-escapes literal angle brackets inside code", () => {
    expect(renderFirstCell("`a<b`")).toBe('<span class="cm-inline-code">a&lt;b</span>');
  });

  it("passes literal <br> through untouched for the cell's sanitiser", () => {
    expect(renderFirstCell("a<br>b")).toBe("a<br>b");
  });

  it("renders an escaped pipe as a literal | in ONE cell (no split, no backslash)", () => {
    // The Escape rule hides the backslash and shows the escaped char — the
    // same rendering as body text, and the pipe still doesn't split the cell.
    expect(renderFirstCell("x \\| y")).toBe("x | y");
  });

  it("leaves plain text unchanged", () => {
    expect(renderFirstCell("just text")).toBe("just text");
  });
});

describe("renderInlineCell on a note the parser has not finished", () => {
  it("parses nothing more: the cell is in the tree it was read from", () => {
    const filler = "A paragraph of plain prose that only takes up room.\n\n".repeat(20_000);
    const state = EditorState.create({ doc: `| \`c\` $x$ |\n| --- |\n| x |\n\n${filler}`, extensions: [markdown({ base: markdownLanguage })] });
    expect(syntaxTree(state).length).toBeLessThan(state.doc.length);
    let cell: SyntaxNode | null = null;
    syntaxTree(state).iterate({ enter: (node) => void (node.name === "TableCell" && (cell ??= node.node)) });

    const context = ParseContext.prototype as unknown as { work: (...args: unknown[]) => boolean };
    const work = context.work;
    let rounds = 0;
    context.work = function (...args) {
      rounds++;
      return work.apply(this, args);
    };
    try {
      expect(renderInlineCell(state, cell!)).toContain('<span class="cm-inline-code">c</span>');
    } finally {
      context.work = work;
    }
    expect(rounds).toBe(0);
  });
});
