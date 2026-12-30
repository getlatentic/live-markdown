# Changelog

## [Unreleased]

## [0.10.0] - 2026-12-30

### Added

- **Forms.** A closed ```` ```form ```` fence is drawn as a form to fill in: short
  and long answers, one of several choices, tick boxes, numbers and dates. The
  questions can be changed in place. The answers are kept in the fence as plain
  text. `blockCommands.insertForm` puts one in, and `readForm` reads its text.
  A question can have a limit, as in `Summary (long answer, max 200 words):`.
  The words or characters are counted under the answer, which is never cut.
- **Formulas can be put in and changed without typing `$`.** `putFormula` puts
  LaTeX in the text or on its own line, only where it reads as a formula.
  `formulaEditing` opens a formula in a panel of the host's: a click selects it,
  and a double-click or Enter opens it.
- **HTML over several lines is drawn**, and can be put in and changed. A click
  selects it, and a double-click, Enter or its Edit button opens it.
  `openHtmlFacet` gives it a panel of the host's, `putHtml` puts it in the note,
  and `htmlProblem` says why HTML can not be drawn. Scripts are left out. It
  takes the look of the note, whatever the page does to plain tags.
- **`insertDivider` and `insertDiagram`** are block commands beside `insertTable`.

### Changed

- **Tables have thin lines between their rows**, and no box or grey header, as
  tables written in HTML have.

### Fixed

- **A diagram in a quote stays drawn** while text is typed above it.
- **A click on a selected picture or drawing** reaches it. The tint of the
  selection took the click.
- **A heading, list or quote button on a styled line of a quote** keeps the
  marks of the quote's next lines. They could go into the code or the link.
- **Typing in a form** goes on when a host sets text both above and below it.
- **A heading or list button inside code that goes on over several lines** makes
  that line one. It could fail, or show the code's backticks.
- **A block put in while the caret is in HTML** goes below the HTML. In a
  comment with no end, where nothing would be drawn, none goes in.
- **A line of `$$` in HTML is part of the HTML.** It paired with the next
  formula, which was drawn over the text between.
- **Commands leave a read-only editor's text as it is.** The block and the
  bold, italic and code commands changed it.
- **HTML can not be drawn over the text around it** by its styles.
- **A line that starts with `>` in an indented diagram** keeps its `>`.
- **A block put in below code or a comment with no end in a quote or a list
  item** goes under the quote or the list. It was refused.
- **A diagram in a list item or a quote** is drawn. It stayed as text.
- **A table put in with the caret in front of a formula** goes under the
  formula. It went between the lines of its source.
- **Enter over a selection from in front of a quote's mark**, in a list item,
  keeps the mark's indent. The mark could come into view.
- **Buttons while a table cell is typed in.** A block goes under the table; it
  went where the editor's hidden caret was. Headings, lists and quotes change
  nothing; they changed another line. `caretToEditor` and `typeAtCaret` are for
  a host with commands of its own.
- **Memory no longer grows as a large file is gone through** in the paged view.
  Each jump could leave a part of the file behind.
- **Undo in the paged view puts text back where it was**, after the user has
  moved on in the file. It went to another place in the file. The view goes back
  to the edit, and a refused edit is not undone.
- **The paged view holds no more than about 2.5 MB of text**, however much is
  pasted in, unless one part of the file can not be split. It keeps up to 4 MB
  of removed text for undo.
- **A caret on the first line the paged view holds** stays on that line when
  text is added above it.

## [0.9.0] - 2026-12-29

### Added

- **Several editors can show one text.** `SharedDocument` keeps an editor in step
  with a copy the host holds. Each editor shows what is typed in the others, and
  undoes only its own typing.

### Fixed

- **Text typed in a table cell is in the note when the host saves.** `flush()`
  left it out until the caret left the cell. A change of document from inside a
  cell lost it. It now goes in the note half a second after the last key too, so
  undo in the note may take more than one step for a cell.
- **Typing in a cell stays in that cell.** When rows were added above it by
  another edit, the text could go in another cell. When another edit leaves no
  way to tell which cell it was, the cell closes.
- **A line break typed in a cell is a space in the note.** It broke the table.
- **Cells of a read-only editor do not open for typing.**
- **A new text from the host changes only what differs,** so an open cell and
  the caret stay where they are.

## [0.8.6] - 2026-12-27

### Fixed

- **A list or heading button keeps what is in an item in it.** Making `1.` of a
  `-` left the paragraphs, code and items under it at the old indent, where they
  fell out of the item. They now move with the marker. When the marker goes they
  move out with it.
- **A list, heading or quote button works on text indented far in an item.** The
  new marker showed as text there. It now goes where the item's text starts.
- **The quote button takes a whole item.** It put `>` in front of the item's own
  line alone, and the items under it could show their hidden `-`.
- **What is under an edit stays what it was.** Typing, pasting, cutting,
  dropping or pressing Enter in or above an item could turn the paragraphs and
  code under it into other text, put them in another item, or show their hidden
  `>` or fences. They now keep their place and their kind.
- **Text typed in front of an indent goes behind it.** In front, it took the
  line out of its item, or made plain text of indented code.
- **An input method leaves a note as typing does.** Text it put over a selection
  in a quote or an item could move the lines under it.
- **Table, code block and Shift+Enter work inside quotes and items.** What they
  put in went to the start of the line, out of the quote or item around it.
- **The quote button takes off the quote around the text.** In a quote in a
  quoted item it took off the outer one, and the inner `>` showed. On the second
  line of a quote it left the text in the quote.
- **A list pasted in the second paragraph of an item is a list.** With another
  paragraph under it, its `-` showed.
- **A pasted code block that was indented in an item is still a code block.**
- **Backspace at the start of a long numbered list does less work.** Joining a
  line onto an empty item there read every item after it, though their numbers
  stayed the same. It now stops at the first number that does not change.
- **An item right under a line of text stays an item when its text goes.**
  Deleting, cutting or dragging away all of it showed the hidden `-` or `1.`,
  as an item with no text can not start there. It gets an empty line above it.
- **An empty item moves and copies alone.** Moved or copied next to text, it
  turned the text into part of the item, or showed its marker.
- **The caret stays with its text when an empty line is added.** Two letters
  typed between two tables went on two lines.
- **A `#` or `-` typed above a table is not copied under it.**
- **Typing over a `-` or `1.` alone on its line replaces it.** The marker
  stayed in front of the new text.
- **Backspace in front of a formula, and Delete behind one, move the caret.**
  They joined the text next to it onto the `$$`, and the formula was lost.
- **Text cut up to a list item leaves the item's marker out of the text.** With
  the line break selected too, `- a` cut in front of `- b` left `- - b`. Typing,
  pasting, dragging and Enter over such a selection are right as well.
- **A selection that cuts into a formula takes all of it.** One `$$` was left.
- **Text typed over lines of indented code is code.** It lost its indent, and in
  a quote the `>` of the line below showed.
- **Text put right above indented code gets an empty line under it.** The code
  became part of the text.
- **Lines pasted in indented code, or beside the fence of a code block, are
  code.**
- **A line broken in an address in `<…>` keeps no loose bracket.** The `<` and
  `>` go when what is left is no address.
- **The heading button leaves a text's own `#` signs in it.** `a ##` as a
  heading lost them. Turned off, a heading takes its closing signs with it.
- **The code button takes the backslashes out of escaped text.** In code they
  showed.
- **A selection in a table's header is copied and cut once.** In a list, the
  text of its last cell came twice.
- **The caret goes behind the last text of a pasted list.**
- **Empty lines of a quote show no `>` where they are dropped.**
- **Text pasted above a table or a formula keeps the empty lines at its end.**
- **Text that was code keeps its signs.** With the code button off, `# a`
  became a heading and `$x$` a formula.
- **A space typed at the end of a `<…>` address goes behind it.** The hidden
  brackets showed.
- **A heading joined to the line above leaves no hashes.** The closing ones of
  `# a #` stayed in the text.
- **A list or quote button right above a table keeps the table.** Its header
  went on in the item. An empty line now stands between them.
- **Enter does not cut a table apart.** With a selection that ended in one, its
  pipes showed.
