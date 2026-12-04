/**
 * Which part of a document an edit can have changed, for state that is kept
 * up to date edit by edit instead of read again from the whole document.
 *
 * What a line means depends on what stands above it, and that can reach far:
 * one new fence makes code of the text below it, and pairs every later fence
 * again. So the changed part is not "the blocks beside the edit". It is what
 * lies between two places where the tree before the edit and the tree after
 * it both start a top-level block. Markdown is read downward and a top-level
 * block starts with nothing open, so from such a place on, the same text
 * reads the same way: above the first one and below the second, nothing
 * changed.
 */
import { type syntaxTree } from "@codemirror/language";
import { type ChangeDesc, type ChangeSet, type Text } from "@codemirror/state";

type Tree = ReturnType<typeof syntaxTree>;
type SyntaxNode = Tree["topNode"];
type NodeType = SyntaxNode["type"];

export interface Span {
  from: number;
  to: number;
}

/** Whether a node of `type` can hold blocks: the document, a list, and the
 *  blocks Lezer reads with a context open (quotes, list items). The others
 *  hold only inline content. */
export function holdsBlocks(type: NodeType): boolean {
  return type.isTop || type.is("BlockContext") || type.name === "BulletList" || type.name === "OrderedList";
}

/** The block child of `parent` that starts at `pos`, if one does. */
function blockStarting(parent: SyntaxNode, pos: number): SyntaxNode | null {
  for (let child = parent.childAfter(pos); child && child.from <= pos; child = child.nextSibling) {
    if (child.from === pos && child.type.is("Block")) return child;
  }
  return null;
}

/** The last block child of `parent` that starts at or above `pos`. */
function blockAbove(parent: SyntaxNode, pos: number): SyntaxNode | null {
  let child = parent.childBefore(pos + 1);
  while (child && !child.type.is("Block")) child = child.prevSibling;
  return child;
}

function nextBlock(block: SyntaxNode): SyntaxNode | null {
  let next = block.nextSibling;
  while (next && !next.type.is("Block")) next = next.nextSibling;
  return next;
}

/** The start of the top-level block `pos` is in, or of the one above it. */
export const blockStartAt = (tree: Tree, pos: number): number => blockAbove(tree.topNode, pos)?.from ?? 0;

/** One block that holds blocks, in the tree before the edit and after it. */
interface Level {
  before: SyntaxNode;
  after: SyntaxNode;
}

/** The last place at or above `pos` where both trees start the same kind of
 *  block inside `level`. `back` maps a place in the document after the edit
 *  to the one before it. */
function sharedStartAbove(level: Level, back: ChangeDesc, pos: number): number {
  for (let block = blockAbove(level.after, pos); block; block = block.prevSibling) {
    if (blockStarting(level.before, back.mapPos(block.from, -1))?.name === block.name) return block.from;
  }
  return level.after.from;
}

/** The first place below `pos` where both trees start the same kind of
 *  block inside `level`, or the level's end when they never meet again. */
function sharedStartBelow(level: Level, back: ChangeDesc, pos: number): number {
  for (let block = level.after.childAfter(pos); block; block = block.nextSibling) {
    if (block.from > pos && blockStarting(level.before, back.mapPos(block.from, 1))?.name === block.name) return block.from;
  }
  return level.after.to;
}

/**
 * The level below `level` to look in, when the span found at `level` is one
 * block that holds blocks and the edit (from `fromB` to `below`) lies inside
 * it, under its first line. Everything above that line is the same text, so
 * the block opens the same way in both trees: its first line fixes what it
 * is (a list's marker, an item's indent). Inside it the same argument as at
 * the top level holds, between its own children.
 */
function levelInside(level: Level, span: Span, back: ChangeDesc, doc: Text, fromB: number, below: number): Level | null {
  const block = blockStarting(level.after, span.from);
  if (!block || !holdsBlocks(block.type) || below > block.to) return null;
  const next = nextBlock(block);
  if (next && next.from < span.to) return null;
  if (fromB <= doc.lineAt(block.from).to) return null;
  const before = blockStarting(level.before, back.mapPos(block.from, -1));
  return before && { before, after: block };
}

export interface EditedBlocks {
  /** In the document before the edit. */
  old: Span;
  /** In the document after it. */
  now: Span;
}

/** For each edit of `changes`, the part of `doc`, the document after them,
 *  it can have changed. `before` is the tree of the document before them. */
export function editedBlocks(changes: ChangeSet, doc: Text, before: Tree, after: Tree): EditedBlocks[] {
  const back = changes.invertedDesc;
  const edited: EditedBlocks[] = [];
  changes.iterChangedRanges((_fromA, _toA, editFrom, toB) => {
    // From the line above the edit: the parser looks one line ahead, so a
    // line can change what the line before it is (a setext underline, a
    // table's delimiter row ends a lazy continuation).
    const fromB = Math.max(0, doc.lineAt(editFrom).from - 1);
    // Below the edit's last line: on that line the edit can have changed
    // the indent a block starts behind, and so what the block is.
    const below = doc.lineAt(toB).to;
    let level: Level | null = { before: before.topNode, after: after.topNode };
    let now: Span;
    do {
      now = { from: sharedStartAbove(level, back, fromB), to: sharedStartBelow(level, back, below) };
      level = levelInside(level, now, back, doc, fromB, below);
    } while (level);
    edited.push({ now, old: { from: back.mapPos(now.from, -1), to: back.mapPos(now.to, 1) } });
  });
  return edited;
}
