/**
 * Formatting commands — spec section 9.
 *
 * Cmd/Ctrl + B → toggle bold (`**…**`)
 * Cmd/Ctrl + I → toggle italic (`*…*`)
 * Cmd/Ctrl + E → toggle inline code (`` `…` ``)
 *
 * Toggle, not insert: pressing Cmd+B with the caret already inside a
 * `StrongEmphasis` removes the bold, mirroring Tiptap / Pages / Word.
 *
 * Cmd+K (link popover) is Phase 2.8 — it needs a UI affordance and
 * is intentionally not bound here.
 *
 * These commands work uniformly on collapsed selections (where they
 * just insert the markers and place the caret between them) and on
 * non-collapsed selections (where they wrap the visible content).
 */

import { EditorSelection, Prec, StateEffect, StateField, type ChangeSet, type ChangeSpec, type EditorState, type Extension } from "@codemirror/state";
import { type Command, EditorView, keymap } from "@codemirror/view";
import { blockPrefixEnd, lineStructure } from "../core/lineStructure";
import { textStartFrom } from "../core/textStart";
import { treeAt } from "../core/treeAt";

type SyntaxNodeLike = {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly parent: SyntaxNodeLike | null;
};

interface FormatSpec {
  readonly markName: string; // Lezer node name for the wrapping construct
  readonly opener: string;
  readonly closer: string;
  /** CommonMark's flanking rules make emphasis delimiters literal when the
   * opener is followed — or the closer preceded — by whitespace: `**compose **`
   * is plain text, not bold. Specs with this flag wrap only the selection's
   * non-whitespace core, leaving edge spaces outside the markers (Word /
   * Pages / Obsidian behavior). Code spans have no flanking rule and may
   * meaningfully contain edge spaces, so they wrap verbatim. */
  readonly keepEdgeWhitespaceOutside: boolean;
}

const FORMAT_BOLD: FormatSpec = {
  markName: "StrongEmphasis",
  opener: "**",
  closer: "**",
  keepEdgeWhitespaceOutside: true,
};
const FORMAT_ITALIC: FormatSpec = {
  markName: "Emphasis",
  opener: "*",
  closer: "*",
  keepEdgeWhitespaceOutside: true,
};
const FORMAT_CODE: FormatSpec = {
  markName: "InlineCode",
  opener: "`",
  closer: "`",
  keepEdgeWhitespaceOutside: false,
};

function nearestAncestor(
  view: EditorView,
  pos: number,
  name: string,
  side: 1 | -1 = 1,
): { from: number; to: number } | null {
  let node: SyntaxNodeLike | null = treeAt(view.state, pos).resolveInner(
    pos,
    side,
  ) as unknown as SyntaxNodeLike;
  while (node) {
    if (node.name === name) return { from: node.from, to: node.to };
    node = node.parent;
  }
  return null;
}

/**
 * The markers for a code span around `core`, per CommonMark: the backtick
 * fence must be LONGER than any backtick run inside the content (`` `a`b` `` is
 * broken source), and content that starts or ends with a backtick needs one
 * space of padding — the renderer strips exactly one space from each side.
 */