- **Bold, italic and code leave a formula in the selection alone.**
- **The buttons work on a line with a formula in its text.**
- **The hidden hashes a heading can end in, as in `# Title #`, stay hidden.** A
  click at the end of the heading put the caret behind them, and a letter typed
  there, a paste or Delete made them text. The arrow keys pass them in one
  press, and Delete joins the line below. A list button on the heading, and
  deleting the last of its text, take them off.
- **A selection that ends between two markers of a line is edited as one that
  ends in front of its text.** Over `- [ ] a` the `[ ]` could stay as text.
- **Whole lines copied from indented code stay code.** Those that start with a
  `>` or a `-` became a quote or a list.
- **A numbered list counts on after an edit over several of its items.** Cut,
  typed over, replaced by a paste or a line break, or dragged away, they left a
  gap in the numbers under them. The numbered-list button counts on above
  indented text too, where it started at 1.
- **Text put on the line that opens a code block goes in the code.** Pasted,
  typed or dropped in front of a fence, it broke the block or landed above it.
  Several lines pasted right behind the fence made the first one its language.
- **The style, heading and task buttons leave an item's code block alone.** On
  its opening line they showed the fence.
- **A drawn line of HTML stays drawn.** Backspace or Delete joined it to the
  text beside it, and the tags showed. The key now moves the caret onto it, as
  at a line across the page. An empty line keeps it from the text under it.

## [0.8.5] - 2026-12-26

### Fixed

- **Items copied from inside a list stay items.** Copied from the text of a
  nested item, the items under it became text when pasted in another place. A
  copy now also says where it started, so several lines cut and pasted back, or
  pasted over themselves, leave the note as it was.
- **A copy of a whole line keeps its bold.** Copied from the start of the line,
  `- **a** b` lost its asterisks, and an item in a quote got its text twice.
- **A copy of an indented paragraph has its first line once.** Copied from the
  start of its line, as under a list item, the first line came out twice.
- **The first key in a long note does less work.** It parsed the whole note to
  answer about one line. It now parses the block the line is in.
- **A long list opens without being parsed to its end.** With a wrapped line of
  an item, or a rule the caret is in, on the first screen, drawing it parsed the
  whole list first.
- **A paste joins the list, quote or heading it lands in.** Pasting `- one` and
  `- two` at the end of `- word` wrote `- word- one` and put the second line
  outside a nested or quoted list. The first line now gives its text to the line
  at the caret, and the others become items of that list, numbered with it. A
  heading pasted in a heading leaves its hashes behind. A code block or a table
  goes on lines of its own, and lines copied from a quote stay at its depth.
  Paste as plain text still writes the text as it is.
- **A heading or an item pasted in a sentence leaves its marker behind.** Copied
  here with its hidden marker, or from a web page, it wrote `Hel# Otherlo`. In
  plain text from another app `# 5` or `> 100 ms` stays as it is.
- **A line copied with a triple click joins the sentence it is pasted in.** Its
  line break came along and split the sentence in two.
- **A drop lands as a paste does.** A bullet dragged into a sentence kept its
  `-` and split the sentence, and one dragged to the end of a list was stuck to
  the last item. Whole lines dropped at the end of a line now go under it, and
  a list keeps the number it starts at. A drop beside a table, formula or
  diagram goes on a line of its own.
- **A quick drag carries only the text that was selected.** When the mouse moved
  far before the drag began, the selection grew on the way and the text it had
  passed over was moved too.
- **Backspace leaves an emptied nested item in three presses.** The first takes
  the marker, the next the whole indentation, the last the line. It took the
  indentation one invisible space at a time, so the key looked slow.
- **Shift+Backspace, Ctrl+H and Ctrl+D delete as Backspace and Delete do.** They
  took one of a pair of hidden asterisks, and left a list's numbers as they were.
- **Option+Up and Option+Down move an item with all that is in it.** The list
  counts on, and a line that would read in another way stays where it is. With
  Shift they copy it.
- **CodeMirror's other keys keep to the note.** Cmd+] and Cmd+[ do what Tab and
  Shift+Tab do. Cmd+Enter starts the next line or item. Cmd+Shift+K and Ctrl+O
  number the list again. Ctrl+T swaps two letters and no marker. Cmd+/ comments
  code only, and writes no HTML around text.
- **A page pasted in a read-only note no longer changes it.**
- **Two lines pasted in bold keep both halves bold.** The markers of a style
  that goes over a line's end showed when lines were pasted, dropped, typed
  over or made into a list there. Enter had the same fault.
- **Text typed over whole lines leaves the next line alone.** The line under
  the selection joined the new text, or lost its bullet or its hashes.
- **Text from an input method replaces a selection as a typed letter does.** It
  left half of a pair of hidden markers.
- **A letter typed above a table, or beside a rule, gets a line of its own.**
- **Backspace and Delete no longer glue text to a rule.** `---` became text with
  the line beside it. The first press now takes the caret to the rule, and the
  next removes it. Text dropped beside a rule goes on its own line.
- **A line moved past another does not join the paragraph next to it.**
- **List, quote, heading, code and table buttons keep to the lines selected.**
  They added a marker to empty lines, rules and formulas, and split a table
  that was half selected. Numbered list counts on from the item above.
- **Text copied inside code or a link can be pasted over itself.** It came back
  with a second pair of backticks or brackets.
- **A line under a paragraph is not read as a link definition.** With
  `@lezer/common` older than 1.5.6, `[x]: /x` right under a paragraph could
  become one after a few edits. The package now asks for 1.5.6 or later.
- **A numbered line under a list item's text reads as GitHub reads it.** `3. x`
  indented right under `1. a` showed as a sub-list. It is text, unless its
  number is 1 or an empty line stands before it. Needs
  `@latentic/lezer-markdown` 1.0.1.

## [0.8.4] - 2026-12-26

### Changed

- **Bold, italic and code act on the letters you select.** With part of a bold
  word selected, the button took bold off the whole word. It now comes off the
  selected letters. A selection that is only partly bold becomes bold.

### Fixed

- **Bold, italic and code stay on while you type.** Turned on with nothing
  selected, bold ended at the first space, and italic inside bold showed the
  asterisks of both. The format now lasts until it is turned off or the caret
  moves, and the note does not change before something is typed.
- **A file keeps its line endings.** Saving a file with Windows line endings
  gave every line a Unix one, so Git showed all of it as changed; with front
  matter it was left with both. New lines get the ending most lines have, and in
  a mixed file the others keep theirs. Selection ranges count both characters.
- **A file that starts with a byte order mark reads like any other.** Some
  Windows programs write one. It kept a heading on the first line from showing
  as one, and front matter from being read. It is kept in the file.
- **A very long paragraph with links opens at once.** A line of 100 KB could
  freeze the page for 14 seconds in WebKit: where the drawn part of the line
  ended inside a link's hidden address, all of it was drawn, three times over.
- **A row of empty cells keeps its height.** It shrank to a thin strip.
- **Keys and buttons act on the selected cells of a table.** After a drag over
  cells they acted at the hidden caret: Backspace took a letter from the text
  elsewhere in the note. Bold, italic and code now go on each cell, Backspace,
  Delete and a cut empty the cells, and a letter replaces the first one's text.
- **Text at the edge of a table stays out of it.** With the caret at the end of
  a table, typed text became one more row and pasted text joined the last cell.
  It now goes on a line of its own. A note that is only a table can be typed in.
- **Bold turned on stays on when the caret is set to where it already is.** The
  next letter was typed without it.
- **A formula moves with the text in front of it.** On macOS it was drawn over
  the words before it when they grew wider.
- **Enter at the start of a list item leaves a bullet above it.** The empty
  item was saved as a bare `-`, which showed as a dash until a space was typed.
- **The heading and task buttons work on a quote or a heading in a list
  item.** On `- > text` they wrote `# > text` and `- [ ] > text`, where the
  marks showed as text.
- **Enter inside bold keeps both halves bold.** In a list item or a heading,
  Enter in the middle of bold, italic, struck text, inline code or a link left
  half of the markers on each line, so they showed as text. Each line now has
  its own. Backspace joins the two halves again, and so does deleting the text
  between two bold words. Highlights and wikilinks split the same way.
