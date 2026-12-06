import { Language, ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState, StateField } from "@codemirror/state";

/**
 * A syntax tree that answers for `pos`: the whole document, parsed.
 *
 * `syntaxTree` returns only what the **viewport** has driven the parser
 * through, so `resolveInner` past that point reports the position as bare
 * `Document`. Every command that asks "am I inside a list / a fence / a table?"
 * then gets "no" and takes the plain-text path: a wrong answer, not a slow one.
 *
 * Reaching `pos` is not enough either. What a position is can be decided by
 * text below it: a table's header row is one only once its delimiter row is
 * parsed, `**` opens bold only if a later line of the paragraph closes it, and
 * a fence's closing line is a child of the block. A parse stopped just past
 * `pos` gets those wrong. So the parse runs to the end, without a deadline: a
 * budget that runs out answers from a shorter tree, and the same key then does
 * different things on a busy machine and an idle one.
 *
 * The cost is rarely paid. `parseToEnd` keeps the installed tree whole, and an
 * edit reparses incrementally, so this normally returns at once. It bites in
 * the window after a very large note opens, where resuming a 341k-character
 * document was measured at 43ms in WebKit: one slow keystroke, then none.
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
 * Only for questions about a *position*. Decoration plugins iterate
 * `view.visibleRanges` and should keep using `syntaxTree` directly: there,
 * being limited to the viewport is the point.
 */
/// The tree type, named without importing `@lezer/common` — it is a transitive
/// dependency, and a declaration referring to it by pnpm path is not portable
/// for anyone consuming the built package.
type Tree = ReturnType<typeof syntaxTree>;

export function treeAt(state: EditorState, _pos: number): Tree {
  // Null only without a language, where the empty tree is the answer.
  return coveringTree(state, state.doc.length) ?? ensureSyntaxTree(state, state.doc.length, Infinity) ?? syntaxTree(state);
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
type LanguageState = { context?: { tree?: Partial<Tree>; treeLen?: unknown } };

const languageState = (state: EditorState): LanguageState | undefined => {
  const field = (Language as unknown as { state?: StateField<LanguageState> }).state;
  return field ? state.field(field, false) : undefined;
};

function parseContext(state: EditorState): { tree: Tree; treeLen: number } | null {
  const context = languageState(state)?.context;
  if (typeof context?.tree?.resolveInner !== "function" || typeof context.treeLen !== "number") return null;
  return { tree: context.tree as Tree, treeLen: context.treeLen };
}
