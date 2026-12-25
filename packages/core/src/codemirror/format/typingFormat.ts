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

import { spansAround, spansTouching } from "../core/inlineSpan";
import type { Style } from "../inline/model";
import { typedIn } from "../inline/typed";

interface Typing {
  /** Every format the next letter has. */
  readonly wanted: readonly Style[];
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
    if (!typing || (!tr.docChanged && tr.newSelection.eq(tr.startState.selection))) return typing;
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

export const BOLD: Style = { name: "StrongEmphasis", open: "**", close: "**" };
export const ITALIC: Style = { name: "Emphasis", open: "*", close: "*" };
export const CODE: Style = { name: "InlineCode", open: "`", close: "`" };
const FORMATS = [BOLD, ITALIC, CODE];

/** Turn `format` on or off for what is typed at `at`. False when the caret is
 *  in text that has it already, which is for the caller to change. */
export function toggleTyping(view: EditorView, format: Style, at: number): boolean {
  const { state } = view;
  const typing = state.field(typingField, false);
  if (typing === undefined) return false;
  const around = spansAround(state, at).filter((span) => FORMATS.some(({ name }) => name === span.name));
  // Nothing in code has a format of its own.
  if (format.name !== "InlineCode" && around.some((span) => span.name === "InlineCode")) return true;
  // Beside a bold word looks the same as at its start or end.
  if (!typing && spansTouching(state, at).some((span) => span.name === format.name)) return false;
  const wanted = typing?.wanted ?? FORMATS.filter(({ name }) => around.some((span) => span.name === name));
  const on = wanted.some((each) => each.name === format.name);
  if (on && !typing) return false;
  // Text typed with the format off goes after its closing marker.
  const left = on ? around.find((span) => span.name === format.name) : undefined;
  view.dispatch({
    selection: EditorSelection.cursor(left ? left.to : at),
    effects: setTyping.of({
      wanted: on ? wanted.filter((each) => each.name !== format.name) : [...wanted, format],
      gap: typing?.gap ?? null,
      typed: typing?.typed ?? false,
      composed: null,
    }),
    userEvent: "select.format",
  });
  return true;
}

/** The single piece of text a key types at the caret, or null. */
function typedText(tr: Transaction): string | null {
  const { main, ranges } = tr.startState.selection;
  if (!tr.docChanged || ranges.length > 1 || !main.empty || !tr.isUserEvent("input.type") || tr.isUserEvent("input.type.compose")) return null;
  const typed: string[] = [];
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => typed.push(from === main.head && to === from ? inserted.toString() : "\n"));
  return typed.length === 1 && !typed[0].includes("\n") ? typed[0] : null;
}

/** The formats that are off. */
const others = (wanted: readonly Style[]): Style[] => FORMATS.filter(({ name }) => !wanted.some((format) => format.name === name));

function inFormat(state: EditorState, typing: Typing, typed: { from: number; to: number; text: string | null }): TransactionSpec | null {
  const written = typedIn(state, { ...typed, gap: typing.gap }, typing.wanted, others(typing.wanted));
  if (!written) return null;
  const { caret, ...changes } = written.change;
  return {
    changes,
    selection: EditorSelection.cursor(changes.from + caret),
    effects: setTyping.of({ ...typing, gap: written.gap, typed: true, composed: null }),
    userEvent: "input.type",
    scrollIntoView: true,
  };
}

const typeInFormat = EditorState.transactionFilter.of((tr): Transaction | TransactionSpec => {
  const { startState: state } = tr;
  const typing = state.field(typingField, false);
  const text = typing ? typedText(tr) : null;
  if (!typing || !text) return tr;
  // The key that ends a composition can come before its text is formatted.
  const composed = typing.composed ? inFormat(state, typing, { ...typing.composed, text: null }) : null;
  if (!composed) return typeNext(state, typing, text) ?? tr;
  const done = state.update({ ...composed, filter: false });
  const next = done.state.field(typingField);
  const typed = next ? typeNext(done.state, next, text) : null;
  if (!typed?.changes) return tr;
  return { ...typed, changes: done.changes.compose(done.state.changes(typed.changes)) };
});

function typeNext(state: EditorState, typing: Typing, text: string): TransactionSpec | null {
  const { head } = state.selection.main;
  return inFormat(state, typing, { from: head, to: head, text });
}

/** Format what an input method wrote: while it composes, a change beside its
 *  text would end the composition. */
function formatComposed(view: EditorView): void {
  const typing = view.state.field(typingField, false);
  if (!typing?.composed || view.composing) return;
  const { from, to } = typing.composed;
  const formatted = from < to ? inFormat(view.state, typing, { from, to, text: null }) : null;
  view.dispatch(formatted ?? { effects: setTyping.of({ ...typing, composed: null }) });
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

/** Enter and the arrows would leave composed text before it is formatted. A
 *  binding, since CodeMirror passes over key events right after a composition
 *  in Safari and runs the bindings for what the key did. */
const formatsFirst = (view: EditorView): boolean => {
  formatComposed(view);
  return false;
};

/** Ahead of the rules for typed text and the keys that delete. */
export const typingFormat: Extension = [
  typingField,
  composedText,
  Prec.lowest(typeInFormat),
  Prec.highest(keymap.of([{ any: formatsFirst }, { key: "Backspace", run: turnOff }, { key: "Mod-z", run: turnOff }])),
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