- **Removing part of a styled word keeps the rest styled.** A selection that
  started outside bold, a link or code and ended inside it, or the reverse,
  took one marker of the two when it was deleted, cut, typed over or pasted
  over, and the other showed as text. A selection dragged to another place
  takes its style along.
- **A dragged or copied piece of styled text is whole markdown.** Dropped into
  other styled text it broke the markers there, and the letter in both of two
  italics was copied as bold.
- **A reference link hides the name of its address.** `[text][name]` showed the
  `[name]`. Typing in `[text][]` keeps the link.
- **Text from an input method keeps its format when a key follows at once.**
  With bold on, a space or Enter right after a composed word left it plain.
- **Bold, italic and code with only a hidden marker selected no longer fail.**
  Shift and an arrow key at the edge of bold text selects its marker, which
  is not shown. The button then set an invalid selection.
- **Text put on the empty line under a table is a paragraph.** With no empty
  line between, Markdown reads it as one more row. Typing or pasting there now
  leaves an empty line. Text that starts with `|` is still a row.
- **Bold, italic and code leave a wikilink's target and a formula alone.** They
  wrote their markers inside. A wikilink cut at its edge still links to its
  note.
- **A selection with an end in a code block can be deleted, cut, typed over and
  pasted over.** Cutting one left a lone fence, which made code of the rest of
  the note, and the keys did nothing. The code block now keeps its fences and
  the code outside the selection, and the text around it keeps its own block.
- **Three backticks typed or pasted inside a code block stay code.** They ended
  the block, and the rest of the note turned into code.
- **Backspace undoes Enter in a list inside a quote in as many presses as
  outside one.** It took the hidden indent one space at a time.
- **Joining item 10 back onto item 9 moves the lines below it back too.** They
  stayed one column too far in.
- **Bold, italic and code go on each cell of a table that is selected.** The
  markers went across the cells.
- **A format that would cost a letter another one is not made.** Bold ends at a
  letter only behind a letter, so `[a](u)b` has no bold for the link alone.
- **Cutting a part of a formula or a footnote together with the text beside it
  takes all of it.** Its `$` or `]` stayed behind.
- **The caret stays out of a link's title on the next line.** A letter typed
  there broke the link.
- **Enter in a heading with closing hashes leaves none on the new line.**
  `# Title #` split in two showed the last `#` as text.
- **Shift-Enter at the edge of styled text breaks outside its markers.** It
  put them on two lines, where they showed as text.
- **The arrow keys pass the end of a link in one step.** They stopped inside
  its hidden address, where a letter typed changed the address unseen.
- **The space around a table is the same above and below, and a click in it
  works.** The space above was five times the one below, and a click in it did
  nothing. It now puts the caret on the line beside the table.
- **A heading inside a list item keeps its hashes together.** Backspace in
  front of `- # Head` took the hidden `#` signs one at a time, and Delete from
  the line above left them in the text. Enter there left the heading behind
  as plain text, the heading buttons wrote a second marker, and bold wrapped
  the hashes.
- **The code block button works on deeply indented code.** With two tabs or
  eight spaces the fences were indented as far as the code, so they showed as
  text.
- **Right and Delete at the start of a marked line act on its text.** In front
  of `> # Head` they stopped behind the hidden `#`, so typing or deleting
  there turned the heading into text.
- **Text joined onto a heading with nothing in it stays its text.** Delete at
  the end of a bare `#` gave `#text`, which is no heading. It now adds the
  space.
- **The code block button leaves the caret in the code.** In a quote or a list
  item it was in front of the `>` or the indent, so typing broke the fence.
- **Taking a blank line out of code in a list or a quote keeps the code.** The
  line below lost its indent or its `>` and left the code block.
- **The code block button fences a selection that runs out of a list or a quote
  as one block.** The closing fence opened a second block around the text below.
- **Cmd-Left, Home and a click at the left edge go to the line's text.** They
  put the caret in front of the hidden `#`, `-` or `>`, so the next letter
  turned the heading, list item or quote into plain text. The same goes for a
  letter typed as a note opens.
- **Whole lines pasted at the start of a line's text go above it.** The first
  one landed behind the marker, and the line lost its own.
- **Bold, italic and code go behind a line's marker.** With the caret in front
  of an empty `- `, they gave `****- ` and the bullet became text. Turning a
  code block off left the caret there.
- **Bold, italic and code show no markers before you type.** With nothing
  selected the asterisks showed, or a rule was drawn where they filled a line.
  They are hidden now, and go when the caret leaves without typing.
- **A click beside a list item no longer selects its hidden marker.** It did
  when the pointer moved a little during the click.
- **Enter confirms a list number opened with a click.** It split the item.
- **Source mode treats a line's markers as text.** Left stepped over a visible
  `- `, typing over a selected `# Head` left the `#` behind, and Backspace
  after a `# ` took the marker and the line break with it.

## [0.8.3] - 2026-12-24

### Fixed

- **Text typed at the edge of a formula or a diagram lands there in Safari and
  Mac apps.** It came out after the block, joined to the next line, so the
  0.8.2 fix for block edges did nothing in WebKit.

## [0.8.2] - 2026-12-23

### Fixed

- **Arrowing onto a heading inside a list keeps it.** The caret stopped
  between the two markers, and typing there broke the heading.
- **Typing at the edge of a formula or a diagram keeps it.** After an arrow or
  a delete left the caret there, the text joined the `$$` or fence line and
  broke the block. It now goes on a line of its own.
- **Arrowing into a code block or diagram inside a list or a quote keeps it.**
  The caret landed in front of the indent or `>`, so typing there broke the
  block.
- **Bold on a selected list item, task, heading or quote line bolds its text.**
  The markers went inside the bold (`**- one two**`), so the line stopped being
  an item or a heading.
- **Bold, italic and code toggle the same way whichever way the text was
  selected.**

## [0.8.1] - 2026-12-22

### Fixed

- **A table asked for on an empty list item takes its place.** The empty
  bullet, number or task stayed behind above the table.
- **A table inserted under a list or a quote is a table.** On the empty line
  there it was read as more of the item above and showed as `| Header |` text.
  It now has a blank line on each side that has text, and one asked for inside
  a code block goes below the block.
- **The image menu is styled.** It was added to the page body, outside the
  editor's theme, and drew as bare buttons.
- **A selected title stays a title when it is typed over or deleted.** A
  selection that starts in front of a line's hidden marker (Shift-⌘-← pressed
  again at the first letter, or a triple click) no longer takes the `# `,
  `- `, `- [ ] ` or `> ` with it: typing, pasting, cutting, Backspace and
  Delete replace only the selected text, and the line keeps its kind.

## [0.8.0] - 2026-12-22

### Changed

- **Code is highlighted with `@latentic/lezer-highlight`**, a fork of
  `@lezer/highlight` whose work per screen does not grow with how far down
  a note it is.
- **Both forks need an override in your app.** The published packages still
  depend on `@lezer/highlight` and `@lezer/markdown`; map them to
  `@latentic/lezer-highlight` and `@latentic/lezer-markdown` to get the
  forks.
- **Markdown is parsed with `@latentic/lezer-markdown`**, a fork of
  `@lezer/markdown` that reparses only the text around an edit and parses
  links, emphasis and inline HTML in linear time. With the editor's grammar,
  a key in a 1 MB paragraph with a link, emphasis and code on every line
  takes about 1 ms, where `@lezer/markdown` 1.7.2 took 1.5 s.
- **Lists start where CommonMark says.** An empty item, or an ordered item
  numbered past 1, starts a list after a list of the other kind, a quote or
  a table. It was text continuing the line above, or a table row.
- **A sub-list of the other kind stays a list while you type it.** Tab on
  an empty item gives `- one⏎  1. ` or `1. one⏎   - `, which were text
  under the parent's line.
- Other parses follow CommonMark where `@lezer/markdown` did not; the
  fork's changelog lists them.
