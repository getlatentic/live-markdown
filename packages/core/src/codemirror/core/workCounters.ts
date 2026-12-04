/**
 * For tests and the benchmark: the work a run does that no timer measures
 * reliably, counted. Each count is taken where every reader of that kind
 * must pass, so a new reader cannot slip past it:
 *
 * - `linesRead`: document lines looked up by number or position;
 * - `charsRead`: characters read through the document's bulk text APIs
 *   (`sliceString`, `toString`, `iter`, `iterRange`, `iterLines`);
 * - `treeSteps`: steps through a syntax tree, by cursor (`Tree.iterate`
 *   included) or from node to node (`childAfter`, `nextSibling`,
 *   `resolveInner`, ...).
 *
 * The parser's own work is not counted: it reads the document and walks the
 * old tree to reuse it, and is measured by time instead.
 */
import { markdown } from "@codemirror/lang-markdown";
import { ParseContext, syntaxTree } from "@codemirror/language";
import { EditorState, Text } from "@codemirror/state";

export interface Reads {
  linesRead: number;
  charsRead: number;
  treeSteps: number;
}

const tally: Reads = { linesRead: 0, charsRead: 0, treeSteps: 0 };

/** Above zero while the parser runs, or while a counted call runs inside
 *  another (a slice of a node slices its children). */
let quiet = 0;

type Method = (this: unknown, ...args: never[]) => unknown;
type Patchable = Record<string, unknown>;

/** Replace `proto[name]` by `wrap(original)`. Returns the undo. */
function patch(proto: Patchable, name: string, wrap: (original: Method) => Method): () => void {
  const original = proto[name] as Method;
  proto[name] = wrap(original);
  return () => void (proto[name] = original);
}

/** Replace the getter `proto[name]` by `wrap(original)`. Returns the undo. */
function patchGetter(proto: object, name: string, wrap: (original: () => unknown) => () => unknown): () => void {
  const descriptor = Object.getOwnPropertyDescriptor(proto, name);
  const get = descriptor?.get;
  if (!descriptor || !get) throw new Error(`no getter ${name} to count`);
  Object.defineProperty(proto, name, { ...descriptor, get: wrap(get) });
  return () => Object.defineProperty(proto, name, descriptor);
}

/** Runs `original`, counting `cost` of its result unless inside another
 *  counted call. */
function counted(original: Method, add: (result: unknown, args: unknown[]) => void): Method {
  return function (this: unknown, ...args: never[]) {
    if (quiet > 0) return original.apply(this, args);
    quiet++;
    try {
      const result = original.apply(this, args);
      add(result, args);
      return result;
    } finally {
      quiet--;
    }
  };
}

/** A text cursor whose chunks are counted as they are read. */
function countedCursor(cursor: { next(skip?: number): unknown; value: string }): unknown {
  const next = cursor.next;
  cursor.next = function (skip?: number) {
    const result = next.call(this, skip);
    if (quiet === 0) tally.charsRead += this.value.length;
    return result;
  };
  return cursor;
}

function countText(): Array<() => void> {
  const proto = Text.prototype as unknown as Patchable;
  const leaf = Object.getPrototypeOf(Text.of(["a"])) as Patchable;
  const node = Object.getPrototypeOf(Text.of(Array.from({ length: 64 }, () => "a"))) as Patchable;
  const lines = (original: Method) => counted(original, () => void tally.linesRead++);
  const slice = (original: Method) => counted(original, (result) => void (tally.charsRead += (result as string).length));
  const cursor = (original: Method) => counted(original, (result) => void countedCursor(result as never));
  return [
    patch(proto, "line", lines),
    patch(proto, "lineAt", lines),
    patch(leaf, "sliceString", slice),
    patch(node, "sliceString", slice),
    patch(proto, "iter", cursor),
    patch(proto, "iterRange", cursor),
    patch(proto, "iterLines", cursor),
  ];
}

/** The classes of the tree the markdown grammar builds: one cursor, a node
 *  of the tree proper and a node inside a packed buffer. */
function treeClasses(): { cursor: Patchable; node: Patchable; bufferNode: Patchable } {
  const tree = syntaxTree(EditorState.create({ doc: "# a *b*", extensions: [markdown()] }));
  const inBuffer = tree.resolveInner(4, 1);
  const bufferNode = Object.getPrototypeOf(inBuffer) as Patchable;
  const node = Object.getPrototypeOf(tree.topNode) as Patchable;
  if (bufferNode === node) throw new Error("the sample tree packed no buffer");
  return { cursor: Object.getPrototypeOf(tree.cursor()) as Patchable, node, bufferNode };
}

function countTreeSteps(): Array<() => void> {
  const { cursor, node, bufferNode } = treeClasses();
  const step = (original: Method): Method =>
    function (this: unknown, ...args: never[]) {
      if (quiet === 0) tally.treeSteps++;
      return original.apply(this, args);
    };
  const stepGetter = (get: () => unknown) =>
    function (this: unknown) {
      if (quiet === 0) tally.treeSteps++;
      return get.call(this);
    };
  return [
    // Every cursor move lands through one of these two.
    patch(cursor, "yieldNode", step),
    patch(cursor, "yieldBuf", step),
    // Every move from a node of the tree proper goes through `nextChild`;
    // from a node in a buffer, through these.
    patch(node, "nextChild", step),
    patch(bufferNode, "child", step),
    patch(bufferNode, "enter", step),
    patchGetter(bufferNode, "nextSibling", stepGetter),
    patchGetter(bufferNode, "prevSibling", stepGetter),
  ];
}

type Work = (this: ParseContext, until: unknown, upto?: number) => boolean;

function quietWhileParsing(): () => void {
  const context = ParseContext.prototype as unknown as { work: Work };
  const work = context.work;
  context.work = function (until, upto) {
    quiet++;
    try {
      return work.call(this, until, upto);
    } finally {
      quiet--;
    }
  };
  return () => void (context.work = work);
}

/** Start counting. Returns the function that stops it; undo in reverse
 *  order of anything patched after this. */
export function countReads(): () => void {
  const undo = [...countText(), ...countTreeSteps(), quietWhileParsing()];
  return () => {
    for (const restore of undo.reverse()) restore();
  };
}

/** The counts so far, while counting. */
export const readsSoFar = (): Reads => ({ ...tally });

/** What `run` reads. */
export function measureReads(run: () => void): Reads {
  const stop = countReads();
  const start = readsSoFar();
  try {
    run();
  } finally {
    stop();
  }
  return { linesRead: tally.linesRead - start.linesRead, charsRead: tally.charsRead - start.charsRead, treeSteps: tally.treeSteps - start.treeSteps };
}

/**
 * Whether `large`, what a run read in a note ten times as long, reads no
 * more than `small`: as many lines and characters, and at most a third more
 * tree steps. A lookup descends a balanced tree, which grows a level deeper
 * as the note grows; work that grows with the note grows tenfold.
 */
export function readsAsMuch(large: Reads, small: Reads): boolean {
  return large.linesRead <= small.linesRead && large.charsRead <= small.charsRead && large.treeSteps <= Math.ceil(small.treeSteps * 4 / 3);
}
