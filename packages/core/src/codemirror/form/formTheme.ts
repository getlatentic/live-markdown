/** How a form looks. In a theme, so its sizes take part in the editor's line
 *  measurement. Space around it is padding: the editor does not see margins. */

import { EditorView } from "@codemirror/view";

// `:where` adds no weight, so a rule for one kind of field wins over these.
const LINE = ".cm-form input:where(:not([type=radio]):not([type=checkbox]))";
const FIELD = `${LINE}, .cm-form textarea, .cm-form select`;
const FOCUSED = `${LINE}:focus, .cm-form textarea:focus, .cm-form select:focus`;
/** The arrow of a list to choose from, in a grey that is seen on light and on dark. */
const ARROW = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12" fill="none" stroke="#888" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5 6 7.5 9 4.5"/></svg>')}")`;
const TEXT = "var(--cds-text-primary, #161616)";
const QUIET = "var(--cds-text-secondary, #525252)";
const FOCUS = "var(--cds-focus, #0f62fe)";
const EDGE = "var(--cds-border-strong-01, #8d8d8d)";

export const formTheme = EditorView.theme({
  ".cm-form": {
    padding: "0.5rem 0",
    fontFamily: "var(--cm-form-font-family, system-ui, -apple-system, sans-serif)",
    fontSize: "0.9375rem",
    lineHeight: "1.4",
    color: TEXT,
    whiteSpace: "normal",
    cursor: "default",
  },
  ".cm-form__card": {
    boxSizing: "border-box",
    padding: "1.25rem",
    border: "0.0625rem solid var(--cds-border-subtle-01, #e0e0e0)",
    borderRadius: "0.625rem",
    background: "var(--cm-form-background, var(--cds-layer-01, #fff))",
  },
  ".cm-form--selected .cm-form__card": { boxShadow: `0 0 0 0.125rem ${FOCUS}` },
  ".cm-form__questions": { display: "flex", flexDirection: "column", gap: "1.125rem" },
  ".cm-form__question": { minWidth: "0", margin: "0", padding: "0", border: "0" },
  ".cm-form__question > label, .cm-form legend": { display: "block", padding: "0", marginBottom: "0.375rem", fontWeight: "600" },
  ".cm-form p": { margin: "0" },
  ".cm-form__text": { color: QUIET },
  ".cm-form [hidden]": { display: "none" },

  [FIELD]: {
    boxSizing: "border-box",
    width: "100%",
    margin: "0",
    padding: "0.5rem 0.6875rem",
    border: `0.0625rem solid ${EDGE}`,
    borderRadius: "0.4375rem",
    outline: "none",
    appearance: "none",
    background: "var(--cm-form-field, var(--cds-field-02, #fff))",
    color: "inherit",
    font: "inherit",
  },
  [FOCUSED]: { borderColor: FOCUS, boxShadow: `0 0 0 0.125rem color-mix(in srgb, ${FOCUS} 25%, transparent)` },
  ".cm-form .cm-form__question--small input": { width: "12rem", maxWidth: "100%" },
  ".cm-form input[aria-invalid=true]": { borderColor: "var(--cds-support-error, #da1e28)" },
  ".cm-form__problem": { marginTop: "0.25rem", fontSize: "0.8125rem", color: "var(--cds-text-error, #da1e28)" },
  ".cm-form__hint": { color: QUIET },
  ".cm-form .cm-form__count": { marginTop: "0.25rem", fontSize: "0.8125rem", textAlign: "end", fontVariantNumeric: "tabular-nums", color: QUIET },
  ".cm-form .cm-form__count--over": { color: "var(--cds-text-error, #da1e28)", fontWeight: "600" },

  // The field and its text drawn behind it share one place, so the field is
  // as tall as its text.
  ".cm-form__long": { display: "grid" },
  ".cm-form__long > textarea, .cm-form__long::after": { gridArea: "1 / 1 / 2 / 2", whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
  ".cm-form__long > textarea": { resize: "none", overflow: "hidden" },
  ".cm-form__long::after": { content: 'attr(data-text) " "', visibility: "hidden", boxSizing: "border-box", minHeight: "5.5rem", padding: "0.5rem 0.6875rem", border: "0.0625rem solid transparent" },

  ".cm-form__choices": { display: "flex", flexWrap: "wrap", gap: "0.375rem 1.25rem" },
  ".cm-form__choices label, .cm-form label.cm-form__tick": { display: "inline-flex", alignItems: "center", gap: "0.5rem", margin: "0", fontWeight: "400" },
  ".cm-form input[type=radio], .cm-form input[type=checkbox]": { flex: "0 0 auto", width: "1rem", height: "1rem", margin: "0", accentColor: FOCUS },

  ".cm-form__question--open": { padding: "0.75rem", border: "0.0625rem solid var(--cds-border-subtle-01, #e0e0e0)", borderRadius: "0.5rem" },
  ".cm-form__ask": { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" },
  ".cm-form .cm-form__ask > .cm-form__label": { flex: "1 1 100%", fontWeight: "600" },
  ".cm-form__question--open .cm-form__long": { marginTop: "0.5rem" },
  ".cm-form__tools": { display: "flex", alignItems: "center", gap: "0.25rem" },
  ".cm-form__limit": { display: "flex", alignItems: "center", gap: "0.375rem", marginTop: "0.5rem", fontSize: "0.8125rem", color: QUIET },
  ".cm-form .cm-form__limit > input": { width: "5.5rem", padding: "0.375rem 0.625rem" },
  ".cm-form .cm-form__tools > select, .cm-form .cm-form__limit > select": { width: "auto", padding: "0.375rem 1.75rem 0.375rem 0.625rem", fontSize: "0.8125rem", backgroundImage: ARROW, backgroundRepeat: "no-repeat", backgroundPosition: "right 0.5rem center", backgroundSize: "0.75rem" },

  ".cm-form__actions": { display: "flex", alignItems: "center", gap: "0.25rem", margin: "1rem -0.5rem -0.5rem" },
  ".cm-form button": { padding: "0.3125rem 0.5rem", border: "0", borderRadius: "0.375rem", background: "transparent", color: QUIET, font: "inherit", fontSize: "0.8125rem", cursor: "default" },
  ".cm-form button:hover": { background: "var(--cds-layer-hover-01, #e8e8e8)", color: TEXT },
  ".cm-form button:focus-visible": { outline: `0.125rem solid ${FOCUS}`, outlineOffset: "0" },
  ".cm-form .cm-form__done": { marginInlineStart: "auto", fontWeight: "600", color: TEXT },
});