- **Enter and Backspace in a list keep the lines around them as they
  read.** Both edit a model of the list and write it back, then check
  that every line they do not act on keeps its text, block, quotes and
  depth; where one would not, the key does nothing. Across 6000 generated
  documents, Backspace changes 35 readings where it changed 66, and Enter
  39 where it changed 47 (`pnpm survey:reading`). An item the key would
  leave as code or text comes back in to three columns or takes 1. Text
  that would start an item keeps reading as text: `3. y` becomes `3\. y`.
  The rest of an item past a selection keeps its columns on Enter. Where
  an item's further lines start after an empty line, Enter at its end
  puts the new item after them.

### Fixed

- **Enter in an item whose text is a quote continues the quote.** It split
  the item and took the text after the caret out of its quote.
- **Deleting a selection across ordered items numbers the items after
  it**, as Delete joining two items does. `1. a⏎2. b⏎3. c⏎4. d` with `b`
  to `c` selected leaves `3. d`; it left `4. d`.
- **A number that grows a digit moves an item's further lines with its
  text.** Enter above `9. b⏎   more` gives `10. b⏎    more`; it left two
  items numbered 9.
- **A list written all `1.` stays that way.** Enter in `1. a⏎1. b` gives
  the new item `1.`; at the end of an item it gave `2.`. A list repeats
  its numbers when its first two items share one, wherever the key is.
- **Leaving a list keeps the numbers after it.** Enter on the empty item
  in `1. a⏎2. b⏎2. ⏎2. c⏎2. d` leaves `2. c⏎2. d`; it gave `3. c⏎4. d`.
- **Shift-Tab keeps the items after the moved one at their level** where
  its marker is wider than its parent's. In `- x⏎  1. a⏎  1. y⏎  1. c`,
  Shift-Tab on `y` keeps `c` under it as `   1. c`; `c` left `x`'s list
  and read as `2. c` beside `y`.
- **Shift-Tab keeps what follows in the parent under the moved item**
  where its marker is wider than the parent's. In `- x⏎  1. y⏎  - c`,
  Shift-Tab on `y` gives `1. y⏎   - c`; `- c` left `x` for the top level.
- **A list that an outdented item comes to follow counts on from it.**
  Shift-Tab on `y` in `- x⏎  1. a⏎  2. y⏎4. z` gives `2. y⏎3. z`; `z`
  kept `4.`.
- **Backspace at a quoted item's text after an empty quote line** turns
  the marker into indentation where the text then stays in the item
  above, as it does after an empty line outside a quote. It removed the
  marker, which ended the list.
- **Numbers written with leading zeros keep them.** Enter after `007. a`
  gives `008.` and counts the items after on as `009.`, `010.`, and
  Shift-Tab and renumbering keep the width of the list's first item. They
  lost the zeros.
- **Enter on an item numbered 999999999 repeats the number.** It wrote
  `1000000000.`, which has too many digits to be a list marker and read as
  text.
- **Backspace at the text of an item whose marker a tab follows** turns
  the marker into indentation and keeps the text in its column. It deleted
  the tab.
- **Tab over several ordered items numbers them as one list.** Each was
  written `1.`, so the file read `1. b⏎1. c` where the editor drew 1 and
  2, and an item joining a sub-list above kept its number. The items after
  them count on from the item before them, all of them; they kept their
  numbers. Tab on the only item of a list between two ordered lists
  counts the list after on.
- **Enter at the start of an item opens one above it where it is needed.**
  An empty line goes above it only where it would read as more of the
  paragraph above, one in the same quote or item, a task's text and a
  link reference definition included, and in a quote keeps its
  `>`; the quote split in two. In `- 1. a` the new item stands inside the
  outer one. The item moved down, and those counting up after it, count
  on; a list that repeats one number keeps it.
- **Enter in a task after a list marker carries that marker as spaces.**
  `1. - [ ] a` split into two outer items.
- **Tab and Shift-Tab keep the items under a moved child with a tab after
  its marker.** Moved, the tab reached another stop and the child's text
  column with it; it is written as the spaces it spanned. A tab in code or
  text keeps its place.
- **Backspace at an ordered item's text, under the item above, counts the
  items below on from that item.** They kept their numbers, so
  `1. a⏎2. b⏎3. c` read `3. c` where GitHub shows 2. A list that repeats
  one number keeps it, and a narrower number keeps the text in place.
- **An ordered list after a bullet that Backspace or Shift-Tab moves
  counts from 1 under the bullet's text.** It kept its start, so
  `- - f⏎  3. g` left `3. g` as text.
- **Backspace at the first item of an ordered list numbers the items
  after it from 1.** `1. a⏎2. b` became `a⏎2. b`, one paragraph.
- **Backspace on an empty item counts its ordered sub-list on from the
  list it joins.** The sub-list kept its numbers, which GitHub reads as
  a continuation of the list above. It repeats a number only where that
  list does.
- **A sub-list counts as joined only while it stays a list.** Backspace
  at `10. a` over `    1. x` and `11. b` counted on from `x`, which the
  key turns into text, so `2. b` read as text too.
- **Backspace or Enter on an empty ordered item counts the items after
  it on** from the item before. They stay in the list past the emptied
  line, and kept numbers GitHub does not show.
- **Enter in an item whose number widens leaves a sub-list that is now
  text alone.** Four columns past the outer marker it is the new item's
  text, and Enter rewrote its numbers.
- **A quoted item numbers as an unquoted one.** The check that a new
  width keeps the lines around an item read the next line's indent before
  its quote marks, and the quote's marks as more of the item.
- **The items after a marker a key takes are numbered as the edited note
  reads them.** Backspace or Enter that takes an item's marker or empties
  it applies the edit, then counts each item on from the one before it,
  starts a list the edit puts under paragraph text at 1, and gives `1.` to
  a former item that would otherwise read as text. A key that would turn
  an item after it into code does not take the marker.
- **Shift-Tab numbers an item the move makes out of text.** A line that
  read as text under the moved item and becomes an item after the move
  kept its old number.
- **Tab moves an item's lazy text with it.** A continuation line left of
  the item's text stayed where it was, so the lines after it split off
  into a list of their own.
- **Tab and Shift-Tab pad a narrower number as Backspace does.** Where a
  new width would move the lines under an item, spaces after the marker
  keep them in place. The number and those after it kept their values.
- **A key in a long list takes time in proportion to its length.** Finding
  the blocks an edit changed mapped each position through every change, so
  a key that renumbers a long list took time in the square of its length.
  Numbering after the key read the tree once per line and parsed the note
  again for each item it restored, which took 14 s in an item with 4,000
  sub-lists; it reads the tree once per parse and parses at most three
  times.
- **An item after empty items under paragraph text starts its list at
  1.** GitHub reads an item whose first line is empty as more of the
  paragraph above it; the item after such a run counted on from it.
- **Backspace restores an item past an empty bullet.** In `1. a⏎t⏎*⏎6. d`,
  taking `1.` makes the lines below text, and `6. d` stayed text; it takes
  1, which starts a list there.
- **Delete that joins an item onto the line above counts the items after
  it on.** `1. a‸⏎- b⏎1. c` gave `1. ab⏎1. c`.
- **Enter on an empty item does nothing where leaving would make code.**
  In `1. ‸⏎      3. f` the item under it would become an indented code
  block; Enter gave the key to the next binding, which took the marker.
- **A key keeps the numbers of lists it does not reach.** An item after
  the item it stood after, which keeps its number, keeps its own:
  Backspace at `1. a` in `1. a⏎⏎1) y⏎7) z` rewrote `7)` as `2)`.
- **Delete that joins a quoted item onto the text above numbers the list
  after the quote.** `p‸⏎> 2. r⏎2. m⏎3. n` left `2. m` as text.
- **A change with an edit in each of thousands of blocks is read once.**
  Taking the heading line off 4,000 paragraphs in one change spent 5.5 s
  finding what each edit changed; it takes 23 ms.
- **Tab in a quote nests an item under the list above it** when the
  lists differ in kind, as it does outside a quote. It did nothing.
- **Tab over several items moves them as one list.** An item after one
  that nested under the list above went to that item's old column, so
  `- e⏎- f` under `2. d` split into two lists.