function codeSpanMarkers(core: string): { open: string; close: string } {
  const runs = core.match(/`+/g) ?? [];
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 0);
  const fence = "`".repeat(longest + 1);
  const pad = core.startsWith("`") || core.endsWith("`") ? " " : "";
  return { open: fence + pad, close: pad + fence };
}

/** How long the markers of the code span `text` are: the actual fence off the
 *  source (any run length), plus the one-space padding pair the grammar treats
 *  as invisible. Null when the text isn't a well-formed span. */
function codeSpanMarkerLengths(text: string): { open: number; close: number } | null {
  const fence = /^`+/.exec(text)?.[0];
  if (!fence || !text.endsWith(fence) || text.length < fence.length * 2) return null;
  const content = text.slice(fence.length, text.length - fence.length);
  const pad = content.startsWith(" ") && content.endsWith(" ") && content.trim() !== "" ? 1 : 0;
  return { open: fence.length + pad, close: fence.length + pad };
}

/** How long the markers of `text`, one instance of `spec`'s construct, are.
 *  Null when the text does not carry them. */
function markerLengths(text: string, spec: FormatSpec): { open: number; close: number } | null {
  if (spec.markName === "InlineCode") return codeSpanMarkerLengths(text);
  const marked = text.startsWith(spec.opener) && text.endsWith(spec.closer) && text.length >= spec.opener.length + spec.closer.length;
  return marked ? { open: spec.opener.length, close: spec.closer.length } : null;
}

/** The empty pair of markers a toggle has just put around the caret. */
interface EmptyPair {
  from: number;
  to: number;
  markName: string;
}

const setEmptyPair = StateEffect.define<EmptyPair>();

/**
 * An empty pair is not its construct to the grammar (`****` is no bold), so
 * no node marks it and the text around it can belong to a neighbour's
 * markers. The toggle remembers the pair it made, until anything else
 * happens, and a second press takes that pair away.
 */
const emptyPair = StateField.define<EmptyPair | null>({
  create: () => null,
  update(pair, tr) {
    const made = tr.effects.find((effect) => effect.is(setEmptyPair));
    if (made) return made.value;
    return tr.docChanged || tr.selection ? null : pair;
  },
});

/**
 * A toggle as edits to the markers alone: the `open` characters at `from` and
 * the `close` characters before `to` become `newOpen` and `newClose`. The
 * content between them is never part of a change, so undo and redo map a
 * selection on it to the same text. One replacement of the whole span would
 * map it onto the span's edges, and redo would bring it back inverted.
 */
interface Rewrap {
  from: number;
  to: number;
  open: number;
  close: number;
  newOpen: string;
  newClose: string;
}

function rewrapChanges(edit: Rewrap): ChangeSpec[] {
  return [
    { from: edit.from, to: edit.from + edit.open, insert: edit.newOpen },
    { from: edit.to - edit.close, to: edit.to, insert: edit.newClose },
  ];
}

/** `from`–`to` selected in the direction the user selected `sel`. */
function selectLike(sel: { anchor: number; head: number }, from: number, to: number): EditorSelection {
  return sel.head < sel.anchor ? EditorSelection.single(to, from) : EditorSelection.single(from, to);
}

/** Where the content of `edit` stands once `changes` (which include it) apply. */
function contentAfter(edit: Rewrap, changes: { mapPos(pos: number, assoc?: number): number }): { from: number; to: number } {
  return { from: changes.mapPos(edit.from + edit.open, 1), to: changes.mapPos(edit.to - edit.close, -1) };
}

/** The selected text of each line from `from` to `to`, starting where the
 *  line's own text starts, after every marker that starts it. Code keeps its
 *  text as written. */
function selectedParts(state: EditorState, from: number, to: number): { from: number; to: number }[] {
  const parts: { from: number; to: number }[] = [];
  for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) {
    const line = state.doc.line(n);
    const structure = lineStructure(state, line);
    const textStart = Math.max(blockPrefixEnd(state, line), structure.contentFrom);
    const part = { from: Math.max(from, textStart), to: Math.min(to, line.to) };
    if (!structure.inCode && state.sliceDoc(part.from, part.to).trim() !== "") parts.push(part);
  }
  return parts;
}

/** The construct `node` with its markers taken away. Null when its text
 *  does not carry them. */
function unwrapping(state: EditorState, node: { from: number; to: number }, spec: FormatSpec): Rewrap | null {
  const lengths = markerLengths(state.sliceDoc(node.from, node.to), spec);
  return lengths && { ...node, ...lengths, newOpen: "", newClose: "" };
}

/** The construct `part` stands in, with its markers taken away. */
function unwrappingPart(view: EditorView, part: { from: number }, spec: FormatSpec): Rewrap | null {
  const node = nearestAncestor(view, part.from + 1, spec.markName);
  return node && unwrapping(view.state, node, spec);
}

/** `part` inside the construct's markers, with the spaces at its edges left
 *  outside where the grammar wants them there. Null when only spaces remain. */
function wrapping(state: EditorState, part: { from: number; to: number }, spec: FormatSpec): Rewrap | null {
  const text = state.sliceDoc(part.from, part.to);
  const leading = spec.keepEdgeWhitespaceOutside ? text.length - text.trimStart().length : 0;
  const trailing = spec.keepEdgeWhitespaceOutside ? text.length - text.trimEnd().length : 0;
  const core = text.slice(leading, text.length - trailing);
  if (!core) return null;
  const markers = spec.markName === "InlineCode" ? codeSpanMarkers(core) : { open: spec.opener, close: spec.closer };
  return { from: part.from + leading, to: part.to - trailing, open: 0, close: 0, newOpen: markers.open, newClose: markers.close };
}

/**
 * Emphasis cannot cross from one block into the next: markers around a
 * selection of several lines would be plain asterisks. Each line's selected
 * text is toggled on its own. The construct goes off where every line has
 * it, and on for the lines that lack it otherwise.
 */
function toggleLines(view: EditorView, spec: FormatSpec): boolean {
  const { state } = view;
  const sel = state.selection.main;
  const parts = selectedParts(state, sel.from, sel.to);
  const off = parts.map((part) => unwrappingPart(view, part, spec));
  const unwrap = off.every((edit): edit is Rewrap => edit !== null);
  const edits = unwrap ? off : parts.flatMap((part, i) => {
    const on = off[i] ? null : wrapping(state, part, spec);
    return on ? [on] : [];
  });
  if (edits.length === 0) return true;
  const changes = state.changes(edits.flatMap(rewrapChanges));
  const from = contentAfter(edits[0], changes).from;
  const to = contentAfter(edits[edits.length - 1], changes).to;
  dispatchToggle(view, changes, selectLike(sel, from, to), unwrap ? "input.format.unwrap" : "input.format.wrap");
  return true;
}

/**
 * Dispatch a toggle's `changes` with the `selection` it leaves. Redo puts
 * back the selection from before the toggle, mapped through it, unless one
 * was recorded after it; a selection that differs from that mapping is
 * recorded, so redo leaves the same selection the toggle did.
 */
function dispatchToggle(view: EditorView, changes: ChangeSet, selection: EditorSelection, userEvent: string): void {
  const redone = view.state.selection.map(changes);
  view.dispatch({ changes, selection, userEvent });
  if (!redone.eq(selection)) view.dispatch({ selection, userEvent: "select" });
}

/** Apply one rewrap. A caret keeps its place in the content. New markers
 *  select their content; markers taken away leave the selected text as it
 *  was, which may reach past the construct. */
function dispatchRewrap(view: EditorView, edit: Rewrap, userEvent: string): void {
  const sel = view.state.selection.main;
  const changes = view.state.changes(rewrapChanges(edit));
  const content = contentAfter(edit, changes);
  const unwrap = edit.newOpen === "" && edit.newClose === "";
  const selection = sel.empty
    ? EditorSelection.single(Math.min(content.to, Math.max(content.from, changes.mapPos(sel.head, -1))))
    : unwrap
      ? EditorSelection.create([sel.map(changes)])
      : selectLike(sel, content.from, content.to);
  dispatchToggle(view, changes, selection, userEvent);
}

function makeToggleCommand(spec: FormatSpec): Command {
  return (view) => {
    const sel = view.state.selection.main;
    const line = view.state.doc.lineAt(sel.from);
    if (line.number !== view.state.doc.lineAt(sel.to).number) return toggleLines(view, spec);
    // Code is text as written: the key is taken and changes nothing.
    if (lineStructure(view.state, line).inCode) return true;

    // Case 1: caret/selection sits inside an existing instance of this
    // construct → strip the markers (toggle off).
    // Just outside a marker is the same place on the screen as just inside.
    // Either end of a selection may stand in one, whichever way it was made.
    const existing = nearestAncestor(view, sel.from, spec.markName, 1) ?? nearestAncestor(view, sel.to, spec.markName, -1);
    const off = existing && unwrapping(view.state, existing, spec);
    if (off) {
      dispatchRewrap(view, off, "input.format.unwrap");
      return true;
    }

    const pair = view.state.field(emptyPair, false);
    if (pair && pair.markName === spec.markName) {
      view.dispatch({
        changes: { from: pair.from, to: pair.to },
        selection: EditorSelection.cursor(pair.from),
        userEvent: "input.format.unwrap",
      });
      return true;
    }

    // Case 2: wrap. Collapsed selection inserts markers + places caret
    // between them; ranged selection wraps the content.
    if (sel.empty) {
      const insert = spec.opener + spec.closer;
      const at = textStartFrom(view.state, sel.head) ?? sel.head;
      view.dispatch({
        changes: { from: at, insert },
        selection: EditorSelection.cursor(at + spec.opener.length),
        effects: setEmptyPair.of({ from: at, to: at + insert.length, markName: spec.markName }),
        userEvent: "input.format.wrap",
      });
      return true;
    }
    // The line's markers stay outside: `**- item**` is no list item. Shrink
    // the wrap to the selection's non-whitespace core where the grammar
    // demands it — wrapping edge spaces would emit markdown the parser is
    // REQUIRED to treat as literal text (see keepEdgeWhitespaceOutside).
    const [part] = selectedParts(view.state, sel.from, sel.to);
    const on = part && wrapping(view.state, part, spec);
    if (on) dispatchRewrap(view, on, "input.format.wrap");
    return true;
  };
}

export const formatCommands = {
  toggleBold: makeToggleCommand(FORMAT_BOLD),
  toggleItalic: makeToggleCommand(FORMAT_ITALIC),
  toggleInlineCode: makeToggleCommand(FORMAT_CODE),
};

export const formatCommandsKeymap: Extension = [
  emptyPair,
  Prec.high(
    keymap.of([
      { key: "Mod-b", run: formatCommands.toggleBold },
      { key: "Mod-i", run: formatCommands.toggleItalic },
      { key: "Mod-e", run: formatCommands.toggleInlineCode },
    ]),
  ),
];
