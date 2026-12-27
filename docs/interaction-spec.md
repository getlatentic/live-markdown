# Rich-editor interaction spec

The editor is a WYSIWYG surface over a markdown source of truth. Every
keystroke, click, and command is a **source edit**; the Lezer tree re-parses
and the decorations re-render. This spec defines what those edits must be at
every construct boundary — the semantics that regexes and ad-hoc position
math kept getting wrong (#61, #84, #88, #92, #94, #95).

Section numbers are stable and cited from code comments (`spec §8.2` etc.).
Sections 6–8 restore the numbering the cursor/click/delete modules were built
against; 9–10 are new. Block-level behaviors (lists, headings, quotes,
fences, tables, tasks) are specified executably in
`packages/core/src/codemirror/features/*.feature`; this document owns the **inline
constructs and boundary semantics**, enforced by
`packages/core/src/codemirror/decorations/interactionMatrix.test.ts`.

## §1 Architecture — the compiler pipeline

The editor is organized as a compiler whose program is the markdown source:

- **Front-end**: Lezer parses the source incrementally; the syntax tree is
  the ONLY semantic authority (I3). `lineStructure` and `resolveInner`
  ancestor walks are the query layer; no regex may decide what text *is*.
- **Middle**: commands are tree-queried, source-emitted transforms — they
  read node ranges (marker positions, construct extents) and emit minimal
  source edits whose re-parse yields the intended tree (`blockCommands`,
  `deleteNormalizer`, `flankingGuard`, `listContinuation`,
  `fenceAutoClose`). Edits of styled text work on letters and styles
  ([the inline core](inline-core.md)).
- **Back-end**: the decoration registry maps every node type to its visual
  treatment (`registry.ts` — audited for completeness against the parser's
  node set), rendered as CM decorations/widgets.

Conformance status of the remaining non-tree components (#61):
wikilinks still use a parallel regex scanner (→ `WikiLink` grammar node,
sub-task 2); table geometry keeps a hand-maintained coordinate map
(→ single `docPos ↔ (row, col, cellOffset)` source map, sub-task 3).

## §5 Invariants

- **I1 — No raw markers by side effect.** A rich-mode edit must never turn a
  rendered construct into literal marker text. If an insertion would
  invalidate a construct's own delimiters, the edit is re-sited or the
  construct re-emitted in valid form. Raw markdown appears only when the
  user asks for it (RAW mode) or types markers deliberately.
- **I2 — Visually identical states behave identically.** Two caret positions
  that render at the same visual spot (either side of a hidden marker) must
  not produce different outcomes for the same key. Where the grammar forces
  a difference, one position is canonical (§6.4).
- **I3 — The grammar decides structure.** What a line or span *is* comes
  from the syntax tree (`lineStructure`, `resolveInner`), never from a regex
  over the text. (#61)
- **I4 — Source edits are minimal.** Prefer the smallest source change that
  satisfies I1 (re-site one char) over rewriting the construct.

## §6 Caret & motion

- **6.1** The caret never rests strictly inside a hidden marker range.
- **6.2** All ranges reported to hosts are UTF-8 byte offsets
  (`byteOffset.ts`); editor-internal positions are CM char offsets.
- **6.3** Arrow motion steps between *visible* positions: one visible
  grapheme per press, hopping whole hidden ranges and whole atomic blocks
  (tables) in a single step (`visiblePosition.ts`, `cursorModel.ts`).
- **6.4** *(open decision)* Boundary canonicalization: at a construct's
  content end, the inside position (before the closing marker) and the
  outside position (after it) render identically but type differently
  (extend vs. plain — I2 tension). Candidate rule, Word-convention: cursor
  placement normalizes to the **inside** position (sticky end), and typing
  plain text after a trailing construct is reached by →/End (which stays
  outside) or by toggling the format off. Not yet implemented; tracked with
  the toolbar-pressed-state implications in the conformance matrix.
- **6.5** A caret never rests in front of a line's hidden marker: a key, a
  click or a move between lines that would leave it there leaves it at the
  line's text (`lineStartCaret.ts`). Home at the text stays; a step back goes
  to the line above. A selection keeps its ends.
  Whole lines pasted there go above a line that has text. The rule gives way where the
  marker is what the reader edits: in source mode, and in an ordered number
  opened by a click.

## §7 Pointer

- **7.1** Clicks land on visible positions; hidden ranges render at zero
  width, so a click cannot target them. A click past the end of a line lands
  after any trailing hidden markers (the outside boundary — see §6.4).
- **7.2** Cmd/Ctrl-click on a link or wikilink follows it (`clickModel.ts`).
- **7.3** Right-click expands to the word under the pointer when no
  selection covers it, so the comment bubble has a target.
- **7.4** *(rule; #90 open against it)* Drag selection endpoints may snap
  outward over hidden markers, but never to positions the pointer did not
  cross — a drag over mid-line words must not flash or commit a whole-line
  selection because an intermediate sample touched the line's hidden prefix
  or crossed the line's vertical edge.

- **7.5** Selection across a block's boundary. Deleting, cutting, typing
  over, pasting over or pressing Enter over a selection with an end in a
  code block leaves each block what the selection leaves of it: the first
  keeps the text in front, with what is typed after it, the last keeps the
  text behind, and the blocks between go. Text and code never join. A code
  block keeps both fences until all of it goes, and an item whose marker is
  in the selection keeps the marker on the first line it has left. An empty
  line goes between two blocks that would read as one. A table goes whole or
  not at all.

## §8 Deletion

- **8.1** The unit of deletion is the **visible grapheme** adjacent to the
  caret — computed by skipping hidden ranges (`visibleCharBefore/After`),
  never folding a marker into the range. Holds from BOTH sides of a hidden
  marker (I2). (#88/#92)
- **8.2** Backspace at the visible start of a line joins lines: it removes
  the newline plus the line's **block prefix** (list/heading/quote marker),
  keeping inline content and its hidden markers intact. Mirror for Delete at
  a visible line end.
- **8.2a** When nothing visible stands between the caret and the line's own
  marker (checkbox, bullet, number, hashes — wherever the caret sits among
  hidden ranges, I2), Backspace acts on that marker, never nibbling it
  character by character; its trailing space is part of its atomic range at
  any nesting depth. A list item with no item above to stay in, and a heading
  on the first line, lose the marker in place and become plain text. The
  other cases are 8.2b–8.2d (`lineStartBackspace.ts`). A quote mark or a
  heading's hashes after a list marker (`- > a`, `- # a`) go first, whole,
  and the item stays; Delete that joins such a line takes every marker.
- **8.3** A deletion that empties a styled span removes the whole construct
  — markers included — never leaving `****` husks. A selection that cuts
  through a span leaves the rest of it styled. Two spans of a kind
  that meet become one, so Backspace undoes Enter. Delete, cut, and text typed
  or pasted over a selection all follow this (`inline/edit.ts`), and
  the new text takes the style the selection starts in. Copied or dragged
  elsewhere, a part of a span keeps its style (`inline/excerpt.ts`).
- **8.2b** A heading below an empty line: Backspace at its start removes the
  empty line and the heading stays a heading (Word/Docs convention).
- **8.2c** A heading below a line with text joins that line in one press and
  takes its style (LibreOffice/ProseMirror/Lexical convention). Below a code
  block or a table the caret parks beside the block (§12.2, §8.4).
- **8.2d** A list item below another keeps its place in the list: the marker
  becomes indentation as wide as the item's content column, so the line
  continues the item above (LibreOffice convention). The next press removes
  that indentation whole, on an empty item too, and the one after joins the
  lines. Where the indented line
  would not parse as part of an item, 8.2a applies.
- **8.2e** When a key takes an item's marker or empties the item (8.2a,
  8.2d, Enter on an empty item, Delete that joins an item onto the line
  above), the ordered items after it are numbered as the edited document
  reads them, by the rules of the structure core (`docs/structure-core.md`,
  Numbers): a list the edit puts right under paragraph text starts at 1,
  and a former item that would read as text takes 1 where that keeps it
  an item. An empty item that would read as text gets an empty line above
  it. To GitHub an item whose first line is empty
  is more of the paragraph text above it, so the first item with text
  after such a run starts the list, at 1, where the edit reaches that
  text. Where the edit would turn an item after it into code, the key does
  not take the marker.
- **8.6** Backspace, Delete, Enter, Tab, Shift-Tab and typed markers, with
  a caret or a selection, are decided in one place: `lineKeys/table.ts`
  names the action for each kind of line, line beside it and caret place.
  A key over a selection acts on the line the selection starts on: Enter
  splits there and the selection goes. The same rules, seen from outside, are tabulated in
  `packages/core/model/line-keys.tsv`: one row per kind of line, line above, caret place and
  key, read off the editor and checked on every test run (`packages/core/model/README.md`).
- **8.5** Word and line deletion (⌥⌫ ⌥⌦ ⌘⌫ ⌘⌦; Ctrl with Backspace/Delete
  off the Mac) follow 8.1 and 8.3 over a run of visible text
  (`groupDelete.ts`): hidden markers are never cut, a span left empty goes
  whole, and the run stops at the line's own marker, which stays. With
  nothing of the line left to take, the key acts as the plain one does.
- **8.4** Tables delete in two steps: first press parks the caret at the
  table's edge and arms it; the second press removes the whole block. The
  hidden `| … |` source is never partially edited.
- **8.7** The keys CodeMirror binds itself follow these rules
  (`wholeLineKeys.ts`). Shift-Backspace, Ctrl-H and Ctrl-D are Backspace and
  Delete; Cmd-] and Cmd-[ are Tab and Shift-Tab. Option-Up and Option-Down
  move a line of a paragraph or of code past the next one, and an item or any
  other block whole, with all that is in it (`structure/moveLines.ts`). An item
  stays in its list; the last sub-item goes into the next item. Nothing moves
  where a line would then read in another way. `wholeLineKeys.test.ts` fails
  for a key that leaves an edit to CodeMirror's own command.

## §9 Insertion

- **9.1** Typing a non-whitespace character at a construct's content edge
  extends the construct (types inside the markers).
- **9.2 — Flanking guard.** Whitespace (space, newline) typed at the content
  edge of a flanking-sensitive construct (bold, italic, strikethrough) lands
  **outside** its markers — `**Compose** ` — because CommonMark makes a
  whitespace-flanked delimiter literal (I1). Hops outward through nesting.
  Inline code is exempt: no flanking rule, edge spaces meaningful. (#94)
- **9.3** Enter in styled text. A break inside a paragraph or a quote leaves
  bold, italic, struck text, inline code and a link as they are: each may span
  a soft line break. A break that starts a new block (a list item, or the line
  after a heading) closes the markers on the first line and opens them again
  on the next, so both halves keep the style. At the edge of the text, the
  break goes outside the markers (I1). Shift-Enter follows the same rule
  (`inline/break.ts`). A highlight and a wikilink end with their
  line, so any break closes them. Each half of `[[note]]` still links to the
  note: `[[note|no]]` and `[[note|te]]`. Table cells are one line (the cell
  editor filters breaks).
- **9.4** Splitting a list/task item at its content start yields a valid
  empty item above (task: `- [ ] ` with its space — the grammar's minimal
  parseable spelling) and moves the content down with its marker and state.
  (#95)
- **9.5** A just-typed fence auto-closes on Enter with the caret inside;
  content below is released, not swallowed. (#91)
- **9.6** In-cell edits escape what the cell grammar requires (`\|`), and
  fence wrapping sizes its markers past the content's longest run (#85).
- **9.7** A format toggle with nothing selected acts at the line's text, never
  in front of its marker, and leaves the note as it is: the markers are
  written with the first letter typed. The format stays on, through spaces and
  signs, until it is toggled again or the caret goes elsewhere. A space stays
  outside the markers until a letter follows it (9.2). Source mode writes the
  markers at once (`format/typingFormat.ts`).
- **9.8** A format toggle with a selection acts on the selected letters. When
  all of them have the format it comes off them, and stays on the rest of the
  word or sentence. When some do not, all of them get it, as in Word, Docs and
  Notion (`inline/restyle.ts`).
- **9.9** Text typed or pasted at the edge of a drawn block (a formula, a
  diagram, a table) goes on lines of its own, in the block's item or quote.
  Under a table an empty line stays between them, unless the text starts with
  a pipe: that is one more row (`interaction/blockEdgeTyping.ts`).
- **9.10** While cells of a table are selected by a drag or from the menu, the
  table has the focus, and nothing happens at the caret in the text. Formats go
  on or off each selected cell. Backspace, Delete and a cut empty the cells,
  unless the table would lose a row or column by it. A typed letter replaces
  the first cell's text; Enter, Tab and the arrows go into it. Escape lets the
  cells go. Commands for lines do nothing (`tablev2/selectedCellKeys.ts`).

- **9.11** Text from an input method is in the page before the editor sees it.
  When it starts, the selection leaves as Delete takes it, and beside a drawn
  block a line opens for it (`interaction/composition.ts`).
- **9.12** A line across the page (`---`) keeps to its own line. Text typed or
  dropped in front of it gets a line and an empty one under it; behind it, a
  line below, unless it makes the rule longer. Backspace and Delete against it
  move the caret onto it, and there they remove it (`interaction/ruleKeys.ts`).
- **9.13** A block button acts on the lines of the selection that have text. It
  skips code, rules, tables and formulas, and an empty line unless the caret is
  on it. A style that goes over the edge of those lines ends there and starts
  again after them (`format/lineCommand.ts`). The lines in an item go with its
  marker: they keep their place under its text when another marker is wider or
  narrower, move out when it goes (`structure/itemLines.ts`), and get or lose a
  quote with it (`format/quoteCommand.ts`). The quote button takes text out of
  the quote right around it, with the item it is in there.
- **9.14** What is under an edit reads as it did: in the items it was in, code
  as code and text as text. Where the edit took the marker, the item's indent or
  the empty line that said so, the lines under it are written for the place they
  have now (`structure/contentsKept.ts`). A pasted item takes in text already
  indented for it, so that an item cut and pasted back has its lines again.

## §10 Conformance

`actions/actions.ts` names every action that changes a note, with what it may
take, put in, move and restyle. `everyAction.*.test.ts` performs each one at
every caret and selection of every small note (`actions/notes.ts`) and holds it
to `actions/laws.ts`: no words lost or added, no marker shown, no other line
changed, and undo gives the note back. `generatedNotes.*.test.ts` does the same
on notes nobody picked: every way to put up to three blocks in and under each
other, and a share of those of four (`actions/nested.ts`). `actions.test.ts` fails for an edit name
or a bound key that the list leaves out, and for a kind of line no note has.

`interactionMatrix.test.ts` enumerates construct × position × operation
cells and asserts the rules above. Cells whose current behavior diverges
from an accepted rule are tracked as issues and marked `it.fails` — the test
flips red the moment a fix lands, forcing the marker's removal. Open
decisions (§6.4) are characterized, not asserted.

## §11 Tables

Block-level table behavior is specified executably in
`features/table.feature`; the machinery has its own suites
(`tableGeometry`, `tableCellNav`, `tableCellSubview`, `tableSelection`,
`tableEditCommands`). The interaction rules that govern them here:

- **11.1** A table is one atomic block in the main editor: the caret never
  enters the hidden `| … |` source; arrows step over the whole grid (§6.3)
  and deletion is the two-step arm-then-remove (§8.4).
- **11.2** Cell editing happens in a per-cell subview holding the cell's
  UNESCAPED text; commits re-escape (`\|`) so a typed pipe can't shift
  columns (§9.6). Cells are single-line by transaction filter; Tab/arrow
  navigation at cell edges moves between cells (`tableCellNav`).
- **11.3** Structural edits (insert/delete row/column, header toggles) go
  through the table model, never through positional string surgery — the
  coordinate map consolidation is #61 sub-task 3.

## §12 Block boundaries (fenced code)

The fence lines are STRUCTURE, not text: no character-level edit may merge
a fence line with its neighbors — that corrupts the pair and re-pairs the
opener with a later fence, swallowing unrelated content (I1).

- **12.1 Solid walls from inside.** Backspace at the first content line's
  start and Delete at the last content line's end are no-ops. Exception:
  when the block has no content (or only empty content), the edit deletes
  the WHOLE block — markers included — like an empty styled span (§8.3).
- **12.2 Two-step approach from outside.** Backspace at the visible start
  of the line after a block parks the caret at the block's content end
  (first press) rather than joining text onto the closing fence; Delete at
  the end of the line before a block parks at the content start. An empty
  block is deleted whole instead of parked into.
- **12.3 Empty line above.** Backspace on an empty line directly above a
  block removes that line — the block visually moves up. (Plain line-join;
  already conformant.)
- **12.4 Auto-close is grammar-positioned.** The keystroke completing a
  fence opener at a line's CONTENT start (per `lineStructure` — top level,
  inside a list item, inside a quote) inserts the matching closer at the
  same content column plus an empty content line, and the caret lands ON
  the content line: the first visible row of a new block accepts code
  immediately. Typing before the third backtick supplies the language;
  the info string renders visibly (a small tag on the opener row), never
  as invisible text.
- **12.5 Enter on the opener of a closed block** whose first content line
  is empty moves the caret onto that line instead of inserting another.
- **12.6 Exit.** Enter on the block's empty last content line exits below
  the closing fence (§9.5).
- **12.7 Typing on the closing line re-sites.** A closing fence carries no
  info string in CommonMark — any trailing text stops it closing and the
  block re-opens over everything below. A keystroke landing on the closer
  line therefore goes to a fresh content line before the closer (the intent
  of typing on the block's last row is code at the end of the block). The
  opener line stays typeable: text there is the language tag, rendered as a
  visibly distinct chip (§12.4).
- **12.7 Fence rows re-site typing.** On a CLOSED block, characters typed on
  the closing line land on a fresh content line before the closer (trailing
  text would stop it closing and swallow the document below), and characters
  typed on the opener line land at the first content line's start — the
  block's first gray row means "code" to users, not the language tag. An
  UNCLOSED opener still types in place (the language flow for a pasted
  fence); editing an existing tag is a RAW-mode operation. This also closes
  the old gap where lengthening a closed opener re-opened the block.
- **12.7a Code holds any fence.** An edit that puts a line in the code which
  would close the block (typed, pasted, or left by a deletion) lengthens the
  block's own two fences.
- **12.8 Tab indents in code.** Inside a block's content, Tab inserts an
  indent unit and Shift-Tab removes leading indent — never focus
  navigation. Outside code both decline (lists keep `listIndent`,
  accessibility keeps the default).
- **12.9 Marker rows refuse the caret.** On a CLOSED block with content, the
  caret never rests on the opener/closer lines: clicks land on the nearest
  content edge (opener → first content start, closer → last content end),
  forward motion crosses into content or out below the block, backward
  motion exits above or back to content. Unclosed openers keep the caret
  (language typing); no-content blocks are exempt (§12.7 covers typing).
  Range selections and multi-cursor are untouched.

Open: the same wall/park rules for other multi-line atomic objects
(tables already conform via §8.4 two-step; HTML blocks unaudited).