- **An outdented ordered item is numbered after the item it lands under.**
  Shift-Tab, or Enter on an empty sub-item, kept the number the item had as
  a sub-item, so the file read `1. one⏎1. two` where the editor drew 1 and
  2. The items below move up while each has a number no higher than the
  one before it. In a list numbered all `1.`, the item takes 1 and the rest
  stay. An item keeps its number where a new width would move the lines
  around it: its further lines, a line below it, or a tab after its marker.
  The items it leaves behind join its sub-list when they are of its kind,
  and otherwise number from the start of their list, or from 1 right under
  its text; a list that repeats one number keeps repeating it unless it
  joins the item's sub-list. A list of the other delimiter right after the
  item is left behind too, and a narrower number keeps an item's text in
  place with spaces after its marker, or with the tab after it. Items its
  wider marker leaves left of its text are its siblings and count on from
  it, and the list after them counts on from them.
- **Enter on an empty sub-item in a quote moves it out a level**, as it does
  outside a quote. It left the list.
- **Enter in an ordered list moves the numbers below up in a quote, and
  where items are written further in than their list.** It left a
  duplicate number there.
- **Enter over a selection across ordered items numbers the items below
  from the new item.** It wrote a stray digit into the text. A sub-list
  that loses its first items numbers the rest from its own start, or on
  from the carried item's sub-list when they join it, as the same Enter
  numbers it. Items that join the new item's list count on from it, and
  the list after them counts on from them. Where the selection deletes the
  end of that sub-list, the rest number from their own list's start. The
  sub-list of the item the selection ends in counts on from the new item
  when it follows it and joins the split list. In `1. > 1. a`, the outer
  list counts on from the new item. Items left of the split item's marker
  join the list of the outer item they stand beside and count on from it.
  In a quote, the sub-list joins as it does outside one.
- **Enter in a bullet sub-item leaves the ordered list around it alone.**
  It raised the next item's number.
- **Shift-Tab, and Enter on an empty sub-item, move out an item indented
  with a tab.** They did nothing.
- **Enter over a selection that ends at the next item's marker keeps one
  marker**, and the numbers of every list it shortens count on. A wider
  number that would move an item's further lines is left as it was.
- **Tab and Shift-Tab move an item with its further paragraphs, its code
  and the items under it.** Only its first line moved, so a paragraph could
  turn into code. With a tab after the marker, the lines move as far as the
  item's text does, and a tab that would turn the text into code, or code
  into text, is written as the spaces it spanned.
- **Tab nests an item under the text of the item above**, counted from
  where a quote's content starts. After `-   a`, or in a quote written
  `>- a` or `>\t- a`, the item stayed a sibling. In a quote inside a list
  item, `- > - a`, it counts from the quote's marks, past the list marker.
- **An item moved out from two or more levels deep lands one level out**
  when the item above it holds more text, a quote, a table or a fenced
  block. Shift-Tab and Enter on an empty sub-item sent it to the margin.
- **Shift-Tab over a fenced block leaves its code as it is.** Code lines
  that look like list items lost their indent.
- **`$x$` in code far down a long note is code.** Math was read before the
  parse reached that part of the note, as if all of it were prose, and was
  not read again as the parse went on, so it showed as math until an edit
  near it. Math is now read as the parse reaches each line, and
  `mathExtension` drives the parse to the end of the note itself, as the
  editor surface does.
- **Undo after unbold no longer breaks the editor.** Bold, italic and code
  toggles edit only their markers, so undo and redo bring back the text and
  the selection, in the direction it was made. Unbold, undo, redo used to
  leave an inverted selection, and the next key threw.
- **Arrows and delete step over every hidden marker.** The caret no longer
  stops inside `[[ ]]`, `==` or `$`, and Backspace no longer deletes them.
  A formula or an image counts as one character: arrows pass it in one step,
  and Backspace or Delete removes it whole.
- **Column commands find the right cells.** Deleting or adding a column reads
  the cells from the parser, so escaped pipes and tables without outer pipes
  keep their columns, and an edge column gets the pipe it needs. A row left
  with no cell is written `| |`, which GFM still reads as a row, and a row
  written without pipes loses its cell like any other.
- **A row written without pipes between rows with pipes is drawn**, as GFM
  reads it. The table covered it and did not draw it. Lines after the last
  row with pipes stay text, so a line typed under a table stays editable.
- **Backspace at the start of a line under a table parks at the table.** It
  joined the line to the last row.
- **The header of a table in a quote or a list item is part of the table.**
  It read as text, so Backspace from the line above edited its source.
- **Backspace at the start of a table only closes an empty line above it**,
  or an empty line of its quote.
  It joined an indented header to the text above, or took the indent from
  a quoted one, and either way the table was gone. A caret in front of an
  indented table's indent is at its start too.
- **No key joins a line into a table, or a table into a line.** Backspace
  and Delete stop at a table's first and last rows, at an empty quote line
  under a quoted table, and above a quoted table. Deleting a selection does
  nothing where it would join text onto a row, stand it under a table as a
  row, cut into a table, or bring text, or a list marker or quote that
  takes it in, up to a header.
- **Backspace at the start of a line in a nested quote joins it to the
  line above**, as in a quote one deep, past hidden inline marks too. It
  deleted the space after the last `>`.
- **Backspace and Delete join the lines of code in a quote or a list
  item** as outside one. The lower line's quote marks and indent went into
  the code, and Backspace at the start of a list item's fenced code line
  deleted a space and broke the fence. Backspace over a tab that spans the
  item's indent and the code takes one column of code. Delete in front of
  an opening fence steps into the code, at its first character in a quote
  or list item; it made the first code line the info string.
- **Backspace at the start of `- > a` takes the quote**, the innermost
  mark, as it takes the marker in `> - a`, by Word-Backspace too and with
  no space after `>`. Delete from the line above takes both. Backspace
  deleted a hidden space or the list marker, and Delete left `>` as text.
- **The innermost item that starts a line owns it.** In `- > - a` and
  `- - a`, Backspace takes the inner marker and Enter continues the inner
  list; they took the outer marker and opened an outer item. In
  `1. > 1. a`, Enter over a selection splits the quoted item. Tab and
  Shift-Tab move the line with its outer item, and Enter on an empty inner
  item, as in `- - `, leaves the inner list, after an empty line under
  text. Backspace at the inner item's text takes its marker and keeps the
  lines under the parent in place; the items after it count from 1 under
  that text, as after Enter on an empty inner item. A marker typed in an
  empty item still replaces the item's marker.
- **The caret arrives at the text of a line with nested quote marks**, as
  in `> > a`, `- > a` and `1. > > a`, and ArrowLeft from there goes to
  the line above, on a line written `> >` without its last space too, and
  past a list marker after the marks, as in `> > - a`. It stopped between
  a mark and its space.
- **Backspace at a heading after an empty quote line closes that line**,
  as after an empty line. It joined the heading to the quote as text.
- **Delete above an empty line and a table closes the empty line** when
  the text above is a paragraph or heading beside the table. It parked at
  the table, and the next Delete took the table. Text in another quote or
  list item keeps the empty line, as it would take the header in.
- **Text joined onto the empty line under a table in a quote or a list
  item stays off the table.** The empty line keeps its `>` or indent, so
  the text landed in the table's container as a row.
- **Backspace and Delete keep text that would read as a row off a table.**
  Across the empty line under a table, or from it, paragraph text and a
  link reference stop at the table, as GitHub reads them as rows; a rule,
  heading, list, quote, HTML block or comment is its own block and joins.
  A header written after a list marker is a header to the guard too.
- **No deletion changes a table it does not take whole.** Each one is
  tried, and the tables beside it read again: one that would gain a row,
  lose its header or be cut apart does nothing. Closing the gap under a
  quoted or list-item table, a selection ending on that gap, and Backspace
  in `- > | a |` turned text into rows or broke the table. Backspace on an
  empty quote line under a table parks at the table. Removing a marker,
  closing a gap and joining a heading are checked too: a heading joined
  onto a rule under a table became a row.
- **A table goes only on the press after the one that armed it.** A row
  typed under a table left the caret at its end, and one Backspace took the
  whole table.
- **The code-block toggle changes only the block the caret is in.** On prose
  between two code blocks it fences that prose; it no longer merges the two
  blocks.
- **Backspace at a line start removes only a real marker.** `2. foo`
  continuing a paragraph, and code in an indented block, are kept.
