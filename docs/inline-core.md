# The inline core

Every edit of styled text (bold, italic, struck text, code, links,
highlights, wikilinks) works on the letters and what each style covers. One
printer writes the markers. The code is in
`packages/core/src/codemirror/inline/`.

## The model

The text `a **b *c***` is read as the letters `a b c`, with bold on the last
three and italic on the last one. No marker is in the model, so no edit can
cut one in half, leave one alone or put a letter inside one.

| Field    | What it holds                                                     |
| -------- | ----------------------------------------------------------------- |
| `text`   | The source of the block without the markers of its styles.        |
| `covers` | The styles, outer first, each with the range of `text` it is on. Two nest or do not meet. |
| `atoms`  | Parts a marker cannot stand in: an escape, an image, an address.  |

## An edit

1. `block.ts` finds the text the edit can change: a thousand characters to
   each side, up to the end of a line or a space, and the styles that reach
   past them, read whole. A stray marker further off in the same paragraph is
   not seen.
2. `read.ts` reads it from the syntax tree.
3. The edit changes letters and ranges.
4. `print.ts` writes the result as markdown.
5. `checked.ts` reads that back with the editor's own parser. The first way
   of writing it that has the same letters and styles is taken: as it is, with
   a backslash before the signs at the end of a style, with one before every
   sign, or with the signs outside the style. Where none does, the edit is
   not made: a style is never dropped to make it fit. A delete, which has to be
   made, may drop one. `styleLaws.test.ts` lists the toggles with no way.
6. Only the characters that differ are changed in the note.

| Module         | The edit                                                      |
| -------------- | ------------------------------------------------------------- |
| `edit.ts`      | Delete, cut, and text typed or pasted over a selection.        |
| `typed.ts`     | A letter typed in a format that was turned on.                |
| `break.ts`     | Enter and Shift-Enter.                                        |
| `restyle.ts`   | The bold, italic and code buttons.                            |
| `excerpt.ts`   | Copy, and a selection dragged to another place.               |

## What holds it to that

- **Laws.** `laws.test.ts` and the `*Laws.test.ts` files try every short note made of a few
  letters, spaces and markers, with every edit at every place. After each, the
  letters and their styles must be the ones the edit asked for.
- **A proof.** `packages/core/model/InlineEdit.lean` proves the step from old
  ranges to new ones for text of any length: letters beside the edit keep
  their styles, new letters have the right ones, and styles still nest. A
  style put on letters is on those and where it was before, one taken off is
  on none of them, and splitting one that crosses another moves no letter.
  `model.test.ts` holds the code to the proved definition's answers.
- **One printer.** `onePrinter.test.ts` fails when another file writes a
  marker of styled text.

The proof covers the ranges. That markdown says what the printer means is
checked at step 5 on every edit, since CommonMark's rules are the parser's.

## What is outside

The blocks around the text belong to the [structure core](structure-core.md).
An address in `<` and `>` and raw HTML are atoms: a selection that ends inside
one cuts it.

## Whole notes

`noteStyleLaws.test.ts` and `noteEditLaws.test.ts` run the buttons, Backspace, typing, a paste and Enter on
selections across every pair of blocks. They use none of the core to judge them:
each letter in a note is a different one, so the parser's tree and the drawn
page show what became of it.
