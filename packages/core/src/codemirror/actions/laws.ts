/**
 * What no edit may do to a note, whatever it is: lose or make words, change
 * how a line it was not on reads, show a marker, leave a gap in the numbers
 * of a list, or make or lose a line break. Read from the parser's tree and the page drawn, without the code
 * that made the edit.
 */

import type { EditorView } from "@codemirror/view";

import { treeAt } from "../core/treeAt";
import { seen } from "../seen/seen";
import { type Action, PUT } from "./actions";
import type { Place } from "./notes";

const STYLES: ReadonlySet<string> = new Set(["StrongEmphasis", "Emphasis", "Strikethrough", "InlineCode", "Link"]);
const BLOCK = /^(?:Paragraph|Task|(?:ATX|Setext)Heading\d|FencedCode|CodeBlock|Table|TableHeader|TableRow|HTMLBlock|LinkReference|BlockMath|Blockquote|ListItem)$/;

interface Letter {
  char: string;
  line: number;
  styles: string;
  /** The blocks it is in, from the inside out. */
  blocks: string;
  /** Where the innermost of them starts. */
  block: number;
  /** Where the items it is in start, from the inside out. */
  items: readonly number[];
}

export interface Reading {
  letters: readonly Letter[];
  signs: number;
  /** Lines across the page, and runs of dashes, which are to be one. */
  rules: number;
  dashes: number;
  /** The markers that start an item or a heading. */
  starts: number;
  /** Items whose number is not the one after the number above. */
  gaps: number;
  /** The blocks the caret is in, whether markers are text there, its line, and
   *  the letter behind it, or behind the selection, on that line. */
  caret: { blocks: string; isLiteral: boolean; line: number; next: string | null };
  /** The letters selected. */
  selected: string;
  isRange: boolean;
}

const LITERAL: ReadonlySet<string> = new Set(["FencedCode", "InlineCode", "CodeBlock", "HTMLBlock", "Comment", "CommentBlock"]);

/** Lines that start with a number and are no item: the page has it as text,
 *  where `seen` leaves it out. */
function numbersShown(view: EditorView): number {
  const { doc } = view.state;
  const tree = treeAt(view.state, doc.length);
  let shown = 0;
  for (let number = 1; number <= doc.lines; number++) {
    const line = doc.line(number);
    const marker = /^[\s>]*(?=\d+[.)] )/.exec(line.text);
    if (marker && !tree.resolveInner(line.from + marker[0].length, 1).type.is("ListMark")) shown += 1;
  }
  return shown;
}

/** The items of a list, from where they start in `text`, that do not count on.
 *  Right under text GitHub starts a list only at a 1 with text, so the empty
 *  items in front of that one can be 1 too. */
function gapsIn(text: string, items: readonly number[]): number {
  const markers = items.map((from) => /^[ \t]*(\d+)[.)][ \t]*(.?)/.exec(text.slice(from))!);
  const [above = ""] = text.slice(0, items[0]).split("\n").slice(-2, -1);
  const opening = /[a-w]/.test(above) ? markers.findIndex(([, , first]) => first !== "") : 0;
  return markers.filter(([, digits], i) => i > 0 && Number(digits) !== Number(markers[i - 1][1]) + 1 && !(i <= opening && Number(digits) === 1)).length;
}

