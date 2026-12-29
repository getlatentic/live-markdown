/** The look of HTML that has no styles of its own: the note's. */

import { EditorView } from "@codemirror/view";

/** The classes the note's own parts have, by the tag that means the same. A
 *  host's theme for the note is then the theme of its HTML too. */
export const NOTE_CLASSES: Readonly<Record<string, string>> = {
  h1: "cm-heading cm-heading--1",
  h2: "cm-heading cm-heading--2",
  h3: "cm-heading cm-heading--3",
  h4: "cm-heading cm-heading--4",
  h5: "cm-heading cm-heading--5",
  h6: "cm-heading cm-heading--6",
  blockquote: "cm-blockquote",
  ":not(pre) > code, kbd, samp": "cm-inline-code",
  pre: "cm-fenced-code",
};

const FAINT = "color-mix(in srgb, currentColor 12%, transparent)";
const CLEAR = "color-mix(in srgb, currentColor 30%, transparent)";
const QUIET = "color-mix(in srgb, currentColor 62%, transparent)";

const icon = (paths: string): string =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`)}")`;
const CHEVRON = icon('<path d="M6 3.5 10.5 8 6 12.5"/>');
const PENCIL = icon('<path d="M9.75 3.75 12.25 6.25M3 13l.75-3L11 2.75a1.06 1.06 0 0 1 1.5 0l.75.75a1.06 1.06 0 0 1 0 1.5L6 12.25Z"/>');
/** An icon in the colour of the text it is with. */
const drawn = (image: string) => ({
  content: '""',
  background: "currentColor",
  mask: `${image} center / contain no-repeat`,
  WebkitMask: `${image} center / contain no-repeat`,
});

/** The rule for each of `tags`. A theme's selector is split at its commas, so
 *  they can not stand in an `:is()`. */
const each = (tags: string, inside = ""): string => tags.split(" ").map((tag) => `.cm-html-block ${inside}${tag}`).join(", ");

