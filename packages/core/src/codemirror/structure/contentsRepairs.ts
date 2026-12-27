/** The repairs that keep what is under an edit reading as it did
 *  (`contentsKept.ts`): each the changes to make, or null where it is not for
 *  this edit. */

import type { ChangeSpec, EditorState, Text } from "@codemirror/state";

import { treeAt } from "../core/treeAt";
import { containersAfter, hasItem, isItem, type Site } from "./editSite";
import type { Container, Region } from "./model";
import { type Replacement, difference, printLine } from "./print";
import { readSpan } from "./read";

export type Repair = (site: Site, was: Region, is: Region, containers: readonly Container[]) => ChangeSpec[] | null;

/** Text put in an item that had none, right above text of its own. */
export const gapBack: Repair = ({ after, below }, was, is) => {
  const above = was.lines[was.lines.length - 2];
  if (!above || above.leaf !== "blank" || above.marks.size === 0 || !is.lines[is.lines.length - 1].continuesParagraph) return null;
  const line = after.doc.line(below.is);
  return [{ from: line.from, insert: /^[\s>]*/.exec(line.text)![0].trimEnd() + after.lineBreak }];
};

/** The empty line above indented code: text right above would take it in. */
function codeApart(after: EditorState, was: Region, is: Region, number: number): ChangeSpec[] {
  const [line, now] = [was.lines[was.lines.length - 1], is.lines[is.lines.length - 1]];
  return line.leaf === "CodeBlock" && line.startsLeaf && now.continuesParagraph ? [{ from: after.doc.line(number).from, insert: after.lineBreak }] : [];
}

/** The lines the edit wrote, put in the innermost item around them. */
export const linesIntoItem: Repair = ({ after, first, last, below }, was, is, containers) => {
  const inner = containers.map(isItem).lastIndexOf(true);
  const line = was.lines[was.lines.length - 1];
  // The items that start on the line below are not around the ones above it.
  const around = containers.slice(0, inner + 1).filter((container) => !isItem(container) || !line.marks.has(container));
  while (around.length > 0 && !isItem(around[around.length - 1])) around.pop();
  const item = around[around.length - 1];
  // One marked under the edit's lines is not around them.
  if (!item || !isItem(item) || (item.markAt !== null && item.markAt > after.doc.line(Math.max(first, last)).to)) return null;
  const outer = around.filter(({ kind }) => kind === "quote").length;
  const apart = codeApart(after, was, is, below.is);
  const indent = printLine({ ...line, containers: around, marks: new Set(), written: around.length, text: "", source: null, spelled: null, spacesInCode: "", forTyping: true });
  const moved = is.lines.slice(0, last - first + 1).flatMap((own, i) => {
    if (own.containers.includes(item) && own.written > own.containers.indexOf(item)) return [];
    const source = after.doc.line(first + i);
    if (source.text.trim() === "" && outer === 0) return [];
    const shared = own.containers.filter((container, depth) => container.kind === "quote" && around[depth]?.kind === "quote").length;
    const rest = own.containers.slice(Math.min(shared, outer)).filter((container) => !around.includes(container));
    if (`${source.text} `.startsWith(indent)) return [];
    const text = own.leaf === "Paragraph" ? own.text.trimStart() : own.text;
    return difference(source.text, printLine({ ...own, text, containers: [...around, ...rest], written: around.length + rest.length, forTyping: /\s$/.test(source.text) }), source.from);
  });
  return [...moved, ...apart];
};

/** The empty lines under an item the edit left without text. */
export const gapClosed: Repair = ({ after, below }, _was, is) => {
  const count = is.lines.length;
  let gap = count - 2;
  while (gap >= 0 && is.lines[gap].leaf === "blank" && is.lines[gap].marks.size === 0) gap -= 1;
  if (gap < 0 || gap === count - 2 || is.lines[gap].leaf !== "blank") return null;
  return [{ from: after.doc.line(is.firstLine + gap).to, to: after.doc.line(below.is - 1).to }];
};

/** The lines of the block below, and of the item it was in, written in the
 *  containers they have now, with the empty lines of a quote above them. */
