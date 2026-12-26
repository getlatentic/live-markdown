import { Language, ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState, StateField } from "@codemirror/state";

/**
 * A syntax tree that answers for `pos`: right for the whole of the top-level
 * block at `pos`.
 *
 * `syntaxTree` returns only what the **viewport** has driven the parser
 * through, so `resolveInner` past that point reports the position as bare
 * `Document`. Every command that asks "am I inside a list / a fence / a table?"
 * then gets "no" and takes the plain-text path: a wrong answer, not a slow one.
 *
 * Reaching `pos` is not enough either. What a position is can be decided by
 * text below it: a table's header row is one only once its delimiter row is
 * parsed, `**` opens bold only if a later line of the paragraph closes it, and
 * a list goes on past an empty line. Once a later top-level block has started,
 * nothing above it can change (`reads_above` in `model/LeafBlocks.lean`), so
 * the parse goes that far. It has no deadline: a budget that runs out answers
 * from a shorter tree, and the same key then does different things on a busy
 * machine and an idle one.
 *
 * The cost is the size of that block, and rarely paid: `parseToEnd` keeps the
 * installed tree whole, and an edit reparses incrementally, so this normally
 * returns at once. It bites in the window after a very large note opens.
 *
 * Measured in WebKit, the engine we ship on, with real layout — two regimes.
 *
 * On the frame a document opens the parser has covered a few thousand
 * characters: 3,009 of 7,902, viewport 0–331, for an editor 11,404px tall. The
 * idle parse then catches up within about half a second, so near the viewport
 * this is a race — and it heals before a hand-test can see it.
 *
 * Further out it never heals. The idle parse stops 100,000 characters past the
 * viewport: the tree plateaus at 100,739 for a 167k-character document and a
 * 341k one alike, and stays there.
 *
 * Only for questions about a *position*, asked by a command. Decoration plugins
 * iterate `view.visibleRanges` and use `syntaxTree` directly: there, being
 * limited to the viewport is the point, and a parse here would run on every
 * draw, through all of a long list whose first lines are on screen.
 */
/// The tree type, named without importing `@lezer/common` (see `paint.ts`).
type Tree = ReturnType<typeof syntaxTree>;

/** How far past the position the first parse goes. Each later one goes twice
 *  as far, so a block is parsed in a few steps, whatever its size. */
const FIRST_REACH = 1024;

export function treeAt(state: EditorState, pos: number): Tree {
  const end = state.doc.length;
  const whole = coveringTree(state, end);
  if (whole) return whole;
  for (let reach = FIRST_REACH; ; reach *= 2) {
    const upto = Math.min(end, pos + reach);
    // Null only without a language, where the empty tree is the answer.
    const tree = parsedTo(state, upto) ?? syntaxTree(state);
    if (upto === end || blockStartsAfter(tree, pos)) return tree;
  }
}

/**
 * The tree parsed through `upto`, or null when `budget` (ms) runs out first.
 *
 * A parse paused earlier keeps the place it was told to stop at. When that
 * place comes before `upto`, `ensureSyntaxTree` finishes the paused parse and
 * goes on in a new one with no place to stop, which reads the note to its
 * end. So the paused parse is finished first, on its own.
 */
export function parsedTo(state: EditorState, upto: number, budget = Infinity): Tree | null {
  const covering = coveringTree(state, upto);
  if (covering) return covering;
  const stop = languageState(state)?.context?.parse?.stoppedAt;
  if (typeof stop === "number" && stop < upto && !ensureSyntaxTree(state, stop, budget)) return null;
  return ensureSyntaxTree(state, upto, budget);
}

/** Whether the parser has started a top-level block past `pos`. */
function blockStartsAfter(tree: Tree, pos: number): boolean {
  let block = tree.topNode.childAfter(pos);
  while (block && block.from <= pos) block = block.nextSibling;
  return block !== null;
}

/**
 * The parsed tree, when it is known to be right up to `upto`.
 * `ensureSyntaxTree` returns early only from a parse that counts as finished,
 * and a fenced block whose language is still loading keeps it unfinished:
 * each call would parse the document again, for every lookup, until the
 * language arrives. The markdown structure is complete either way; only the
 * fence's nested language is missing.
 *
 * A tree's length is not how far it is right: a parse cut short by its time
 * budget finishes the line it stood on and drops the block left open, so the
 * tree reaches that line's end without it.
 */
export function coveringTree(state: EditorState, upto: number): Tree | null {
  const context = parseContext(state);
  return context && context.treeLen >= Math.min(upto, state.doc.length) ? context.tree : null;
}

/** The tree parsed so far and how far it is right: the parse context's,
 *  which can be ahead of the installed `syntaxTree`, or the installed tree
 *  when that context cannot be read. */
export function parsedSoFar(state: EditorState): { tree: Tree; reach: number } {
  const context = parseContext(state);
  if (context) return { tree: context.tree, reach: Math.min(context.treeLen, state.doc.length) };
  // Without a language nothing parses: the empty tree is the whole answer.
  const tree = syntaxTree(state);
  return { tree, reach: languageState(state) ? Math.min(tree.length, state.doc.length) : state.doc.length };
}

/** The editor's parse context: its tree and how far that tree is right.
 *  CodeMirror marks both internal, as it does the field holding them; null
 *  when their shape is not the one read here, so the lookup parses instead. */
type LanguageState = { context?: { tree?: Partial<Tree>; treeLen?: unknown; parse?: { stoppedAt?: unknown } | null } };

const languageState = (state: EditorState): LanguageState | undefined => {
  const field = (Language as unknown as { state?: StateField<LanguageState> }).state;
  return field ? state.field(field, false) : undefined;
};

function parseContext(state: EditorState): { tree: Tree; treeLen: number } | null {
  const context = languageState(state)?.context;
  if (typeof context?.tree?.resolveInner !== "function" || typeof context.treeLen !== "number") return null;
  return { tree: context.tree as Tree, treeLen: context.treeLen };
}
