/-!
The prefixes of a note's lines (`src/codemirror/structure/print.ts`), proved
for lists and quotes of any depth and notes of any length: the lines written
from their quotes and items are read back in the same quotes and items.

The reader is CommonMark's: a line goes on in the containers open above it
(`continues`), then opens its own (`opens`). `block-prefix.tsv` holds the
editor's parser to it.
-/

abbrev Line := List Char

/-- A quote, or an item with the columns in front of its marker, the marker,
and the spaces after it. -/
inductive Container where
  | quote
  | item (indent : Nat) (marker : Line) (padding : Nat)
deriving Repr, DecidableEq

namespace Container

/-- The columns an item takes on its further lines. -/
def width : Container → Nat
  | quote => 2
  | item indent marker padding => indent + marker.length + padding

end Container

open Container

def spaces (n : Nat) : Line := List.replicate n ' '

/-- The prefix on the line a container opens on. -/
def opening : Container → Line
  | quote => ['>', ' ']
  | item indent marker padding => spaces indent ++ marker ++ spaces padding

/-- The prefix on its further lines. -/
def further : Container → Line
  | quote => ['>', ' ']
  | c => spaces c.width

/-! ## The reader -/

def leading (s : Line) : Nat := (s.takeWhile (· == ' ')).length

def isBlank (s : Line) : Bool := s.all (· == ' ')

def isBullet (c : Char) : Bool := c == '-' || c == '*' || c == '+'

/-- The marker `s` starts with, and what follows it. -/
def marker? : Line → Option (Line × Line)
  | [] => none
  | c :: rest =>
    if isBullet c then some ([c], rest)
    else
      let digits := (c :: rest).takeWhile Char.isDigit
      match (c :: rest).dropWhile Char.isDigit with
      | d :: after => if 0 < digits.length && digits.length ≤ 9 && (d == '.' || d == ')') then some (digits ++ [d], after) else none
      | [] => none

/-- Three or more of one of `-`, `*` and `_`, and nothing else: a rule. -/
def isRule (s : Line) : Bool :=
  match s.filter (· != ' ') with
  | c :: rest => (c == '-' || c == '*' || c == '_') && 2 ≤ rest.length && rest.all (· == c)
  | [] => false

def afterQuote : Line → Line
  | ' ' :: rest => rest
  | s => s

/-- What is left of a line that goes on in `c`, or nothing where it does not. -/
def continues (c : Container) (s : Line) : Option Line :=
  match c with
  | quote =>
    if leading s ≤ 3 then
      match s.drop (leading s) with
      | '>' :: rest => some (afterQuote rest)
      | _ => none
    else none
  | item .. => if isBlank s then some [] else if c.width ≤ leading s then some (s.drop c.width) else none

/-- The container a line opens, and what is left of the line. -/
def opens (s : Line) : Option (Container × Line) :=
  if 3 < leading s || isRule s then none
  else
    match s.drop (leading s) with
    | '>' :: rest => some (quote, afterQuote rest)
    | body =>
      match marker? body with
      | none => none
      | some (marker, rest) =>
        if isBlank rest then some (item (leading s) marker 1, [])
        else if leading rest = 0 then none
        else if leading rest ≤ 4 then some (item (leading s) marker (leading rest), rest.drop (leading rest))
        else some (item (leading s) marker 1, rest.drop 1)

/-- Every container a line opens, outermost first. -/
def opened : Nat → Line → List Container × Line
  | 0, s => ([], s)
  | n + 1, s =>
    match opens s with
    | none => ([], s)
    | some (c, rest) => let (cs, text) := opened n rest; (c :: cs, text)

/-- The open containers a line goes on in, and what is left of it. -/
def matched : List Container → Line → List Container × Line
  | [], s => ([], s)
  | c :: cs, s =>
    match continues c s with
    | none => ([], s)
    | some rest => let (more, text) := matched cs rest; (c :: more, text)

/-! ## Text and containers a line can be written from -/

def IsMarker (m : Line) : Prop :=
  (∃ c, isBullet c = true ∧ m = [c]) ∨
  (∃ ds d, m = ds ++ [d] ∧ 0 < ds.length ∧ ds.length ≤ 9 ∧ (∀ x ∈ ds, x.isDigit = true) ∧ (d = '.' ∨ d = ')'))

def Container.Valid : Container → Prop
  | quote => True
  | item indent marker padding => indent ≤ 3 ∧ IsMarker marker ∧ 1 ≤ padding ∧ padding ≤ 4

/-- Text that opens no container of its own, starts at its first letter and
has a letter no rule has. -/
structure Solid (text : Line) : Prop where
  opensNone : opens text = none
  start : ∃ c rest, text = c :: rest ∧ c ≠ ' ' ∧ c ≠ '>'
  letter : ∃ c ∈ text, c ≠ ' ' ∧ c ≠ '-' ∧ c ≠ '*' ∧ c ≠ '_'

/-! ## One container -/

theorem leading_spaces (n : Nat) (s : Line) : leading (spaces n ++ s) = n + leading s := by
  induction n with
  | zero => simp [spaces]
  | succ n ih =>
    simp only [spaces, leading, List.replicate_succ, List.cons_append, List.takeWhile_cons] at ih ⊢
    simp; omega

theorem drop_spaces (n : Nat) (s : Line) : (spaces n ++ s).drop n = s := by
  simp [spaces]

theorem leading_zero {c : Char} {s : Line} (h : c ≠ ' ') : leading (c :: s) = 0 := by
  simp [leading, h]

theorem not_blank {s : Line} (h : ∃ c ∈ s, c ≠ ' ') : isBlank s = false := by
  obtain ⟨c, hc, hn⟩ := h
  simp only [isBlank, List.all_eq_false]
  exact ⟨c, hc, by simpa using hn⟩

theorem no_rule {s : Line} (h : ∃ c ∈ s, c ≠ ' ' ∧ c ≠ '-' ∧ c ≠ '*' ∧ c ≠ '_') : isRule s = false := by
  obtain ⟨c, hc, h1, h2, h3, h4⟩ := h
  have mem : c ∈ s.filter (· != ' ') := by simp [List.mem_filter, hc, h1]
  unfold isRule
  split
  · next d rest heq =>
    rw [heq] at mem
    rcases List.mem_cons.mp mem with e | e
    · subst e; simp [h2, h3, h4]
    · cases hd : (d == '-' || d == '*' || d == '_')
      · simp
      · have : (rest.all (· == d)) = false := by
          simp only [List.all_eq_false]
          refine ⟨c, e, ?_⟩
          intro hcd
          have hcd := beq_iff_eq.mp hcd
          subst hcd
          simp [h2, h3, h4] at hd
        simp [this]
  · rfl

