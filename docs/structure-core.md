# The structure core

The keys that change a document's blocks work on a model of the lines
they touch. One printer writes the model back as markdown. Enter and
Backspace in a list item run on it; the other line keys move over one at
a time.

The code is in `packages/core/src/codemirror/structure/`.

## Why a model

The prefix of a line, the numbers of a list, the indent of an item's
lines and the `>` of a quote all depend on each other. An edit to the
source has to repair each of them for every other. An operation on the
model changes only containers and text, and the printer derives the rest.

`pnpm survey:reading` measures the difference. It presses keys in 6000
generated documents and counts the lines whose CommonMark reading changes
outside the lines the key acts on. Both columns use the same checker:

| Key        | fffb208 | Enter and Backspace on the core |
| ---------- | ------- | ------------------------------- |
| Backspace  | 66      | 35                              |
| Enter      | 47      | 39                              |
| Delete     | 21      | 21                              |
| Shift-Tab  | 8       | 8                               |
| Tab        | 2       | 2                               |
| All        | 144     | 105                             |

`pnpm test:reading` runs the same check as a test and stops at the first
change.

## The model

A region is a run of whole lines of the document. `model.ts` holds the
types.

| Field                | What it holds                                                    |
| -------------------- | ---------------------------------------------------------------- |
| `containers`         | The quotes and list items the line stands in, outermost first.   |
| `marks`              | The items whose marker is on this line.                          |
| `text`               | What follows the prefix of the containers the line writes.       |
| `written`            | How many containers the line writes a prefix for. Fewer is lazy. |
| `continuesParagraph` | The line continues a paragraph that starts above it.             |
| `leaf`               | The block the line is part of, or `blank`.                       |
| `origin`             | Which line of the region it was read as, or null for a new line. |
| `source`             | The line as it was read, or null for a line to write again.      |

An item knows its list, its indent, its marker and the spaces after the
marker. A list knows whether it is ordered, its items in the region in
order, and whether items of it stand above the region.

## Reading

`read.ts` reads a region. The syntax tree gives each line its containers
and its marks. The text gives the spelling of each prefix. An item whose
marker stands above the region is read from its marker's line alone, so
a line reads the same in any region around it. A tab in front of the text stands for
the columns up to the next stop of four. The reader counts it in columns,
so a tab can give part of its columns to a quote and the rest to an item.

## Operations

An operation changes containers and text. It never writes a prefix or a
number.

| Module               | Operation                                                       |
| -------------------- | --------------------------------------------------------------- |
| `splitItem.ts`       | Split an item at a place in its text. The new item follows it in its list and takes the rest of its lines. An empty new item goes after them instead where they start after an empty line. |
| `splitQuote.ts`      | Enter on a line whose innermost container is a quote inside an item: the quote goes on in the item on a new line. An empty line of that quote leaves it. |
| `pastedRows.ts`      | Place pasted lines. An item at the paste's margin follows the item it lands in, with that list's marker. Every other line keeps its own quotes and items, inside the ones it lands in. |
| `startsParagraph.ts` | Make a continuation line start a paragraph, escaping text that would read as another block. |

`enterInItem.ts` composes them for Enter. It deletes the selection on the
model: the text before it joins the text after it, and the lines between
go. Every other line keeps its containers, so it keeps its column. Then it
splits, prints and settles. `backspaceAtItem.ts` is Backspace at an item's text: its
marker goes, or turns into spaces as wide, and the result settles.

`pasteLines.ts` is a paste. It reads the pasted text as a note of its own. The
first line gives its text to the line at the caret and leaves its marker or
hashes behind. A block that cannot join a line, as a code block, goes on lines
of its own. Whole lines pasted in front of a line's text go above it. The
parser reads the result, and the text goes in as it is where a pasted line
would be read in other containers. So does a paste in code, in a table and
with Paste as plain text. A marker in plain text pasted in a sentence, as the
`>` of `> 100 ms`, is text. A heading or an item from a web page, or copied here
with its marker, is known to be one, and only its text joins the sentence.
Blocks pasted over whole blocks replace them, markers and all
(`pasteOverBlocks.ts`).

What was cut, pasted back where it was, undoes the cut
(`clipboard/lastCut.ts`). A copy of several lines says where it started, beside
its text (`clipboard/copiedFrom.ts`): at the start of a line, or behind markers
it does not hold. Pasted behind the same markers, or as whole lines above a
line, the text goes in as it is written. Elsewhere the lines are read with those
markers in front and without the indent they had.

## The window

A key reads a window of lines (`window.ts`): its own lines, the rest of
the items marked on them, and the line with text on each side. An edit
can reach further. The items after a new one count on, and a paragraph
can take in the lines after it. When the edit changes the line at the
window's edge or the line past it, the window grows on that side and the
key runs again. It grows to the end of the list that line is in, or
doubles where that is less. It grows the same way where numbering
depends on items above the window, or changes items below it: an
ordered list that goes on past the window changed a number, lost items
or took another list's. The work follows what the edit changes,
not the size of the document.

## Settling

Every edit of the core ends in `settle.ts`. The parser, not the edit,
says what the edited lines are. Settling runs these steps:

1. Snapshot the items of the region before the edit, keyed by where each
   marker stands.
2. Apply the edit. Map each marker through it. A marker the edit deletes
   is gone.
3. Escape a marker on a line that read as text and would now start an
   item (`textStaysText.ts`).
