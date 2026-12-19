/**
 * How CommonMark reads a document, line by line: the quotes and list items
 * each line stands in, and the kind of block it is part of. The reference
 * parser is commonmark.js, which GitHub's reading of lists and quotes
 * follows. Tests only: it checks what a key leaves behind.
 */

import { type Node, Parser } from "commonmark";

/** A list item as the reference reads it. `number` is the one it shows:
 *  its list's start plus its place in the list. */
export interface ReadItem {
  readonly id: number;
  /** The line its marker is on, from 1. */
  readonly line: number;
  readonly list: number;
  readonly ordered: boolean;
  readonly delimiter: string;
  readonly index: number;
  readonly number: number | null;
}

export type Leaf = "paragraph" | "code" | "heading" | "html" | "rule" | "blank";

/** What one line is part of, outermost container first. */
export interface ReadLine {
  /** For each container, `>` for a quote or the item's id. */
  readonly path: readonly (">" | number)[];
  readonly leaf: Leaf;
  /** The line its block starts on, from 1; 0 for an empty line. */
  readonly block: number;
}

export interface Reading {
  readonly lines: readonly ReadLine[];
  readonly items: ReadonlyMap<number, ReadItem>;
  /** The item whose marker is on each line, by line. */
  readonly itemOnLine: ReadonlyMap<number, ReadItem>;
}

const LEAVES: Readonly<Record<string, Leaf>> = {
  paragraph: "paragraph",
  code_block: "code",
  heading: "heading",
  html_block: "html",
  thematic_break: "rule",
};

const parser = new Parser();

type Path = readonly (">" | number)[];

/** Reads a document's blocks into its lines. */
class LineReader {
  readonly lines: ReadLine[];
  readonly items = new Map<number, ReadItem>();
  readonly itemOnLine = new Map<number, ReadItem>();

  constructor(count: number) {
    this.lines = Array.from({ length: count }, () => ({ path: [], leaf: "blank", block: 0 }));
  }

  /** Lines `from` to `to`, from 1, are part of `leaf` inside `path`. */
  private mark(node: Node, path: Path, leaf: Leaf): void {
    const [[from], [to]] = node.sourcepos;
    const block = leaf === "blank" ? 0 : from;
    for (let n = from; n <= Math.min(to, this.lines.length); n++) this.lines[n - 1] = { path, leaf, block };
  }

  /** A container's own empty lines stand in it until a block claims them. */
  block(node: Node, path: Path): void {
    const leaf = LEAVES[node.type];
    this.mark(node, path, leaf ?? "blank");
    if (leaf) return;
    if (node.type === "list") return this.list(node, path);
    const inner = node.type === "block_quote" ? [...path, ">" as const] : path;
    for (let child = node.firstChild; child; child = child.next) this.block(child, inner);
  }

  /** Number the list's items and read each one's blocks inside it. */
  private list(list: Node, path: Path): void {
    const ordered = list.listType === "ordered";
    const id = list.sourcepos[0][0] * 1000 + list.sourcepos[0][1];
    let index = 0;
    for (let child = list.firstChild; child; child = child.next, index++) {
      const [line, column] = child.sourcepos[0];
      const item: ReadItem = {
        id: line * 1000 + column,
        line,
        list: id,
        ordered,
        delimiter: ordered ? list.listDelimiter : "",
        index,
        number: ordered ? list.listStart + index : null,
      };
      this.items.set(item.id, item);
      this.itemOnLine.set(line, item);
      const inner = [...path, item.id];
      this.mark(child, inner, "blank");
      for (let block = child.firstChild; block; block = block.next) this.block(block, inner);
    }
  }
}

export function read(doc: string): Reading {
  const lines = doc.split("\n");
  const reader = new LineReader(lines.length);
  reader.block(parser.parse(withoutSetextHeadings(lines)), []);
  return { lines: reader.lines, items: reader.items, itemOnLine: reader.itemOnLine };
}

/** The editor's dialect has no setext headings: a line of `-` or `=` under
 *  a paragraph is more of the paragraph. Each underline CommonMark finds is
 *  escaped, which leaves it text, and the document read again, since the
 *  paragraph it ends may now run on to the next underline. */
function withoutSetextHeadings(lines: string[]): string {
  for (;;) {
    const doc = lines.join("\n");
    const underline = setextUnderline(parser.parse(doc));
    if (underline === null) return doc;
    lines[underline - 1] = lines[underline - 1].replace(/[-=]/, "\\$&");
  }
}

/** The line, from 1, of the first setext heading's underline. */
function setextUnderline(document: Node): number | null {
  const walker = document.walker();
  for (let step = walker.next(); step; step = walker.next()) {
    const { node } = step;
    if (step.entering && node.type === "heading" && node.sourcepos[1][0] > node.sourcepos[0][0]) return node.sourcepos[1][0];
  }
  return null;
}
