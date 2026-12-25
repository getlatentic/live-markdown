/**
 * The format the next letters get. Bold, italic or code turned on with
 * nothing selected changes nothing in the note: empty markers are text to the
 * grammar, and inside bold they would break it. The markers are written
 * around the first letter typed. The format stays on through spaces, which go
 * outside the markers until a letter follows, and ends when it is turned off
 * or the caret goes elsewhere. In source mode the markers are written at once.
 */

import { EditorSelection, EditorState, Prec, StateEffect, StateField, type Transaction, type TransactionSpec, type Extension } from "@codemirror/state";
import { type Command, EditorView, keymap } from "@codemirror/view";

import { closeMarker, FLANKING, type InlineSpan, spansAround, spansTouching } from "../core/inlineSpan";

/** A format by its node's name, and the marker that opens and closes it. */
export interface TypedFormat {
  readonly name: string;
  readonly marker: string;
}

interface Typing {
  /** Every format the next letter has. */
  readonly wanted: readonly TypedFormat[];
  /** Where the text typed outside the markers starts, which goes inside with
   *  the next letter that can. */
  readonly gap: number | null;
  /** Whether something has been typed since the format was turned on. */
  readonly typed: boolean;
  /** The text an input method has written, to be formatted when it is done. */
  readonly composed: { readonly from: number; readonly to: number } | null;
}

const setTyping = StateEffect.define<Typing | null>();

const typingField = StateField.define<Typing | null>({
  create: () => null,
  update(typing, tr) {
    const set = tr.effects.find((effect) => effect.is(setTyping));
    if (set) return set.value;
    if (!typing || (!tr.docChanged && !tr.selection)) return typing;
    if (tr.isUserEvent("input.type.compose")) return composing(typing, tr);
    // A letter taken back is typed again in the same format.
    if (tr.isUserEvent("delete.backward") && typing.typed) return { ...typing, gap: null };
    return null;
  },
});

function composing(typing: Typing, tr: Transaction): Typing {
  let from = typing.composed ? tr.changes.mapPos(typing.composed.from, -1) : tr.startState.selection.main.from;
  let to = typing.composed ? tr.changes.mapPos(typing.composed.to, 1) : from;
  tr.changes.iterChanges((_fromA, _toA, fromB, toB) => {
    from = Math.min(from, fromB);
    to = Math.max(to, toB);
  });
  return { ...typing, typed: true, composed: { from, to } };
}

/** The names of the formats the next letter gets, or null where that is up to
 *  the text around the caret. */
export const typedFormats = (state: EditorState): readonly string[] | null => state.field(typingField, false)?.wanted.map(({ name }) => name) ?? null;

const MARKER: Record<string, string> = { StrongEmphasis: "**", Emphasis: "*", InlineCode: "`" };

/** Code goes inside every other format: markers in it would be code. */
const withFormat = (wanted: readonly TypedFormat[], format: TypedFormat): TypedFormat[] =>
  [...wanted, format].sort((a, b) => Number(a.name === "InlineCode") - Number(b.name === "InlineCode"));

/** Turn `format` on or off for what is typed at `at`. False when the caret is
 *  in text that has it already, which is for the caller to change. */
export function toggleTyping(view: EditorView, format: TypedFormat, at: number): boolean {
  const { state } = view;
  const typing = state.field(typingField, false);
  if (typing === undefined) return false;
  const around = spansAround(state, at).filter((span) => span.name in MARKER);
  // Nothing in code has a format of its own.
  if (format.name !== "InlineCode" && around.some((span) => span.name === "InlineCode")) return true;
  // In front of a bold word looks the same as at its start.
  if (!typing && spansTouching(state, at).some((span) => span.name === format.name && span.from === at)) return false;
  const wanted = typing?.wanted ?? around.map((span) => ({ name: span.name, marker: MARKER[span.name] }));
  const on = wanted.some((each) => each.name === format.name);
  if (on && !typing) return false;
  // Text typed with the format off goes after its closing marker.
  const left = on ? around.find((span) => span.name === format.name) : undefined;
  view.dispatch({
    selection: EditorSelection.cursor(left ? left.to : at),
    effects: setTyping.of({
      wanted: on ? wanted.filter((each) => each.name !== format.name) : withFormat(wanted, format),
      gap: typing?.gap ?? null,
      typed: typing?.typed ?? false,
      composed: null,
    }),
    userEvent: "select.format",
  });
  return true;
}

