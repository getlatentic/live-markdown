import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";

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
  return ensureSyntaxTree(state, state.doc.length, Infinity) ?? syntaxTree(state);
}
