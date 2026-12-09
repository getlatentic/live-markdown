import { type EditorView } from "@codemirror/view";

/**
 * Tells the editor that a widget it drew changed height afterwards (a formula
 * typeset once KaTeX loads, a diagram once it renders).
 *
 * `requestMeasure` alone is not enough: CodeMirror reads line heights again
 * only after it redraws or when its content element changes height, and that
 * element is at least as tall as the editor. In a note shorter than the
 * window a widget can grow without either, and every line below is then
 * drawn lower than the editor places it, so a click lands on the line above.
 * The flag set here is the one CodeMirror sets itself when fonts finish
 * loading; it has no public setter. `blockWidgetHeight.browser.test.ts`
 * fails if it stops working.
 */
export function widgetResized(view: EditorView): void {
  const viewState = (view as unknown as { viewState?: { mustMeasureContent: boolean | "refresh" } }).viewState;
  if (viewState) viewState.mustMeasureContent = true;
  view.requestMeasure();
}
