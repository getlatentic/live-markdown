/-!
The edit of styled text (`src/codemirror/inline/model.ts`, `replaced`),
proved for text of any length: `n` letters in place of those from `a` to `b`.

A cover is the letters from `start` up to `stop` that a style is on.
-/

structure Cover where
  start : Nat
  stop : Nat
deriving Repr, DecidableEq

namespace Cover

/-- The style is on letter `i`. -/
def On (c : Cover) (i : Nat) : Prop := c.start ≤ i ∧ i < c.stop

/-- Neither of two covers cuts the other: markers can be written for both. -/
def Nests (c d : Cover) : Prop :=
  c.stop ≤ d.start ∨ d.stop ≤ c.start ∨
  (c.start ≤ d.start ∧ d.stop ≤ c.stop) ∨ (d.start ≤ c.start ∧ c.stop ≤ d.stop)

end Cover

open Cover

/-- New letters have the style: those typed over a selection when its first
letter has it, those typed at a caret when the letter in front has it. -/
def goesOn (a b n : Nat) (c : Cover) : Bool :=
  0 < n && ((a < b && c.start ≤ a && a < c.stop) || (a == b && c.start < a && a ≤ c.stop))

/-- `replaced` on one cover. -/
def edit (a b n : Nat) (c : Cover) : Cover where
  start := if c.start < a || goesOn a b n c then c.start else max c.start b - b + a + n
  stop := if b < c.stop then c.stop - b + a + n else if goesOn a b n c then a + n else min c.stop a

/-- A letter in front of the edit keeps its styles. -/
theorem before_kept (a b n i : Nat) (c : Cover) (h : a ≤ b) (hi : i < a) :
    (edit a b n c).On i ↔ c.On i := by
  simp only [edit, goesOn, On]
  grind

/-- A letter behind the edit keeps its styles, at its new place. -/
theorem after_kept (a b n i : Nat) (c : Cover) (h : a ≤ b) (hi : b ≤ i) :
    (edit a b n c).On (i - b + a + n) ↔ c.On i := by
  simp only [edit, goesOn, On]
  grind

/-- Every new letter has the styles that go on, and no other. -/
theorem new_styled (a b n i : Nat) (c : Cover) (h : a ≤ b) (hc : c.start < c.stop) (hi : a ≤ i) (hn : i < a + n) :
    (edit a b n c).On i ↔ goesOn a b n c = true := by
  simp only [edit, goesOn, On]
  grind

/-- Styles that nest still nest, unless the edit takes all of one. -/
theorem nests_kept (a b n : Nat) (c d : Cover) (h : a ≤ b) (hc : c.start < c.stop) (hd : d.start < d.stop) (hn : c.Nests d) :
    (edit a b n c).Nests (edit a b n d) ∨
    (edit a b n c).stop ≤ (edit a b n c).start ∨ (edit a b n d).stop ≤ (edit a b n d).start := by
  simp only [edit, goesOn, Nests] at *
  grind (splits := 40)

/-- Two of a kind that meet are one cover, on the same letters. -/
theorem joined_same (c d : Cover) (i : Nat) (hc : c.start ≤ c.stop) (hd : d.start ≤ d.stop) (meet : c.stop = d.start) :
    (Cover.mk c.start d.stop).On i ↔ c.On i ∨ d.On i := by
  simp only [On]
  omega

/-- Every edit of every cover in a text of four letters, for the test that
holds `replaced` to this definition. -/
def main : IO Unit := do
  let upTo (k : Nat) := List.range (k + 1)
  for a in upTo 4 do for b in upTo 4 do for n in upTo 2 do for s in upTo 4 do for e in upTo 4 do
    if a ≤ b && s < e then
      let c := edit a b n ⟨s, e⟩
      let left := if c.start < c.stop then s!"{c.start}\t{c.stop}" else "gone\tgone"
      IO.println s!"{a}\t{b}\t{n}\t{s}\t{e}\t{left}"
