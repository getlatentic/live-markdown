---- MODULE LongLine ----
(***************************************************************************)
(* Drawing one very long line.                                             *)
(*                                                                         *)
(* CodeMirror draws the line up to a place `edge` and puts a placeholder   *)
(* where the rest goes. Then it measures the line, works out the edge      *)
(* again from the height it found, and draws again if the edge moved. The  *)
(* page answers nothing until that comes to rest.                          *)
(*                                                                         *)
(* One character is one unit of height. The first placeholder is laid      *)
(* sideways and has no height; the first measure finds the real size of    *)
(* the font, and works the edge out afresh. A later placeholder is lost    *)
(* where a hidden stretch of text runs across the edge: CodeMirror redraws *)
(* from the end of that stretch, and takes the placeholder to be there     *)
(* already. `Clipped` is the editor's rule against it (core/plugin.ts):    *)
(* hidden text stops at the edge.                                          *)
(*                                                                         *)
(* This is a description of CodeMirror and the browser, not read off them. *)
(* core/longLine.browser.test.ts checks the outcome in WebKit.             *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
  Length,   \* of the line
  InView,   \* how much is drawn at least: the window and a margin
  Slack,    \* an edge that would move by less stays where it is
  Clipped

VARIABLES
  measured, \* the line has been measured before
  hidden,   \* a stretch of hidden text <<from, to>>
  edge,     \* where the drawn part ends; Length when all of it is drawn
  rest,     \* the height the placeholder was given
  placed,   \* the placeholder is on the page, upright
  redraws   \* how often all of the line was drawn

vars == <<measured, hidden, edge, rest, placed, redraws>>

Min(a, b) == IF a < b THEN a ELSE b
Apart(a, b) == IF a < b THEN b - a ELSE a - b

(* The place in the text that is InView down a line of height h. *)
EdgeAt(h) == IF h <= InView THEN Length ELSE Min(Length, (InView * Length) \div h)

RestAt(h, e) == (h * (Length - e)) \div Length

Height == edge + (IF placed THEN rest ELSE 0)

Crosses(e) == ~Clipped /\ hidden[1] < e /\ e < hidden[2]

Init ==
  /\ hidden \in {<<a, b>> \in (0..Length) \X (0..Length) : a < b}
  /\ \E guess \in (InView + 1)..(3 * Length) :
       /\ edge = EdgeAt(guess)
       /\ rest = RestAt(guess, edge)
  /\ measured = FALSE
  /\ placed = FALSE
  /\ redraws = 0

(* The edge the line's measured height asks for. *)
Wanted ==
  LET e == EdgeAt(Height)
  IN IF measured /\ edge < Length /\ e < Length /\ Apart(e, edge) < Slack THEN edge ELSE e

AtRest == measured /\ Wanted = edge

Redraw ==
  /\ ~AtRest
  /\ measured' = TRUE
  /\ edge' = Wanted
  /\ rest' = RestAt(Height, Wanted)
  /\ placed' = (Wanted < Length /\ ~Crosses(Wanted))
  /\ redraws' = IF Wanted = Length THEN Min(redraws + 1, 3) ELSE redraws
  /\ UNCHANGED hidden

Spec == Init /\ [][Redraw]_vars /\ WF_vars(Redraw)

(* It comes to rest and stays there. *)
Settles == <>[]AtRest

(* At rest, the line is all drawn or stands at its full height. *)
Whole == [](AtRest => edge = Length \/ placed)

(* All of the line is drawn once at most: that is the slow part. *)
DrawnOnce == redraws <= 1
====