export const contentsMoved: Repair = (site, was, is, containers) => {
  const { state, after, edit, below, under, keepsIndent } = site;
  const { lines } = readSpan(state, under, contentsEnd(site, containers));
  const now = is.lines[is.lines.length - 1];
  const isCode = was.lines[was.lines.length - 1].leaf === "CodeBlock";
  const at = isCode ? now.containers.findIndex((container) => isItem(container) && !containers.includes(container)) : -1;
  const takenIn = at < 0 ? [] : itemsAbove(is, at);
  const own = new Set(lines.slice(below.was - under).flatMap(({ marks }) => [...marks]));
  const lost = new Set(containersAfter(site, was.lines[was.lines.length - 1], is.lines).filter(isItem).filter((item) => !hasItem(containers, item)).map(({ markAt }) => markAt));
  const inner = (container: Container) => isItem(container) && own.has(container);
  const moved = lines.flatMap((line, i) => {
    if (line.leaf === "blank" && !line.source!.includes(">")) return [];
    const isLost = (container: Container) => isItem(container) && lost.has(container.markAt);
    const around = containersAfter(site, line, is.lines).filter((container) => !inner(container) && !isLost(container));
    const all = [...(takenIn.length > 0 ? [...around.slice(0, at), ...takenIn, ...around.slice(at)] : around), ...line.containers.filter(inner)];
    const { from, text: isNow } = after.doc.lineAt(edit.mapPos(state.doc.line(under + i).to, -1));
    // What else the edit put on the line is behind its text.
    const source = isNow.startsWith(line.source!) ? line.source! : isNow;
    if (source.trimStart() !== line.source!.trimStart()) return [];
    const text = line.leaf === "Paragraph" && !keepsIndent ? line.text.trimStart() : line.text;
    const written = line.written === line.containers.length ? all.length : Math.min(line.written, all.length);
    return difference(source, printLine({ ...line, text, containers: all, written }), from);
  });
  return [...codeApart(after, was, is, below.is), ...moved];
};

/** Both: the block below an item left without text is indented for an item in
 *  it that is gone. */
export const gapClosedOnMoved: Repair = (site, was, is, containers) => {
  const [gap] = gapClosed(site, was, is, containers) ?? [];
  const moved = contentsMoved(site, was, is, containers) ?? [];
  const from = site.after.doc.line(site.below.is).from;
  return gap ? [gap, ...moved.filter((change) => (change as Replacement).from >= from)] : null;
};

/** The items from depth `at` on that the last line with text above the last
 *  line of `region` is in, up to a quote. */
function itemsAbove({ lines }: Region, at: number): Container[] {
  const above = lines.slice(0, -1).reverse().find(({ leaf, marks }) => leaf !== "blank" || marks.size > 0) ?? lines[lines.length - 1];
  // An empty item has nothing under it past an empty line.
  const { containers } = above.leaf === "blank" && above !== lines[lines.length - 2] ? lines[lines.length - 1] : above;
  const under = containers.slice(at);
  const quote = under.findIndex((container) => !isItem(container));
  return quote < 0 ? under : under.slice(0, quote);
}

/** The last line that goes with the line below: of its block, of an item it
 *  starts, and of any item around it that the edit ended or moved sideways. */
function contentsEnd({ state, after, edit, below }: Site, containers: readonly Container[]): number {
  const line = state.doc.line(below.was);
  const kept = new Set(containers.map((container) => (isItem(container) ? container.markAt : null)));
  const column = (doc: Text, pos: number) => pos - doc.lineAt(pos).from;
  const isLeft = (mark: number) => {
    const now = edit.mapPos(mark, 1);
    return mark < line.from && kept.has(now) && column(state.doc, mark) === column(after.doc, now);
  };
  let end = below.was;
  for (let node = treeAt(state, line.to).resolveInner(line.to, -1); node.parent; node = node.parent) {
    const mark = node.name === "ListItem" ? node.getChild("ListMark") : null;
    if (mark ? !isLeft(mark.from) : /^(?:CodeBlock|FencedCode)$/.test(node.name)) end = Math.max(end, state.doc.lineAt(node.to).number);
  }
  return end;
}
