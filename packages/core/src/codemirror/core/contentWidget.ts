/**
 * A replacement that draws content — a formula, an image — in place of its
 * source, as opposed to one that hides a marker. The caret steps over both,
 * but a delete next to content removes it as one unit: it is the visible
 * character there. A delete next to a hidden marker reaches past it instead.
 */

import { Decoration, type WidgetType } from "@codemirror/view";

const CONTENT = "visibleContent";

/** An inline replacement whose widget is content in the text. */
export function contentWidget(widget: WidgetType): Decoration {
  return Decoration.replace({ widget, [CONTENT]: true });
}

export function isContentWidget(deco: unknown): boolean {
  return deco instanceof Decoration && deco.spec[CONTENT] === true;
}
