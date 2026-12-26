/**
 * Markers of styled text are written in one place, `print.ts`. A command that
 * writes its own must know every rule for them, and each that did had bugs
 * the others did not. A command says which letters have which style instead.
 */

/// <reference types="vite/client" />
import ts from "typescript";
import { expect, it } from "vitest";

/** Files that name a marker and write none into styled text. */
const NAMES_ONE: Readonly<Record<string, string>> = {
  "codemirror/format/typingFormat.ts": "says what bold, italic and code are, for the printer",
  "codemirror/highlight/highlightScanRule.ts": "says what a highlight is, for the reader",
  "codemirror/clipboard/htmlToMarkdown.ts": "settings of the HTML converter",
  "codemirror/code/fenceAutoClose.ts": "looks for the character of a code fence",
  "codemirror/format/blockCommands.ts": "writes a code fence",
  "codemirror/math/mathPlugin.ts": "looks for backticks in what is drawn",
  "codemirror/structure/pasteLines.ts": "writes a rule",
  "imageInsert.ts": "writes a new image, which holds no text to style",
  "links/wikilink.ts": "a `_` in a file name",
};

const MARKER = /^(?:\*{1,3}|_{1,3}|~~|==|`+)$|\]\(/;
const PRINTING = new Set(["openMarker", "closeMarker"]);

const isOutside = (path: string) => !path.startsWith("codemirror/inline/") && !path.startsWith("codemirror/lineKeys/") && !path.startsWith("codemirror/actions/") && path !== "codemirror/core/inlineSpan.ts" && path !== "codemirror/core/randomEdits.ts";

const sources = Object.entries(import.meta.glob<string>("/src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }))
  .map(([path, source]) => [path.replace("/src/", ""), source] as const)
  .filter(([path]) => !/\.test\.|[sS]teps\.ts$|\.d\.ts$/.test(path) && isOutside(path));

/** The markers `source` names in its strings, and what it takes from the
 *  span reader to write them with. Comments do not count. */
function markersIn(path: string, source: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
      if (MARKER.test(node.text)) found.push(node.text);
    } else if (ts.isImportSpecifier(node) && PRINTING.has((node.propertyName ?? node.name).text)) found.push(node.name.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true));
  return found;
}

const named = new Map(sources.map(([path, source]) => [path, markersIn(path, source)] as const).filter(([, markers]) => markers.length > 0));

it("sees a marker written by hand", () => {
  expect(markersIn("a.ts", 'const bold = "**" + text + "**"; // `*`')).toEqual(["**", "**"]);
  expect(markersIn("a.ts", "const link = `[${text}](${url})`;")).toEqual(["]("]);
  expect(markersIn("a.ts", 'import { openMarker } from "../core/inlineSpan";')).toEqual(["openMarker"]);
});

it("no other file writes the markers of styled text", () => {
  expect(sources.length).toBeGreaterThan(100);
  expect([...named].filter(([path]) => !(path in NAMES_ONE)).map(([path, markers]) => `${path}: ${markers.join(" ")}`)).toEqual([]);
});

it("lists no file that names none", () => {
  expect(Object.keys(NAMES_ONE).filter((path) => !named.has(path))).toEqual([]);
});
