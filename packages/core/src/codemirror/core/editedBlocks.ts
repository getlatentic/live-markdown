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
import { type ChangeSet, type Text } from "@codemirror/state";

import { ChangeMapper } from "./changeMapper";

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

/** One block that holds blocks, in the tree before the edit and after it. */
interface Level {
  before: SyntaxNode;
  after: SyntaxNode;
}

/** The span an edit can have changed at one level, with the blocks
 *  `levelInside` reads at its start, and whether a block strictly inside it
 *  starts where a block of its kind starts in the tree before (null until a
 *  second edit asks). */
interface Found {
  span: Span;
  block: SyntaxNode | null;
  next: SyntaxNode | null;
  before: SyntaxNode | null;
  sharedInside: boolean | null;
}

/**
 * One level's blocks in the trees before and after, read for every edit of
 * one change. A change can hold thousands of edits among thousands of
 * blocks, and finding each one's span would walk those blocks again: an
 * edit inside the last span found, where no block starts as it did before,
 * has that span too. One edit reads only the blocks around it.
 */
class LevelReader {
  private starts: Set<string> | null = null;
  private last: Found | null = null;

  constructor(
    readonly level: Level,
    /** Maps a place after the edit to the one before it. */
    private readonly back: ChangeMapper,
  ) {}

  /** The span at this level for an edit from `fromB` to `below`. */
  find(fromB: number, below: number): Found {
    const last = this.last;
    if (last && fromB > last.span.from && below < last.span.to) {
      last.sharedInside ??= this.sharedInside(last.span, last.block);
      if (!last.sharedInside) return last;
    }
    const span = { from: this.sharedStartAbove(fromB), to: this.sharedStartBelow(below) };
    const block = blockStarting(this.level.after, span.from);
    const before = block && blockStarting(this.level.before, this.back.mapPos(block.from, -1));
    this.last = { span, block, next: block && nextBlock(block), before, sharedInside: null };
    return this.last;
  }

  /** Whether a block of `block`'s kind starts where `block` does in the
   *  tree before, `block`'s start mapped back to the side `assoc`. */
  private shared(block: SyntaxNode, assoc: -1 | 1): boolean {
    return blockStarting(this.level.before, this.back.mapPos(block.from, assoc))?.name === block.name;
  }

  /** As `shared`, against the starts of the tree before collected once, for
   *  a walk over many blocks. */
  private sharedAmongAll(block: SyntaxNode, assoc: -1 | 1): boolean {
    if (!this.starts) {
      this.starts = new Set();
      for (let child = this.level.before.firstChild; child; child = child.nextSibling) {
        if (child.type.is("Block")) this.starts.add(`${child.from}:${child.name}`);
      }
    }
    return this.starts.has(`${this.back.mapPos(block.from, assoc)}:${block.name}`);
  }

  /** The last place at or above `pos` where both trees start the same kind
   *  of block. */
  private sharedStartAbove(pos: number): number {
    for (let block = blockAbove(this.level.after, pos); block; block = block.prevSibling) {
      if (this.shared(block, -1)) return block.from;
    }
    return this.level.after.from;
  }

  /** The first place below `pos` where both trees start the same kind of
   *  block, or the level's end when they never meet again. */
  private sharedStartBelow(pos: number): number {
    for (let block = this.level.after.childAfter(pos); block; block = block.nextSibling) {
      if (block.from > pos && this.shared(block, 1)) return block.from;
    }
    return this.level.after.to;
  }

  private sharedInside(span: Span, first: SyntaxNode | null): boolean {
    for (let block = first ?? this.level.after.firstChild; block && block.from < span.to; block = block.nextSibling) {
      if (block.from > span.from && (this.sharedAmongAll(block, -1) || this.sharedAmongAll(block, 1))) return true;
    }
    return false;
  }
}

/**
 * The level below to look in, when the span `found` at a level is one
 * block that holds blocks and the edit (from `fromB` to `below`) lies inside
 * it, under its first line. Everything above that line is the same text, so
 * the block opens the same way in both trees: its first line fixes what it
 * is (a list's marker, an item's indent). Inside it the same argument as at
 * the top level holds, between its own children.
 */
function levelInside({ span, block, next, before }: Found, doc: Text, fromB: number, below: number): Level | null {
  if (!block || !holdsBlocks(block.type) || below > block.to) return null;
  if (next && next.from < span.to) return null;
  if (fromB <= doc.lineAt(block.from).to) return null;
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
  const back = new ChangeMapper(changes.invertedDesc);
  const readers = new Map<string, LevelReader>();
  const reader = (level: Level) => {
    const key = `${level.after.name}:${level.after.from}:${level.after.to}:${level.before.from}`;
    let found = readers.get(key);
    if (!found) readers.set(key, (found = new LevelReader(level, back)));
    return found;
  };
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
      const found = reader(level).find(fromB, below);
      now = found.span;
      level = levelInside(found, doc, fromB, below);
    } while (level);
    edited.push({ now, old: { from: back.mapPos(now.from, -1), to: back.mapPos(now.to, 1) } });
  });
  return edited;
}
