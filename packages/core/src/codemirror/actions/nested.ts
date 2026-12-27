/**
 * Every small note of blocks in blocks. The notes are not picked: each block
 * is put in, and under, each of the others, up to a number of blocks, with
 * and without an empty line between them.
 */

/** A block that holds others: what its first line starts with, and the rest. */
interface Holder {
  readonly first: string;
  readonly rest: string;
}

const HOLDERS: readonly Holder[] = [
  { first: "- ", rest: "  " },
  { first: "10. ", rest: "    " },
  { first: "- [ ] ", rest: "  " },
  { first: "> ", rest: "> " },
];

type Lines = readonly string[];

const LEAVES: readonly Lines[] = [["_"], ["```", "_", "```"], ["    _"]];

const isText = (line: string): boolean => line === "_";
const isItem = (line: string): boolean => /^(?:-|\d+\.) /.test(line);

function held({ first, rest }: Holder, lines: Lines): Lines {
  return lines.map((line, i) => (i === 0 ? first : rest) + line).map((line) => line.trimEnd());
}

/** Whether `below` can stand right under `above` and be a block of its own. */
function standsUnder(above: Lines, below: Lines): boolean {
  const last = above[above.length - 1];
  if (isItem(above[0]) && isItem(below[0])) return true;
  return isText(last) && (/^- (?!\[)/.test(below[0]) || below[0].startsWith("> ") || below[0] === "```");
}

const memo = new Map<number, readonly Lines[]>();

/** One block of `size` blocks, itself and those in it. */
function single(size: number): readonly Lines[] {
  if (size === 1) return LEAVES;
  // A box, and a holder's marker, are followed by text or by another holder.
  return HOLDERS.flatMap((holder) => stacks(size - 1).filter((lines) => isText(lines[0]) || (!holder.first.includes("[") && /^(?:[->]|\d)/.test(lines[0]))).map((lines) => held(holder, lines)));
}

/** One block over another, `size` blocks in all. */
function stacks(size: number): readonly Lines[] {
  const known = memo.get(size);
  if (known) return known;
  const result: Lines[] = [...single(size)];
  for (let above = 1; above < size; above++) {
    for (const top of single(above)) {
      for (const below of stacks(size - above)) {
        result.push([...top, "", ...below]);
        if (standsUnder(top, below)) result.push([...top, ...below]);
      }
    }
  }
  memo.set(size, result);
  return result;
}

function lettered(lines: Lines): string {
  let next = 0;
  return lines.join("\n").replace(/_/g, () => String.fromCharCode(97 + next++));
}

/** The notes of `size` blocks. */
export const nestedNotes = (size: number): readonly string[] => stacks(size).map(lettered);
