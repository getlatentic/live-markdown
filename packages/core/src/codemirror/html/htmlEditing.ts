/** Drawn HTML as one thing, which opens to be changed. A click on a link in it
 *  follows it as the note's own are followed: it never takes the page away. */

import { Facet } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { resolveWorkspaceLink } from "../../links/workspaceLink";
import { drawnEditing } from "../core/drawnEditing";
import { openExternalUrlFacet } from "../core/hostFacets";
import { navigateToFacet } from "../interaction/clickModel";
import { wikilinkFromPathFacet, wikilinkTargetsFacet } from "../wikilink/wikilinkPlugin";
import { htmlTheme } from "./htmlTheme";
import { type HtmlBlock, htmlAt, htmlToPut } from "./putHtml";

export type OpenHtml = (view: EditorView, block: HtmlBlock) => void;

/** Shows the lines of the HTML with the caret on them. */
const showSource: OpenHtml = (view, { from }) => {
  view.dispatch({ selection: { anchor: view.state.doc.lineAt(from).to }, scrollIntoView: true, userEvent: "select" });
  view.focus();
};

/** What opens HTML to be changed. With no panel of the host's, its lines show. */
export const openHtmlFacet = Facet.define<OpenHtml, OpenHtml>({ combine: ([open]) => open ?? showSource });

const LINK = "a[href]";
const inHtml = (target: EventTarget | null): HTMLAnchorElement | null =>
  target instanceof Element && target.closest(".cm-html-block, .cm-html-inline") ? target.closest<HTMLAnchorElement>(LINK) : null;

function follow(view: EditorView, href: string): void {
  const [fromPath, knownPaths] = [view.state.facet(wikilinkFromPathFacet), view.state.facet(wikilinkTargetsFacet)];
  const target = resolveWorkspaceLink(href, { fromPath, knownPaths });
  if (target?.kind === "internal") view.state.facet(navigateToFacet)?.(target.path);
  if (target?.kind === "external") view.state.facet(openExternalUrlFacet)(target.href);
}

const links = EditorView.domEventHandlers({
  click(event, view) {
    const link = inHtml(event.target);
    if (!link) return false;
    event.preventDefault();
    follow(view, link.getAttribute("href")!);
    return true;
  },
  auxclick(event) {
    if (!inHtml(event.target)) return false;
    event.preventDefault();
    return true;
  },
});

export const htmlEditing = [
  htmlTheme,
  links,
  drawnEditing<HtmlBlock>({
    selector: ".cm-html-block",
    drawnAt: htmlAt,
    selected: (state) => {
      const block = htmlToPut(state);
      return block.from < block.to ? block : null;
    },
    open: (view, block) => view.state.facet(openHtmlFacet)(view, block),
    button: ".cm-html-edit",
    acts: `${LINK}, summary, video, audio`,
  }),
];