4. Restore the former items that now read as text (`formerItems.ts`).
   The number becomes 1, or the marker comes in to three columns, or
   both, the first that makes an item again in that order. An empty item
   under paragraph text takes the change that only inserts.
5. Read the region again and number its ordered lists.
6. Print it. Each line changes only the characters that differ, so a
   marker maps through the change.
7. Check the result (`keepsReading.ts`). Every line the key does not act
   on keeps its text, its kind of block, its quotes and its depth. An item
   stays an item of the same kind of list. Where the key deletes a
   selection first, a line may instead read as the deletion alone leaves
   it. Otherwise the key does nothing.

`listNumbersAfter.ts` settles edits made outside the core the same way:
a deletion across lines of a list, and the item Enter opens above another.
It skips step 3, so text the edit makes an item stays one, and checks
against the document the plain edit leaves. Where the check fails, the
plain edit stands.

`keepsReading.ts` maps the ends of the region's lines with `mapSorted.ts`
in one pass. `mapPos` walks the change set from its start on every call,
which costs the square of a long region.

## Numbers

Spec §8.2e. `numbers.ts` numbers against the snapshot:

- An item that counted on from the item before it counts on from the item
  before it now.
- An item that was first in its list, or that joined another list from a
  place where it counted on or repeated, takes that list's way.
- A list repeats when its first two items share a number, as `1. 1.`,
  read from the tree wherever they stand. A new item repeats the number
  before it in a list that repeats and counts on in one that counts.
- An item that repeated the number of the item before it repeats it still
  where that item, or a new one, stands before it. Any other item
  keeps its number.
- The first item of a list whose first items went takes the list's start.
- A list that the edit puts right under paragraph text starts at 1. GitHub
  reads any other number there as more of the text, and an empty item
  too, so the empty items at its start take 1 as well.
- A list writes its numbers as its first item does: `007.` gives the
  others three digits. An item whose number stays keeps how it is written.
- A number of another width keeps the text in its column on an item with
  further lines: the spaces after the marker take up the difference, in
  the list's width or else the number's own. Where they cannot, the text
  and the further lines move.

## Printing

`print.ts` writes each line from its containers. A line whose prefix the
edit leaves keeps it as written, tabs and a `>` with no space included.
Otherwise a quote writes `> `. An
item writes its indent, marker and padding on its marker line, and spaces
as wide as itself on its other lines. An empty line writes no trailing
space, except an item: `- ` keeps the space after its marker, since a bare
`-` is drawn as text until a space follows it. An item the user left bare
stays so when only its number changes.

A line whose containers, marks and text are as they were read keeps its
source byte for byte (spec I4), so the user's spacing and numbering style
survive. Each line is written over the line it was read as. A line an
operation made goes in after the line before it.

## What is proved

`packages/core/model/BlockPrefix.lean` holds CommonMark's rules for the
prefix of a line and proves these, for lists and quotes of any depth
and notes of any length:

- **`reads_note`.** Lines written from their quotes and items are read back
  in the same quotes and items. Each line has to be one that can stand under
  the lines above it (`Fits`): a line that leaves an item under a paragraph
  needs an empty line first or a marker of its own, and a number other than
  1 starts no list there.
- **`enter_reads`.** After Enter in an item's text, the new item is in the
  same list and every line below stands in the containers it stood in, also
  where the new marker is wider, as from `9.` to `10.`.
- **`backspace_undoes_enter`.** Joining the new item back gives every line as
  it was.
- **`paste_reads`.** Lines pasted at the end of an item's text are read back
  in the containers `pasted` gives them: its items in the same list, its other
  lines inside the item or after the list.

`packages/core/model/LeafBlocks.lean` takes the lines inside those prefixes:

- **`reads_above`.** How the lines above a line read does not depend on what
  follows it. A lookup in a note not parsed yet therefore parses up to the next
  top-level block and no further (`core/treeAt.ts`).
- **`reads_blocks`.** Paragraphs, headings, code blocks and tables, with any
  number of empty lines between them, are read back as the same blocks. An
  empty line has to stand only where `needsGap` says so.
- **`fence_holds`.** Fences longer than any run of backticks that starts a
  line of the code hold that code, whatever it is.
- **`edit_keeps`, `edit_across_code`.** After an edit from inside one block to
  inside a later one, every line it keeps is in the block it was in. With a
  code block at both ends that needs no condition on the code, the selection
  or the text typed.

`prefixModel.test.ts` holds the editor to the proved definitions: its parser
reads the notes of `block-prefix.tsv` as the proved reader does, its printer
writes the same lines, its Enter gives the notes of `block-enter.tsv`, and its
paste those of `block-paste.tsv`. In an ordered list the editor's grammar reads
`2. b` under a line of text as an item, where CommonMark reads text; the paste
escapes that marker.
`enterInItem.browser.test.ts` presses that Enter for real.

`leafModel.test.ts` holds the editor to the second file: its parser reads the
4096 notes of `leaf-blocks.tsv` as the proved reader does, and its keys make
the 3072 edits of `leaf-edits.tsv`. `replaceAcross.test.ts` adds the blocks
the proof leaves out, in quotes and lists.

Outside the proof: HTML blocks, code marked by its indent, `~~~` fences, a
selection that ends inside a table, text that is drawn as a rule (`- - -`), empty items, a list's numbers after a change, and lines spelled
with tabs. The parser checks those after every edit (`settle.ts`).

## Moving keys over

A key moves when it passes the line-key model (`model/line-keys.tsv`),
the existing tests and `pnpm test:reading`. Its old repair code is
deleted in the same change.
