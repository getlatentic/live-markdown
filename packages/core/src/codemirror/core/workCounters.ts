/**
 * For tests and the benchmark: the work a run does that no timer measures
 * reliably, counted. Each count is taken where every reader of that kind
 * must pass, so a new reader cannot slip past it:
 *
 * - `linesRead`: document lines looked up by number or position;
 * - `charsRead`: characters read through the document's text APIs
 *   (`sliceString`, `toString`, `toJSON`, `iter`, `iterRange`,
 *   `iterLines`, and the text of each line looked up), a syntax tree
 *   written out by `toString`, and the document of a new `EditorState`;
 * - `treeSteps`: steps through a syntax tree, by cursor (`Tree.iterate`
 *   included) or from node to node (`childAfter`, `nextSibling`,
 *   `resolveInner`, ...);
 * - `collectionSteps`: calls on a `Map` or `Set`, the entries visited by
 *   iterating one (copying included), the ranges a `RangeSet` cursor,
 *   `between` or `update`'s filter visits, and the ranges a `RangeSet` is
 *   built from or updated with.
 *
 * The parser's own work is not counted: it reads the document and walks the
 * old tree to reuse it, and is measured by time instead. Neither is work
 * done a chunk of up to 250 ranges at a time: CodeMirror's diff of the
 * decorations it draws (`RangeSet.compare`), and the chunks `RangeSet.map`
 * and `update` step through, which a field does on every key, nor the
 * table field's runs of up to 64 tables, which it moves on every key and
 * looks through when a label gains or loses its definition. Neither is a
 * walk over a document's or tree's `children` arrays, which are plain
 * fields no counter can see.
 */
import { markdown } from "@codemirror/lang-markdown";
import { ParseContext, syntaxTree } from "@codemirror/language";
import { EditorState, RangeSet, Text } from "@codemirror/state";

export interface Reads {
  linesRead: number;
  charsRead: number;
  treeSteps: number;
  collectionSteps: number;
}

const COUNTERS = ["linesRead", "charsRead", "treeSteps", "collectionSteps"] as const;

const tally: Reads = { linesRead: 0, charsRead: 0, treeSteps: 0, collectionSteps: 0 };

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

/** An iterator whose steps are counted as collection steps. */
function countedIterator<T>(iterator: Iterator<T>): Iterator<T> {
  const next = iterator.next;
  iterator.next = function (...args: [] | [unknown]) {
    if (quiet === 0) tally.collectionSteps++;
    return next.apply(this, args);
  };
  return iterator;
}

