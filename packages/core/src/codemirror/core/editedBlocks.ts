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
  return type.isTop || type.is("BlockContext") || isList(type);
}

const isList = ({ name }: { name: string }) => name === "BulletList" || name === "OrderedList";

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

/** The first child of `parent` that starts below `pos`. */
function blockBelow(parent: SyntaxNode, pos: number): SyntaxNode | null {
  let child = parent.childAfter(pos);
  while (child && child.from <= pos) child = child.nextSibling;
  return child;
}

function nextBlock(block: SyntaxNode): SyntaxNode | null {
  let next = block.nextSibling;
  while (next && !next.type.is("Block")) next = next.nextSibling;
  return next;
}

/** `at`, where `block`, a list in the tree after, starts or has an item, is
 *  where an item of a list of its kind starts in `before`, which holds blocks. From that item on both read
 *  the same way: an item depends on its own lines and on the one before it,
 *  which a list's first item has none of. */
function startsAtItemOf(before: SyntaxNode, block: SyntaxNode, at: number): boolean {
  if (!isList(block)) return false;
  const list = blockAbove(before, at);
  return list !== null && list.name === block.name && blockStarting(list, at)?.name === "ListItem";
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
 * blocks, and finding each one's span would walk those blocks again: each
 * walk keeps, for every block it passes, the shared start it found, and a
 * later walk stops at a block it knows. An edit inside the last span found,
 * where no block starts as it did before, has that span too. One edit
 * reads only the blocks around it.
 */
class LevelReader {
  private last: Found | null = null;
  /** For each block a walk passed, by `key`, the shared start at or above
   *  it, and the one below it; null where there is none. */
  private readonly above = new Map<string, number | null>();
  private readonly below = new Map<string, number | null>();
  private readonly items = new Map<string, number | null>();
  /** Where a walk below ended at a list that starts at an item of the list
   *  before: the list is a node of its own in the tree after, which a
   *  reader of lists reads again. */
  readonly listStarts = new Set<number>();

  constructor(
    readonly level: Level,
    /** Maps a place after the edit to the one before it. */
    private readonly back: ChangeMapper,
  ) {}

  /** The span at this level for an edit from `fromB` to `below`. */
  find(fromB: number, below: number): Found {
    const last = this.last;
    if (last && fromB > last.span.from && below < last.span.to) {
      last.sharedInside ??= this.sharedStartAbove(last.span.to - 1) > last.span.from || this.sharedStartBelow(last.span.from) < last.span.to;
      if (!last.sharedInside) return last;
    }
    const above = blockAbove(this.level.after, fromB);
    const to = above && above.to > below ? null : this.sharedItemBelow(below);
    const span = { from: this.sharedStartUp(above), to: to ?? this.sharedStartBelow(below) };
    const block = blockStarting(this.level.after, span.from);
    const before = block && blockStarting(this.level.before, this.back.mapPos(block.from, -1));
    this.last = { span, block, next: block && nextBlock(block), before, sharedInside: null };
    return this.last;
  }

  /** Whether a block of `block`'s kind starts where `block` does in the
   *  tree before, `block`'s start mapped back to the side `assoc`. Reading
   *  down a list, one that starts at an item of the list before is the
   *  same, as the items before it went. */
  private shared(block: SyntaxNode, assoc: -1 | 1): boolean {
    const at = this.back.mapPos(block.from, assoc);
    const starting = blockStarting(this.level.before, at);
    if (starting) return starting.name === block.name;
    const atItem = assoc > 0 && startsAtItemOf(this.level.before, block, at);
    if (atItem) this.listStarts.add(block.from);
    return atItem;
  }

  /** The last place at or above `pos` where both trees start the same kind
   *  of block. */
  private sharedStartAbove(pos: number): number {
    return this.sharedStartUp(blockAbove(this.level.after, pos));
  }

  private sharedStartUp(block: SyntaxNode | null): number {
    return this.walk(block, -1, this.above, (above) => this.shared(above, -1)) ?? this.level.after.from;
  }

  /** The first place below `pos` where both trees start the same kind of
   *  block, or the level's end when they never meet again. */
  private sharedStartBelow(pos: number): number {
    return this.walk(blockBelow(this.level.after, pos), 1, this.below, (block) => this.shared(block, 1)) ?? this.level.after.to;
  }

  /** For an edit that starts above a list and ends in it, at `pos`: the first
   *  item below that both trees have, or null. */
  private sharedItemBelow(pos: number): number | null {
    const list = blockAbove(this.level.after, pos);
    if (!list || !isList(list) || pos >= list.to) return null;
    return this.walk(blockBelow(list, pos), 1, this.items, (item) => this.sharedItem(item, list));
  }

  /** Whether `item` of `list` is an item of such a list in the tree before. */
  private sharedItem(item: SyntaxNode, list: SyntaxNode): boolean {
    return item.name === "ListItem" && startsAtItemOf(this.level.before, list, this.back.mapPos(item.from, 1));
  }

  /** The start of the first block from `first` on that is `shared`, up the
   *  level for `dir` -1 and down it for 1, stopping at a block `known` has. */
  private walk(first: SyntaxNode | null, dir: -1 | 1, known: Map<string, number | null>, shared: (block: SyntaxNode) => boolean): number | null {
    const passed: string[] = [];
    let found: number | null = null;
    for (let block = first; block; block = dir < 0 ? block.prevSibling : block.nextSibling) {
      const key = `${block.from}:${block.to}:${block.type.id}`;
      const answer = known.get(key);
      if (answer !== undefined) {
        found = answer;
        break;
      }
      passed.push(key);
      if (shared(block)) {
        found = block.from;
        break;
      }
    }
    for (const key of passed) known.set(key, found);
    return found;
  }
}

/** Where the opening of `block`, an item or a quote, ends on its first line:
 *  with the spaces after its marker, or with the line where the content
 *  starts further down. An edit past it leaves the column the content
 *  starts at. */
function openingEnd(block: SyntaxNode, doc: Text): number {
  const content = block.firstChild?.nextSibling;
  return Math.min(content?.from ?? Infinity, doc.lineAt(block.from).to);
}

/**
 * The level below to look in, when the span `found` at a level is one
 * block that holds blocks and the edit (from `fromB` to `below`) lies inside
 * it. Under its first line, everything above the edit is the same text, so
 * the block opens the same way in both trees: its first line fixes what it
 * is (a list's marker, an item's indent). Inside it the same argument as at
 * the top level holds, between its own children.
 *
 * On the first line, the block must be of one kind in both trees, and an
 * item or a quote must open as it did, which an edit past its opening
 * leaves. A list may open in another way: from an item that both lists have
 * on, they read the same, as an item says on its own line which list it is in.
 */
function levelInside({ span, block, next, before }: Found, doc: Text, editFrom: number, fromB: number, below: number): Level | null {
  if (!block || !before || !holdsBlocks(block.type) || below > block.to) return null;
  if (next && next.from < span.to) return null;
  const opensAlike = fromB > doc.lineAt(block.from).to || (before.type === block.type && (isList(block) || editFrom > openingEnd(block, doc)));
  return opensAlike ? { before, after: block } : null;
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
      level = levelInside(found, doc, editFrom, fromB, below);
    } while (level);
    edited.push({ now, old: { from: back.mapPos(now.from, -1), to: back.mapPos(now.to, 1) } });
  });
  for (const { listStarts } of readers.values()) {
    for (const at of listStarts) edited.push({ now: { from: at, to: at }, old: { from: back.mapPos(at, -1), to: back.mapPos(at, 1) } });
  }
  return edited;
}
