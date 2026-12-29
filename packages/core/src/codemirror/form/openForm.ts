/** Which form of the note has its questions open to be changed. */

import { type EditorState, StateEffect, StateField, type Transaction } from "@codemirror/state";

/** Opens the questions of the form that starts at a place, or closes them. */
export const changeQuestions = StateEffect.define<number | null>({ map: (at, changes) => (at === null ? null : changes.mapPos(at, 1)) });

export const openForm = StateField.define<number | null>({
  create: () => null,
  update(at, tr) {
    let open = at === null ? null : tr.changes.mapPos(at, 1);
    for (const effect of tr.effects) if (effect.is(changeQuestions)) open = effect.value;
    return open;
  },
});

/** Where the open form starts. */
export const openIn = (state: EditorState): number | null => state.field(openForm, false) ?? null;

/** Where forms start that `tr` opens or closes. */
export function openedOrClosed(tr: Transaction): number[] {
  if (!tr.effects.some((effect) => effect.is(changeQuestions))) return [];
  const before = openIn(tr.startState);
  return [before === null ? null : tr.changes.mapPos(before, 1), openIn(tr.state)].filter((at): at is number => at !== null);
}