- **Tab and Shift-Tab work beside code and in quotes.** An item after an item
  holding a code block, an item ending in inline code, and a quoted item now
  nest. An item right after another list nests under its last item.
- **Typing no longer slows down with the number of `[…]` links.** The
  document's link definitions are kept up to date by the blocks an edit
  touches, where every key used to walk every block of the document again
  while a `[label]` or `[[wikilink]]` was on screen. A definition the parser
  reaches later turns its `[label]` into a link without an edit.
- **A key in a long list or quote costs what its neighbourhood costs.** An
  edit inside one list or quote that is the whole document re-reads the few
  lines around it, not the block. Math looks only at the lines that can hold
  math: a key reads the lines it changed, and the rest of their paragraph
  only when it can turn text below into code. That is a backtick, tilde,
  backslash, `<`, `>`, quote or line break typed or deleted, a key beside
  a backslash or backtick, a key on a line a link, bare URL,
  superscript, subscript, HTML tag or autolink holding a backtick crosses, or a key no paragraph held, such as one that breaks a list
  marker or fills a blank line. A `$$` typed or pasted re-reads the blocks it touches, not the
  note, unless it pairs every `$$` below it differently. A key in an
  unclosed fence or a long paragraph styles only the lines in view. A key
  in a definition's label costs the same with 500 labels or 5,000, and with
  200 tables or 2,000, whether or not one of them refers to the label. A
  changed link definition redraws only the tables that refer to it. A key
  or a caret move redraws only the diagrams beside it, even when the caret
  or a find match jumps across the note or a caret is added beside a long
  selection, and selecting one more match costs the same however many are
  selected. Growing a selection redraws only
  the diagrams its end passes, and a task checkbox is no
  longer rebuilt by each key typed above it.
- **Typing on a busy machine no longer re-reads the note.** When the parse a
  key runs stops short of the edit, tables, diagrams, link definitions and
  math wait for a tree that reaches past it, then read the few lines around
  it. They used to read from the parse's end to the end of the note. A
  table whose link definition changes while the parse is cut short is
  redrawn once the parse reaches it; it used to stop being drawn. Two
  quick edits on a busy machine no longer leave a structure a fresh read
  would not give: `@lezer/common` 1.5.7 keeps the parse of the first edit
  from passing as finished, where a `[label]: /url` line below a paragraph
  stayed a definition. A key undone by the next one while the parse is cut
  short, such as a letter and Backspace, no longer leaves a diagram, a
  formula or a link definition as it was with the key.
- **A note of many diagrams settles where it is scrolled to.** A diagram
  still rendering keeps the height the editor laid it out with, and the
  source lines of an open diagram or code block no longer change how tall
  the editor thinks unseen lines are. Either one could swing the view back
  and forth between two spots in a long note.
- **A click below display math or a diagram lands on the line clicked.** The
  editor left the blocks' margins out of their height, and in a note shorter
  than the window it did not measure a formula or diagram again once it
  rendered. Each line below was drawn lower than the editor placed it, by
  34 px under a formula and 42 px under a diagram.
- **Enter in code keeps the line's indent and its quote.** In indented
  code inside a list item or a quote, and in fenced code inside a quote,
  the new line took the item's indent or lost its `>`, and left the
  block. Delete joining a quote's line of indented code kept the line's
  `>`, which made a quote inside the quote.
- **Backspace and Delete keep the code of a fence with no closer.** Such
  a block runs to the end of the document and was taken for empty, so
  Backspace at its first line's start, or Delete on the line above it,
  deleted the rest of the document.
- **Enter in front of a line's text splits the line where its text
  starts.** At the start of `> a` it wrote the quote's marks twice
  (`>⏎> > a`), and on a quoted code line it left the quote.

### Changed

- **`CHECKS` in `@latentic/live-markdown-core/testing` give a promise.** A
  check that presses keys again pauses for the event loop as it goes, so a
  test worker running it is not taken for dead.
- **A later line of dashes in a table is a body row**, as GFM and the export
  read it. The editor used to start a second table there.

### Removed

- **Test helpers are no longer in the package.** The build leaves out every
  module that only tests use: `editorTestHarness`, `randomEdits`, `testKeys`,
  `blockCommandSteps`, `tableEditingSteps` and `overlayCellSurface`. Two of
  them imported `vitest`, so a host that reached them by path pulled a test
  runner into its bundle. The unused `CellDividerWidget` is gone too. A
  host's own tests still get the line-key checks from `/testing`.

## [0.7.1] - 2026-11-29

### Fixed

- **A note with front matter starts its title where any note does.** The
  blank lines under the closing `---` are now the block's `separator` on
  `MarkdownDocument`, not the start of the body, and are written back
  unchanged. A caller that rebuilds a document from `{ frontmatter, body }`
  should spread the parsed document so the separator survives.

## [0.7.0] - 2026-11-25

### Added

- **React hooks**: `useMarkdownEditor` mounts the editor in an element of the
  host's, for a host that draws its own frame. `useCaretContext` and
  `useEditorSelection` give a toolbar what the caret sits in and what is
  selected. The component is `useMarkdownEditor` with its slots around it.
- **`caretContext`, `watchCaretContext` and `caretContextsEqual`** in the
  core, for a toolbar in any framework.
- **`taskList` in `CaretContextSnapshot`**, set when the caret is in a task
  item, which then does not count as a bullet.

### Changed

- **KaTeX 0.18 and Mermaid 12.** Mermaid 11 pinned KaTeX 0.16, so bumping
  KaTeX alone would have left a second, vulnerable copy in the package.
  Diagrams keep the dagre layout and classic look. Mermaid 12 needs
  Safari 17.4 or later; on an older Safari only diagrams fail to load.

## [0.6.0] - 2026-11-24

### Added

- **`createPagedMarkdownView(element, source)`** in core: a markdown file of
  any size, shown and edited a few windows at a time. The view holds about
  a megabyte of the file as its document, adds the next window as the user
  scrolls toward an edge and drops the farthest, and has a scrollbar of its
  own for the whole file. The host gives it a `PagedSource` that reads a
  window by byte. A source with `edit(from, to, text)` is edited: each
  change is sent as the bytes of the file it replaces, in the order made,
  and `sent()` resolves when the source has them all. `startAt` opens the
  view at a place `onMove` gave earlier.

### Changed

- **Typing no longer slows down as a document grows.** Tables, math,
  diagrams and the code-language control each read the whole document again
  on every key: 130 ms a key at 1 MB, 2.4 s at 10 MB. They now read only the
  part an edit can have changed (`core/editedBlocks.ts`), and the editor's
  own cost per key is flat. What remains is the markdown parser's: 9 ms a
  key at 1 MB, 17 ms at 2 MB, 55 ms at 5 MB, measured in WebKit.
- **A drawn table no longer carries its place in the document.** The
  `data-tablev2-from`, `data-table-from` and `data-cell-from` attributes are
  gone: they went stale when text above a table changed. A table's place is
  asked of the view.

### Fixed

- **Math is styled when the package loads with no bundler**, as from
  esm.sh. A browser cannot import KaTeX's stylesheet as a module, so math
  was drawn unstyled: an exponent sat on the line. The editor now links the
  stylesheet from jsDelivr, at the version of KaTeX it loaded, unless the
  page already links one.

## [0.5.0] - 2026-11-18

### Added

- **`@latentic/live-markdown-core`**: the editor with no UI framework.
  `createMarkdownEditor(element, options)` mounts it in an element and
  returns `setValue`, `setDocument`, `setMode`, `setOptions`, `getValue`,
  `flush`, `pendingEdit`, `destroy` and the CodeMirror `view`.
- **`@latentic/live-markdown-vue`**: a Vue 3 component with `v-model`,
  `toolbar` and `selection` slots, and `flush()` on the template ref.
- **`selectionSnapshot` and `watchSelection`**, for a host's actions on
  selected text.

### Changed

- **`@latentic/live-markdown` is the React package over the core.** Its
  props, its exports and every module path of 0.4.7 are unchanged.
- **A toolbar item's icon type is a parameter**: `ToolbarContribution<Icon>`.
  The React package sets it to `ReactNode`, the Vue package to `Component`.

