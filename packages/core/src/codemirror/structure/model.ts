/**
 * The lines of a region as containers and text (docs/structure-core.md).
 * An operation changes which containers a line stands in and its text;
 * `print.ts` writes the prefixes and numbers that follow from them.
 */

export interface Quote {
  readonly kind: "quote";
}

export interface List {
  readonly ordered: boolean;
  /** Its items in the region, in order. */
  readonly items: Item[];
  /** Items of it stand above the region, so its first item there is not
   *  its first. */
  readonly startsBefore: boolean;
  /** Items of it stand below the region. */
  readonly endsAfter: boolean;
  /** Its first two items share a number, as in `1. 1.`, read from the
   *  tree wherever they stand. */
  readonly opensRepeating: boolean;
}

export interface Item {
  readonly kind: "item";
  /** The list it stands in. */
  list: List;
  /** Columns between the container's content and the marker, 0 to 3. */
  indent: number;
  /** `-`, `*`, `+`, or a number and its delimiter: `1.`, `10)`. */
  marker: string;
  /** Spaces between the marker and the text, 1 to 4. */
  padding: number;
  /** Where the marker stood in the document read; null for an item an
   *  operation made. An edit maps it to find the item again. */
  markAt: number | null;
}

export type Container = Quote | Item;

export interface ModelLine {
  /** The quotes and items the line stands in, outermost first. */
  containers: Container[];
  /** The items whose markers are written on this line. */
  marks: Set<Item>;
  /** What follows the containers' prefix. A lazy line's text starts where
   *  the prefixes it has end. */
  text: string;
  /** How many of `containers` the line writes a prefix for: fewer than all
   *  on a lazy line, which continues a paragraph without them. */
  written: number;
  /** The line continues a paragraph that starts on a line above. */
  continuesParagraph: boolean;
  /** The line is the first, or the last, of its leaf block: a fence's
   *  opening and closing lines differ in nothing else. */
  readonly startsLeaf: boolean;
  readonly endsLeaf: boolean;
  /** Which line of the region it was read as, from 0; null for a line
   *  an operation made. */
  readonly origin: number | null;
  /** The line as it was read; null for a line an operation made or
   *  emptied, which is written from its containers. */
  readonly source: string | null;
  /** An empty item the caret is put in keeps the space after its marker,
   *  where what is typed goes. */
  forTyping?: boolean;
  /** The spaces and tabs an empty line of code has past the containers'
   *  prefix. */
  readonly spacesInCode?: string;
  /** The block the line's text is in: `Paragraph`, `FencedCode` and the
   *  other node names of the syntax tree, or `blank`. */
  readonly leaf: string;
  /** `signature` when read: a line whose signature stays prints as its source. */
  readonly read: string | null;
  /** How the source writes the prefix of the containers, as tabs or as a
   *  quote mark with no space after it, with `prefixSignature` when read.
   *  A line whose prefix stays keeps it as written. Null on an empty line
   *  and where a tab's columns fall both to the prefix and to the text. */
  readonly spelled: { prefix: string; shape: string } | null;
}

export interface Region {
  /** The first line of the document the region covers, from 1. */
  readonly firstLine: number;
  /** How many lines of the document it covers. */
  readonly count: number;
  lines: ModelLine[];
}

/** Columns an item's prefix takes on its continuation lines. */
export function itemWidth(item: Item): number {
  return item.indent + item.marker.length + item.padding;
}

const ids = new WeakMap<Container, number>();
let nextId = 0;

function idOf(container: Container): number {
  let id = ids.get(container);
  if (id === undefined) ids.set(container, (id = nextId++));
  return id;
}

/** Everything about a line its printed text depends on. */
export function signature(line: ModelLine): string {
  return `${prefixSignature(line)}|${line.text}`;
}

/** Everything about a line its printed prefix depends on. */
export function prefixSignature(line: ModelLine): string {
  const parts = line.containers.map((container) => {
    if (container.kind === "quote") return `q${idOf(container)}`;
    const shape = line.marks.has(container) ? `${container.indent}${container.marker}${container.padding}` : String(itemWidth(container));
    return `i${idOf(container)}:${shape}`;
  });
  return `${parts.join(",")}|${line.written}`;
}
