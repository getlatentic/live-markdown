# The line-key machine

What a key does on every kind of line:

- Backspace, Delete, Enter, Tab, Shift-Tab;
- a typed marker (`# `, `## `, `- `, `1. `, `- [ ] `, `> `, ` ``` `);
- ArrowLeft, ArrowRight, word deletion, line deletion;
- the shortcuts for bold, italic, code, the three headings, the two lists and a quote;
- a paste of one line and of two, as plain text and as HTML;
- ArrowUp and ArrowDown, in a table of their own.

## Where the rules live

For Backspace, Delete, Enter, Tab, Shift-Tab and a typed marker, with a caret or a selection, the rule is a lookup:

1. `packages/core/src/codemirror/lineKeys/lineKey.ts` reads the state: the kind of the caret's line, the kind of the line beside it, and where the caret is.
2. `packages/core/src/codemirror/lineKeys/table.ts` names the action for that state and key.
3. `packages/core/src/codemirror/lineKeys/actions.ts` runs it.

To change what a key does, change a cell of the table. To add a behaviour, add an action and name it in a cell.

A cell can name two actions. The first runs if it applies, the second if it does not. One cell does: Backspace at the start of a list item makes the marker an indent (`markerToIndent`) where the text then still reads as part of the item above, and removes the marker (`removeMarker`) where it does not. Only the parser can tell, so the action asks it.

What the table does not hold:

- **Code blocks and tables.** `blockRule` leaves the key to their rules (`interaction-spec.md` §8.4, §12).
- **Keys that are not line keys.** Arrow keys, word deletion, the formatting shortcuts and paste are bound in `editingStack.ts`, each to one command. The explorer presses them in every state all the same, so the files below record them and the checks cover them.
- **The keys inside a table cell.** `tablev2/bridgeRules.ts` decides them from the cell and the caret's place in it. `table-keys.tsv` tabulates them.

The files below are the same rules seen from outside: every state the editor can be put in, and what the key did there.

| File | What it is |
| --- | --- |
| `line-keys.tsv` | One rule per state and key, with a document that shows it. Read off the editor. |
| `line-keys.uncovered.tsv` | Places a key leaves the caret that no rule starts from. |
| `vertical-keys.tsv` | ArrowUp and ArrowDown: the line each reaches. Made in WebKit, since it depends on where text is drawn. |
| `table-keys.tsv` | The keys inside a table: one rule per cell, caret place and key. |
| `seen-exceptions.tsv` | Edits that still show a hidden marker or lose text. One row per edit and document. Only to get shorter. |
| `LineKeysRules.tla` | The same rules as TLA+ data. Generated. |
| `InlineEdit.lean` | The proof of the edits of styled text: a change of the letters, a style put on or taken off ([inline core](../../../docs/inline-core.md)). Check it with `lean +leanprover/lean4:v4.36.0 InlineEdit.lean`. |
| `inline-edit.tsv` | What the proved definition answers, for `inline/model.test.ts`. Made with `--run` in the same command. |
| `inline-styles.tsv` | The same for a style put on, taken off, and split by one it crosses. Made with `styles` at the end of that command. |
| `BlockPrefix.lean` | The proof that a note's lines, written from their quotes and items, are read back in the same ones, that Enter in an item keeps every line below in it, that Backspace undoes that Enter, and that lines pasted in an item are read back where the paste puts them ([structure core](../../../docs/structure-core.md)). |
| `block-prefix.tsv` | How the proved reader and printer read and write 1752 notes, for `structure/prefixModel.test.ts`. Made with `--run`. |
| `block-enter.tsv` | What Enter makes of an item, by the proved definition. Made with `enter` at the end of that command. |
| `block-paste.tsv` | What a paste of three lines makes of an item, by the proved definition. Made with `paste` at the end of that command. |
| `LeafBlocks.lean` | The proof that paragraphs, headings, code blocks and tables are read back as the blocks they were written from, and that an edit from one block into another leaves every line it keeps in its block ([structure core](../../../docs/structure-core.md)). |
| `leaf-blocks.tsv` | How the proved reader reads 4096 notes, for `structure/leafModel.test.ts`. Made with `--run`. |
| `leaf-edits.tsv` | What 3072 edits across blocks make of a note, by the proved definition. Made with `edits` at the end of that command. |
| `DrawnBlocks.lean` | The proof that code, HTML, a formula and a line across the page are read as they were written when put between empty lines of a note, or right under text, and that putting one in, changing it or taking it out leaves every other block as it was. It holds where the text above leaves no code, comment or `$$` open, for lines without the prefix of a quote or an item. |
| `drawn-blocks.tsv` | What the proved reader draws of 20736 notes, for `core/drawnBlocksModel.test.ts`. Made with `--run`. |
| `FormText.lean` | The grammar of a form, and the proof that what is written from questions is read back as the same questions, that a change of one question leaves every other one as it was however the form was written, and that no line that is written ends the block. |
| `form-readings.tsv` | How the proved reader reads 13932 forms, for `form/formModel.test.ts`. Made with `--run`. |
| `form-writings.tsv` | How the proved writer writes 1170 questions. Made with `write` at the end of that command. |
| `form-changes.tsv` | What 22472 changes and removals make of a form. Made with `change` at the end of that command. |
| `LongLine.tla`, `LongLine.cfg`, `LongLineCrossed.cfg` | The model of drawing a very long line. Written by hand. |
| `LineKeys.tla`, `LineKeys.cfg` | The model and the properties TLC checks. Written by hand. |

## State

A state is the pair of lines at the caret and where the caret is in its line:

- the kind of the caret's line and of the line above it (below it, for Delete);
- the caret at the `start`, `middle` or `end` of the text, or `blank` on a line with no text;
- the caret in front of the text: at the line's `margin`, in its `indent`, or after its `marker`;
- a named place the kind of line does not tell: around bold, italic, struck text, code or a link, and inside a code block;
- `selection`, with the part of the line it covers, or `lines` when it starts on the line above. The row is then the line the selection starts on;
- `loose`, in a list with an empty line between two of its items.

A document in the table is written with `‸` at the caret, or `«…»` around the selection.

The parser decides each kind (`packages/core/src/codemirror/lineKeys/lineKind.ts`). An outcome names the lines the pair became, as written, and where the caret is among them.

## How the table is made

`packages/core/src/codemirror/lineKeys/explore.ts` builds every combination of line, line above, and surrounding document. It presses each key through the editor's own bindings (`editingStack.ts`, the list the component loads) and records the result.

`lineKeys.1.test.ts` to `lineKeys.5.test.ts` do this in parts that run side by side, each with its own keys, and check (`parts.ts`):

- **One outcome per state.** Two documents in the same state give the same outcome. A failure means a rule depends on something further away than the two lines.
- **The table.** The rules of the part's keys equal their rows in `line-keys.tsv`, and their records in `LineKeysRules.tla`. A change of behaviour shows as changed rows.
- **Closure.** A key leaves the caret only in a state the table covers. `line-keys.uncovered.tsv` lists the exceptions, and is empty.
- **Progress.** Every Backspace rule lowers (structure, length, caret position), in that order. Backspace held down therefore ends at the start of the document.
- **Arrow keys.** They edit nothing. A step undone by the other arrow and taken again ends in the same place.
- **Word deletion.** It adds no text.
- **Format shortcuts.** Pressed a second time, a shortcut that put markers in takes them out.
- **Code blocks.** No key pressed inside one removes a fence.
- **Styled text.** A deletion leaves no empty pair of markers.

`tablev2/bridgeRules.model.test.ts` checks the keys inside a table: they visit every cell in order and then leave the table, a step can be taken back, and no key joins two cells.

`lineKeys.browser.test.ts` presses every row for real in WebKit. Line deletion is bound on a Mac only, and is pressed there only. `verticalArrows.browser.test.ts` presses ArrowUp and ArrowDown and keeps `vertical-keys.tsv`. Both run in WebKit (`pnpm test:browser`): real key events and real typing must give the document the table records.

After a change that is meant:

```bash
pnpm --filter @latentic/live-markdown-core record:keys
```

Read the diff of `line-keys.tsv` before you commit it.

## The TLA+ model

`LineKeys.tla` reads the rules and checks, over every sequence of keys:

- the machine never reaches a state outside the table without leaving the model (`TypeOK`);
- each state has at most one rule per key (`Deterministic`);
- Backspace has a rule in every state (`BackspaceCovered`);
- Enter at the end of a line can be undone by Backspace, in at most two presses (`EnterUndone`). In a list it takes two: the first removes the new item's marker. For Enter in an item's text, `BlockPrefix.lean` proves the same for every note.

A rule's `next` is every covered state that reads as the lines the rule leaves. That is a superset of what the editor does, so a property that holds in the model holds in the editor.

Run it from `packages/core/model/`, with `tla2tools.jar` from the TLA+ releases in `.tools/` at the repo root:

```bash
java -cp ../../../.tools/tla2tools.jar tlc2.TLC -config LineKeys.cfg LineKeys.tla
```

Expect `Model checking completed. No error has been found.`. The run takes about two minutes, and CI makes it on every push (the `model` job).

The model holds the keys the table decides. The other keys are bound to one command each, and the checks above cover them one press at a time.

Code blocks and tables are outside this model; `LeafBlocks.lean` has the edits that cross them. Their keys have their own rules (`interaction-spec.md` §8.4, §12). Text written directly under a table is one more row of it, so the table's fixtures put an empty line between.

## Drawing a long line

`LongLine.tla` is about drawing, not about keys. CodeMirror draws a very long line in part, puts a placeholder where the rest goes, measures, and draws again. The model checks that this comes to rest for a line of 40 characters, with a hidden stretch anywhere in it and any first guess at its height, and that all of the line is drawn once at most. `LongLineCrossed.cfg` leaves out the rule that hidden text stops at the edge of the drawn part. TLC must then find a loop, and CI fails if it does not.

The model describes CodeMirror and the browser; it is not read off them. Two tests tie it to the code: `core/hiddenAtTheEdge.test.ts` puts the edge at every place of random lines, and `core/longLine.browser.test.ts` opens a long line in WebKit.

## A host's rules

A module outside this package can add rules for the line keys and name kinds of line (`lineKeys`, `lineKinds`). They are asked before the table, so they are not in `line-keys.tsv`. `checkLineKeys` (`check.ts`, exported as `@latentic/live-markdown/testing`) explores the editor with a host's modules mounted, with a line of each of the host's kinds among the editor's, and runs the same checks.

`host-example/` holds the table and the TLA+ rules of one such module, a definition list (`hostExample.ts`). CI runs TLC on them with the same `LineKeys.tla`.