### Fixed

- **Typing in the last half second survives a React effect re-run** on a
  component that stays mounted (`<Activity>`, Fast Refresh). It is emitted
  after the usual delay.

## [0.4.7] - 2026-11-15

### Fixed

- **Text typed after leaving a list was a line of the last item.** Enter on
  an empty item left an empty line directly under the item above, so the
  next text was saved as that item's further line while the editor drew a
  paragraph. Leaving a list now puts an empty line between, in a quote as
  well (`>`), and the text is the paragraph it looks like.

## [0.4.6] - 2026-11-15

### Added

- **A module can add syntax.** `grammar` in a `MarkdownExtension` adds to
  the markdown parser, and the module's `rules` paint the nodes it makes.
- **A module can add rules for the line keys.** `lineKeys` rules are asked
  before the editor's table, and `lineKinds` names kinds of line the editor
  does not know.
- **A module's rules can be checked as the editor's are.** `checkLineKeys`
  (`@latentic/live-markdown/testing`) explores the editor with a host's
  modules mounted and runs the same checks; its `tla` output goes to TLC
  with `model/LineKeys.tla`, now in the package.
- **CodeMirror from the editor's own copy**: `cm/state`, `cm/view`,
  `cm/language`, `cm/commands` and `cm/markdown`. An extension made with
  another copy of CodeMirror is not recognised.
- **Math is styled with no import by the host.** KaTeX's stylesheet loads
  with KaTeX, the first time a document has math in it. `katexStyles` is
  the same stylesheet, for a host that wants it sooner.
- **`editingStack` and `editingStackWith`** from the package root, for a
  CodeMirror view the host owns.

### Changed

- **KaTeX is `^0.16.47`, the version Mermaid brings.** With `^0.17` a host
  shipped two copies.
- **A module's `keymap` runs ahead of CodeMirror's stock keys**, and a
  later module's ahead of an earlier one's. Under them a binding for a
  chord CodeMirror binds, such as Mod-Enter, never ran.

- **Backspace, Delete, Enter, Tab, Shift-Tab and typed markers are decided
  by one table** (`lineKeys/table.ts`), with a caret or a selection: the
  kind of line, the line beside it and the caret's place name an action.
  The handlers that each decided for themselves are gone.
- **Enter is the editor's own rule everywhere.** CodeMirror's commands for
  it no longer run. The new line carries on the item, the quote or the
  indent of the line it came from.
- **Enter over a selection in a list item makes the rest the next item.**
  It made a plain line.
- **Enter in a list with gaps puts the new item directly below**, at any
  place in the item, as it did at the end.

- **A format shortcut over several lines marks each line's text by
  itself.** Markers around all of it crossed from one block into the next,
  where they are plain asterisks.
- **A format shortcut in a code block does nothing.** It wrote markers
  into the code.

### Fixed

- **Text typed after ⌘B on an empty line landed outside the bold**, and a
  dash typed in front of a `---` line sent the caret to its end. Both left
  the caret inside a rule drawn as one widget, where a browser has no place
  for it. A rule now shows its source while the caret is inside it
  (`core/hrWidget.ts`).
- **The caret jumped after an edit near a table**, in WebKit: up a line
  after Enter, to the next line after Backspace in a quote, and a bolded
  selection lost its range. The browser moved its selection when the lines
  were redrawn (`interaction/selectionSync.ts`).
- **Backspace at the start of a quote or a list item directly under a
  table joined the text to the table.** The caret parks at the table, as
  it did for a heading or a paragraph.
- **ArrowLeft at the start of a nested item put the caret among the spaces
  of its indent**, and in front of the marker on the first line.
- **Bold, italic or code pressed twice with a caret left two pairs of
  markers.** The second press takes the empty pair away.
- **Bold just after bold text added a pair.** It takes that text's markers
  away, as it does just inside them.
- **Enter at the edge of styled text left a marker at the start or end of
  a line**, where emphasis stops, and a lone `*` in front of a space starts
  a list. The line splits outside the markers.
- **Enter at the start of a nested numbered item left a stray `1.`** that
  read as text of the item above. The empty item stands after an empty line.
- **Enter at the start of a quote line written without its `>` put the line
  outside the quote.**
- **Enter inside a line's indent left a line of spaces above.**

### Internal

- `model/line-keys.tsv` holds 36,857 rules, from 5,060: selections, list
  items in a quote, nested numbered items, rule lines, the caret in front
  of a line's text, places around styled text and inside a code block, and
  the arrow keys, word and line deletion, the format and block shortcuts
  and paste. The rows under a table were pressed at the wrong place by the
  test's caret mark, which a table's pipes shadowed; the mark is `‸` now.
  No place is left without a rule.
- `model/vertical-keys.tsv` records ArrowUp and ArrowDown, pressed in
  WebKit.
- CI checks the TLA+ model on every push.
- `model/table-keys.tsv` tabulates the keys inside a table cell.

## [0.4.5] - 2026-11-11

### Fixed

- **Backspace at the start of a list item ran CodeMirror's rule, not the
  editor's.** `markdown()` bound its own keys above the editor's Backspace,
  so the first item of a list turned into indented text and a task item's
  text was pushed six spaces in. The editor's rules (§8.2a, §8.2d) now run.
- **Enter on an empty list item did not always leave the list.** On the
  second item of a list it opened an empty line above the item and kept the
  bullet. It leaves the list: a nested item moves out one level.
- **Enter at the start of a heading turned the heading into body text.** The
  hashes stayed on the new empty line. The heading moves down whole.
- **Tab did not nest an item that follows an item of several lines.**
- **Backspace on an empty list item left a line of spaces.** The marker goes
  and the line is empty.

### Changed

- **Enter in front of a space starts the new line without it**, in a list
  item, a quote and an item's further lines as in a paragraph.
- **Enter at the start of an item's second line opens an empty line above
  it**, for bullets, numbers and tasks alike.
- **Tab where no rule takes it does nothing.** It no longer falls to the
  browser, which moves focus out of the editor.
- **A code fence typed in front of text wraps that line.** Left open, it took
  the rest of the document as code. One word after the fence is still the
  language being named.
- **A marker typed in front of a line's own marker replaces it**: `# ` at the
  start of a bullet makes a heading, `- ` at the start of a heading a bullet.
- **Enter at the start of a list item directly under a paragraph keeps the
  list.** The empty item it opened could not begin a list there, and a
  numbered list turned into plain text.

### Added

- **The line-key machine** (`model/`): every rule for Backspace, Enter, Tab,
  Shift-Tab, Delete and typed markers as a table read off the editor, checked
  on each test run, with a TLA+ model of the same rules.

## [0.4.4] - 2026-11-11

### Changed

- **Backspace at the start of a list item keeps the line in the list.** The
  marker becomes indentation, so the text stays where it stood as part of the
  item above; the next press removes the indentation and the one after joins
  the lines. The first item of a list still becomes plain text (§8.2d).
- **Backspace at the start of a heading below text joins that line in one
  press.** The heading takes the style of the line it joins. It used to turn
  into plain text first (§8.2c).
- **A line that continues a list item draws under the item's text.** The
  indentation standing for the marker takes the marker's drawn width; it was
  drawn as narrow spaces, left of the text.

### Fixed

- **Arrow Right from the line above a list item skipped the item's first
  letter.** The caret stopped in front of the bullet, number or checkbox, and
  the next press passed over the marker and one letter. It lands in front of
  the text.

## [0.4.3] - 2026-11-10

### Fixed

- **An ordered item's number could not be edited.** It draws as one atomic
  widget, so a click put the caret before or after it: Backspace removed the
  whole marker and the digit typed next landed in the text. A click on the
  number now opens it — its digits as text, the caret where the click fell —
  until the caret leaves it or Enter or Escape confirms it.
- **Deleting a selection that began at a styled span deleted only the span.**
  A bold title and the paragraph after it lost just the title. The span goes
  whole, and so does the rest of the selection.
- **Backspace at the start of a heading below an empty line stripped the
  heading.** It removes the empty line and the heading stays a heading, as in
  a word processor (§8.2b).