export function read(view: EditorView): Reading {
  const { doc } = view.state;
  // The words of a new table, diagram or form and the tags of HTML are no letters of the note.
  const text = doc.toString().replace(/Header|Cell|```mermaid[^]*?End|```form|<\/?p>/g, (word) => "_".repeat(word.length));
  const tree = treeAt(view.state, doc.length);
  const letters: Letter[] = [];
  for (let at = 0; at < text.length; at++) {
    if (!/[a-w]/.test(text[at]) && text[at] !== PUT) continue;
    const [styles, blocks, items]: [Set<string>, string[], number[]] = [new Set(), [], []];
    let isAddress = false;
    let block = -1;
    for (let node = tree.resolveInner(at, 1); node.parent; node = node.parent) {
      if (node.name === "URL" || node.name === "CodeInfo") isAddress = true;
      if (STYLES.has(node.name)) styles.add(node.name);
      if (!BLOCK.test(node.name)) continue;
      // The rows of a table are one block.
      if (block < 0 || node.name === "Table") block = node.from;
      blocks.push(node.name.replace("Task", "Paragraph"));
      if (node.name === "ListItem") items.push(node.from);
    }
    if (!isAddress) letters.push({ char: text[at], line: doc.lineAt(at).number, styles: [...styles].sort().join("+"), blocks: blocks.join(" in "), block, items });
  }
  const { main } = view.state.selection;
  const namesAt = (pos: number, side: 1 | -1): string[] => {
    const names: string[] = [];
    for (let node = tree.resolveInner(pos, side); node.parent; node = node.parent) names.push(node.name);
    return names;
  };
  const isLiteral = [...namesAt(main.from, 1), ...(main.empty ? namesAt(main.from, -1) : [])].some((name) => LITERAL.has(name));
  // A selection to the start of a line, or to between its markers, leaves that line as it is.
  const isWholeLines = !main.empty && /^(?:[ >]|[-*+] |\d+\. )*$/.test(doc.sliceString(doc.lineAt(main.to).from, main.to));
  const behind = isWholeLines ? null : /[a-w]/.exec(text.slice(main.to, doc.lineAt(main.to).to));
  const caret = { line: doc.lineAt(main.head).number, next: behind && behind[0], blocks: namesAt(main.head, -1).filter((name) => BLOCK.test(name) && !/Paragraph|Task|Heading/.test(name)).join(" in "), isLiteral };
  const selected = lettersOf(view.state.sliceDoc(main.from, main.to));
  let [rules, starts, gaps] = [0, 0, 0];
  tree.iterate({
    enter: ({ name, node }) => {
      if (name === "OrderedList") gaps += gapsIn(text, node.getChildren("ListItem").map(({ from }) => from));
      if (name === "HorizontalRule") rules += 1;
      if (name === "ListItem" || name.startsWith("ATXHeading")) starts += 1;
    },
  });
  return { caret, starts, gaps, selected, isRange: !main.empty, letters, rules, dashes: (text.match(/-{3,}/g) ?? []).length, signs: seen(view).replace(/-->|\w/g, "").length + numbersShown(view) };
}

const lettersOf = (text: string): string => text.replace(/<\/?p>|[^a-w]/g, "");

const chars = (letters: readonly Letter[]): string => letters.map((letter) => letter.char).join("");
const sorted = (text: string): string => [...text].sort().join("");

/** Whether `gone` are the letters `action` takes at a caret: next to it, and
 *  no more than it says. */
function isBeside({ takes }: Action, before: Reading, gone: string): boolean {
  if (gone === "") return true;
  if (takes === "nothing" || takes === "selection") return false;
  const from = before.letters.filter(({ char }) => gone.includes(char));
  if (from.every(({ blocks }) => blocks.includes("Table"))) return takes === "line";
  return takes === "letter" ? gone.length === 1 : new Set(from.map(({ line }) => line)).size === 1;
}

/** Words: what was there is there, in its order, but for what the action
 *  takes and what it puts in. */
function words(action: Action, before: Reading, after: Reading, selected: string): string | null {
  const put = after.letters.filter(({ char }) => char === PUT).length;
  if (put !== action.puts) return `${put} letters put in, not ${action.puts}`;
  const was = chars(before.letters);
  const is = chars(after.letters).split(PUT).join("");
  if (action.copies) return [...was].every((char) => is.includes(char)) ? null : `letters lost: ${was} is ${is}`;
  const gone = [...was].filter((char) => !is.includes(char)).join("");
  // A selection of a line break and markers touches the lines on both sides.
  const isOfLines = action.takes === "line" && selected === "" && before.isRange && new Set(before.letters.filter(({ char }) => gone.includes(char)).map(({ line }) => line)).size <= 2;
  const isTaken = isOfLines || (action.takes !== "nothing" && selected !== "") ? gone === selected || (action.takes === "line" && [...selected].every((char) => gone.includes(char))) : isBeside(action, before, gone);
  if (!isTaken) return `letters gone: ${gone || "none"}, selected ${selected || "none"}`;
  const left = [...was].filter((char) => !gone.includes(char)).join("");
  if (is.length !== left.length) return `letters doubled: ${is}`;
  if (action.moves) return sorted(is) === sorted(left) ? null : `letters lost: ${is}`;
  return is === left ? null : `letters out of order: ${left} is ${is}`;
}

