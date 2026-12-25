/-!
The edits of styled text (`src/codemirror/inline/model.ts`, `style.ts`),
proved for text of any length: `n` letters in place of those from `a` to `b`
(`replaced`), and a style put on the letters from `f` to `t` or taken off them
(`withStyle`, `withoutStyle`).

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

/-- The style is on letter `i` through one of its covers. -/
def OnAny (cs : List Cover) (i : Nat) : Prop := ∃ c ∈ cs, c.On i

/-- The cover meets the letters from `f` to `t`, or stands against them. -/
def touches (f t : Nat) (c : Cover) : Bool := c.start ≤ t && f ≤ c.stop

def widen (f t : Nat) (w c : Cover) : Cover :=
  if touches f t c then ⟨min w.start c.start, max w.stop c.stop⟩ else w

/-- `withStyle`: one cover for the letters and all of its kind they touch. -/
def putOn (f t : Nat) (cs : List Cover) : List Cover :=
  cs.foldl (widen f t) ⟨f, t⟩ :: cs.filter (fun c => !touches f t c)

theorem widen_on (f t i : Nat) (w c : Cover) (hf : w.start ≤ f) (ht : t ≤ w.stop) :
    (widen f t w c).On i ↔ w.On i ∨ (touches f t c = true ∧ c.On i) := by
  simp only [widen, touches, On]
  grind

theorem widened_on (f t i : Nat) (cs : List Cover) :
    ∀ w : Cover, w.start ≤ f → t ≤ w.stop →
      ((cs.foldl (widen f t) w).On i ↔ w.On i ∨ ∃ c ∈ cs, touches f t c = true ∧ c.On i) := by
  induction cs with
  | nil => simp
  | cons c cs ih =>
    intro w hf ht
    have hw : (widen f t w c).start ≤ f ∧ t ≤ (widen f t w c).stop := by
      simp only [widen]; grind
    rw [List.foldl_cons, ih _ hw.1 hw.2, widen_on f t i w c hf ht]
    simp only [List.mem_cons, exists_eq_or_imp, or_assoc]

/-- A style put on letters is on those, and elsewhere where it was. -/
theorem put_on (f t i : Nat) (cs : List Cover) :
    OnAny (putOn f t cs) i ↔ (f ≤ i ∧ i < t) ∨ OnAny cs i := by
  simp only [OnAny, putOn, List.mem_cons, exists_eq_or_imp, List.mem_filter,
    widened_on f t i cs ⟨f, t⟩ (Nat.le_refl f) (Nat.le_refl t)]
  constructor
  · rintro ((h | ⟨c, hc, _, h⟩) | ⟨c, ⟨hc, _⟩, h⟩)
    · exact .inl h
    · exact .inr ⟨c, hc, h⟩
    · exact .inr ⟨c, hc, h⟩
  · rintro (h | ⟨c, hc, h⟩)
    · exact .inl (.inl h)
    · cases ht : touches f t c
      · exact .inr ⟨c, ⟨hc, by simp [ht]⟩, h⟩
      · exact .inl (.inr ⟨c, hc, ht, h⟩)

/-- `withoutStyle`: what is left of each cover on either side. -/
def takeOff (f t : Nat) (cs : List Cover) : List Cover :=
  cs.flatMap fun c => [⟨c.start, min c.stop f⟩, ⟨max c.start t, c.stop⟩]

/-- A style taken off letters is on none of them, and elsewhere where it was. -/
theorem taken_off (f t i : Nat) (cs : List Cover) :
    OnAny (takeOff f t cs) i ↔ OnAny cs i ∧ ¬(f ≤ i ∧ i < t) := by
  simp only [OnAny, takeOff, List.mem_flatMap, List.mem_cons, List.not_mem_nil, or_false, On]
  constructor
  · rintro ⟨d, ⟨c, hc, rfl | rfl⟩, h1, h2⟩
    · exact ⟨⟨c, hc, by grind⟩, by grind⟩
    · exact ⟨⟨c, hc, by grind⟩, by grind⟩
  · rintro ⟨⟨c, hc, h1, h2⟩, out⟩
    by_cases hi : i < f
    · exact ⟨_, ⟨c, hc, .inl rfl⟩, by grind⟩
    · exact ⟨_, ⟨c, hc, .inr rfl⟩, by grind⟩

/-- `nested`, where `d` starts in `c` and ends behind it: `d` in two. -/
def halves (c d : Cover) : Cover × Cover := (⟨d.start, c.stop⟩, ⟨c.stop, d.stop⟩)

/-- The two halves are on the letters of the whole, and neither crosses `c`. -/
theorem halves_nest (c d : Cover) (i : Nat) (h1 : c.start < d.start) (h2 : d.start < c.stop) (h3 : c.stop < d.stop) :
    (d.On i ↔ (halves c d).1.On i ∨ (halves c d).2.On i) ∧ c.Nests (halves c d).1 ∧ c.Nests (halves c d).2 := by
  simp only [halves, On, Nests]
  grind

def shown (cs : List Cover) : String :=
  let kept := (cs.filter fun c => c.start < c.stop).mergeSort (fun c d => c.start ≤ d.start)
  " ".intercalate (kept.map fun c => s!"{c.start}-{c.stop}")

/-- The answers for a short text, for the tests that hold `replaced`,
`withStyle`, `withoutStyle` and `nested` to these definitions. -/
def main (args : List String) : IO Unit := do
  let upTo (k : Nat) := List.range (k + 1)
  if args == ["styles"] then
    for s in upTo 5 do for e in upTo 5 do for s' in upTo 5 do for e' in upTo 5 do
      if s < e && s' < e' then
        let (c, d) : Cover × Cover := (⟨s, e⟩, ⟨s', e'⟩)
        if e < s' then
          for f in upTo 5 do for t in upTo 5 do
            if f < t then
              IO.println s!"on\t{f}-{t}\t{shown [c, d]}\t{shown (putOn f t [c, d])}"
              IO.println s!"off\t{f}-{t}\t{shown [c, d]}\t{shown (takeOff f t [c, d])}"
        if s < s' && s' < e && e < e' then
          IO.println s!"cross\t{s}-{e}\t{s'}-{e'}\t{shown [(halves c d).1, (halves c d).2]}"
  else
    for a in upTo 4 do for b in upTo 4 do for n in upTo 2 do for s in upTo 4 do for e in upTo 4 do
      if a ≤ b && s < e then
        let c := edit a b n ⟨s, e⟩
        let left := if c.start < c.stop then s!"{c.start}\t{c.stop}" else "gone\tgone"
        IO.println s!"{a}\t{b}\t{n}\t{s}\t{e}\t{left}"