/-- A further line of a container goes on in it, and its text is what follows
the prefix. -/
theorem goes_on (c : Container) (s : Line) (h : ∃ x ∈ s, x ≠ ' ') : continues c (further c ++ s) = some s := by
  cases c with
  | quote => simp [continues, further, leading, afterQuote]
  | item i m p =>
    have nb : isBlank (spaces (item i m p).width ++ s) = false := by
      obtain ⟨x, hx, hn⟩ := h
      exact not_blank ⟨x, by simp [hx], hn⟩
    simp only [continues, further, nb, leading_spaces, drop_spaces]
    simp

theorem bullet_facts {c : Char} (h : isBullet c = true) : c ≠ ' ' ∧ c ≠ '>' := by
  constructor <;> intro e <;> subst e <;> simp [isBullet] at h

theorem digit_facts {c : Char} (h : c.isDigit = true) : c ≠ ' ' ∧ c ≠ '>' ∧ isBullet c = false := by
  refine ⟨?_, ?_, ?_⟩
  · intro e; subst e; revert h; decide
  · intro e; subst e; revert h; decide
  · cases hb : isBullet c
    · rfl
    · simp only [isBullet, Bool.or_eq_true, beq_iff_eq] at hb
      rcases hb with (e | e) | e <;> subst e <;> revert h <;> decide

/-- A marker starts at a letter that is no space and no `>`. -/
theorem marker_start {m : Line} (h : IsMarker m) : ∃ c rest, m = c :: rest ∧ c ≠ ' ' ∧ c ≠ '>' := by
  rcases h with ⟨c, hb, rfl⟩ | ⟨ds, d, rfl, h0, _, hd, _⟩
  · exact ⟨c, [], rfl, bullet_facts hb⟩
  · cases ds with
    | nil => simp at h0
    | cons c ds => exact ⟨c, ds ++ [d], rfl, (digit_facts (hd c (by simp))).1, (digit_facts (hd c (by simp))).2.1⟩

theorem takeWhile_digits (ds : Line) (d : Char) (s : Line) (h : ∀ x ∈ ds, x.isDigit = true) (hd : d.isDigit = false) :
    (ds ++ d :: s).takeWhile Char.isDigit = ds ∧ (ds ++ d :: s).dropWhile Char.isDigit = d :: s := by
  induction ds with
  | nil => simp [hd]
  | cons c ds ih =>
    have hc := h c (by simp)
    have := ih (fun x hx => h x (by simp [hx]))
    simp [hc, this]

/-- The marker written is the marker read. -/
theorem reads_marker {m : Line} (h : IsMarker m) (s : Line) : marker? (m ++ s) = some (m, s) := by
  rcases h with ⟨c, hb, rfl⟩ | ⟨ds, d, rfl, h0, h9, hd, he⟩
  · simp [marker?, hb]
  · have nd : d.isDigit = false := by rcases he with rfl | rfl <;> decide
    have key := takeWhile_digits ds d s hd nd
    cases ds with
    | nil => simp at h0
    | cons c ds =>
      have hb := (digit_facts (hd c (by simp))).2.2
      simp only [List.append_assoc, List.cons_append, List.nil_append] at key ⊢
      simp only [marker?, hb, key.1, key.2]
      have : (d == '.' || d == ')') = true := by rcases he with rfl | rfl <;> decide
      simp [this]
      simp at h9; omega

/-- A line that starts with a container's opening opens that container. -/
theorem opens_it (c : Container) (s : Line) (hv : c.Valid) (hs : c ≠ quote → ∃ x rest, s = x :: rest ∧ x ≠ ' ')
    (hr : isRule (opening c ++ s) = false) : opens (opening c ++ s) = some (c, s) := by
  cases c with
  | quote => simp [opens, opening, leading, afterQuote] at hr ⊢; exact hr
  | item i m p =>
    obtain ⟨hi, hm, h1, h4⟩ := hv
    obtain ⟨x, rest, rfl, hx⟩ := hs (by simp)
    obtain ⟨y, ys, rfl, hy, hq⟩ := marker_start hm
    have lead : leading (opening (item i (y :: ys) p) ++ x :: rest) = i := by
      simp only [opening, List.append_assoc, leading_spaces, List.cons_append, leading_zero hy]; omega
    have body : (opening (item i (y :: ys) p) ++ x :: rest).drop i = (y :: ys) ++ (spaces p ++ x :: rest) := by
      simp only [opening, List.append_assoc, drop_spaces]
    have mark := reads_marker hm (spaces p ++ x :: rest)
    have nb : isBlank (spaces p ++ x :: rest) = false := not_blank ⟨x, by simp, hx⟩
    have lp : leading (spaces p ++ x :: rest) = p := by rw [leading_spaces, leading_zero hx]; omega
    unfold opens
    rw [lead, body, hr]
    simp only [List.cons_append] at mark ⊢
    split
    · next h => simp at h; omega
    · split
      · next h => simp at h; exact absurd h.1 hq
      · rw [mark]
        simp only [nb, lp, drop_spaces]
        simp
        omega

/-! ## A line -/

/-- A line: the containers it goes on in, those it opens, and its text. With
nothing opened and no text it is empty. -/
structure Row where
  kept : List Container
  new : List Container
  text : Line
deriving Repr, DecidableEq

def Row.containers (r : Row) : List Container := r.kept ++ r.new

def Row.Empty (r : Row) : Prop := r.new = [] ∧ r.text = []

def writeNew (cs : List Container) (text : Line) : Line := cs.foldr (fun c s => opening c ++ s) text

def writeKept (cs : List Container) (s : Line) : Line := cs.foldr (fun c s => further c ++ s) s

/-- An empty line writes its quotes, and no space at its end. -/
def writeEmpty : List Container → Line
  | [] => []
  | c :: cs =>
    match c, writeEmpty cs with
    | quote, [] => ['>']
    | _, [] => []
    | c, s => further c ++ s

def Row.write (r : Row) : Line :=
  if r.new = [] ∧ r.text = [] then writeEmpty r.kept else writeKept r.kept (writeNew r.new r.text)

/-- An item that opens on the line of the item around it starts at its text. -/
def Stacks : List Container → Prop
  | item .. :: item i m p :: cs => i = 0 ∧ Stacks (item i m p :: cs)
  | _ :: cs => Stacks cs
  | [] => True