const outOfQuotes = (blocks: string): string => blocks.split(" in ").filter((name) => name !== "Blockquote").join(" in ");

const outOfItems = (blocks: string): string => blocks.replace(/ in ListItem/g, "");

/** Whether the letter is in an item the edit is on, and goes as many items
 *  deeper as the first letter of that item. */
function goesWithItem(was: Letter, is: Letter, before: Reading, now: ReadonlyMap<string, Letter>, lines: ReadonlySet<number>): boolean {
  return was.items.some((item) => {
    const head = before.letters.find(({ items }) => items.includes(item))!;
    const headNow = now.get(head.char);
    return lines.has(head.line) && headNow !== undefined && headNow.items.length - head.items.length === is.items.length - was.items.length;
  });
}

/** Reading: a letter that was not selected keeps its style, and on a line the
 *  edit was not on, its blocks. */
function reading(action: Action, before: Reading, after: Reading, selected: string, lines: ReadonlySet<number>): string | null {
  const now = new Map(after.letters.map((letter) => [letter.char, letter]));
  const beside = new Set(before.letters.filter(({ line }) => lines.has(line - 1) || lines.has(line + 1)).map(({ block }) => block));
  for (const was of before.letters) {
    const is = now.get(was.char);
    if (!is || selected.includes(was.char)) continue;
    const isOn = lines.has(was.line);
    // A line of text right under a changed one can be more of it.
    const isBesideOn = isOn || beside.has(was.block);
    const isInside = action.restyles === "lines" && was.blocks.startsWith(is.blocks.split(" in ")[0]) && was.blocks.split(" in ").length > is.blocks.split(" in ").length;
    if (is.styles !== was.styles && !(isOn && (action.restyles === "words" || action.shows))) return `${was.char} was ${was.styles || "plain"}, is ${is.styles || "plain"}`;
    // Under a new item, indented code can be code only in that item, and a
    // pasted one takes in what is indented for it.
    const isTakenIn = (action.takesIn || was.blocks.startsWith("CodeBlock")) && is.items.length > was.items.length && outOfItems(is.blocks) === outOfItems(was.blocks);
    const isNested = action.nests && outOfItems(is.blocks) === outOfItems(was.blocks) && goesWithItem(was, is, before, now, lines);
    // A cut can not push the line it ends at into another item. One of line
    // breaks alone joins the lines, as the Delete key does.
    const isPushedIn = !isOn && selected !== "" && action.takes === "selection" && action.puts === 0 && is.items.length > was.items.length;
    const isQuoted = action.quotes && (isOn || was.items.length > 0) && outOfQuotes(is.blocks) === outOfQuotes(was.blocks);
    if (is.blocks !== was.blocks && !isQuoted && !isTakenIn && !isNested && !isInside && !(isBesideOn && action.restyles === "lines" && !isPushedIn)) return `${was.char} was in ${was.blocks}, is in ${is.blocks}`;
  }
  return null;
}

/** Items: another marker on a line leaves the lines under it in the items
 *  they were in, and every item the edit is not on in one piece. */
