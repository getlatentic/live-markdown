/**
 * Surface synchronisation for the V2 table (ADR 0001): after every document
 * change the widget DOM has been patched or recreated — let the surface follow
 * its cell through the change, then re-attach the active edit.
 */

import { EditorView } from "@codemirror/view";
import { type Extension } from "@codemirror/state";

import { type CellEditingSurface } from "./cellEditingSurface";

export function tableV2Sync(surface: CellEditingSurface): Extension {
  return EditorView.updateListener.of((update) => {
    if (!update.docChanged) return;
    surface.follow(update);
    surface.reanchor(update.view);
  });
}
