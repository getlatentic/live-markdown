/**
 * The benchmark documents. Each shape repeats one unit until the document
 * reaches the asked size, so the same edit lands in the same surroundings at
 * every size and any growth in cost comes from the size alone.
 */

export interface CorpusDoc {
  readonly text: string;
  /** Where the typing scenarios put the caret. */
  readonly typeAt: number;
  /** The start of a unit near the middle: text pasted here as whole units
   *  leaves the structure around it as it was. */
  readonly pasteAt: number;
  /** 100 KB of whole units, ending with the separator. */
  readonly pasteText: string;
}

interface Shape {
  readonly name: string;
  /** Text before the first unit. */
  readonly head?: string;
  unit(i: number): string;
  readonly separator: string;
  /** The typing caret goes `typeColumn` characters into the first line at or
   *  after the middle that starts with `typeLine`. */
  readonly typeLine: string;
  readonly typeColumn: number;
}

export interface CorpusShape {
  readonly name: string;
  build(bytes: number): CorpusDoc;
}

const PASTE_BYTES = 100_000;

/** A unit's number at one width, so a unit is as long at 2 MB as at 100 KB
 *  and the same operation reads the same characters. */
const n = (i: number): string => String(i).padStart(7, "0");

/** Units from `first` on, joined, until they reach `bytes`; with the offset
 *  each unit starts at. */
function units(shape: Shape, bytes: number, first = 0): { text: string; starts: number[] } {
  const parts: string[] = [];
  const starts: number[] = [];
  let size = 0;
  for (let i = first; size < bytes; i += 1) {
    const part = shape.unit(i);
    starts.push(size);
    parts.push(part);
    size += part.length + shape.separator.length;
  }
  return { text: parts.join(shape.separator), starts };
}

function lineStarting(text: string, prefix: string, from: number): number {
  const found = text.indexOf("\n" + prefix, from - 1);
  if (found < 0) throw new Error(`no line starting with ${JSON.stringify(prefix)} after ${from}`);
  return found + 1;
}

function corpusShape(shape: Shape): CorpusShape {
  return {
    name: shape.name,
    build(bytes) {
      const head = shape.head ?? "";
      const body = units(shape, bytes);
      const text = head + body.text;
      // A unit number that is a multiple of ten, so a shape that varies its
      // units by number (every tenth defines a label) has the same
      // surroundings at every size.
      const middle = Math.floor(body.starts.length / 20) * 10;
      const pasteAt = head.length + body.starts[middle];
      const typeAt = lineStarting(text, shape.typeLine, pasteAt) + shape.typeColumn;
      // Numbered past the document's own units, so no label or name repeats.
      const pasteText = units(shape, PASTE_BYTES, body.starts.length).text + shape.separator;
      return { text, typeAt, pasteAt, pasteText };
    },
  };
}

function mixedSection(i: number): string {
  return [
    `## Section ${n(i)}`,
    "",
    `Some **bold** text, *emphasis*, \`code ${n(i)}\`, a [link](https://example.com/${n(i)}) and [[Note ${n(i)}]] in a paragraph that runs on for a while to look like prose.`,
    "",
    "- item one with **strong**",
    "- item two",
    "  - nested item",
    `- [ ] a task ${n(i)}`,
    "",
    "> a quote with *emphasis*",
    "",
    "| Name | Value | Note |",
    "| --- | ---: | --- |",
    `| a${n(i)} | ${n(i)} | **x** |`,
    `| b${n(i)} | ${n(i + 1)} | y |`,
    "",
    `Inline math $x^${i % 9} + y$ here.`,
    "",
    "$$",
    `\\sum_{k=0}^{${n(i)}} k`,
    "$$",
    "",
    "```ts",
    `const value${n(i)} = ${n(i)};`,
    "```",
    "",
  ].join("\n");
}

const shapes: Shape[] = [
  { name: "mixed", unit: mixedSection, separator: "\n", typeLine: "Some **bold**", typeColumn: 10 },
  {
    name: "prose",
    unit: (i) => `Paragraph ${n(i)} carries plain sentences with no markup at all, the way a long essay or a transcript reads from one end to the other.\n`,
    separator: "\n",
    typeLine: "Paragraph",
    typeColumn: 10,
  },
  {
    name: "links",
    unit: (i) =>
      i % 10 === 9
        ? `[ref ${n(i)}]: https://example.com/ref/${n(i)}\n`
        : `See [ref ${n(i + 1)}], [ref ${n(i + 2)}] and [an inline one](https://example.com/${n(i)}), then [x] and [y][ref ${n(i)}].\n`,
    separator: "\n",
    typeLine: "See [ref",
    typeColumn: 4,
  },
  { name: "list", unit: (i) => `- list item ${n(i)} with a few words`, separator: "\n", typeLine: "- list item", typeColumn: 11 },
  // One paragraph: lines with no blank line between them, so the whole
  // document is a single top-level block.
  { name: "paragraph", unit: (i) => `line ${n(i)} of one paragraph that never ends, with *some* emphasis`, separator: "\n", typeLine: "line", typeColumn: 5 },
  // One paragraph whose every line holds links: the parser reads a
  // paragraph's links when it closes it, so their cost lands on every key.
  {
    name: "paragraph-links",
    unit: (i) => `line ${n(i)} has a [link](https://example.com/${n(i)}), a [reference][ref ${n(i)}] and [a shortcut]`,
    separator: "\n",
    typeLine: "line",
    typeColumn: 5,
  },
  // One quote: paragraphs inside it, a `>` line between them, so the whole
  // document is a single top-level block that holds blocks.
  { name: "quote", unit: (i) => `> quoted paragraph ${n(i)} with *emphasis*, a [link](https://example.com/${n(i)}) and $x_${n(i)}$\n>`, separator: "\n", typeLine: "> quoted", typeColumn: 9 },
  // A fence opened at the top and never closed: the rest is code.
  { name: "unclosed-fence", head: "```ts\n", unit: (i) => `const value${n(i)} = compute(${n(i)}); // and a comment`, separator: "\n", typeLine: "const value", typeColumn: 6 },
  {
    name: "tables",
    unit: (i) =>
      [
        `Between tables ${n(i)}, a short paragraph.`,
        "",
        "| Key | Count | Note |",
        "| --- | ---: | --- |",
        `| k${n(i)} | ${n(i)} | **bold** |`,
        `| j${n(i)} | ${n(i + 1)} | \`code\` |`,
        `| m${n(i)} | ${n(i + 2)} | [link](https://example.com) |`,
        "",
      ].join("\n"),
    separator: "\n",
    typeLine: "Between tables",
    typeColumn: 8,
  },
  {
    name: "mermaid",
    unit: (i) => [`Diagram ${n(i)} follows.`, "", "```mermaid", "graph TD", `  A${n(i)} --> B${n(i)}`, `  B${n(i)} --> C${n(i)}`, "```", ""].join("\n"),
    separator: "\n",
    typeLine: "Diagram",
    typeColumn: 8,
  },
];

export const corpus: readonly CorpusShape[] = shapes.map(corpusShape);