function itemsLeft(before: Reading, after: Reading, note: string, place: Place): string | null {
  const now = new Map(after.letters.map((letter) => [letter.char, letter.items.length]));
  const moved = (letter: Letter) => (now.get(letter.char) ?? 0) - letter.items.length;
  const [first, last] = [place.from, place.to].map((at) => note.slice(0, at).split("\n").length);
  const isOn = ({ line }: Letter) => line >= first && line <= last;
  const [on, off] = [before.letters.filter(isOn), before.letters.filter((letter) => !isOn(letter))];
  // Under an item, indented code can be code only in it.
  const isCodeIn = (letter: Letter) => letter.blocks.startsWith("CodeBlock") && moved(letter) > 0;
  const left = on.length > 0 && !on.some(moved) ? off.find((letter) => moved(letter) !== 0 && !isCodeIn(letter)) : undefined;
  if (left) return `${left.char} was in ${left.items.length}, is in ${now.get(left.char)}`;
  for (const item of new Set(before.letters.flatMap(({ items }) => items))) {
    const [head, ...rest] = before.letters.filter(({ items }) => items.includes(item));
    const start = note.slice(0, item).split("\n").length;
    const isApart = last < start || first > Math.max(head.line, ...rest.map(({ line }) => line));
    const parted = isApart && rest.find((letter) => moved(letter) !== moved(head));
    if (parted) return `${parted.char} is parted from ${head.char}`;
  }
  return null;
}

/** Lines that move leave every two letters in one block, or in two, as they
 *  were. */
function movedApart(before: Reading, after: Reading): string | null {
  const now = new Map(after.letters.map(({ char, block }) => [char, block]));
  for (const a of before.letters) {
    // Nothing keeps two blocks of indented code apart but the block between them.
    const isCode = (letter: Letter) => letter.blocks.startsWith("CodeBlock");
    const b = before.letters.find((other) => other.char !== a.char && !(isCode(a) && isCode(other)) && (other.block === a.block) !== (now.get(other.char) === now.get(a.char)));
    if (b) return `${a.char} and ${b.char} are ${a.block === b.block ? "parted" : "in one block"}`;
  }
  return null;
}

/** The caret: what was selected of lines that move is selected still, and the
 *  caret is in the same kind of block. */
function caret(action: Action, before: Reading, after: Reading): string | null {
  if ((action.moves !== "lines" && !action.copies) || before.caret.isLiteral) return null;
  // Of a selection that reaches past the lines that move, the end is theirs.
  if (before.selected !== "" || after.selected !== before.selected) return after.selected === before.selected ? null : `${JSON.stringify(before.selected)} was selected, ${JSON.stringify(after.selected)} is`;
  return after.caret.blocks === before.caret.blocks ? null : `was in ${before.caret.blocks || "text"}, is in ${after.caret.blocks || "text"}`;
}

/** The caret stays on the line of the text behind it: a break takes both down.
 *  Text put in leaves it on its last line.
 *  Not in front of a table, where text gets a line of its own. */
function caretLeft(action: Action, before: Reading, after: Reading): string | null {
  const put = after.letters.filter(({ char }) => char === PUT).pop();
  if (action.puts > 0 && after.selected === "" && put && put.line !== after.caret.line) return `is on line ${after.caret.line}, what came on ${put.line}`;
  const { next, isLiteral } = before.caret;
  if (next === null || isLiteral || action.opensLine ||  action.moves || action.copies || after.selected !== "") return null;
  const now = after.letters.find(({ char }) => char === next);
  return !now || now.blocks.includes("Table") || now.line === after.caret.line ? null : `is on line ${after.caret.line}, ${next} behind it on ${now.line}`;
}

/** Whether `is` has the blocks of `was`, in their order, the innermost first. */
function isAsDeep(was: string, is: string): boolean {
  const [leaf, ...around] = was.split(" in ");
  const [leafNow, ...aroundNow] = is.split(" in ");
  let found = 0;
  for (const name of aroundNow) if (name === around[found]) found += 1;
  return leaf === leafNow && found === around.length;
}

/** What a letter typed after `action` broke: the caret has to be where text
 *  can go. */
