/** The look of a table: thin lines between its rows, as the note's HTML has. */

import { type EditorView } from "@codemirror/view";

import { CLEAR, FAINT, QUIET } from "../core/tints";

export const tableRules: Parameters<typeof EditorView.theme>[0] = {
  ".cm-table-widget": {
    borderCollapse: "collapse",
    width: "100%",
    // `fixed` distributes width evenly across columns instead of letting the
    // auto algorithm shrink columns toward their content — with the inherited
    // `cm-lineWrapping` word-breaking, an auto-shrunk column wraps one
    // character per line ("T / o / p / i / c").
    tableLayout: "fixed",
  },
  ".cm-table-widget th, .cm-table-widget td": {
    // In rem: the smaller text of the header keeps in line with its column.
    padding: "0.45rem 0.75rem",
    borderBlockEnd: `0.0625rem solid ${FAINT}`,
    verticalAlign: "top",
    // No native text-selection: a drag would otherwise zig-zag a ragged
    // selection across cells (uneven heights). `tablev2` tracks the
    // drag and tints whole cells uniformly instead; the cell editor re-enables
    // selection for its own content (below).
    userSelect: "none",
    WebkitUserSelect: "none",
    // Wrap at word boundaries like prose (overriding the `word-break: break-word`
    // cm-lineWrapping inherits onto `.cm-content`), but still break a single
    // over-long token (e.g. `complementarity/orchestration`) so it can't spill
    // past its fixed-width column into the neighbour.
    overflowWrap: "break-word",
    wordBreak: "normal",
  },
  // A row of empty cells is as tall as a line of text, to be seen and clicked.
  ".cm-table-widget th:empty::before, .cm-table-widget td:empty::before": {
    content: '"\\200b"',
  },
  ".cm-table-widget thead th": {
    color: QUIET,
    fontSize: "0.8125em",
    fontWeight: "600",
    textAlign: "left",
    borderBlockEndColor: CLEAR,
  },
  ".cm-table-widget tbody tr:last-child td": {
    borderBlockEnd: "0",
  },
  // The cell editor's own content stays selectable so a mounted cell edits
  // normally (only the surrounding grid is locked, above).
  ".cm-table-widget .cm-content": {
    userSelect: "text",
    WebkitUserSelect: "text",
  },
  // Cell highlight: `--selected` is a drag-selection (tablev2);
  // `--hover` previews the row/column a "Comment on this row/column" menu item
  // targets; `--commenting` is held by the host while that comment composer is
  // open. All read as the same even tint.
  ".cm-table-cell--selected, .cm-table-cell--hover, .cm-table-cell--commenting": {
    backgroundColor: "var(--cds-highlight, #d0e2ff)",
  },

  // Hover inserters (tablev2/tableV2HoverControls.ts). The wrapper keeps space above and a left
  // padding gutter; JS parks the two "+" circles in it — clear of the grid, so
  // they never clip at a corner or sit under the header.
  ".cm-table-wrap": {
    position: "relative",
    // Vertical spacing is PADDING, never margin — the same rule the headings and
    // lists above follow. CM6 measures a block widget's height from its border
    // box (margins excluded), so a margin here under-measures the table and
    // drifts every click below it down onto the next line. The same above and
    // below, and no less than the hover-"+" that stands in the space above.
    paddingTop: "max(1.5em, 1.5rem)",
    paddingBottom: "max(1.5em, 1.5rem)",
    paddingLeft: "2em",
  },

  // Two-step delete (tableArmed.ts). The first Backspace/Delete next to a table
  // parks the caret at its edge and arms it: the table gets a blue "selected"
  // outline, and a green line is drawn at the armed edge — Zettlr's "green line
  // cursor behind the table" cue, signalling the next press removes it. The
  // caret is hidden while arming (it renders on the blank line just past the
  // table, which reads as "the cursor never moved") by hiding the drawn cursor
  // layer.
  "&.cm-table-arming .cm-cursorLayer": {
    display: "none",
  },
  ".cm-table-armed .cm-table-widget": {
    outline: "0.125rem solid var(--cds-border-interactive, #0f62fe)",
    outlineOffset: "0.0625rem",
    position: "relative",
  },
  ".cm-table-wrap[data-armed-edge] .cm-table-widget::after": {
    content: "''",
    position: "absolute",
    left: "0",
    right: "0",
    height: "0.1875rem",
    background: "var(--cds-support-success, #24a148)",
    pointerEvents: "none",
  },
  ".cm-table-wrap[data-armed-edge=\"end\"] .cm-table-widget::after": {
    bottom: "-0.375rem",
  },
  ".cm-table-wrap[data-armed-edge=\"start\"] .cm-table-widget::after": {
    top: "-0.375rem",
  },
  ".cm-table-inserter": {
    position: "absolute",
    display: "none",
    alignItems: "center",
    justifyContent: "center",
    width: "1.25rem",
    height: "1.25rem",
    borderRadius: "50%",
    appearance: "none",
    border: "none",
    padding: "0",
    cursor: "pointer",
    zIndex: "3",
    // Subtle at rest (a neutral chip); the primary accent is the hover
    // affordance. The glyph is a centred SVG stroked with currentColor.
    background: "var(--cds-layer-accent-01, #e0e0e0)",
    color: "var(--cds-icon-secondary, #525252)",
    boxShadow: "0 0.0625rem 0.125rem rgba(0, 0, 0, 0.12)",
    transition: "background 80ms ease, color 80ms ease",
  },
  ".cm-table-inserter:hover": {
    background: "var(--cds-link-primary, #0f62fe)",
    color: "#ffffff",
  },
};