function countText(): Array<() => void> {
  const proto = Text.prototype as unknown as Patchable;
  const leaf = Object.getPrototypeOf(Text.of(["a"])) as Patchable;
  const node = Object.getPrototypeOf(Text.of(Array.from({ length: 64 }, () => "a"))) as Patchable;
  const lines = (original: Method) =>
    counted(original, (line) => {
      tally.linesRead++;
      tally.charsRead += (line as { text: string }).text.length;
    });
  const slice = (original: Method) => counted(original, (result) => void (tally.charsRead += (result as string).length));
  const json = (original: Method) => counted(original, (result) => void (tally.charsRead += (result as string[]).reduce((sum, line) => sum + line.length + 1, 0)));
  const cursor = (original: Method) => counted(original, (result) => void countedCursor(result as never));
  return [
    patch(proto, "line", lines),
    patch(proto, "lineAt", lines),
    patch(leaf, "sliceString", slice),
    patch(node, "sliceString", slice),
    patch(leaf, "toJSON", json),
    patch(node, "toJSON", json),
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
  const tree = Object.getPrototypeOf(syntaxTree(EditorState.create({ doc: "a", extensions: [markdown()] }))) as Patchable;
  const written = (original: Method) => counted(original, (result) => void (tally.charsRead += (result as string).length));
  return [
    patch(tree, "toString", written),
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

/** A new state's document is read whole: its parse is the parser's, but
 *  building one to read is the reader's. */
function countNewStates(): () => void {
  const statics = EditorState as unknown as Patchable;
  return patch(statics, "create", (original) =>
    function (this: unknown, ...args: never[]) {
      const state = original.apply(this, args) as EditorState;
      if (quiet === 0) tally.charsRead += state.doc.length;
      return state;
    },
  );
}

const MAP_CALLS = ["get", "set", "has", "delete"] as const;
const SET_CALLS = ["add", "has", "delete"] as const;
const ITERATORS = ["entries", "keys", "values"] as const;

function countCollections(): Array<() => void> {
  const call = (original: Method): Method =>
    function (this: unknown, ...args: never[]) {
      if (quiet === 0) tally.collectionSteps++;
      return original.apply(this, args);
    };
  const iterate = (original: Method): Method =>
    function (this: unknown, ...args: never[]) {
      return countedIterator(original.apply(this, args) as Iterator<unknown>);
    };
  const forEach = (original: Method): Method =>
    function (this: unknown, ...args: never[]) {
      if (quiet === 0) tally.collectionSteps += (this as { size: number }).size;
      return original.apply(this, args);
    };
  const undo: Array<() => void> = [countRangeSets()];
  for (const [proto, calls] of [
    [Map.prototype, MAP_CALLS],
    [Set.prototype, SET_CALLS],
  ] as const) {
    const target = proto as unknown as Patchable;
    for (const name of calls) undo.push(patch(target, name, call));
    for (const name of ITERATORS) undo.push(patch(target, name, iterate));
    undo.push(patch(target, Symbol.iterator as unknown as string, iterate));
    undo.push(patch(target, "forEach", forEach));
  }
  return undo;
}

/** CodeMirror's own diff of the decorations before and after an update. */
const REDRAW_DIFF = ["compare", "spans", "eq"];

/** Range sets: a step per range a cursor, `between` or a filter visits,
 *  and per range a set is built from or updated with. CodeMirror's redraw diff is not counted: when
 *  any decoration changes it steps through every chunk of up to 250 ranges
 *  of every decoration set, so its cost grows with the note at a 250th of
 *  the rate, and no reader of ours calls it. */
function countRangeSets(): () => void {
  const proto = RangeSet.prototype as unknown as Patchable;
  const statics = RangeSet as unknown as Patchable;
  const iterated = (original: Method): Method =>
    function (this: unknown, ...args: never[]) {
      const cursor = original.apply(this, args) as { next(): void };
      const next = cursor.next;
      cursor.next = function () {
        if (quiet === 0) tally.collectionSteps++;
        return next.call(this);
      };
      return cursor;
    };
  const visited = (original: Method): Method =>
    function (this: unknown, from: number, to: number, each: (...args: unknown[]) => unknown) {
      return original.call(this, from as never, to as never, ((...args: unknown[]) => {
        if (quiet === 0) tally.collectionSteps++;
        return each(...args);
      }) as never);
    };
  const built = (original: Method): Method =>
    function (this: unknown, ...args: never[]) {
      const ranges = args[0] as unknown;
      if (quiet === 0) tally.collectionSteps += Array.isArray(ranges) ? ranges.length : 1;
      return original.apply(this, args);
    };
  const muted = (original: Method): Method =>
    function (this: unknown, ...args: never[]) {
      quiet++;
      try {
        return original.apply(this, args);
      } finally {
        quiet--;
      }
    };
  const updated = (original: Method): Method =>
    function (this: unknown, spec: { add?: readonly unknown[]; filter?: (...args: unknown[]) => boolean }) {
      if (quiet === 0) tally.collectionSteps += spec.add?.length ?? 0;
      const filter = spec.filter;
      const counted = filter && {
        ...spec,
        filter: (...args: unknown[]) => {
          if (quiet === 0) tally.collectionSteps++;
          return filter(...args);
        },
      };
      return original.call(this, (counted || spec) as never);
    };
  const undo = [
    patch(proto, "iter", iterated),
    patch(proto, "update", updated),
    patch(statics, "iter", iterated),
    patch(proto, "between", visited),
    patch(statics, "of", built),
    ...REDRAW_DIFF.map((name) => patch(statics, name, muted)),
  ];
  return () => {
    for (const restore of undo.reverse()) restore();
  };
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
  const undo = [...countText(), ...countTreeSteps(), countNewStates(), quietWhileParsing(), ...countCollections()];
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
  const reads = { ...tally };
  for (const counter of COUNTERS) reads[counter] -= start[counter];
  return reads;
}

/**
 * Whether `large`, what a run read in a note ten times as long, reads no
 * more than `small`: as many lines, characters and collection steps, and at
 * most a third more tree steps. A lookup descends a balanced tree, which
 * grows a level deeper as the note grows; work that grows with the note
 * grows tenfold.
 */
export function readsAsMuch(large: Reads, small: Reads): boolean {
  return (
    large.linesRead <= small.linesRead &&
    large.charsRead <= small.charsRead &&
    large.collectionSteps <= small.collectionSteps &&
    large.treeSteps <= Math.ceil((small.treeSteps * 4) / 3)
  );
}