export function brokenByTyping(after: Reading, typed: Reading): string | null {
  if (after.selected !== "" || after.caret.isLiteral) return null;
  const was = chars(after.letters);
  if (chars(typed.letters).replace("v", "") !== was) return `caret: a letter typed gives ${chars(typed.letters)}`;
  if (typed.signs > after.signs) return `caret: a letter typed shows ${typed.signs - after.signs} markers`;
  const now = typed.letters.filter(({ char }) => char !== "v");
  const other = after.letters.find((letter, i) => now[i].styles !== letter.styles);
  if (other) return `caret: a letter typed makes ${other.char} other than ${other.styles || "plain"}`;
  // Text right under it can be more of it, in the item or quote it is in.
  const moved = after.letters.find((letter, i) => letter.blocks !== "" && !isAsDeep(letter.blocks, now[i].blocks));
  return moved ? `caret: a letter typed takes ${moved.char} out of ${moved.blocks}` : null;
}

/** Breaks: two letters of lines the edit was not on stay on one line or on
 *  two. */
function breaks(action: Action, before: Reading, after: Reading, lines: ReadonlySet<number>): string | null {
  if (action.copies) return null;
  if (action.moves) return action.moves === "lines" ? movedApart(before, after) : null;
  const now = new Map(after.letters.map((letter) => [letter.char, letter.line]));
  for (let i = 1; i < before.letters.length; i++) {
    const [a, b] = [before.letters[i - 1], before.letters[i]];
    const [nowA, nowB] = [now.get(a.char), now.get(b.char)];
    if (nowA === undefined || nowB === undefined || lines.has(a.line) || lines.has(b.line)) continue;
    if ((a.line === b.line) !== (nowA === nowB)) return `${a.char} and ${b.char} are ${nowA === nowB ? "joined" : "parted"}`;
  }
  return null;
}

/** The lines of the blocks the edit is on. A caret's edit can join the line
 *  beside it. */
function linesOn(action: Action, before: Reading, place: Place, lineOf: (at: number) => number): Set<number> {
  const beside = place.from === place.to && action.takes !== "nothing" ? 1 : 0;
  const [first, last] = [lineOf(place.from) - beside, lineOf(place.to) + beside];
  const lines = new Set<number>();
  for (let line = first; line <= last; line++) lines.add(line);
  const blocks = new Set(before.letters.filter(({ line }) => lines.has(line)).map(({ block }) => block));
  for (const { block, line } of before.letters) if (blocks.has(block)) lines.add(line);
  return lines;
}

/** What `action` broke, performed at `place`; null when it kept every law. */
export function broken(action: Action, before: Reading, after: Reading, note: string, place: Place): string | null {
  const selected = lettersOf(note.slice(place.from, place.to));
  const lines = linesOn(action, before, place, (at) => note.slice(0, at).split("\n").length);
  if (action.moves === "selection") for (const { line } of [before.letters[0], before.letters[before.letters.length - 1]]) lines.add(line);
  const lost = words(action, before, after, selected);
  if (lost) return `words: ${lost}`;
  if (after.signs > before.signs && !action.shows && !action.copies && !before.caret.isLiteral && !(place.from < place.to && after.caret.isLiteral)) return `markers: ${after.signs - before.signs} shown`;
  if (after.rules < before.rules && after.dashes >= before.dashes && !action.shows) return "rules: a line across the page is text";
  if (after.starts > before.starts && place.from === place.to && action.puts > 0 && action.events.includes("input.type")) return `markers: ${after.starts - before.starts} made by typing text`;
  // Numbers a writer gave their own way are left so.
  if (before.gaps === 0 && after.gaps > 0) return `numbers: ${after.gaps} do not count on`;
  const read = reading(action, before, after, selected, lines);
  if (read) return `reading: ${read}`;
  const left = action.marksItems ? itemsLeft(before, after, note, place) : null;
  if (left) return `items: ${left}`;
  const parted = breaks(action, before, after, lines);
  if (parted) return `breaks: ${parted}`;
  const leftBehind = caretLeft(action, before, after);
  if (leftBehind) return `caret: ${leftBehind}`;
  // Of empty lines alone there is no block to be in.
  const misplaced = place.from < place.to && selected === "" ? null : caret(action, before, after);
  return misplaced && `caret: ${misplaced}`;
}