/-- The letter that keeps a line from being a rule is in every line that ends in it. -/
theorem written_letter (cs : List Container) (text : Line) (P : Char → Prop) (h : ∃ c ∈ text, P c) : ∃ c ∈ writeNew cs text, P c := by
  induction cs with
  | nil => exact h
  | cons c cs ih => obtain ⟨x, hx, hp⟩ := ih; exact ⟨x, by simp [writeNew] at hx ⊢; simp [hx], hp⟩

/-- What follows an item on its line starts at once. -/
theorem starts (cs : List Container) (text : Line) (ht : ∃ c rest, text = c :: rest ∧ c ≠ ' ') (hv : ∀ c ∈ cs, c.Valid)
    (h0 : ∀ i m p rest, cs = item i m p :: rest → i = 0) : ∃ x rest, writeNew cs text = x :: rest ∧ x ≠ ' ' := by
  cases cs with
  | nil => exact ht
  | cons c cs =>
    cases c with
    | quote => exact ⟨'>', ' ' :: writeNew cs text, rfl, by decide⟩
    | item i m p =>
      obtain rfl := h0 i m p cs rfl
      have valid : (item 0 m p).Valid := hv _ (by simp)
      obtain ⟨y, ys, rfl, hy, _⟩ := marker_start valid.2.1
      exact ⟨y, ys ++ spaces p ++ writeNew cs text, by simp [writeNew, opening, spaces], hy⟩

/-- Every container a line opens is read, with the line's text left. -/
theorem opened_all (cs : List Container) (text : Line) (n : Nat) (hn : cs.length ≤ n) (ht : Solid text)
    (hv : ∀ c ∈ cs, c.Valid) (hs : Stacks cs) : opened n (writeNew cs text) = (cs, text) := by
  induction cs generalizing n with
  | nil => cases n <;> simp [opened, writeNew, ht.opensNone]
  | cons c cs ih =>
    cases n with
    | zero => simp at hn
    | succ n =>
      have tail : Stacks cs := by
        cases c with
        | quote => simpa [Stacks] using hs
        | item =>
          cases cs with
          | nil => trivial
          | cons d ds =>
            cases d with
            | quote => simpa [Stacks] using hs
            | item => exact hs.2
      have rule : isRule (opening c ++ writeNew cs text) = false := no_rule (written_letter (c :: cs) text _ ht.letter)
      have first : c ≠ quote → ∃ x rest, writeNew cs text = x :: rest ∧ x ≠ ' ' := by
        intro hc
        obtain ⟨x, rest, e, h1, _⟩ := ht.start
        refine starts cs text ⟨x, rest, e, h1⟩ (fun d hd => hv d (by simp [hd])) ?_
        rintro i m p rest rfl
        cases c with
        | quote => exact absurd rfl hc
        | item => exact hs.1
      have one := opens_it c (writeNew cs text) (hv c (by simp)) first rule
      have rest := ih n (by simpa using hn) (fun d hd => hv d (by simp [hd])) tail
      show opened (n + 1) (opening c ++ writeNew cs text) = _
      simp only [opened, one, rest]

/-- A line goes on in the containers it is written for, and in no other open one. -/
theorem matched_kept (kept dropped : List Container) (s : Line) (hs : ∃ x ∈ s, x ≠ ' ')
    (stop : ∀ d ds, dropped = d :: ds → continues d s = none) : matched (kept ++ dropped) (writeKept kept s) = (kept, s) := by
  induction kept with
  | nil =>
    cases dropped with
    | nil => rfl
    | cons d ds => simp [matched, writeKept, stop d ds rfl]
  | cons c cs ih =>
    have letter : ∃ x ∈ writeKept cs s, x ≠ ' ' := by
      obtain ⟨x, hx, hn⟩ := hs
      refine ⟨x, ?_, hn⟩
      clear ih stop
      induction cs with
      | nil => exact hx
      | cons d ds ihd => simp [writeKept] at ihd ⊢; simp [ihd]
    show matched (c :: (cs ++ dropped)) (further c ++ writeKept cs s) = _
    simp only [matched, goes_on c _ letter, ih]

/-- An empty line goes on in its containers, and leaves a quote it has no `>` for. -/
theorem matched_empty (kept dropped : List Container) (stop : ∀ d ds, dropped = d :: ds → d = quote) :
    matched (kept ++ dropped) (writeEmpty kept) = (kept, []) := by
  have nothing : ∀ d ds, dropped = d :: ds → continues d [] = none := by
    intro d ds h; rw [stop d ds h]; rfl
  have ends : ∀ cs : List Container, writeEmpty cs = [] ∨ ∃ x ∈ writeEmpty cs, x ≠ ' ' := by
    intro cs
    induction cs with
    | nil => exact .inl rfl
    | cons c cs ih =>
      rcases ih with h | ⟨x, hx, hn⟩
      · cases c
        · right; exact ⟨'>', by simp [writeEmpty, h], by decide⟩
        · left; simp [writeEmpty, h]
      · right
        refine ⟨x, ?_, hn⟩
        cases hw : writeEmpty cs with
        | nil => simp [hw] at hx
        | cons y ys => cases c <;> simp_all [writeEmpty]
  induction kept with
  | nil =>
    cases dropped with
    | nil => rfl
    | cons d ds => simp [matched, writeEmpty, nothing d ds rfl]
  | cons c cs ih =>
    rcases ends cs with h | ⟨x, hx, hn⟩
    · rw [h] at ih
      cases c with
      | quote => simp only [List.cons_append, writeEmpty, h, matched]; simp [continues, leading, afterQuote, ih]
      | item => simp only [List.cons_append, writeEmpty, h, matched]; simp [continues, isBlank, ih]
    · have w : writeEmpty (c :: cs) = further c ++ writeEmpty cs := by
        cases hw : writeEmpty cs with
        | nil => simp [hw] at hx
        | cons y ys => cases c <;> simp [writeEmpty, hw]
      rw [List.cons_append, w]
      simp only [matched, goes_on c _ ⟨x, hx, hn⟩, ih]

/-! ## A note -/

/-- A marker that starts a list under the line of a paragraph: a bullet, or 1. -/
def interrupts : Container → Bool
  | quote => true
  | item _ marker _ =>
    match marker.takeWhile Char.isDigit with
    | [] => true
    | ds => ds.foldl (fun n d => 10 * n + (d.toNat - '0'.toNat)) 0 == 1

/-- What the lines above leave open: the containers, and whether the last line
is of a paragraph, which takes in the next. -/
structure State where
  open_ : List Container
  para : Bool

