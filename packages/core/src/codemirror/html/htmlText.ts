/** HTML of a note as text and as what is shown of it: no scripts, no fields to
 *  type in, and nothing that could act on the page around it. */

import DOMPurify from "dompurify";

const SANITIZE_CONFIG = {
  FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form", "input", "button", "textarea", "select", "map", "area"] as string[],
  FORBID_ATTR: ["class", "id", "srcset", "autoplay"] as string[],
  ALLOW_DATA_ATTR: false,
  // An address with no scheme is a file beside the note.
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
  RETURN_TRUSTED_TYPE: false,
};

/** Longer HTML stays as text: it is read again on each edit of it. */
const LONGEST_DRAWN = 100_000;

export const sanitizedHtml = (html: string): string => DOMPurify.sanitize(html, SANITIZE_CONFIG) as unknown as string;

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