export const htmlTheme = EditorView.theme({
  // A little smaller and closer than the note's own text, with no box: a part
  // of the page that holds more.
  ".cm-html-block": {
    fontSize: "0.9375em",
    lineHeight: "1.55",
  },
  // An app takes the look of plain tags away for its own page. `:where` adds no
  // weight, so each rule under this one wins over it.
  ".cm-html-block :where(:not([class]):not(svg):not(svg *))": {
    font: "revert",
    margin: "revert",
    padding: "revert",
    listStyle: "revert",
    verticalAlign: "revert",
  },
  [each("p ul ol dl pre blockquote table figure details hr")]: {
    margin: "0.6em 0",
  },
  [each("h1 h2 h3 h4 h5 h6")]: {
    margin: "1em 0 0.35em",
    fontSize: "1em",
    lineHeight: "1.35",
    padding: "0",
    border: "0",
  },
  ".cm-html-block h1": { fontSize: "1.5em" },
  ".cm-html-block h2": { fontSize: "1.25em" },
  ".cm-html-block h3": { fontSize: "1.1em" },
  [each("ul ol")]: {
    paddingInlineStart: "1.5em",
  },
  ".cm-html-block li": {
    margin: "0.15em 0",
  },
  ".cm-html-block li::marker": {
    color: QUIET,
  },
  [each("ul ol", "li > ")]: {
    margin: "0.15em 0",
  },
  ".cm-html-block blockquote": {
    paddingInlineStart: "1em",
    borderInlineStartWidth: "0.125rem",
    fontStyle: "normal",
  },
  ".cm-html-block > :first-child": {
    marginBlockStart: "0",
  },
  ".cm-html-block > :last-child, .cm-html-block > :has(+ .cm-html-edit)": {
    marginBlockEnd: "0",
  },
  ".cm-html-block pre": {
    padding: "0.75em 1em",
    borderRadius: "0.5rem",
    fontSize: "0.875em",
    lineHeight: "1.6",
    whiteSpace: "pre",
    overflowX: "auto",
  },
  ".cm-html-block pre code": {
    font: "inherit",
  },
  ".cm-html-block table": {
    borderCollapse: "collapse",
    fontVariantNumeric: "tabular-nums",
  },
  ".cm-html-block table:not([width])": {
    width: "100%",
  },
  [each("th td")]: {
    padding: "0.35em 1.25em 0.35em 0",
    borderBlockEnd: `0.0625rem solid ${FAINT}`,
    textAlign: "start",
    verticalAlign: "top",
  },
  ".cm-html-block th": {
    color: QUIET,
    fontSize: "0.8125em",
    fontWeight: "600",
    borderBlockEndColor: CLEAR,
  },
  ".cm-html-block tr:last-child td": {
    borderBlockEnd: "0",
  },
  ".cm-html-block hr": {
    border: "0",
    borderBlockStart: `0.0625rem solid ${FAINT}`,
  },
  ".cm-html-block a[href]": {
    color: "var(--cds-link-primary, #0f62fe)",
    textDecoration: "underline",
    textUnderlineOffset: "0.15em",
  },
  [each("figcaption caption")]: {
    color: QUIET,
    fontSize: "0.875em",
  },

  // What opens stands behind the words that open it.
  ".cm-html-block details": {
    margin: "0",
    padding: "0.4em 0 0.4em 1.5em",
    borderBlockStart: `0.0625rem solid ${FAINT}`,
  },
  ".cm-html-block details:not(:has(+ details))": {
    borderBlockEnd: `0.0625rem solid ${FAINT}`,
  },
  ".cm-html-block :not(details) + details": {
    marginBlockStart: "0.9em",
  },
  ".cm-html-block details + :not(details):not(.cm-html-edit)": {
    marginBlockStart: "0.9em",
  },
  ".cm-html-block summary": {
    display: "block",
    position: "relative",
    marginInlineStart: "-1.5em",
    paddingInlineStart: "1.5em",
    fontWeight: "500",
    cursor: "pointer",
  },
  ".cm-html-block summary::-webkit-details-marker": {
    display: "none",
  },
  ".cm-html-block summary::before": {
    ...drawn(CHEVRON),
    position: "absolute",
    insetInlineStart: "0.1em",
    insetBlockStart: "calc(0.5lh - 0.45em)",
    width: "0.9em",
    height: "0.9em",
    opacity: "0.6",
    transition: "rotate 120ms ease",
  },
  ".cm-html-block details[open] > summary::before": {
    rotate: "90deg",
  },
  ".cm-html-block summary:hover::before": {
    opacity: "1",
  },
  ".cm-html-block details[open] > summary + *": {
    marginBlockStart: "0.25em",
  },
  ".cm-html-block details > :last-child": {
    marginBlockEnd: "0",
  },

  ".cm-html-edit": {
    position: "absolute",
    insetBlockStart: "0.25rem",
    insetInlineEnd: "0.25rem",
    display: "grid",
    placeItems: "center",
    width: "1.75rem",
    height: "1.75rem",
    borderRadius: "0.375rem",
    color: "var(--cds-text-secondary, #525252)",
    // Words can be behind it.
    background: "var(--cds-background, #fff)",
    cursor: "pointer",
    opacity: "0",
    transition: "opacity 80ms ease",
  },
  ".cm-html-edit::before": {
    ...drawn(PENCIL),
    width: "1rem",
    height: "1rem",
  },
  ".cm-html-block:hover .cm-html-edit, .cm-html--selected .cm-html-edit": {
    opacity: "1",
  },
  ".cm-html--selected .cm-html-edit:not(:hover)": {
    background: "inherit",
  },
  ".cm-html-edit:hover": {
    color: "var(--cds-text-primary, #161616)",
    background: "var(--cds-layer-hover-01, #e8e8e8)",
  },
  "@media (prefers-reduced-motion: reduce)": {
    ".cm-html-block summary::before, .cm-html-edit": { transition: "none" },
  },
});
