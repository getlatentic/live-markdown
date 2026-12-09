/**
 * Random edits for tests that compare a state kept up to date edit by edit
 * with the same state built from nothing. Seeded, so a failure repeats.
 */
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { editorDialect } from "../editorDialect";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState, type Extension, type TransactionSpec } from "@codemirror/state";

/** A small generator with a seed (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SAMPLE = `# Title

Some text with $x^2$ math and \`code\`.

| Name | Value |
| --- | --- |
| alpha | 1 |
| beta | 2 |

- one
- two
  - nested with $y$

$$
\\int_0^1 x
$$

\`\`\`js
const price = "$5 | $6";
\`\`\`

> a quote

\`\`\`mermaid
flowchart TD
  A --> B
\`\`\`

\`\`\`
no language
\`\`\`

| A | B |
| - | - |
| 3 | 4 |
after the table

    indented $z$ code

Last $a$ line.
`;

/** Blocks inside blocks: lists in quotes, quotes and fences in items,
 *  ordered and bullet lists side by side, lazy continuation lines. */
export const NESTED = `- one
- two with a long line
  that continues lazily
- three

  second paragraph of three
  \`\`\`js
  const inItem = 1;
  \`\`\`
- four
  - nested a
  - nested b
    > quote in b
    > - list in the quote
    > - and its second item
  - nested c

  | In | Item |
  | -- | ---- |
  | 1  | 2    |
- five

1. first
2. second
   \`\`\`mermaid
   flowchart TD
     A --> B
   \`\`\`
3) third with another delimiter

> quoted line
> - quoted item
>   \`\`\`
>   fenced in a quoted item
>   \`\`\`
> - another quoted item
lazy quote line

* star one
* star two
+ plus one

- item with $m^2$ math
  > [deep]: /deep
  - [deeper]: /deeper
> $$
> \\sum x
> $$
`;

export const SAMPLES = { SAMPLE, NESTED };

/** Each sample with each seed from 1 to `seeds`, for \`it.each\`. */
export function fuzzCases(seeds: number): [keyof typeof SAMPLES, number][] {
  const cases: [keyof typeof SAMPLES, number][] = [];
  for (const sample of Object.keys(SAMPLES) as (keyof typeof SAMPLES)[]) for (let seed = 1; seed <= seeds; seed++) cases.push([sample, seed]);
  return cases;
}

/** Tables whose cells refer to labels, and the definitions of some. */
export const LINKED = `| Ref | Other |
| --- | ----- |
| [one] | [two words] |
| [x][three] | [four][] |

[one]: /1
> [Two   Words]: /two

| Plain | Cells |
| ----- | ----- |
| a | b |

- [four]: /four

| Late |
| ---- |
| [five] |
`;

/** Pieces that make, break or rename a definition. */
export const DEFINITION_PIECES = ["[x]: /x\n", "[", "]", ": ", "[One]: /o\n", "\n\n[y]: y\n", "\n[five]: /5\n", "[three]: /3\n"];

/** A random edit that, one time in three, makes, breaks or replaces a
 *  definition; a replacement starts at a line start, where a definition does. */
export function randomDefinitionEdit(state: EditorState, random: () => number): TransactionSpec {
  if (random() < 0.3) {
    const insert = DEFINITION_PIECES[Math.floor(random() * DEFINITION_PIECES.length)];
    if (random() < 0.5) {
      const line = state.doc.line(1 + Math.floor(random() * state.doc.lines));
      return { changes: { from: line.from, to: line.to, insert: insert.replace(/\n$/, "") } };
    }
    return { changes: { from: Math.floor(random() * (state.doc.length + 1)), insert } };
  }
  return randomEdit(state, random);
}

/** Pieces that start, end or break the constructs the editor draws. */
const PIECES = ["x", " ", "\n", "\n\n", "|", "-", "`", "```\n", "```mermaid\n", "~~~\n", "$", "$$\n", "- ", "> ", "    ", "| a | b |\n| - | - |\n| 1 | 2 |\n", "$q$ ", "  ", "* ", "1. ", "1) ", "\n- ", "\n  - ", "\n> "];

/** One to three changes at once, each a deletion, an insertion or a
 *  replacement, as multiple cursors, paste over a selection and undo make. */
export function randomEdit(state: EditorState, random: () => number): TransactionSpec {
  const count = random() < 0.8 ? 1 : 2 + Math.floor(random() * 2);
  const starts = Array.from({ length: count }, () => Math.floor(random() * (state.doc.length + 1))).sort((a, b) => a - b);
  const changes = starts.map((from, i) => {
    const room = (i + 1 < count ? starts[i + 1] : state.doc.length) - from;
    const kind = random();
    const length = Math.min(room, 1 + Math.floor(random() * (random() < 0.2 ? 60 : 4)));
    const insert = PIECES[Math.floor(random() * PIECES.length)];
    if (kind < 0.3 && length > 0) return { from, to: from + length };
    if (kind < 0.5 && length > 0) return { from, to: from + length, insert };
    return { from, insert };
  });
  return { changes };
}

/** A state with the markdown grammar, parsed to its end. */
export function parsedState(doc: string, extensions: Extension[]): EditorState {
  return parsed(EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [...editorDialect] }), ...extensions] }));
}

/**
 * The state after the parse reaches the end, with its fields updated to the
 * finished tree. `ensureSyntaxTree` finishes the parse but installs the tree
 * only on the next transaction, so fields built from a partial parse (a busy
 * machine parses less inside each transaction) would otherwise keep it.
 */
export function parsed(state: EditorState): EditorState {
  if (ensureSyntaxTree(state, state.doc.length, 5000) === null) throw new Error("the markdown parse did not finish");
  return state.update({}).state;
}