def isPara : Line → Bool
  | '#' :: _ => false
  | [] => false
  | _ => true

/-- The row a line is read as. -/
def readLine (st : State) (s : Line) : Row :=
  let (kept, rest) := matched st.open_ s
  let (new, text) := opened rest.length rest
  if isBlank rest then ⟨kept, [], []⟩
  else if st.para && kept.length == st.open_.length then
    match new with
    | [] => ⟨kept, [], text⟩
    | c :: _ => if interrupts c then ⟨kept, new, text⟩ else ⟨kept, [], rest⟩
  -- A paragraph goes on without the prefixes of its containers.
  else if st.para && new.isEmpty && isPara text then ⟨st.open_, [], text⟩
  else ⟨kept, new, text⟩

def Row.after (r : Row) : State := ⟨r.containers, isPara r.text⟩

def readNote (st : State) : List Line → List Row
  | [] => []
  | s :: rest => let r := readLine st s; r :: readNote r.after rest

/-- The quotes and items of a line do not depend on the lines below it. -/
theorem note_above (st : State) (above below : List Line) :
    (readNote st (above ++ below)).take above.length = readNote st above := by
  induction above generalizing st with
  | nil => simp [readNote]
  | cons s rest ih => simp [readNote, ih]

/-- A line that opens `new` leaves `d` when it stands in front of `d`'s text,
and does not go on in its quote. -/
def Leaves (d : Container) (new : List Container) : Prop :=
  match d, new with
  | quote, quote :: _ => False
  | quote, _ => True
  | item i m p, item j _ _ :: _ => j < (item i m p).width
  | item i m p, _ => 0 < (item i m p).width

/-- The row can stand under the lines that left `st`. -/
def Fits (st : State) (r : Row) : Prop :=
  ∃ dropped, st.open_ = r.kept ++ dropped ∧
    ((r.Empty ∧ ∀ d ds, dropped = d :: ds → d = quote) ∨
     (Solid r.text ∧ (∀ c ∈ r.new, c.Valid) ∧ Stacks r.new ∧ (∀ d ds, dropped = d :: ds → Leaves d r.new) ∧
      (st.para = true → (dropped = [] → ∀ c cs, r.new = c :: cs → interrupts c = true) ∧
        (dropped ≠ [] → r.new ≠ [] ∨ isPara r.text = false))))

def Sound (st : State) : List Row → Prop
  | [] => True
  | r :: rest => Fits st r ∧ Sound r.after rest