const WORD = /[\p{L}\p{N}]/u;
const SPACE = /^\s+$/;

/** Whether `text`, with no more than its markers around it, is bold between
 *  the characters `before` and `after`: a marker between a letter and a sign
 *  is text. */
function canBeStyled(text: string, before: string, after: string): boolean {
  const first = [...text][0];
  const last = [...text][[...text].length - 1];
  return !(WORD.test(before) && !WORD.test(first)) && !(WORD.test(after) && !WORD.test(last));
}

/** The spans of `formats` that end at `end`, outer first, each closing right
 *  after the next. */
function endingAt(state: EditorState, end: number, formats: readonly TypedFormat[]): InlineSpan[] {
  const chain: InlineSpan[] = [];
  for (;;) {
    const span = spansTouching(state, end).find((each) => each.to === end && each.textTo < end);
    if (!span || !formats.some(({ name }) => name === span.name) || chain.includes(span)) return chain;
    chain.push(span);
    end = span.textTo;
  }
}

interface Markers {
  /** The closing markers that move behind the new text. */
  moved: { from: number; to: number };
  open: string;
  close: string;
}

/** The markers that give `text`, at `from` to `to`, the formats it lacks, or
 *  null where they would show as text. */
function markersFor(state: EditorState, typing: Typing, from: number, to: number, text: string): Markers | null {
  const around = spansAround(state, from);
  const missing = typing.wanted.filter(({ name }) => !around.some((span) => span.name === name));
  const gap = typing.gap ?? from;
  const extended = endingAt(state, gap, missing);
  const added = missing.filter(({ name }) => !extended.some((span) => span.name === name));
  const movedFrom = extended.length ? extended[extended.length - 1].textTo : gap;
  const moved = state.sliceDoc(movedFrom, gap);
  const flanked = [...added, ...extended].some(({ name }) => FLANKING.has(name));
  const before = extended.length ? "" : state.sliceDoc(from - 1, from);
  if (flanked && !canBeStyled(text, before, state.sliceDoc(to, to + 1))) return null;
  if (text.includes("`") && added.some(({ name }) => name === "InlineCode")) return null;
  return {
    moved: { from: movedFrom, to: gap },
    open: added.map(({ marker }) => marker).join(""),
    close: [...added].reverse().map(({ marker }) => marker).join("") + moved,
  };
}

/** Where `text` typed at `pos` must go so that it leaves no marker beside it
 *  as text: a space goes outside bold, and so does a sign with a letter after
 *  the closing marker. */
function siteFor(state: EditorState, pos: number, text: string): number {
  for (;;) {
    const span = spansAround(state, pos).find((each) => FLANKING.has(each.name) && each.textTo === pos);
    if (!span) return pos;
    const outer = pos + closeMarker(state, span).length;
    const stays = !SPACE.test(text) && canBeStyled(text, "", state.sliceDoc(outer, outer + 1));
    if (stays) return pos;
    pos = span.to;
  }
}

/** The single piece of text a key types at the caret, or null. */
function typedText(tr: Transaction): string | null {
  const { main, ranges } = tr.startState.selection;
  if (!tr.docChanged || ranges.length > 1 || !main.empty || !tr.isUserEvent("input.type") || tr.isUserEvent("input.type.compose")) return null;
  const typed: string[] = [];
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => typed.push(from === main.head && to === from ? inserted.toString() : "\n"));
  return typed.length === 1 && !typed[0].includes("\n") ? typed[0] : null;
}

