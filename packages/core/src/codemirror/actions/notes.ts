/** Small notes of every kind of line. `_` stands for a letter of its own. */

export const BLOCKS: readonly string[] = [
  "_ _", "_\n_", "_ **_ _** _", "_*_*", "`_` _", "[_](U) _", "# _ **_**", "_\n==", "# _ #\n_", "- # _ #\n- _",
  "- _\n- _ _", "- _\n  - _\n- _", "- _\n  _", "- _\n\n- _", "1. _\n2. _\n3. _", "1. _\n   1. _\n2. _", "- [ ] _\n- [x] _",
  "> _\n> _", "> - _\n> - _", "> 1. _\n>    - _", "- > _", "- # _\n- _",
  "```\n_\n_\n```", "- _\n  ```\n  _\n  ```", "| _ | _ |\n| - | - |\n| _ | _ |", "$$\n_\n$$", "---\n\n_", "_\n\n---\n_", "- _\n\n  ---", "---\n# _",
  "_ _\n# _ #\n- _ _", "- _\n- _\n\n# _ #", "# _ #\n# _ #", "_ _\n<p>_</p>\n\n_", "- _\n\n  <p>_</p>\n- _",
  "_\n\n<p>\n_</p>\n\n_", "- _\n\n  <p>\n  _</p>\n- _", "> <p>\n> _</p>\n\n_",
  // Tasks and numbers under other items, and in a quote.
  "- _\n  - [ ] _", "> - [ ] _\n> - _", "> 1. _\n>    1. _", "> - _\n>   - [ ] _", "> - _\n>   _",
  // Lines written without the marks or the indent of the block they are in.
  "  _ _", "- _\n_", ">\n> _", "> - _\n>\n> _", "> _\n_", "> _\n  _",
  // A list right under text.
  "_\n- _\n- _", "_\n1. _\n2. _", "> _\n> - _\n> _",
  // A style, a break or a comment over two lines.
  "**_\n_** _", "_\n*_\n_*\n_", "`_\n_` _", "_\\\n_", "_ <!--\n_ --> _", "- **_\n  _**\n- _",
  // Empty lines, in code and between blocks.
  "```\n_\n\n_\n```", "```\n_\n_", "- _\n- ```\n  _", "```JS\n_\n_\n```", "_\n\n_\n\n_",
  // Items with no text of their own.
  "- \n- _", "- _\n- \n- _", "- _\n- ", "- \n  _\n- _", "- _\n  - \n- _", "1. _\n2. \n3. _", "1. \n2. _", "- [ ] \n- [ ] _", "> - \n> - _", "_\n\n- ", "> _\n> \n> _",
];

const EMPTY_ITEM = /^[ >]*(?:[-*+]|\d+\.) (?:\[.\] )?$/;

const PAIRED: readonly string[] = ["_ _", "**_** _", "# _", "- _\n- _", "1. _\n2. _", "- _\n  - _", "- [ ] _", "> _\n> _", "> - _", "```JS\n_\n```", "| _ | _ |\n| - | - |\n| _ | _ |"];

function lettered(note: string): string {
  let next = 0;
  return note.replace(/_/g, () => String.fromCharCode(97 + next++));
}

/** Items with every kind of block in them, under markers of every width. */
export const ITEMS: readonly string[] = [
  "- _\n  2. _", "10. _\n    - _\n      - _", "- _\n\n      _", "1. _\n   _\n\n   _", "- _\n  > _\n  > _\n- _", "9. _\n10. _\n    - _", "- _\n- _\n  - _\n\n        _",
  "> 1. _\n>\n>    ```\n>    _\n>    ```", "- _\n  - _\n- _\n\n  _", "- [ ] _\n  1. _\n     - [ ] _", "- - _\n    - _", "- _\n\t- _",
  " - _\n\t_", "- _\n  - _\n_", "- _\n      _", "- _\n\n- _\n\n  _", "_\n\n- _\n  - _\n\n_",
].map(lettered);

/** Each block, and each of the plainer ones above each. */
export const NOTES: readonly string[] = [...BLOCKS, ...PAIRED.flatMap((above) => PAIRED.map((below) => `${above}\n\n${below}`))].map(lettered);

export interface Place {
  from: number;
  to: number;
}

/** The lines drawn as one thing, a table, a formula and HTML: a caret rests at its
 *  two ends. */
function drawnLines(lines: readonly string[]): boolean[] {
  let inFormula = false;
  let inHtml = false;
  return lines.map((line) => {
    if (line === "$$") {
      inFormula = !inFormula;
      return true;
    }
    // HTML goes on until a line with no text.
    inHtml = line.replace(/^[ >]+/, "") !== "" && (inHtml || /^[ >]*</.test(line));
    return inFormula || inHtml || /^ *\|/.test(line);
  });
}

/** The carets and selections to act on: at each letter, on each empty line and empty item,
 *  at both ends of a table and of a rule, behind a heading's closing hashes, in front of the fence that opens a block; each run of letters, each of whole lines with
 *  the break they end in, from a letter to the start of each of the next two lines, and from
 *  a letter to between the next two markers that start one line. */
export function placesIn(note: string): Place[] {
  const carets = new Set<number>();
  const letters: number[] = [];
  const starts: number[] = [];
  const inMarkers: number[] = [];
  let from = 0;
  const lines = note.split("\n");
  const drawn = drawnLines(lines);
  let isInCode = false;
  lines.forEach((line, i) => {
    if (drawn[i]) {
      if (!drawn[i - 1]) carets.add(from + line.search(/\S/));
      if (!drawn[i + 1]) carets.add(from + line.length);
    } else {
      starts.push(from);
      const two = /^([ >]*(?:[-*+] |\d+\. |> ))(?:[-*+] |\d+\. |> |# |\[.\] )/.exec(line);
      if (two) inMarkers.push(from + two[1].length);
      if (/^[ >]*$/.test(line)) carets.add(from + line.length);
      if (/# .* #+$/.test(line)) carets.add(from + line.length);
      if (EMPTY_ITEM.test(line)) carets.add(from + line.length);
      if (line.includes("```") && (isInCode = !isInCode)) carets.add(from + line.indexOf("`"));
      if (/^ *---$/.test(line)) carets.add(from + line.indexOf("-")).add(from + line.length);
      for (const { index } of line.replace(/\]\(U\)|^```JS/g, (part) => " ".repeat(part.length)).matchAll(/[a-w]/g)) {
        letters.push(from + index);
        carets.add(from + index).add(from + index + 1);
      }
    }
    from += line.length + 1;
  });
  const runs = letters.flatMap((first, i) => letters.slice(i).map((last) => ({ from: first, to: last + 1 })));
  const wholeLines = starts.flatMap((first, i) => starts.slice(i + 1).map((last) => ({ from: first, to: last })));
  const intoNextLine = letters.flatMap((first) => [first, first + 1].flatMap((at) => starts.filter((start) => start > at).slice(0, 2).map((start) => ({ from: at, to: start }))));
  const betweenMarkers = letters.flatMap((first) => inMarkers.filter((end) => end > first).slice(0, 1).map((end) => ({ from: first + 1, to: end })));
  return [...[...carets].map((at) => ({ from: at, to: at })), ...runs, ...wholeLines, ...intoNextLine, ...betweenMarkers];
}