theorem leaves_it (d : Container) (new : List Container) (text : Line) (ht : Solid text) (hv : ∀ c ∈ new, c.Valid)
    (h : Leaves d new) : continues d (writeNew new text) = none := by
  have nb : isBlank (writeNew new text) = false := by
    obtain ⟨c, hc, hn, _⟩ := ht.letter
    exact not_blank (written_letter new text (· ≠ ' ') ⟨c, hc, hn⟩)
  cases new with
  | nil =>
    obtain ⟨c, rest, rfl, hc, hq⟩ := ht.start
    cases d with
    | quote => simp [writeNew, continues, leading_zero hc, hq]
    | item i m p => simp only [writeNew, List.foldr_nil] at nb ⊢; simp only [Leaves] at h; simp [continues, nb, leading_zero hc]; omega
  | cons c cs =>
    cases c with
    | quote =>
      cases d with
      | quote => exact absurd h id
      | item i m p =>
        have : leading (writeNew (quote :: cs) text) = 0 := by simp [writeNew, opening, leading]
        simp only [Leaves] at h; simp [continues, nb, this]; omega
    | item j m' p' =>
      have valid : (item j m' p').Valid := hv _ (by simp)
      obtain ⟨y, ys, rfl, hy, hq⟩ := marker_start valid.2.1
      have lead : leading (writeNew (item j (y :: ys) p' :: cs) text) = j := by
        simp only [writeNew, List.foldr_cons, opening, List.append_assoc, leading_spaces, List.cons_append, leading_zero hy]; omega
      have body : (writeNew (item j (y :: ys) p' :: cs) text).drop j = (y :: ys) ++ (spaces p' ++ writeNew cs text) := by
        simp only [writeNew, List.foldr_cons, opening, List.append_assoc, drop_spaces]
      cases d with
      | quote => simp only [continues, lead, body]; simp [hq]
      | item i m p => simp only [Leaves] at h; simp [continues, nb, lead]; omega

theorem opening_length (cs : List Container) (text : Line) (hv : ∀ c ∈ cs, c.Valid) : cs.length ≤ (writeNew cs text).length := by
  induction cs with
  | nil => simp
  | cons c cs ih =>
    have := ih (fun d hd => hv d (by simp [hd]))
    have one : 1 ≤ (opening c).length := by
      cases c with
      | quote => simp [opening]
      | item i m p =>
        have valid : (item i m p).Valid := hv _ (by simp)
        have := valid.2.2.1
        simp [opening, spaces]; omega
    show cs.length + 1 ≤ (opening c ++ writeNew cs text).length
    rw [List.length_append]; omega

/-- A row that fits is read back as it was. -/
theorem reads_row (st : State) (r : Row) (h : Fits st r) : readLine st r.write = r := by
  obtain ⟨dropped, ho, ⟨⟨hn, ht⟩, hq⟩ | ⟨ht, hv, hs, hl, hp⟩⟩ := h
  · obtain ⟨kept, new, text⟩ := r
    simp only at ho hn ht hq
    subst hn ht
    simp [readLine, Row.write, ho, matched_empty kept dropped hq, isBlank]
  · obtain ⟨kept, new, text⟩ := r
    simp only at ho ht hv hs hl hp
    have nonempty : ¬ (new = [] ∧ text = []) := by
      rintro ⟨_, h⟩; obtain ⟨c, rest, e, _⟩ := ht.start; simp [h] at e
    have letter : ∃ x ∈ writeNew new text, x ≠ ' ' := by
      obtain ⟨c, hc, hn, _⟩ := ht.letter; exact written_letter _ _ (· ≠ ' ') ⟨c, hc, hn⟩
    have m := matched_kept kept dropped _ letter (fun d ds e => leaves_it d new text ht hv (hl d ds e))
    have o := opened_all new text _ (opening_length new text hv) ht hv hs
    have nb := not_blank letter
    unfold readLine
    rw [show Row.write ⟨kept, new, text⟩ = writeKept kept (writeNew new text) by simp only [Row.write, ite_eq_right nonempty], ho, m]
    simp only [o, nb]
    cases hpara : st.para with
    | false => simp
    | true =>
      obtain ⟨h1, h2⟩ := hp hpara
      cases dropped with
      | nil => cases new with
        | nil => simp
        | cons c cs => simp [h1 rfl c cs rfl]
      | cons d ds => cases new with
        | nil => simp at h2 ⊢; simp [h2]
        | cons c cs => simp

/-- **A note written from its containers is read back in the same ones.** -/
theorem reads_note (st : State) (rows : List Row) (h : Sound st rows) : readNote st (rows.map Row.write) = rows := by
  induction rows generalizing st with
  | nil => rfl
  | cons r rest ih => simp only [List.map_cons, readNote, reads_row st r h.1, ih _ h.2]

/-! ## Enter in an item

The item splits: a new one follows it, and the lines below that stood in the
first stand in the new one (`structure/splitItem.ts`). -/

/-- The lines below that stand in the item at place `k` stand in `added`. -/
def moveRest (k : Nat) (added : Container) : List Row → List Row
  | [] => []
  | r :: rest => if k < r.kept.length then { r with kept := r.kept.set k added } :: moveRest k added rest else r :: rest

/-- What a line needs to leave an item, it has in front of a wider one too. -/
theorem leaves_wider (i j : Nat) (m m' : Line) (p p' : Nat) (new : List Container)
    (hw : (item i m p).width ≤ (item j m' p').width) (h : Leaves (item i m p) new) : Leaves (item j m' p') new := by
  cases new with
  | nil => simp only [Leaves] at h ⊢; omega
  | cons c cs => cases c <;> simp only [Leaves] at h ⊢ <;> omega

theorem rest_sound (outer more : List Container) (i j : Nat) (m m' : Line) (p p' : Nat) (para : Bool) (rows : List Row)
    (hw : (item i m p).width ≤ (item j m' p').width) (h : Sound ⟨outer ++ item i m p :: more, para⟩ rows) :
    Sound ⟨outer ++ item j m' p' :: more, para⟩ (moveRest outer.length (item j m' p') rows) := by
  induction rows generalizing more para with
  | nil => trivial
  | cons r rest ih =>
    obtain ⟨⟨dropped, ho, hc⟩, hrest⟩ := h
    obtain ⟨kept, new, text⟩ := r
    simp only at ho hc
    unfold moveRest
    split
    · next hk =>
      simp only at hk
      -- The line stands in the item: `kept` is `outer`, the item and more.
      obtain ⟨own, hkept, hmore⟩ : ∃ own, kept = outer ++ item i m p :: own ∧ more = own ++ dropped := by
        rcases List.append_eq_append_iff.mp ho with ⟨a, h1, h2⟩ | ⟨a, h1, h2⟩
        · cases a with
          | nil => simp at h1; subst h1; simp at hk
          | cons x xs =>
            simp only [List.cons_append, List.cons.injEq] at h2
            obtain ⟨rfl, h2⟩ := h2
            exact ⟨xs, h1, h2⟩
        · subst h1; simp at hk; omega
      subst hkept hmore
      have set : (outer ++ item i m p :: own).set outer.length (item j m' p') = outer ++ item j m' p' :: own := by simp
      refine ⟨⟨dropped, by simp [set], by simpa only [set, Row.Empty] using hc⟩, ?_⟩
      have := ih (own ++ new) (isPara text) (by simpa [Row.after, Row.containers] using hrest)
      simpa [Row.after, Row.containers, set] using this
    · next hk =>
      simp only at hk
      obtain ⟨gone, houter, hd⟩ : ∃ gone, outer = kept ++ gone ∧ dropped = gone ++ item i m p :: more := by
        rcases List.append_eq_append_iff.mp ho with ⟨a, h1, h2⟩ | ⟨a, h1, h2⟩
        · cases a with
          | nil => exact ⟨[], by simpa using h1.symm, by simpa using h2.symm⟩
          | cons x xs => subst h1; simp at hk
        · exact ⟨a, h1, h2⟩
      subst houter hd
      refine ⟨⟨gone ++ item j m' p' :: more, by simp, ?_⟩, hrest⟩
      rcases hc with ⟨he, hq⟩ | ⟨ht, hv, hs, hl, hp⟩
      · left; refine ⟨he, ?_⟩
        cases gone with
        | nil => exact absurd (hq _ _ rfl) (by simp)
        | cons g gs => intro d ds e; exact hq d (gs ++ item i m p :: more) (by simp at e ⊢; exact e.1)
      · right; refine ⟨ht, hv, hs, ?_, ?_⟩
        · cases gone with
          | nil => intro d ds e; simp at e; rw [← e.1]; exact leaves_wider i j m m' p p' new hw (hl _ _ rfl)
          | cons g gs => intro d ds e; exact hl d (gs ++ item i m p :: more) (by simp at e ⊢; exact e.1)
        · intro h; refine ⟨fun e => by simp at e, fun _ => (hp h).2 (by simp)⟩

/-- **Enter in the text of an item.** The lines written are read as the item
with the text before the caret, the new one with the text after it in the same
list, and every line below in the containers it stood in, the new item in
place of the split one. -/
theorem enter_reads (st : State) (kept outer : List Container) (i p : Nat) (m m' before after text : Line) (rest : List Row)
    (h : Sound st (⟨kept, outer ++ [item i m p], text⟩ :: rest))
    (hm : IsMarker m') (hw : m.length ≤ m'.length) (hb : Solid before) (ha : Solid after) (same : isPara after = isPara text) :
    let rows := ⟨kept, outer ++ [item i m p], before⟩ :: ⟨kept ++ outer, [item i m' p], after⟩ ::
      moveRest (kept ++ outer).length (item i m' p) rest
    readNote st (rows.map Row.write) = rows := by
  intro rows
  apply reads_note
  obtain ⟨⟨dropped, ho, hc⟩, hrest⟩ := h
  rcases hc with ⟨⟨e, _⟩, _⟩ | ⟨_, hv, hs, hl, hp⟩
  · simp at e
  · have valid : (item i m p).Valid := hv _ (by simp)
    refine ⟨⟨dropped, ho, .inr ⟨hb, hv, hs, hl, fun h => ⟨(hp h).1, fun _ => .inl (by simp)⟩⟩⟩, ?_, ?_⟩
    · refine ⟨[item i m p], by simp [Row.after, Row.containers], .inr ⟨ha, ?_, trivial, ?_, fun _ => ⟨fun e => by simp at e, fun _ => .inl (by simp)⟩⟩⟩
      · intro c hc; simp at hc; subst hc; exact ⟨valid.1, hm, valid.2.2⟩
      · intro d ds e; simp at e; rw [← e.1]
        have := valid.2.2.1
        simp only [Leaves, width]; omega
    · have := rest_sound (kept ++ outer) [] i i m m' p p (isPara text) rest (by simp only [width]; omega) (by simpa [Row.after, Row.containers] using hrest)
      simpa [Row.after, Row.containers, same] using this

/-! ## Backspace after Enter

Backspace at the start of the new item takes its marker, then joins its text
to the item above, where the lines below it stand again. -/

theorem rest_back (outer more : List Container) (own added : Container) (para : Bool) (rows : List Row)
    (h : Sound ⟨outer ++ own :: more, para⟩ rows) :
    moveRest outer.length own (moveRest outer.length added rows) = rows := by
  induction rows generalizing more para with
  | nil => rfl
  | cons r rest ih =>
    obtain ⟨⟨dropped, ho, _⟩, hrest⟩ := h
    obtain ⟨kept, new, text⟩ := r
    simp only at ho
    by_cases hk : outer.length < kept.length
    · obtain ⟨inner, rfl⟩ : ∃ inner, kept = outer ++ own :: inner := by
        rcases List.append_eq_append_iff.mp ho with ⟨a, h1, h2⟩ | ⟨a, h1, _⟩
        · cases a with
          | nil => simp at h1; subst h1; simp at hk
          | cons x xs => simp only [List.cons_append, List.cons.injEq] at h2; exact ⟨xs, by rw [h1, h2.1]⟩
        · subst h1; simp at hk; omega
      have := ih (inner ++ new) (isPara text) (by simpa [Row.after, Row.containers] using hrest)
      simp [moveRest, this]
    · simp [moveRest, hk]

/-- The second item's text joins the first's, and the lines below that stood
in the second, at place `k`, stand in `own`. -/
def join (k : Nat) (own : Container) : List Row → List Row
  | a :: b :: rest => { a with text := a.text ++ b.text } :: moveRest k own rest
  | rows => rows

/-- **Backspace undoes Enter.** Whatever the note, the item and the place of
the caret in its text, the join gives back every line as it was. -/
theorem backspace_undoes_enter (st : State) (kept outer : List Container) (own added : Container) (before after : Line) (rest : List Row)
    (h : Sound st (⟨kept, outer ++ [own], before ++ after⟩ :: rest)) :
    let k := (kept ++ outer).length
    join k own (⟨kept, outer ++ [own], before⟩ :: ⟨kept ++ outer, [added], after⟩ :: moveRest k added rest)
      = ⟨kept, outer ++ [own], before ++ after⟩ :: rest := by
  intro k
  have := rest_back (kept ++ outer) [] own added _ rest (by simpa [Row.after, Row.containers] using h.2)
  simp only [join, k, this]

/-! ## A paste in an item

What is pasted is a note of its own (`structure/pasteLines.ts`). Its first
line gives its text to the line it lands in. An item at its margin follows the
item it lands in, with that list's marker, and every other line stands in the
containers it had, inside the ones it lands in. -/

def nextMarker (m : Line) : Line :=
  match m.takeWhile Char.isDigit with
  | [] => m
  | ds => (toString (ds.foldl (fun n d => 10 * n + (d.toNat - '0'.toNat)) 0 + 1)).toList ++ m.dropWhile Char.isDigit

/-- The item after `c` in its list. -/
def follow : Container → Container
  | item i m p => item i (nextMarker m) p
  | quote => quote

/-- Lines pasted inside `base`, each in the containers it had. -/
def within (base : List Container) (rows : List Row) : List Row := rows.map fun r => { r with kept := base ++ r.kept }

/-- Lines under a pasted item that `own` stands for, in `outer`. A line that
opens no item at the margin ends the list. -/
def underItem (outer : List Container) (own : Container) : List Row → List Row
  | [] => []
  | r :: rest =>
    match r.kept, r.new with
    | _ :: more, _ => { r with kept := outer ++ own :: more } :: underItem outer own rest
    | [], item _ _ _ :: more => { r with kept := outer, new := follow own :: more } :: underItem outer (follow own) rest
    | [], _ => within outer (r :: rest)

/-- Lines under pasted text, which goes on in `own` up to the first item. -/
def underText (outer : List Container) (own : Container) : List Row → List Row
  | [] => []
  | r :: rest =>
    match r.new with
    | [] => { r with kept := outer ++ [own] } :: underText outer own rest
    | item _ _ _ :: more => { r with kept := outer, new := follow own :: more } :: underItem outer (follow own) rest
    | quote :: _ => within (outer ++ [own]) (r :: rest)

theorem within_sound (base open_ : List Container) (para : Bool) (rows : List Row) (h : Sound ⟨open_, para⟩ rows) :
    Sound ⟨base ++ open_, para⟩ (within base rows) := by
  induction rows generalizing open_ para with
  | nil => trivial
  | cons r rest ih =>
    obtain ⟨⟨dropped, ho, hc⟩, hrest⟩ := h
    simp only at ho
    refine ⟨⟨dropped, by simp [ho], hc⟩, ?_⟩
    simpa [Row.after, Row.containers, within] using ih _ _ hrest

/-- `own` is an item, and so are the `k` items after it: a number of nine
digits has no next one. -/
def Counts : Nat → Container → Prop
  | 0, own => own ≠ quote ∧ own.Valid
  | k + 1, own => (own ≠ quote ∧ own.Valid) ∧ Counts k (follow own)

theorem counts_now {k : Nat} {own : Container} (h : Counts k own) : own ≠ quote ∧ own.Valid := by
  cases k with
  | zero => exact h
  | succ k => exact h.1

theorem counts_less {k : Nat} {own : Container} (h : Counts (k + 1) own) : Counts k own := by
  induction k generalizing own with
  | zero => exact h.1
  | succ k ih => exact ⟨h.1, ih h.2⟩

/-- A pasted line at the margin leaves the item above it, whatever that item. -/
theorem leaves_own {own : Container} (hi : own ≠ quote) (hv : own.Valid) (new : List Container)
    (h : ∀ i m p more, new = item i m p :: more → i < own.width) : Leaves own new := by
  cases own with
  | quote => exact absurd rfl hi
  | item i m p =>
    have wide : 0 < (item i m p).width := by simp only [width]; have := hv.2.2.1; omega
    cases new with
    | nil => exact wide
    | cons c more => cases c with
      | quote => exact wide
      | item j n q => exact h j n q more rfl

theorem follow_item {own : Container} (h : own ≠ quote) : ∃ i m m' p, own = item i m p ∧ follow own = item i m' p := by
  cases own with
  | quote => exact absurd rfl h
  | item i m p => exact ⟨i, m, _, p, rfl, rfl⟩

/-- A pasted item at the margin, written as the one after `own`, fits below it. -/
theorem sibling_fits (outer more news : List Container) (own c : Container) (para : Bool) (text : Line)
    (hc : c ≠ quote) (ho : own ≠ quote ∧ own.Valid) (hf : (follow own).Valid)
    (ht : Solid text) (hv : ∀ x ∈ c :: news, x.Valid) (hs : Stacks (c :: news)) :
    Fits ⟨outer ++ own :: more, para⟩ ⟨outer, follow own :: news, text⟩ := by
  obtain ⟨i, m, m', p, rfl, hfollow⟩ := follow_item ho.1
  rw [hfollow] at hf ⊢
  refine ⟨item i m p :: more, rfl, .inr ⟨ht, ?_, ?_, ?_, fun _ => ⟨fun e => by simp at e, fun _ => .inl (by simp)⟩⟩⟩
  · intro x hx
    rcases List.mem_cons.mp hx with rfl | hx
    · exact hf
    · exact hv x (by simp [hx])
  · cases c with
    | quote => exact absurd rfl hc
    | item => cases news with
      | nil => trivial
      | cons d ds => cases d <;> exact hs
  · intro d ds e
    simp only [List.cons.injEq] at e
    rw [← e.1]
    have := ho.2.2.2.1
    simp only [Leaves, width]; omega

theorem under_item_sound (outer more : List Container) (own c : Container) (para : Bool) (rows : List Row)
    (hc : c ≠ quote) (ho : Counts rows.length own) (h : Sound ⟨c :: more, para⟩ rows) :
    Sound ⟨outer ++ own :: more, para⟩ (underItem outer own rows) := by
  induction rows generalizing more own c para with
  | nil => trivial
  | cons r rest ih =>
    obtain ⟨⟨dropped, hd, hcase⟩, hrest⟩ := h
    obtain ⟨kept, new, text⟩ := r
    simp only at hd hcase
    cases kept with
    | cons k ks =>
      simp only [List.cons_append, List.cons.injEq] at hd
      obtain ⟨rfl, rfl⟩ := hd
      refine ⟨⟨dropped, by simp, hcase⟩, ?_⟩
      have := ih (ks ++ new) own c (isPara text) hc (counts_less ho) (by simpa [Row.after, Row.containers] using hrest)
      simpa [Row.after, Row.containers, underItem] using this
    | nil =>
      simp only [List.nil_append] at hd
      rcases hcase with ⟨_, hq⟩ | ⟨ht, hv, hs, hl, hp⟩
      · exact absurd (hq c more hd.symm) hc
      · cases new with
        | cons d ds => cases d with
          | item i m p =>
            refine ⟨sibling_fits outer more ds own (item i m p) para text (by simp) (counts_now ho) (counts_now ho.2).2 ht hv hs, ?_⟩
            have := ih ds (follow own) (item i m p) (isPara text) (by simp) ho.2 (by simpa [Row.after, Row.containers] using hrest)
            simpa [Row.after, Row.containers, underItem] using this
          | quote =>
            refine ⟨⟨own :: more, by simp, .inr ⟨ht, hv, hs, ?_, fun _ => ⟨fun e => by simp at e, fun _ => .inl (by simp)⟩⟩⟩, ?_⟩
            · intro x xs e; simp only [List.cons.injEq] at e; rw [← e.1]
              exact leaves_own (counts_now ho).1 (counts_now ho).2 _ (by simp)
            · simpa [Row.after, Row.containers, within] using within_sound outer _ _ rest hrest
        | nil =>
          refine ⟨⟨own :: more, by simp, .inr ⟨ht, hv, hs, ?_, ?_⟩⟩, ?_⟩
          · intro x xs e; simp only [List.cons.injEq] at e; rw [← e.1]
            exact leaves_own (counts_now ho).1 (counts_now ho).2 _ (by simp)
          · intro hpara; exact ⟨fun e => by simp at e, fun _ => (hp hpara).2 (by rw [← hd]; simp)⟩
          · simpa [Row.after, Row.containers, within] using within_sound outer _ _ rest hrest

theorem under_text_sound (outer : List Container) (own : Container) (para : Bool) (rows : List Row)
    (ho : Counts rows.length own) (h : Sound ⟨[], para⟩ rows) :
    Sound ⟨outer ++ [own], para⟩ (underText outer own rows) := by
  induction rows generalizing own para with
  | nil => trivial
  | cons r rest ih =>
    have whole := h
    obtain ⟨⟨dropped, hd, hcase⟩, hrest⟩ := h
    obtain ⟨kept, new, text⟩ := r
    simp only at hd hcase
    obtain ⟨rfl, rfl⟩ := List.append_eq_nil_iff.mp hd.symm
    cases new with
    | nil =>
      refine ⟨⟨[], by simp, hcase⟩, ?_⟩
      have := ih own (isPara text) (counts_less ho) (by simpa [Row.after, Row.containers] using hrest)
      simpa [Row.after, Row.containers, underText] using this
    | cons d ds => cases d with
      | quote => simpa [underText] using within_sound (outer ++ [own]) [] para _ whole
      | item i m p =>
        rcases hcase with ⟨he, _⟩ | ⟨ht, hv, hs, _, _⟩
        · simp [Row.Empty] at he
        · refine ⟨sibling_fits outer [] ds own (item i m p) para text (by simp) (counts_now ho) (counts_now ho.2).2 ht hv hs, ?_⟩
          have := under_item_sound outer ds (follow own) (item i m p) (isPara text) rest (by simp) ho.2 (by simpa [Row.after, Row.containers] using hrest)
          simpa [Row.after, Row.containers, underText] using this

/-- What the note's first line makes of the lines under it. -/
def pasted (outer : List Container) (own : Container) (first : Row) (rest : List Row) : List Row :=
  match first.new with
  | [item _ _ _] => underItem outer own rest
  | _ => underText outer own rest

/-- **A paste at the end of an item's text.** The note pasted starts with text
or with an item. Whatever its length and depth, the lines written are read in
the containers the paste gives them: no line of it falls out of the quotes and
items around the caret, and none shows its marker as text. -/
theorem paste_reads (st : State) (kept outer : List Container) (own : Container) (text joined : Line) (first : Row) (rest : List Row)
    (h : Fits st ⟨kept, outer ++ [own], text⟩) (hj : Solid joined) (same : isPara joined = isPara first.text)
    (ho : Counts rest.length own) (hp : Sound ⟨[], false⟩ (first :: rest))
    (hf : first.new = [] ∨ ∃ i m p, first.new = [item i m p]) :
    let rows := ⟨kept, outer ++ [own], joined⟩ :: pasted (kept ++ outer) own first rest
    readNote st (rows.map Row.write) = rows := by
  intro rows
  apply reads_note
  obtain ⟨dropped, hd, hc⟩ := h
  have here : Fits st ⟨kept, outer ++ [own], joined⟩ := by
    refine ⟨dropped, hd, ?_⟩
    rcases hc with ⟨he, _⟩ | ⟨_, hv, hs, hl, hq⟩
    · simp [Row.Empty] at he
    · exact .inr ⟨hj, hv, hs, hl, fun e => ⟨(hq e).1, fun _ => .inl (by simp)⟩⟩
  refine ⟨here, ?_⟩
  obtain ⟨⟨_, hk, _⟩, hrest⟩ := hp
  obtain ⟨hk, -⟩ := List.append_eq_nil_iff.mp hk.symm
  rcases hf with e | ⟨i, m, p, e⟩
  · have := under_text_sound (kept ++ outer) own (isPara first.text) rest ho (by simpa [Row.after, Row.containers, hk, e] using hrest)
    simpa [Row.after, Row.containers, same, pasted, e] using this
  · have := under_item_sound (kept ++ outer) [] own (item i m p) (isPara first.text) rest (by simp) ho (by simpa [Row.after, Row.containers, hk, e] using hrest)
    simpa [Row.after, Row.containers, same, pasted, e] using this

/-! ## What the definitions answer, for `structure/prefixModel.test.ts` -/

def Container.shown : Container → String
  | quote => ">"
  | item i m p => s!"{i}{String.ofList m}{p}"

/-- The containers, how many items open on the line, and the text. -/
def Row.shown (r : Row) : String :=
  s!"{" ".intercalate (r.containers.map Container.shown)}|{(r.new.filter (· ≠ quote)).length}|{String.ofList r.text}"

def joined (lines : List String) : String := "\\n".intercalate lines

def lines : List String :=
  ["", "x", "# h", "  x", "   x", "> x", ">x", ">  x", "> > x", "  > x", "- x", "-  x", "+ x", "  - x", "   - x", "    - x",
   "1. x", "2. x", "10) x", "> - x", "- > x", "- - x", "1. - x", "> 1. x", "- # h", ">", ">   x", "   > x", "     x"]

def few : List String := ["", "x", "  x", "> x", "- x", "  - x", "2. x", "> - x", "- > x", ">"]

/-- Each note, and how its lines are read. A line four columns in is code or
more of a paragraph, which the reader does not tell apart. -/
def readings : List String :=
  let notes := (lines.flatMap fun a => lines.map fun b => [a, b]) ++ (few.flatMap fun a => few.flatMap fun b => few.map fun c => [a, b, c])
  notes.filterMap fun note =>
    let rows := readNote ⟨[], false⟩ (note.map String.toList)
    if rows.any (fun r => 3 < leading r.text) then none
    else some s!"{joined note}\t{joined (rows.map Row.shown)}\t{joined (rows.map (String.ofList ·.write))}"

/-- Enter between the letters of the item's text `xy`, over the lines below it. -/
def enters : List String :=
  let around : List (List Container) := [[], [quote], [item 0 ['-'] 1], [quote, item 0 ['1', '.'] 1], [quote, quote]]
  let items : List Container := [item 0 ['-'] 1, item 0 ['*'] 3, item 0 ['1', '.'] 1, item 0 ['9', '.'] 1, item 0 ['9', '9', ')'] 2]
  around.flatMap fun outer => items.flatMap fun own =>
    let inside := outer ++ [own]
    let more : Row := ⟨inside, [], "more".toList⟩
    let gap (kept : List Container) : Row := ⟨kept, [], []⟩
    let nested : Row := ⟨inside, [item 0 ['+'] 1], "in".toList⟩
    let quoted : Row := ⟨inside, [quote], "in".toList⟩
    let rests : List (List Row) :=
      [[], [more], [nested], [quoted], [gap inside, more], [nested, gap (inside ++ nested.new), more], [nested, ⟨inside ++ nested.new, [], "deep".toList⟩],
       [gap [], ⟨[], [], "out".toList⟩], [more, gap [], ⟨[], [], "out".toList⟩]]
    rests.map fun rest =>
      let next := match own with
        | item i m p => item i (nextMarker m) p
        | c => c
      let row (text : String) : Row := ⟨[], inside, text.toList⟩
      let made : Row := ⟨outer, [next], ['y']⟩
      let write := fun rows : List Row => joined (rows.map (String.ofList ·.write))
      s!"{write (row "x‸y" :: rest)}\t{write (row "x" :: made :: moveRest outer.length next rest)}"

/-- A note pasted at the end of the item's text `x`, and what it makes. -/
def pastes : List String :=
  let around : List (List Container) := [[], [quote], [item 0 ['-'] 1], [quote, item 0 ['1', '.'] 1], [quote, quote]]
  let items : List Container := [item 0 ['-'] 1, item 0 ['*'] 3, item 0 ['1', '.'] 1, item 0 ['9', '.'] 1]
  let firsts := ["a", "- a", "1. a", "10. a"]
  let more := ["b", "- b", "2. b", "  b", "   - b", "    - b", "> b", "# b", ""]
  let notes := firsts.flatMap fun a => more.flatMap fun b => ["c", "- c", "  - c", "3. c", "> c"].map fun c => [a, b, c]
  around.flatMap fun outer => items.flatMap fun own => notes.filterMap fun note =>
    match readNote ⟨[], false⟩ (note.map String.toList) with
    | [] => none
    | first :: rest =>
      if rest.any (fun r => 3 < leading r.text) then none
      else
        let row (text : Line) : Row := ⟨[], outer ++ [own], text⟩
        let made := row ('x' :: first.text) :: pasted outer own first rest
        some s!"{String.ofList (row ['x']).write}\t{joined note}\t{joined (made.map (String.ofList ·.write))}"

def main (args : List String) : IO Unit := do
  for row in (if args.contains "enter" then enters else if args.contains "paste" then pastes else readings) do IO.println row
