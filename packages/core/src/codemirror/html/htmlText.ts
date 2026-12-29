/** HTML of a note as text and as what is shown of it: no scripts, no fields to
 *  type in, and nothing that could act on the page around it. */

import DOMPurify from "dompurify";

const SANITIZE_CONFIG = {
  // No MathML: any part of it can be a link.
  USE_PROFILES: { html: true, svg: true },
  FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form", "input", "button", "textarea", "select", "map", "area"] as string[],
  FORBID_ATTR: ["class", "id", "srcset", "autoplay", "xlink:href"] as string[],
  ALLOW_DATA_ATTR: false,
  // An address with no scheme is a file beside the note.
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
  RETURN_TRUSTED_TYPE: false,
};

/** Longer HTML stays as text: it is read again on each edit of it. */
const LONGEST_DRAWN = 100_000;

/** Styles that draw a part somewhere else than its place in the text. */
const MOVES = ["position", "transform", "translate", "scale", "rotate", "zoom", "offset"];
const MARGINS = ["margin-top", "margin-right", "margin-bottom", "margin-left"];

/** `html` with nothing in it that leaves its place on the page, over the text or
 *  over the app. */
function inPlace(html: string): string {
  if (!/\sstyle=/i.test(html)) return html;
  const page = document.createElement("template");
  page.innerHTML = html;
  for (const { style } of page.content.querySelectorAll<HTMLElement>("[style]")) {
    for (const name of MOVES) style.removeProperty(name);
    if (MARGINS.some((name) => style.getPropertyValue(name).includes("-"))) for (const name of MARGINS) style.setProperty(name, "0");
  }
  return page.innerHTML;
}

export const sanitizedHtml = (html: string): string => inPlace(DOMPurify.sanitize(html, SANITIZE_CONFIG) as unknown as string);

const END = "end-of-block";

/** Whether every tag that opens in `html` closes in it. Text put behind it is
 *  in no element of it then. */
function isClosed(html: string): boolean {
  const probe = document.createElement("template");
  probe.innerHTML = `${html}<!--${END}-->`;
  const last = probe.content.lastChild;
  return last?.nodeType === Node.COMMENT_NODE && last.nodeValue === END;
}

function showsSomething(html: string): boolean {
  const probe = document.createElement("template");
  probe.innerHTML = sanitizedHtml(html);
  return (probe.content.textContent ?? "").trim() !== "" || probe.content.querySelector("img, br, hr, svg, video, audio") !== null;
}

/** `read`, with its last answers kept: every rebuild of what is drawn asks
 *  again about each piece of HTML. */
function remembered(read: (html: string) => boolean): (html: string) => boolean {
  const answers = new Map<string, boolean>();
  const MOST_KEPT = 500;
  return (html) => {
    const known = answers.get(html);
    if (known !== undefined) return known;
    const answer = read(html);
    if (answers.size >= MOST_KEPT) answers.delete(answers.keys().next().value!);
    answers.set(html, answer);
    return answer;
  };
}

/** Whether HTML draws anything a reader can see. A tag that is not HTML
 *  (`<yourname>`) or has nothing in it stays as text: the user's words would be
 *  gone from the page. With no page to draw on, nothing is seen. */
const seen = remembered(showsSomething);
export const htmlRendersVisibly = (html: string): boolean => typeof document !== "undefined" && html.length <= LONGEST_DRAWN && seen(html);

/** What keeps HTML from being drawn as a block of its own. */
export type HtmlProblem = "empty" | "unclosed" | "long";

const closed = remembered(isClosed);

export function htmlProblem(html: string): HtmlProblem | null {
  if (html.length > LONGEST_DRAWN) return "long";
  if (!htmlRendersVisibly(html)) return "empty";
  return closed(html) ? null : "unclosed";
}
