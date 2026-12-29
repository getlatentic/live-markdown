/** HTML of a note, drawn. */

import type { EditorState } from "@codemirror/state";
import { type EditorView, WidgetType } from "@codemirror/view";

import { contentWidget } from "../core/contentWidget";
import { resolveImageSrcFacet } from "../core/hostFacets";
import { none, type NodeRule, type Paint } from "../core/paint";
import { widgetResized } from "../core/widgetResized";
import { imageContextFacet } from "../image/imageWidget";
import type { ShowsSelected } from "../selectionLayer";
import { htmlRendersVisibly, sanitizedHtml } from "./htmlText";
import { NOTE_CLASSES } from "./htmlTheme";

export { htmlRendersVisibly } from "./htmlText";

/** Draws `html` in `container`, with its pictures found and its parts styled as
 *  the note's are. */
export function drawHtml(container: HTMLElement, html: string, state: EditorState): void {
  // Pictures load only once they are on the page, with the address set here.
  const template = document.createElement("template");
  template.innerHTML = sanitizedHtml(html);
  const [resolve, context] = [state.facet(resolveImageSrcFacet), state.facet(imageContextFacet)];
  for (const image of template.content.querySelectorAll("img[src]")) image.setAttribute("src", resolve(image.getAttribute("src")!, context));
  for (const [tags, classes] of Object.entries(NOTE_CLASSES)) {
    for (const element of template.content.querySelectorAll(tags)) element.setAttribute("class", classes);
  }
  container.replaceChildren(template.content);
}

const selectedClass = (isSelected: boolean): string => (isSelected ? " cm-html--selected" : "");

/** The button to change HTML, shown with the pointer over the block and while
 *  it is selected. */
function editButton(): HTMLElement {
  const edit = document.createElement("span");
  edit.className = "cm-html-edit";
  edit.setAttribute("role", "button");
  edit.setAttribute("aria-label", "Edit HTML");
  edit.title = "Edit HTML";
  return edit;
}

/** Drawings by the HTML they are of, for one to be kept when only the
 *  selection changes. */
const drawnFrom = new WeakMap<HTMLElement, string>();

/** HTML over whole lines (`lines`), all of one line (`line`), or in the text. */
export type HtmlPlace = "lines" | "line" | "text";

export class HtmlWidget extends WidgetType implements ShowsSelected {
  readonly showsSelected = true;

  constructor(
    readonly html: string,
    readonly place: HtmlPlace,
    readonly isSelected = false,
  ) {
    super();
  }

  override eq(other: HtmlWidget): boolean {
    return other.html === this.html && other.place === this.place && other.isSelected === this.isSelected;
  }

  private get className(): string {
    const base = { lines: "cm-html-block cm-html-lines", line: "cm-html-block", text: "cm-html-inline" }[this.place];
    return base + selectedClass(this.isSelected);
  }

  override toDOM(view: EditorView): HTMLElement {
    const container = document.createElement(this.place === "text" ? "span" : "div");
    container.className = this.className;
    drawHtml(container, this.html, view.state);
    drawnFrom.set(container, this.html);
    if (this.place !== "text") container.append(editButton());
    const resized = () => widgetResized(view);
    // Neither event bubbles: a picture has come in, and a part is opened.
    container.addEventListener("load", resized, true);
    container.addEventListener("toggle", resized, true);
    return container;
  }

  override updateDOM(dom: HTMLElement): boolean {
    if (drawnFrom.get(dom) !== this.html || dom.classList.contains("cm-html-lines") !== (this.place === "lines")) return false;
    dom.className = this.className;
    return true;
  }

  override get estimatedHeight(): number {
    return this.place === "lines" ? 24 * this.html.split("\n").length : -1;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

/** A tag in the text. One that shows nothing stays as text, for the user to
 *  see what they typed. */
export const htmlInlineRule: NodeRule = (ctx): Paint => {
  const html = ctx.state.sliceDoc(ctx.from, ctx.to);
  return htmlRendersVisibly(html) ? { paint: "widget", deco: contentWidget(new HtmlWidget(html, "text")) } : none;
};

/** HTML on one line. A field draws what is on several (`htmlBlocks.ts`), as the
 *  painter can not. */
export const htmlBlockRule: NodeRule = (ctx): Paint => {
  const { doc } = ctx.state;
  if (doc.lineAt(ctx.from).number !== doc.lineAt(ctx.to).number) return none;
  const html = ctx.state.sliceDoc(ctx.from, ctx.to);
  return htmlRendersVisibly(html) ? { paint: "widget", deco: contentWidget(new HtmlWidget(html, "line")) } : none;
};
