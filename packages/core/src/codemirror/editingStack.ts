/**
 * The editor's editing behaviour: every key binding and typing rule, in the
 * order they take precedence. The component composes these three groups with
 * its rendering and host extensions in between; tests of editing rules load
 * {@link editingStack}, so they run the bindings the editor runs.
 */

import { defaultKeymap, historyKeymap } from "@codemirror/commands";
import { markdown, markdownKeymap, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import type { Extension } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import type { MarkdownConfig } from "@lezer/markdown";

import { fenceAutoCloseKeymap, fenceCaretGuard, fenceHolds, fenceTabKeymap, fenceTypeAutoClose } from "./code";
import { blockCommandsKeymap, formatCommandsKeymap, typingFormat } from "./format";
import { blockEdgeTyping, closingHashCaret, compositionPlace, contentsGuard, cursorModelKeymap, deleteNormalizerKeymap, flankingGuard, groupDeleteKeymap, linePrefixGuard, lineStartCaret, lineStartKeymap, selectionSync, wholeLineKeymap } from "./interaction";
import { lineKeysKeymap, typedMarkers } from "./lineKeys/lineKey";
import { continuationIndent, numberEditing } from "./list";
import { editorDialect } from "./editorDialect";
import { htmlKept } from "./structure/htmlKept";

/** Typing rules, and the keys that belong to lists and code blocks. */
export const lineEditing: Extension[] = [
  // An edit that puts a fence in a code block lengthens the block's own
  // (fenceHolds.ts). First, so it runs last: it reads the edit as the rules
  // below leave it.
  fenceHolds,
  // A caret left behind the hidden hashes a heading ends in rests in front of
  // them (closingHashCaret.ts). It reads the edit as the rules leave it too.
  closingHashCaret,
  // A line of HTML stays apart from the text an edit leaves under it
  // (htmlKept.ts).
  htmlKept,
  // Bold turned on with nothing selected goes on with what is typed next
  // (typingFormat.ts).
  typingFormat,
  // A click on an ordered item's number opens it for editing; Enter or
  // Escape confirms it (numberEditing.ts). Before the line keys, whose Enter
  // splits the item.
  numberEditing,
  // Enter, Tab and Shift-Tab: the line-key table decides
  // (lineKeys/table.ts). Backspace joins it through `deleteNormalizerKeymap`.
  lineKeysKeymap,
  // A marker typed in front of a line's own marker: the line-key table
  // says whether it replaces it.
  typedMarkers,
  // Text typed, pasted or cut over a selection that starts in front of a
  // line's hidden marker leaves the marker (linePrefixGuard.ts).
  // Filters run last to first: this one sees the edit the next leaves.
  contentsGuard,
  linePrefixGuard,
  // Text typed beside a drawn formula or diagram goes on its own line, off
  // the `$$` or fence line it would break (blockEdgeTyping.ts).
  blockEdgeTyping,
  // The place text from an input method goes, made ready before it is there.
  compositionPlace,
  // A line continuing a list item draws under the item's text
  // (continuationIndent.ts).
  continuationIndent,
  // Enter on a just-typed ``` closes the fence with the caret inside —
  // an unclosed fence would swallow the rest of the document (#91).
  fenceAutoCloseKeymap,
  // The keystroke completing a bare ``` closes the fence immediately, so
  // an unclosed opener never swallows the document below (§9.5).
  fenceTypeAutoClose,
  // Tab indents inside a code block (Shift-Tab dedents) — otherwise the
  // browser's focus navigation steals the key mid-code (§12.8).
  fenceTabKeymap,
  // The caret never parks on a fence's marker rows: clicks land on the
  // nearest content edge, arrow motion crosses out of the block (§12.9).
  fenceCaretGuard,
  // A caret at the start of a line rests at the line's text, never in front
  // of its hidden marker (lineStartCaret.ts). Last, so it runs first: the
  // fence rule above has the last word on the row it ends on.
  lineStartCaret,
];

/** The grammar, with what a host's modules add to it, and the stock keys
 *  under the editor's own. */
export const grammarAndStockKeysWith = (grammar: readonly MarkdownConfig[]): Extension[] => [
  // The markdown keys go before the stock ones, which bind the same keys
  // and take them all. `addKeymap: false` below keeps them at this
  // precedence: left on, `markdown()` binds them a second time above the
  // editor's own Backspace, whose list rules then never run.
  keymap.of([
    ...markdownKeymap,
    ...defaultKeymap,
    ...historyKeymap,
    // Tab where no rule above took it does nothing. Left to the browser it
    // moves focus out of the editor, and indenting text would make it code.
    { key: "Tab", run: () => true, shift: () => true },
  ]),
  // markdownLanguage = CommonMark + GFM (tables, task lists,
  // strikethrough). Without `base`, `markdown()` uses bare
  // CommonMark — Lezer never produces Table / Task / Strikethrough
  // nodes and our registry can't decorate them.
  //
  // `editorDialect` is where the editor departs from CommonMark.
  // `codeLanguages` gives fenced blocks a real nested parse (lazily
  // loaded per info string) — actual syntax highlighting via
  // codeHighlight, which styles only code-emitted tags (ADR 0002).
  markdown({
    base: markdownLanguage,
    codeLanguages: languages,
    addKeymap: false,
    extensions: [...editorDialect, ...grammar],
  }),
];

export const grammarAndStockKeys: Extension[] = grammarAndStockKeysWith([]);


/** Keys that act on visible text rather than on the source. */
export const visibleTextKeys: Extension[] = [
  // Cursor model: arrow/shift+arrow → next visible source
  // position, skipping hidden markdown syntax in one step.
  cursorModelKeymap,
  // Home and Cmd-Left at a line's text stay there (lineStartCaret.ts).
  lineStartKeymap,
  // Backspace / Delete: removes visible content; collapses an
  // emptied styled span (no dangling `****`).
  deleteNormalizerKeymap,
  // Word and line deletion by the same rules (groupDelete.ts).
  groupDeleteKeymap,
  // Lines moved, copied and deleted, and the other names of the keys above
  // (wholeLineKeys.ts).
  wholeLineKeymap,
  // An edit leaves the browser's selection where the editor's is
  // (selectionSync.ts).
  selectionSync,
  // Cmd+B / Cmd+I / Cmd+E: toggle bold / italic / inline code.
  formatCommandsKeymap,
  // Cmd+1..3 / Cmd+Shift+7..9: heading levels, lists, blockquote.
  blockCommandsKeymap,
];

/** The whole stack, parsing with a host's additions to the grammar
 *  (`mergeExtensions(...).grammar`). */
export const editingStackWith = (grammar: readonly MarkdownConfig[]): Extension[] => [
  // Whitespace typed at a bold/italic/strike content edge lands outside
  // the markers, or the closing delimiter stops parsing (#94).
  flankingGuard,
  ...lineEditing,
  ...grammarAndStockKeysWith(grammar),
  ...visibleTextKeys,
];

export const editingStack: Extension[] = editingStackWith([]);
