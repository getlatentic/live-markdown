/**
 * The line endings a file was opened with, so it is saved with them.
 *
 * CodeMirror ends every line of its text with one "\n", whatever the file
 * had. Kept beside the text are the ending most lines of the file have, which
 * new lines get too, and the places of the breaks that have another one. Those
 * move with the text and go when their break is deleted.
 */

import { type EditorState, type Extension, RangeSet, RangeSetBuilder, RangeValue, StateEffect, StateField } from "@codemirror/state";

type LineEnding = "\n" | "\r\n" | "\r";

class Other extends RangeValue {
  // Text put at either side of the break is not part of it.
  override startSide = 1;
  override endSide = -1;

  constructor(readonly ending: LineEnding) {
    super();
  }

  override eq(other: Other): boolean {
    return other.ending === this.ending;
  }
}

const OTHERS = { "\n": new Other("\n"), "\r\n": new Other("\r\n"), "\r": new Other("\r") };

interface LineEndings {
  readonly usual: LineEnding;
  readonly others: RangeSet<Other>;
}

const UNIX: LineEndings = { usual: "\n", others: RangeSet.empty };

function usualOf(endings: readonly LineEnding[]): LineEnding {
  const counts = { "\n": 0, "\r\n": 0, "\r": 0 };
  for (const ending of endings) counts[ending]++;
  return endings.reduce((most, ending) => (counts[ending] > counts[most] ? ending : most), endings[0]);
}

function readLineEndings(fileText: string): LineEndings {
  if (!fileText.includes("\r")) return UNIX;
  const breaks = [...fileText.matchAll(/\r\n?|\n/g)];
  const usual = usualOf(breaks.map(([ending]) => ending as LineEnding));
  const others = new RangeSetBuilder<Other>();
  // How much longer the file is than the editor's text up to here.
  let longer = 0;
  for (const { 0: found, index } of breaks) {
    const ending = found as LineEnding;
    if (ending !== usual) others.add(index - longer, index - longer + 1, OTHERS[ending]);
    longer += ending.length - 1;
  }
  return { usual, others: others.finish() };
}

const setLineEndings = StateEffect.define<LineEndings>();

const lineEndings = StateField.define<LineEndings>({
  create: () => UNIX,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setLineEndings)) return effect.value;
    if (!tr.docChanged || value.others.size === 0) return value;
    return { ...value, others: value.others.map(tr.changes) };
  },
});

/** Keep the line endings of `fileText`, the text the state is made with. */
export const keepLineEndings = (fileText: string): Extension => lineEndings.init(() => readLineEndings(fileText));

/** For a transaction that puts `fileText` in place of the whole document. */
export const lineEndingsOf = (fileText: string): StateEffect<unknown> => setLineEndings.of(readLineEndings(fileText));

/** The text of `[from, to]` with the file's line endings. */
export function fileText(state: EditorState, from = 0, to = state.doc.length): string {
  const endings = state.field(lineEndings, false);
  if (!endings) return state.sliceDoc(from, to);
  let text = "";
  let done = from;
  endings.others.between(from, to, (at, end, { ending }) => {
    if (at < from || end > to) return;
    text += state.doc.sliceString(done, at, endings.usual) + ending;
    done = end;
  });
  return text + state.doc.sliceString(done, to, endings.usual);
}