- **Word and line deletion cut hidden markers in half.** ⌥⌫ ⌥⌦ ⌘⌫ ⌘⌦ (Ctrl
  with Backspace or Delete off the Mac) fell through to CodeMirror's commands
  on the source text: `**Compose** rocks` became `**Compose rocks`, and ⌘⌫
  took a heading's hashes with its line. They delete visible text by the
  single-character rules and keep the line's own marker (§8.5).
- **A link emptied of its text left `[](url)` behind.** It is removed whole.

### Added

- A wikilink finds a note under any Markdown extension.

## [0.4.2] - 2026-09-10

### Fixed

- **Selected text was the least readable text on screen in a dark host.**
  CodeMirror's base theme carries
  `&light.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground`,
  far more specific than the plain `.cm-selectionBackground` this package set —
  and because the editor is themed through CSS custom properties rather than
  registered as `{ dark: true }`, CodeMirror believes it is always `&light` and
  painted its own `#d7d4f0` over the host's `--cds-highlight`. Light text on a
  light band, exactly where a reader had just selected something.

  The same trap the caret hit, in the one place where getting it wrong hides
  what the reader is looking at. Both focused and unfocused states are now
  stated at CodeMirror's own specificity, and pinned by a browser test that
  reads the computed colour back.

## [0.4.1] - 2026-09-10

### Changed

- **KaTeX is fetched on the first expression, not at every launch.** It is the
  largest single dependency this package pulls into a host's bundle — 293KB
  measured in Compose, 13% of its eager chunk — and most documents contain no
  `$` at all. Compose's eager chunk goes 2,061KB → 1,793KB and its `entry` mark
  167ms → 150ms.

  The cost is one frame on the first expression in a session; every one after is
  synchronous. Until KaTeX lands the source stands in, which is also the existing
  failure mode, so a document that never loads it still shows what was written.

- `mathTypesettingSettled()` is exported for anything that MEASURES rendered
  math rather than displaying it — a document export, a test.

## [0.4.0] - 2026-09-10

### Fixed

- **The caret was black in dark mode.** CodeMirror paints the cursor from
  `caret-color`, which the theme never set, so it fell back to the page's text
  colour instead of the editor's.

### Changed

- **The package ships a mirror of `src/` instead of one bundled module**, so a
  consumer's bundler can follow the real import graph.

  A single 216KB module is opaque to tree-shaking at the granularity that
  matters. Reaching for one link helper retained everything it had been bundled
  with — `yaml`, `dompurify` and the whole CodeMirror surface — and once any
  eagerly-loaded module in a host app touched the package, all of it landed in
  that app's launch bundle. Measured in Compose: importing `resolveWorkspaceLink`
  from the chat panel put 468KB of unrelated source on the path to first paint.
  The same app's eager chunk is 40% smaller against this build, with no change
  to a single import site.

  Import paths are unchanged: `.` still resolves to the same exports, now via a
  2.7KB re-export barrel. Subpaths (`@latentic/live-markdown/links/wikilink`)
  are additionally available. Relative specifiers in the output carry real `.js`
  extensions, so the output is valid Node ESM as well — it was not before.

## [0.3.1] - 2026-08-29

### Fixed

- **The task tick is centred in its box, and its stroke is lighter.** The tick
  is an `L` rotated 45°, and the L's ink sits below and right of its own rect
  centre — the rotation turns that diagonal offset into a purely downward one of
  0.065em. The rect therefore has to ride that much above the box centre to look
  centred: `top: 0.125em`, not the geometric `0.1875em`, which renders visibly
  low. Stroke 0.125em → 0.1em, from 14.3% of the box to 11.4%.

## [0.3.0] - 2026-08-29

### Added

- **A host can contribute extension modules.** `extensions?: readonly
  MarkdownExtension[]` on the editor, merged in one pass with the built-ins and
  host-last, so a module can deliberately override a construct and the merger
  still warns when a node rule is redefined. Applies in source mode as well as
  wysiwyg — a keymap is not a rendering concern. Read when an editor state is
  built, so building the array inline cannot remount the editor.

  Toolbar contributions now reach the host through the `toolbar` slot's
  context; the merger always collected them and the component dropped them.

- `composeExtensions` is renamed **`mergeExtensions`**, with the old name kept
  as a deprecated alias. "compose" read as the name of an app rather than as the
  verb, which is the wrong signal for a package meant for many hosts.

### Fixed

- **A checked task box reads as checked in dark.** The tick used
  `--cds-icon-on-color` — white in every theme — against a fill of
  `--cds-icon-primary`, which inverts. In dark that was #ffffff on #f4f4f4, a
  contrast ratio of 1.10. It now uses `--cds-background`, the inverse of the
  fill by construction.

- **The task box is sized to the text.** 1rem beside 1rem text is as tall as the
  whole em box; it now derives from its own `font-size: 0.875em`, with box, tick
  and baseline offset all in `em` of that, and sits on the x-height instead of
  hanging off the baseline.

## [0.2.0] - 2026-08-28

### Added

- **A host can theme fenced-code syntax colours.** Each palette entry carries a
  CSS custom property alongside its colour, and the editor paints
  `var(--md-code-…, <One Light value>)`, so a dark theme can restyle code.
  Previously impossible: the editor takes no `extensions` prop and the generated
  highlight classes are content-hashed, leaving no seam at all.

  The clipboard renderer deliberately keeps literal colours. Pasted HTML arrives
  with no stylesheet, so a `var()` there resolves to nothing and pastes
  colourless code into Google Docs or Word — and the document being pasted into
  is white whatever theme the editor was in.

  Roles are named individually (`--md-code-keyword`, `--md-code-string`, …) even
  where two share a value, so one can be restyled without the other. A host that
  sets no variables gets a byte-identical palette: the literal is the fallback.

## [0.1.1] - 2026-08-24

### Added

- `inlineScanRulesFacet`, `scanInline`, `escapeText`/`escapeAttr` and their
  types are exported. 0.1.0 shipped the seam but left it unreachable: a
  third-party extension could contribute a rule for a construct Lezer parses
  (`nodeRulesFacet`, public since 0.0.1) but not for one it does not, which is
  half a contract.

## [0.1.0] - 2026-08-24

First release from the editor's own repository, and the first with CI on more
than one platform.

### Fixed

- **A `[…]` keeps its brackets until it resolves to a link.** Lezer emits a
  `Link` node for every bracketed span; CommonMark only makes `[label]` a link
  when the document also carries a `[label]: url` definition. Reading the node
  as the answer hid the brackets out of ordinary prose — `arr[0]` rendered as
  `arr0`, `see [3]` as `see 3` — and stripped every optional argument from a
  pasted LaTeX block (`\begin{tikzpicture}[scale=0.42]`). Unresolved, the
  brackets are content: visible, unstyled, and no longer atomic to the caret.
  This also matches what a CommonMark exporter produces for the same input.

- **A table cell renders what the paragraph above it renders.** Cells walk the
  Lezer tree, and four constructs have no node in it — wikilinks,
  `==highlight==`, footnote references and `$math$` are found by scanning text.
  Cells showed `$x^2$` as source, and mangled two of the others outright
  (`[[Some Note]]` → `[Some Note]`). Features now contribute a pattern and its
  markup through `inlineScanRulesFacet`, and the cell renderer carves those
  spans out before walking the tree.

- **A parse budget that holds on more than the fastest machine.** `treeAt` spent
  at most 50ms driving the parse to a queried position, against a worst case
  measured at 43ms — seven milliseconds of headroom. On a slower machine
  `ensureSyntaxTree` returned null, the lookup fell back to the viewport-limited
  tree, and a delete crossed a fence boundary the guard should have walled.
  Now 150ms.

### Added

- `inlineScanRulesFacet` and `scanInline` — the seam for a construct Lezer does
  not parse, so any renderer can see it, not just the decoration plugins.
- `linkResolves` / `linkHasVisibleLabel` (`core/linkResolution`).

### Documentation

- `styles.css` still called the package `ai-editor`, and both it and the README
  promised that mathematics needs no CSS import. It does — KaTeX renders
  through its own stylesheet, which no CodeMirror theme can supply.

## [0.0.1] - 2026-08-23

Initial publish, extracted from the Compose monorepo.
