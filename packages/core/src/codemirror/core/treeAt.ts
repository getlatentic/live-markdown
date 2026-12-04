import { Language, ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState, StateField } from "@codemirror/state";

/**
 * A syntax tree that answers for `pos`: parsed through the whole top-level
 * block holding it.
 *
 * `syntaxTree` returns only what the **viewport** has driven the parser
 * through, so `resolveInner` past that point reports the position as bare
 * `Document`. Every command that asks "am I inside a list / a fence / a table?"
 * then gets "no" and takes the plain-text path: a wrong answer, not a slow one.
 *
 * Reaching `pos` is not enough either. What a position is can be decided by
 * text below it. Lezer reads a leaf block whole before it stops, so a table's
 * header row, bold closed on a later line and a fence's closing line come
 * with the line holding `pos`. A container does not: a parse stopped inside a
 * list closes the list there, without the items below that make it loose or
 * that a new item renumbers. Once the parser has started the next top-level
 * block, nothing above it can change, so the parse goes that far and no
 * further. It has no deadline: a budget that runs out answers from a shorter
 * tree, and the same key then does different things on a busy machine and an
 * idle one. Its cost is the size of that block, never of the document.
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
 * Only for questions about a *position*, asked by a command. Decoration
 * plugins iterate `view.visibleRanges` and read the tree they are given:
 * there, being limited to the viewport is the point, and a parse here would
 * run on every draw.
 */
/// The tree type, named without importing `@lezer/common` — it is a transitive
/// dependency, and a declaration referring to it by pnpm path is not portable
/// for anyone consuming the built package.
type Tree = ReturnType<typeof syntaxTree>;

/** How far past a cut-short block the first extension reaches. Each later one
 *  doubles the block's parsed length, so a block costs a few parses at most. */
const MIN_STEP = 1024;

export function treeAt(state: EditorState, pos: number): Tree {
  const end = state.doc.length;
  for (let upto = Math.min(pos + 1, end); ; ) {
    const tree = parsedTo(state, upto);
    if (upto >= end) return tree;
    const block = topLevelBlockAt(tree, pos);
    // The next block has started, or `pos` sits between blocks: settled.
    if (!block || block.nextSibling) return tree;
    upto = Math.min(end, Math.max(upto, block.to) + Math.max(block.to - block.from, MIN_STEP));
  }
}

function parsedTo(state: EditorState, upto: number): Tree {
  // Null only without a language, where the empty tree is the answer.
  return coveringTree(state, upto) ?? ensureSyntaxTree(state, upto, Infinity) ?? syntaxTree(state);
}

type Block = { readonly from: number; readonly to: number; readonly nextSibling: Block | null };

/** The child of the document that starts at or before `pos` and reaches it. */
function topLevelBlockAt(tree: Tree, pos: number): Block | null {
  const block = tree.topNode.childBefore(pos + 1);
  return block && block.to >= pos ? block : null;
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

/** The editor's parse context: its tree and how far that tree is right.
 *  CodeMirror marks both internal, as it does the field holding them; null
 *  when their shape is not the one read here, so the lookup parses instead. */
function parseContext(state: EditorState): { tree: Tree; treeLen: number } | null {
  const field = (Language as unknown as { state?: StateField<{ context?: { tree?: Partial<Tree>; treeLen?: unknown } }> }).state;
  const context = field ? state.field(field, false)?.context : undefined;
  if (typeof context?.tree?.resolveInner !== "function" || typeof context.treeLen !== "number") return null;
  return { tree: context.tree as Tree, treeLen: context.treeLen };
}