const typeInFormat = EditorState.transactionFilter.of((tr): Transaction | TransactionSpec => {
  const { startState: state } = tr;
  const typing = state.field(typingField, false);
  const text = typing ? typedText(tr) : null;
  if (!typing || !text) return tr;
  const { head } = state.selection.main;
  const write = (changes: TransactionSpec["changes"], caret: number, gap: number | null): TransactionSpec => ({
    changes,
    selection: EditorSelection.cursor(caret),
    effects: setTyping.of({ ...typing, gap, typed: true }),
    userEvent: "input.type",
    scrollIntoView: true,
  });
  const markers = SPACE.test(text) ? null : markersFor(state, typing, head, head, text);
  if (!markers) return outside(head);
  if (!markers.close && !markers.open) {
    const site = siteFor(state, head, text);
    return site === head ? write({ from: head, insert: text }, head + text.length, null) : outside(head);
  }
  const { moved, open, close } = markers;
  // A backtick is a sign: at the end of bold it can stand only where one can.
  const site = open.startsWith("`") ? siteFor(state, head, open) : head;
  if (site !== head) return write({ from: site, insert: open + text + close }, site + open.length + text.length, null);
  const caret = head - (moved.to - moved.from) + open.length + text.length;
  return write([moved, { from: head, insert: open + text + close }], caret, null);

  function outside(pos: number): TransactionSpec {
    const site = siteFor(state, pos, text!);
    return write({ from: site, insert: text! }, site + text!.length, typing!.gap ?? site);
  }
});

/** Give what an input method wrote its markers: while it composes, a change
 *  beside its text would end the composition. */
function formatComposed(view: EditorView): void {
  const typing = view.state.field(typingField, false);
  if (!typing?.composed || view.composing) return;
  const { from, to } = typing.composed;
  const text = view.state.sliceDoc(from, to);
  const done = { ...typing, composed: null };
  const markers = text.trim() === text && text !== "" ? markersFor(view.state, typing, from, to, text) : null;
  if (!markers || (!markers.open && !markers.close)) return view.dispatch({ effects: setTyping.of(done) });
  const { moved, open, close } = markers;
  view.dispatch({
    changes: [moved, { from, insert: open }, { from: to, insert: close }],
    selection: EditorSelection.cursor(to - (moved.to - moved.from) + open.length),
    effects: setTyping.of({ ...done, gap: null }),
    userEvent: "input.type",
  });
}

/** After CodeMirror has read the composition's last text from the page. */
const AFTER_COMPOSITION_MS = 60;

const composedText = EditorView.domEventHandlers({
  compositionend(_event, view) {
    if (view.state.field(typingField, false)) setTimeout(() => view.dom.isConnected && formatComposed(view), AFTER_COMPOSITION_MS);
    return false;
  },
});

/** Take back a format nothing has been typed in. */
const turnOff: Command = (view) => {
  const typing = view.state.field(typingField, false);
  if (!typing || typing.typed) return false;
  view.dispatch({ effects: setTyping.of(null) });
  return true;
};

/** Ahead of the rules for typed text and the keys that delete. */
export const typingFormat: Extension = [
  typingField,
  composedText,
  Prec.lowest(typeInFormat),
  Prec.highest(keymap.of([{ key: "Backspace", run: turnOff }, { key: "Mod-z", run: turnOff }])),
];

/** Write `marker` twice at the caret with the caret between, or take the two
 *  away where the caret already stands between them: in source mode the
 *  markers are the user's text. */
export function toggleWrittenPair(view: EditorView, marker: string): void {
  const { state } = view;
  const { head } = state.selection.main;
  const char = marker[0];
  const run = (text: string) => [...text].findIndex((each) => each !== char);
  const [before, after] = [[...state.sliceDoc(Math.max(0, head - 3), head)].reverse().join("") + "\n", state.sliceDoc(head, head + 3) + "\n"].map(run);
  const pair = Math.min(before, after);
  const stands = marker.length === 2 ? pair >= 2 : pair % 2 === 1;
  view.dispatch(
    stands
      ? { changes: { from: head - marker.length, to: head + marker.length }, userEvent: "input.format.unwrap" }
      : { changes: { from: head, insert: marker + marker }, selection: EditorSelection.cursor(head + marker.length), userEvent: "input.format.wrap" },
  );
}
