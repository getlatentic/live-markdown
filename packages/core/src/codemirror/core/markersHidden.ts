/**
 * Whether the markers in front of a line (`# `, `- `, `> `) are hidden. The
 * plugin that hides them says so. In source mode they are text like any
 * other, and the rules that keep the caret and edits off them do not apply.
 */

import { type EditorState, Facet } from "@codemirror/state";

export const hidesMarkers = Facet.define<boolean, boolean>({ combine: (values) => values.includes(true) });

export const markersHidden = (state: EditorState): boolean => state.facet(hidesMarkers);
