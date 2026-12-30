/-!
The text of a form (`src/codemirror/form/formSigns.ts`, `formKind.ts`,
`formText.ts`), proved for forms of any length: what is written from questions
is read back as the same questions (`reads_written`), a change of one question leaves every other
one as it was, however the form was written by hand (`change_keeps`), and no
line that is written ends the block (`stays_in_block`).

The grammar, with `\` in front of a sign that is not to be read as one:

    form     = { empty line | question }
    question = tick | field | text
    tick     = "[" [ " " | "x" | "X" ] "]" [ blank label ]
    field    = label [ "(" kind ")" ] ":" [ " " ] answer { answer line }
    kind     = "number" | "date" | "one of" [ blank choice { "," choice } ]
             | ( "short answer" | "long answer" ) [ "," "max" count unit ]
    unit     = "word" | "words" | "character" | "characters"
    text     = any other line

Answer lines are indented. Only the two kinds with a limit take them.

A line here holds no line break.
-/

abbrev Line := List Char

/-! ## The signs of a line -/

/-- A character, and whether a backslash in front takes its meaning away. -/
abbrev Sign := Char × Bool

/-- What a backslash can stand in front of. -/
def isPunctuation (c : Char) : Bool :=
  ('!' ≤ c && c ≤ '/') || (':' ≤ c && c ≤ '@') || ('[' ≤ c && c ≤ '`') || ('{' ≤ c && c ≤ '~')

def signs : Line → List Sign
  | [] => []
  | ['\\'] => [('\\', false)]
  | '\\' :: c :: rest => if isPunctuation c then (c, true) :: signs rest else ('\\', false) :: signs (c :: rest)
  | c :: rest => (c, false) :: signs rest

def rawOf : Sign → Line
  | (c, true) => ['\\', c]
  | (c, false) => [c]

/-- The signs as they are written. -/
def raw (s : List Sign) : Line := s.flatMap rawOf

/-- The text the signs stand for. -/
def chars (s : List Sign) : Line := s.map (·.1)

/-- The characters JavaScript's `trim` takes away. -/
def isBlank (c : Char) : Bool :=
  let n := c.toNat
  (9 ≤ n && n ≤ 13) || n == 32 || n == 0xa0 || n == 0x1680 || (0x2000 ≤ n && n ≤ 0x200a) ||
  n == 0x2028 || n == 0x2029 || n == 0x202f || n == 0x205f || n == 0x3000 || n == 0xfeff

def trimBy {α : Type} (blank : α → Bool) (s : List α) : List α :=
  ((s.dropWhile blank).reverse.dropWhile blank).reverse

def trim : Line → Line := trimBy isBlank
def trimSigns : List Sign → List Sign := trimBy (isBlank ·.1)

/-! ## Questions -/

inductive Unit' where
  | words
  | characters
deriving Repr, DecidableEq

/-- The most an answer should have: a count, as its digits, of words or characters. -/
structure Limit where
  most : Line
  unit : Unit'
deriving Repr, DecidableEq

inductive Kind where
  | number
  | date
  | choice (choices : List Line)
  | short (limit : Option Limit)
  | long (limit : Option Limit)
deriving Repr, DecidableEq

/-- A field's answer is its lines: none, or at least one that has text or one more. -/
inductive Question where
  | text (label : Line)
  | tick (label : Line) (on : Bool)
  | field (label : Line) (kind : Kind) (answer : List Line)
deriving Repr, DecidableEq

/-! ## The reader -/

def isPlain (c : Char) (s : Sign) : Bool := s.1 == c && !s.2

/-- `s` between its plain commas. -/
def parts : List Sign → List (List Sign)
  | [] => [[]]
  | s :: rest =>
    if isPlain ',' s then [] :: parts rest
    else match parts rest with
      | [] => [[s]]
      | first :: more => (s :: first) :: more

def lower (s : Line) : Line := s.map Char.toLower

def isDigit (c : Char) : Bool := '0' ≤ c && c ≤ '9'

/-- One to six digits, the first not a zero. -/
def isCount (s : Line) : Bool :=
  s.all isDigit && 1 ≤ s.length && s.length ≤ 6 && s.head? != some '0'

def unitOf (s : Line) : Option Unit' :=
  if s = " word".toList ∨ s = " words".toList then some .words
  else if s = " character".toList ∨ s = " characters".toList then some .characters
  else none

def limitOf (s : Line) : Option Limit :=
  if s.take 4 = "max ".toList then
    let most := (s.drop 4).takeWhile isDigit
    if isCount most then (unitOf ((s.drop 4).dropWhile isDigit)).map (Limit.mk most) else none
  else none

/-- The kinds that can have a limit. -/
def limited (s : Line) : Option (Option Limit → Kind) :=
  if s = "short answer".toList then some .short else if s = "long answer".toList then some .long else none

def choicesOf (s : List Sign) : List Line :=
  ((parts s).map fun part => chars (trimSigns part)).filter (· ≠ [])

def startsBlank : List Sign → Bool
  | [] => true
  | s :: _ => isBlank s.1

/-- What the signs between the brackets name. -/
def kindOf (inside : List Sign) : Option Kind :=
  let words := lower (chars inside)
  if words = "number".toList then some .number
  else if words = "date".toList then some .date
  else if words.take 6 = "one of".toList ∧ startsBlank (inside.drop 6) then some (.choice (choicesOf (inside.drop 6)))
  else match (parts inside).map fun part => lower (chars (trimSigns part)) with
    | [name] => (limited name).map (· none)
    | [name, most] => (limited name).bind fun kind => (limitOf most).map (kind ∘ some)
    | _ => none

/-- What stands in the brackets `s` ends with, and in front of them. -/
def brackets (s : List Sign) : Option (List Sign × List Sign) :=
  match s.reverse with
  | [] => none
  | last :: back =>
    if isPlain ')' last then
      match back.dropWhile (!isPlain '(' ·) with
      | [] => none
      | _ :: front => some (front.reverse, (back.takeWhile (!isPlain '(' ·)).reverse)
    else none

/-- The label and the kind in what stands in front of the colon. -/
def labelAndKind (s : List Sign) : Line × Kind :=
  let bare := (chars (trimSigns s), .short none)
  match brackets (trimSigns s) with
  | none => bare
  | some (front, inside) => match kindOf inside with
    | none => bare
    | some kind => (chars (trimSigns front), kind)

/-- The box at the start of `s`: whether it is ticked, and what follows. -/
def tickOf : List Sign → Option (Bool × List Sign)
  | ('[', false) :: (']', false) :: rest => if startsBlank rest then some (false, rest) else none
  | ('[', false) :: (c, false) :: (']', false) :: rest =>
    if (c == ' ' || c == 'x' || c == 'X') && startsBlank rest then some (c != ' ', rest) else none
  | _ => none

def isIndented : Line → Bool
  | '\t' :: _ => true
  | ' ' :: ' ' :: _ => true
  | _ => false

def withoutIndent : Line → Line
  | '\t' :: rest => rest
  | ' ' :: ' ' :: ' ' :: ' ' :: rest => rest
  | ' ' :: ' ' :: ' ' :: rest => rest
  | ' ' :: ' ' :: rest => rest
  | s => s

def isEmpty (s : Line) : Bool := s.all isBlank

/-- How many lines the answer takes that goes on at `lines`. Empty lines are
in it only in front of an indented one. -/
def answerLength : List Line → Nat
  | [] => 0
  | s :: rest =>
    if isIndented s then answerLength rest + 1
    else if isEmpty s then match answerLength rest with
      | 0 => 0
      | n + 1 => n + 2
    else 0

/-- `first` on the line of the label, `under` on the lines below it. -/
def answerOf (first : Line) (under : List Line) : List Line :=
  let under := (under.dropWhile (!isIndented ·)).map withoutIndent
  let all := if first = [] ∧ under ≠ [] then under else first :: under
  if all = [[]] then [] else all

def withoutSpace : Line → Line
  | ' ' :: rest => rest
  | s => s

/-- The answer that stands behind the colon. -/
def answerText : Kind → Line → Line
  | .choice _, s => trim (withoutSpace s)
  | _, s => withoutSpace s

def takesLines : Question → Bool
  | .field _ (.short _) _ | .field _ (.long _) _ => true
  | _ => false

/-- The question a line has, before any lines under it. -/
def readLine (s : Line) : Question :=
  let all := signs s
  match tickOf (trimSigns all) with
  | some (on, label) => .tick (chars (trimSigns label)) on
  | none => match all.dropWhile (!isPlain ':' ·) with
    | [] => .text (if trimSigns all = [('\\', false)] then [] else chars (trimSigns all))
    | _ :: answer =>
      let (label, kind) := labelAndKind (all.takeWhile (!isPlain ':' ·))
      .field label kind (answerOf (answerText kind (raw answer)) [])

/-- A question with the lines `under` it as a further part of its answer. -/
def withLines (q : Question) (under : List Line) : Question :=
  match q, under with
  | q, [] => q
  | .field label kind answer, under =>
    .field label (match kind with | .short limit => .long limit | kind => kind) (answerOf (answer.headD []) under)
  | q, _ => q

def linesUnder (s : Line) (rest : List Line) : Nat := if takesLines (readLine s) then answerLength rest else 0

def readForm : List Line → List Question
  | [] => []
  | s :: rest =>
    if isEmpty s then readForm rest
    else withLines (readLine s) (rest.take (linesUnder s rest)) :: readForm (rest.drop (linesUnder s rest))
termination_by lines => lines.length
decreasing_by all_goals simp only [List.length_cons, List.length_drop]; omega

/-! ## The writer -/

def plain (s : String) : List Sign := s.toList.map (·, false)

/-- A label's signs: none ends it, or starts it as a box or a fence. -/
def labelSigns : Line → List Sign
  | [] => []
  | c :: rest => (c, "\\:[`~".toList.contains c) :: rest.map fun c => (c, "\\:".toList.contains c)

def tickSigns (label : Line) : List Sign := label.map fun c => (c, c == '\\')

def choiceSigns (choice : Line) : List Sign := choice.map fun c => (c, "\\,():".toList.contains c)

def unitText (most : Line) : Unit' → String
  | .words => if most = ['1'] then " word" else " words"
  | .characters => if most = ['1'] then " character" else " characters"

def limitSigns : Option Limit → List Sign
  | none => []
  | some { most, unit } => plain ", max " ++ most.map (·, false) ++ plain (unitText most unit)

/-- `,` between the choices, a space in front of each. -/
def choicesSigns : List Line → List Sign
  | [] => []
  | [choice] => (' ', false) :: choiceSigns choice
  | choice :: more => (' ', false) :: choiceSigns choice ++ (',', false) :: choicesSigns more

def kindSigns : Kind → List Sign
  | .number => plain "number"
  | .date => plain "date"
  | .choice choices => plain "one of" ++ choicesSigns choices
  | .short limit => plain "short answer" ++ limitSigns limit
  | .long limit => plain "long answer" ++ limitSigns limit

/-- The kind is left out where the label reads as a short answer without it. -/
def headSigns (label : Line) (kind : Kind) : List Sign :=
  if kind = .short none ∧ labelAndKind (labelSigns label) = (label, .short none) then labelSigns label
  else labelSigns label ++ (if label = [] then [] else plain " ") ++ (plain "(" ++ kindSigns kind ++ plain ")")

def indented (s : Line) : Line := ' ' :: ' ' :: ' ' :: ' ' :: s

/-- An empty line stays empty in front of one with text. At the end only its
indent keeps it. -/
def furtherLines : List Line → List Line
  | [] => []
  | s :: rest => (if s = [] ∧ rest.any (· ≠ []) then [] else indented s) :: furtherLines rest

def answerLines : List Line → List Line
  | [] => []
  | first :: rest => indented first :: furtherLines rest

def behindColon : List Line → Line
  | [] => []
  | first :: _ => ' ' :: first

def write : Question → List Line
  | .text label => [if label = [] then ['\\'] else raw (labelSigns label)]
  | .tick label on => [raw (plain (if on then "[x]" else "[ ]") ++ (if label = [] then [] else (' ', false) :: tickSigns label))]
  | .field label kind answer =>
    let head := raw (headSigns label kind ++ plain ":")
    match kind with
    | .long _ => head :: answerLines answer
    | _ => [head ++ behindColon answer]

/-! ## A change of a form -/

/-- The lines each question is on: its first, and the one after its last. -/
def places : List Line → List (Nat × Nat)
  | [] => []
  | s :: rest =>
    if isEmpty s then (places rest).map fun (a, b) => (a + 1, b + 1)
    else
      let own := linesUnder s rest + 1
      (0, own) :: (places (rest.drop (linesUnder s rest))).map fun (a, b) => (a + own, b + own)
termination_by lines => lines.length
decreasing_by all_goals simp only [List.length_cons, List.length_drop]; omega

/-- `lines`, with the first question not indented: under another it would be
read as the answer. -/
def freed : List Line → List Line
  | [] => []
  | s :: rest =>
    if isEmpty s then [] :: freed rest
    else write (withLines (readLine s) (rest.take (linesUnder s rest))) ++ rest.drop (linesUnder s rest)

def join (above below : List Line) : List Line :=
  above ++ if answerLength below = 0 then below else freed below

def change (lines : List Line) (place : Nat × Nat) (q : Question) : List Line :=
  join (lines.take place.1) (join (write q) (lines.drop place.2))

def remove (lines : List Line) (place : Nat × Nat) : List Line :=
  join (lines.take place.1) (lines.drop place.2)

/-! ## Signs are written and read back -/

/-- A sign that is read back as it is written. -/
def Good : Sign → Prop
  | (c, true) => isPunctuation c = true
  | (c, false) => c ≠ '\\'

theorem signs_cons (c : Char) (rest : Line) (h : c ≠ '\\') : signs (c :: rest) = (c, false) :: signs rest := by
  cases rest <;> simp [signs, h]

theorem signs_raw (s : List Sign) (rest : Line) (h : ∀ x ∈ s, Good x) : signs (raw s ++ rest) = s ++ signs rest := by
  induction s with
  | nil => rfl
  | cons x s ih =>
    have hx := h x (by simp)
    have ih := ih fun y hy => h y (by simp [hy])
    obtain ⟨c, b⟩ := x
    cases b with
    | true =>
      have hc : isPunctuation c = true := hx
      simp only [raw, List.flatMap_cons, rawOf, List.cons_append, List.nil_append] at ih ⊢
      simp only [signs, hc, ite_true, ih]
    | false =>
      simp only [raw, List.flatMap_cons, rawOf, List.cons_append, List.nil_append] at ih ⊢
      rw [signs_cons c _ hx, ih]

theorem raw_append (s t : List Sign) : raw (s ++ t) = raw s ++ raw t := by simp [raw]

theorem raw_signs (s : Line) : raw (signs s) = s := by
  fun_induction signs s <;> simp_all [raw, rawOf]

theorem chars_map (s : Line) (f : Char → Bool) : chars (s.map fun c => (c, f c)) = s := by
  simp [chars, Function.comp_def]

/-! ## Trimmed text -/

def Trimmed {α : Type} (blank : α → Bool) (s : List α) : Prop :=
  (∀ c, s.head? = some c → blank c = false) ∧ (∀ c, s.getLast? = some c → blank c = false)

theorem dropWhile_head {α : Type} (blank : α → Bool) (s : List α) (c : α) (h : (s.dropWhile blank).head? = some c) : blank c = false := by
  induction s with
  | nil => simp at h
  | cons x s ih =>
    simp only [List.dropWhile_cons] at h
    split at h
    · exact ih h
    · simp_all

theorem dropWhile_start {α : Type} (blank : α → Bool) (s : List α) (h : ∀ c, s.head? = some c → blank c = false) : s.dropWhile blank = s := by
  cases s with
  | nil => rfl
  | cons x s => simp [h x (by simp)]

theorem trimBy_trimmed {α : Type} (blank : α → Bool) (s : List α) (h : Trimmed blank s) : trimBy blank s = s := by
  rw [trimBy, dropWhile_start blank s h.1, dropWhile_start blank s.reverse (by simpa using h.2), List.reverse_reverse]

theorem dropWhile_last {α : Type} (blank : α → Bool) (s : List α) (c : α) (h : (s.dropWhile blank).getLast? = some c) : s.getLast? = some c := by
  have : s.dropWhile blank <:+ s := List.dropWhile_suffix blank
  obtain ⟨front, hs⟩ := this
  rw [← hs, List.getLast?_append, h]; rfl

theorem trimmed_trimBy {α : Type} (blank : α → Bool) (s : List α) : Trimmed blank (trimBy blank s) := by
  constructor
  · intro c h
    rw [trimBy, List.head?_reverse] at h
    have := dropWhile_last blank _ c h
    rw [List.getLast?_reverse] at this
    exact dropWhile_head blank s c this
  · intro c h
    rw [trimBy, List.getLast?_reverse] at h
    exact dropWhile_head blank _ c h

theorem trimBy_twice {α : Type} (blank : α → Bool) (s : List α) : trimBy blank (trimBy blank s) = trimBy blank s :=
  trimBy_trimmed blank _ (trimmed_trimBy blank s)

theorem chars_trim (s : List Sign) : chars (trimSigns s) = trim (chars s) := by
  simp [chars, trim, trimSigns, trimBy, List.dropWhile_map, ← List.map_reverse, Function.comp_def]

theorem trimmed_of_trim {s : Line} (h : trim s = s) : Trimmed isBlank s := h ▸ trimmed_trimBy isBlank s

theorem trimmed_signs {s : List Sign} (h : Trimmed isBlank (chars s)) : Trimmed (isBlank ·.1) s := by
  constructor
  · intro c hc; exact h.1 c.1 (by simp [chars, hc])
  · intro c hc; exact h.2 c.1 (by simp [chars, hc])

theorem trimSigns_same {s : List Sign} (h : Trimmed isBlank (chars s)) : trimSigns s = s := trimBy_trimmed _ s (trimmed_signs h)

/-! ## What the writer makes signs of -/

theorem labelSigns_good (s : Line) : ∀ x ∈ labelSigns s, Good x := by
  cases s with
  | nil => simp [labelSigns]
  | cons c s =>
    intro x hx
    simp only [labelSigns, List.mem_cons, List.mem_map] at hx
    rcases hx with rfl | ⟨d, _, rfl⟩
    · show Good _
      cases h : "\\:[`~".toList.contains c with
      | false => intro e; subst e; revert h; decide
      | true =>
        simp at h
        rcases h with rfl | rfl | rfl | rfl | rfl <;> (show isPunctuation _ = true; decide)
    · cases h : "\\:".toList.contains d with
      | false => intro e; subst e; revert h; decide
      | true =>
        simp at h
        rcases h with rfl | rfl <;> (show isPunctuation _ = true; decide)

theorem chars_label (s : Line) : chars (labelSigns s) = s := by
  cases s with
  | nil => rfl
  | cons c s => simp [labelSigns, chars, Function.comp_def]

theorem label_no_colon (s : Line) : ∀ x ∈ labelSigns s, isPlain ':' x = false := by
  cases s with
  | nil => simp [labelSigns]
  | cons c s =>
    intro x hx
    simp only [labelSigns, List.mem_cons, List.mem_map] at hx
    rcases hx with rfl | ⟨d, _, rfl⟩ <;> simp [isPlain] <;> grind

theorem label_nil {s : Line} (h : labelSigns s = []) : s = [] := by
  cases s <;> simp_all [labelSigns]

theorem tick_good (s : Line) : ∀ x ∈ tickSigns s, Good x := by
  intro x hx
  simp only [tickSigns, List.mem_map] at hx
  obtain ⟨c, _, rfl⟩ := hx
  cases h : c == '\\' with
  | false => simpa [Good] using h
  | true => simp at h; subst h; show isPunctuation _ = true; decide

theorem choice_good (s : Line) : ∀ x ∈ choiceSigns s, Good x := by
  intro x hx
  simp only [choiceSigns, List.mem_map] at hx
  obtain ⟨c, _, rfl⟩ := hx
  cases h : "\\,():".toList.contains c with
  | false => intro e; subst e; revert h; decide
  | true =>
    simp at h
    rcases h with rfl | rfl | rfl | rfl | rfl <;> (show isPunctuation _ = true; decide)

theorem choice_no (c : Char) (hc : c ∈ [',', '(', ')', ':']) (s : Line) : ∀ x ∈ choiceSigns s, isPlain c x = false := by
  intro x hx
  simp only [choiceSigns, List.mem_map] at hx
  obtain ⟨d, _, rfl⟩ := hx
  simp only [List.mem_cons, List.not_mem_nil, or_false] at hc
  rcases hc with rfl | rfl | rfl | rfl <;> simp [isPlain] <;> grind

/-! ## Kinds -/

def Limit.Valid (l : Limit) : Prop := isCount l.most = true

def Kind.Valid : Kind → Prop
  | .choice choices => ∀ c ∈ choices, trim c = c ∧ c ≠ []
  | .short (some limit) | .long (some limit) => limit.Valid
  | _ => True

/-- A sign that stands in the brackets of a kind. -/
def Inside (x : Sign) : Prop := Good x ∧ isPlain '(' x = false ∧ isPlain ')' x = false ∧ isPlain ':' x = false

theorem inside_choice (s : Line) : ∀ x ∈ choiceSigns s, Inside x := fun x hx =>
  ⟨choice_good s x hx, choice_no _ (by simp) s x hx, choice_no _ (by simp) s x hx, choice_no _ (by simp) s x hx⟩

theorem inside_choices (choices : List Line) : ∀ x ∈ choicesSigns choices, Inside x := by
  have space : Inside (' ', false) := by simp [Inside, Good, isPlain]
  have comma : Inside (',', false) := by simp [Inside, Good, isPlain]
  fun_induction choicesSigns choices with
  | case1 => simp
  | case2 c =>
    intro x hx
    rcases List.mem_cons.mp hx with rfl | hx
    · exact space
    · exact inside_choice c x hx
  | case3 c more _ ih =>
    intro x hx
    simp only [List.cons_append, List.mem_cons, List.mem_append] at hx
    rcases hx with rfl | hx | rfl | hx
    · exact space
    · exact inside_choice c x hx
    · exact comma
    · exact ih x hx

theorem digit_facts {c : Char} (h : isDigit c = true) :
    c ≠ '\\' ∧ c ≠ '(' ∧ c ≠ ')' ∧ c ≠ ':' ∧ c ≠ ',' ∧ c ≠ ' ' ∧ isBlank c = false ∧ c.toLower = c := by
  simp only [isDigit, Bool.and_eq_true, decide_eq_true_eq, Char.le_def, UInt32.le_iff_toNat_le] at h
  have h1 : 48 ≤ c.toNat := h.1
  have h2 : c.toNat ≤ 57 := h.2
  refine ⟨?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_⟩
  · rintro rfl; revert h2; decide
  · rintro rfl; revert h1; decide
  · rintro rfl; revert h1; decide
  · rintro rfl; revert h2; decide
  · rintro rfl; revert h1; decide
  · rintro rfl; revert h1; decide
  · simp only [isBlank]; grind
  · have : ¬ (65 ≤ c.toNat) := by omega
    simp only [Char.toLower]
    split
    · rename_i hu
      simp only [ge_iff_le, UInt32.le_iff_toNat_le] at hu
      exact absurd hu.1 this
    · rfl

theorem count_digits {s : Line} (h : isCount s = true) : (∀ c ∈ s, isDigit c = true) ∧ s ≠ [] := by
  simp only [isCount, Bool.and_eq_true, List.all_eq_true, decide_eq_true_eq] at h
  exact ⟨h.1.1.1, by rintro rfl; simp at h⟩

theorem inside_plain (s : String) (h : ∀ c ∈ s.toList, c ≠ '\\' ∧ c ≠ '(' ∧ c ≠ ')' ∧ c ≠ ':') : ∀ x ∈ plain s, Inside x := by
  intro x hx
  simp only [plain, List.mem_map] at hx
  obtain ⟨c, hc, rfl⟩ := hx
  have := h c hc
  simp [Inside, Good, isPlain, this]

theorem inside_limit (limit : Option Limit) (h : ∀ l, limit = some l → l.Valid) : ∀ x ∈ limitSigns limit, Inside x := by
  cases limit with
  | none => simp [limitSigns]
  | some l =>
    obtain ⟨most, unit⟩ := l
    intro x hx
    simp only [limitSigns, List.mem_append, List.mem_map] at hx
    rcases hx with (hx | ⟨c, hc, rfl⟩) | hx
    · exact inside_plain _ (by decide) x hx
    · have := digit_facts ((count_digits (h _ rfl)).1 c hc)
      simp [Inside, Good, isPlain, this]
    · refine inside_plain _ ?_ x hx
      cases unit <;> simp only [unitText] <;> split <;> decide

theorem inside_kind (k : Kind) (h : k.Valid) : ∀ x ∈ kindSigns k, Inside x := by
  cases k with
  | number => exact inside_plain _ (by decide)
  | date => exact inside_plain _ (by decide)
  | choice cs =>
    intro x hx
    rcases List.mem_append.mp hx with hx | hx
    · exact inside_plain _ (by decide) x hx
    · exact inside_choices cs x hx
  | short l =>
    intro x hx
    rcases List.mem_append.mp hx with hx | hx
    · exact inside_plain _ (by decide) x hx
    · exact inside_limit l (by rintro l rfl; exact h) x hx
  | long l =>
    intro x hx
    rcases List.mem_append.mp hx with hx | hx
    · exact inside_plain _ (by decide) x hx
    · exact inside_limit l (by rintro l rfl; exact h) x hx

theorem parts_one (s : List Sign) (h : ∀ x ∈ s, isPlain ',' x = false) : parts s = [s] := by
  induction s with
  | nil => rfl
  | cons x s ih => simp [parts, h x (by simp), ih fun y hy => h y (by simp [hy])]

theorem parts_comma (s t : List Sign) (h : ∀ x ∈ s, isPlain ',' x = false) : parts (s ++ (',', false) :: t) = s :: parts t := by
  induction s with
  | nil => simp [parts, isPlain]
  | cons x s ih => simp [parts, h x (by simp), ih fun y hy => h y (by simp [hy])]

theorem chars_choice (s : Line) : chars (choiceSigns s) = s := chars_map s _

theorem part_choice (c : Line) (h : trim c = c) : chars (trimSigns ((' ', false) :: choiceSigns c)) = c := by
  rw [chars_trim]
  have : trim (' ' :: c) = trim c := by simp [trim, trimBy, isBlank]
  simp only [chars, List.map_cons] at *
  rw [show List.map (fun x => x.1) (choiceSigns c) = c from chars_choice c, this, h]

theorem reads_choices (cs : List Line) (h : ∀ c ∈ cs, trim c = c ∧ c ≠ []) : choicesOf (choicesSigns cs) = cs := by
  have no (c : Line) : ∀ x ∈ (' ', false) :: choiceSigns c, isPlain ',' x = false := by
    intro x hx
    rcases List.mem_cons.mp hx with rfl | hx
    · rfl
    · exact choice_no _ (by simp) c x hx
  fun_induction choicesSigns cs with
  | case1 => decide
  | case2 c =>
    have hc := h c (by simp)
    simp [choicesOf, parts_one _ (no c), part_choice c hc.1, hc.2]
  | case3 c more _ ih =>
    have hc := h c (by simp)
    have ih := ih fun d hd => h d (by simp [hd])
    simp only [choicesOf] at ih ⊢
    rw [parts_comma _ _ (no c)]
    simpa [part_choice c hc.1, hc.2] using ih

theorem limit_part (most : Line) (unit : Unit') (h : isCount most = true) :
    limitOf ("max ".toList ++ most ++ (unitText most unit).toList) = some ⟨most, unit⟩ := by
  have ⟨hd, _⟩ := count_digits h
  have hu : ∃ rest, (unitText most unit).toList = ' ' :: rest ∧ unitOf (' ' :: rest) = some unit := by
    cases unit <;> simp only [unitText] <;> split <;> exact ⟨_, rfl, by decide⟩
  obtain ⟨rest, hr, hu⟩ := hu
  have hs : isDigit ' ' = false := by decide
  have h4 : ("max ".toList ++ most ++ ' ' :: rest).drop 4 = most ++ ' ' :: rest := by simp
  have ht : ("max ".toList ++ most ++ ' ' :: rest).take 4 = "max ".toList := by simp
  rw [hr, limitOf, h4, ht, List.takeWhile_append_of_pos hd, List.dropWhile_append_of_pos hd]
  simp [hs, h, hu]

theorem lower_limit (most : Line) (unit : Unit') (h : isCount most = true) :
    lower ("max ".toList ++ most ++ (unitText most unit).toList) = "max ".toList ++ most ++ (unitText most unit).toList := by
  have hm : most.map Char.toLower = most := by
    conv => rhs; rw [← List.map_id most]
    exact List.map_congr_left fun c hc => (digit_facts ((count_digits h).1 c hc)).2.2.2.2.2.2.2
  have hu : (unitText most unit).toList.map Char.toLower = (unitText most unit).toList := by
    cases unit <;> simp only [unitText] <;> split <;> decide
  simp only [lower, List.map_append, hm, hu]
  rfl

theorem limit_trimmed (most : Line) (unit : Unit') : trim ("max ".toList ++ most ++ (unitText most unit).toList) = "max ".toList ++ most ++ (unitText most unit).toList := by
  apply trimBy_trimmed
  constructor
  · intro c hc; simp at hc; subst hc; decide
  · intro c hc
    rw [List.getLast?_append] at hc
    cases unit <;> simp only [unitText] at hc <;> split at hc <;> simp at hc <;> subst hc <;> decide

/-- What two kinds have in common: a name with, or without, a limit. -/
theorem reads_limited (name : String) (make : Option Limit → Kind) (limit : Option Limit)
    (hn : limited name.toList = some make) (hv : ∀ l, limit = some l → l.Valid) :
    kindOf (plain name ++ limitSigns limit) = some (make limit) := by
  have two : name.toList = "short answer".toList ∧ make = .short ∨ name.toList = "long answer".toList ∧ make = .long := by
    simp only [limited] at hn
    split at hn
    · exact .inl ⟨‹_›, by simpa using hn.symm⟩
    · split at hn
      · exact .inr ⟨‹_›, by simpa using hn.symm⟩
      · simp at hn
  have named : ∃ s : List Sign, plain name = s ∧ (∀ x ∈ s, isPlain ',' x = false) ∧ lower (chars (trimSigns s)) = name.toList ∧ 6 < s.length
      ∧ (lower (chars s)).take 6 ≠ "one of".toList ∧ (lower (chars s)).take 4 ≠ "numb".toList ∧ (lower (chars s)).take 4 ≠ "date".toList := by
    refine ⟨_, rfl, ?_⟩
    simp only [plain]
    rcases two with ⟨h, _⟩ | ⟨h, _⟩ <;> rw [h] <;> decide
  obtain ⟨s, hs, comma, hl, h6, n1, n2, n3⟩ := named
  rw [hs]
  have split1 (t : List Sign) (k : Nat) (hk : k ≤ 6) : (lower (chars (s ++ t))).take k = (lower (chars s)).take k := by
    simp only [lower, chars, List.map_append]
    rw [List.take_append_of_le_length (by simp; omega)]
  have e1 (t : List Sign) : lower (chars (s ++ t)) ≠ "number".toList := by
    intro e; have := split1 t 4 (by omega); rw [e] at this; exact n2 this.symm
  have e2 (t : List Sign) : lower (chars (s ++ t)) ≠ "date".toList := by
    intro e; have := split1 t 4 (by omega); rw [e] at this; exact n3 this.symm
  have e3 (t : List Sign) : (lower (chars (s ++ t))).take 6 ≠ "one of".toList := by
    rw [split1 t 6 (by omega)]; exact n1
  simp only [kindOf, e1, e2, e3, false_and, ite_false]
  cases limit with
  | none => simp [limitSigns, parts_one s comma, hl, hn]
  | some l =>
    obtain ⟨most, unit⟩ := l
    have hc : isCount most = true := hv _ rfl
    have shape : limitSigns (some ⟨most, unit⟩) = (',', false) :: (' ', false) :: ("max ".toList ++ most ++ (unitText most unit).toList).map (·, false) := by
      simp [limitSigns, plain]
    have none' : ∀ x ∈ (' ', false) :: ("max ".toList ++ most ++ (unitText most unit).toList).map (·, false), isPlain ',' x = false := by
      intro x hx
      have := inside_limit (some ⟨most, unit⟩) (by rintro l ⟨rfl⟩; exact hc)
      simp only [List.mem_cons, List.mem_map, List.mem_append] at hx
      rcases hx with rfl | ⟨c, (hx | hx) | hx, rfl⟩
      · rfl
      · revert c; decide
      · simp [isPlain, (digit_facts ((count_digits hc).1 c hx)).2.2.2.2.1]
      · cases unit <;> simp only [unitText] at hx <;> split at hx <;> (revert c; decide)
    have text : lower (chars (trimSigns ((' ', false) :: ("max ".toList ++ most ++ (unitText most unit).toList).map (·, false)))) = "max ".toList ++ most ++ (unitText most unit).toList := by
      rw [chars_trim]
      have : chars ((' ', false) :: ("max ".toList ++ most ++ (unitText most unit).toList).map (·, false)) = ' ' :: ("max ".toList ++ most ++ (unitText most unit).toList) := by
        simp [chars, Function.comp_def]
      rw [this]
      have : trim (' ' :: ("max ".toList ++ most ++ (unitText most unit).toList)) = trim ("max ".toList ++ most ++ (unitText most unit).toList) := by
        simp [trim, trimBy, isBlank]
      rw [this, limit_trimmed, lower_limit most unit hc]
    rw [shape, parts_comma s _ comma, parts_one _ none']
    simp only [List.map_cons, List.map_nil, hl, text, hn, limit_part most unit hc]
    rfl

theorem reads_kind (k : Kind) (h : k.Valid) : kindOf (kindSigns k) = some k := by
  cases k with
  | number => decide
  | date => decide
  | choice cs =>
    have hb : startsBlank (choicesSigns cs) = true := by
      fun_cases choicesSigns cs <;> simp [startsBlank, isBlank]
    have e : plain "one of" = [('o', false), ('n', false), ('e', false), (' ', false), ('o', false), ('f', false)] := by decide
    have hl : lower (chars (plain "one of" ++ choicesSigns cs)) = "one of".toList ++ lower (chars (choicesSigns cs)) := by
      rw [e]; simp [lower, chars]
    have hd : (plain "one of" ++ choicesSigns cs).drop 6 = choicesSigns cs := by rw [e]; rfl
    simp only [kindSigns, kindOf, hd, hb, reads_choices cs h, hl]
    simp
  | short l => exact reads_limited "short answer" .short l (by simp [limited]) (by rintro l rfl; exact h)
  | long l => exact reads_limited "long answer" .long l (by simp [limited]) (by rintro l rfl; exact h)

/-! ## One question -/

def AnswerValid : Kind → List Line → Prop
  | .long _, answer => answer ≠ [[]]
  | .choice _, answer => answer ≠ [[]] ∧ answer.length ≤ 1 ∧ ∀ s ∈ answer, trim s = s
  | _, answer => answer ≠ [[]] ∧ answer.length ≤ 1

/-- What a form can hold: no spaces around a label or a choice, and an answer
of more than one line in a long answer only. -/
def Question.Valid : Question → Prop
  | .text label | .tick label _ => trim label = label
  | .field label kind answer => trim label = label ∧ kind.Valid ∧ AnswerValid kind answer

theorem good_plain (s : String) (h : ∀ c ∈ s.toList, c ≠ '\\') : ∀ x ∈ plain s, Good x := by
  intro x hx
  simp only [plain, List.mem_map] at hx
  obtain ⟨c, hc, rfl⟩ := hx
  exact h c hc

/-- The label with its brackets. -/
def bracketed (label : Line) (kind : Kind) : List Sign :=
  labelSigns label ++ (if label = [] then [] else plain " ") ++ (plain "(" ++ kindSigns kind ++ plain ")")

theorem bracketed_mem {P : Sign → Prop} (label : Line) (kind : Kind) (hl : ∀ x ∈ labelSigns label, P x) (hs : P (' ', false))
    (ho : P ('(', false)) (hc : P (')', false)) (hk : ∀ x ∈ kindSigns kind, P x) : ∀ x ∈ bracketed label kind, P x := by
  intro x hx
  simp only [bracketed, List.mem_append] at hx
  rcases hx with (hx | hx) | (hx | hx) | hx
  · exact hl x hx
  · split at hx
    · simp at hx
    · simp [plain] at hx; exact hx ▸ hs
  · simp [plain] at hx; exact hx ▸ ho
  · exact hk x hx
  · simp [plain] at hx; exact hx ▸ hc

theorem head_cases (label : Line) (kind : Kind) :
    (headSigns label kind = labelSigns label ∧ labelAndKind (labelSigns label) = (label, kind)) ∨ headSigns label kind = bracketed label kind := by
  simp only [headSigns]
  split
  · rename_i h; exact .inl ⟨rfl, by rw [h.2, h.1]⟩
  · exact .inr rfl

theorem head_good (label : Line) (kind : Kind) (h : kind.Valid) : ∀ x ∈ headSigns label kind, Good x := by
  rcases head_cases label kind with ⟨e, _⟩ | e <;> rw [e]
  · exact labelSigns_good label
  · exact bracketed_mem label kind (labelSigns_good label) (by simp [Good]) (by simp [Good]) (by simp [Good]) fun x hx => (inside_kind kind h x hx).1

theorem head_no_colon (label : Line) (kind : Kind) (h : kind.Valid) : ∀ x ∈ headSigns label kind, isPlain ':' x = false := by
  rcases head_cases label kind with ⟨e, _⟩ | e <;> rw [e]
  · exact label_no_colon label
  · exact bracketed_mem label kind (label_no_colon label) (by simp [isPlain]) (by simp [isPlain]) (by simp [isPlain]) fun x hx => (inside_kind kind h x hx).2.2.2

theorem trim_end (s : Line) (h : trim s = s) (hs : s ≠ []) : trim (s ++ [' ']) = s := by
  have t := trimmed_of_trim h
  have h1 : (s ++ [' ']).dropWhile isBlank = s ++ [' '] := by
    apply dropWhile_start
    intro c hc
    apply t.1
    cases s with
    | nil => exact absurd rfl hs
    | cons => simpa using hc
  have h2 : s.reverse.dropWhile isBlank = s.reverse := dropWhile_start _ _ (by simpa using t.2)
  rw [trim, trimBy, h1, List.reverse_append]
  simp [show isBlank ' ' = true by decide, h2]

theorem reads_brackets (label : Line) (kind : Kind) (hl : trim label = label) (h : kind.Valid) :
    labelAndKind (bracketed label kind) = (label, kind) := by
  let front := labelSigns label ++ (if label = [] then [] else plain " ")
  have shape : bracketed label kind = front ++ ('(', false) :: (kindSigns kind ++ [(')', false)]) := by
    simp [bracketed, front, plain]
  have hf : chars (trimSigns front) = label := by
    rw [chars_trim]
    by_cases e : label = []
    · subst e; simp only [front]; decide
    · have : chars front = label ++ [' '] := by
        have := chars_label label
        simp only [chars] at this
        simp [front, e, chars, plain, this]
      rw [this, trim_end label hl e]
  have ht : trimSigns (bracketed label kind) = bracketed label kind := by
    apply trimSigns_same
    have t := trimmed_of_trim hl
    constructor
    · intro c hc
      by_cases e : label = []
      · subst e; simp [bracketed, labelSigns, plain, chars] at hc; subst hc; decide
      · obtain ⟨d, rest, rfl⟩ := List.exists_cons_of_ne_nil e
        simp [bracketed, labelSigns, chars] at hc
        exact hc ▸ t.1 d rfl
    · intro c hc
      rw [shape] at hc
      simp [chars, List.getLast?_append, List.getLast?_cons] at hc
      subst hc; decide
  have hb : brackets (bracketed label kind) = some (front, kindSigns kind) := by
    have hk : ∀ x ∈ (kindSigns kind).reverse, (!isPlain '(' x) = true := by
      intro x hx
      simp [(inside_kind kind h x (List.mem_reverse.mp hx)).2.1]
    have hr : (bracketed label kind).reverse = (')', false) :: ((kindSigns kind).reverse ++ ('(', false) :: front.reverse) := by
      rw [shape]; simp
    have ho : isPlain '(' ('(', false) = true := by decide
    have hc : isPlain ')' (')', false) = true := by decide
    simp only [brackets, hr, hc, ite_true, List.dropWhile_append_of_pos hk, List.takeWhile_append_of_pos hk]
    simp [ho]
  simp only [labelAndKind, ht, hb, reads_kind kind h, hf]

theorem reads_head (label : Line) (kind : Kind) (hl : trim label = label) (h : kind.Valid) :
    labelAndKind (headSigns label kind) = (label, kind) := by
  rcases head_cases label kind with ⟨e, r⟩ | e <;> rw [e]
  · exact r
  · exact reads_brackets label kind hl h

/-! ## The start of a line -/

theorem dropWhile_nil {α : Type} (p : α → Bool) (s : List α) : s.dropWhile p = [] ↔ ∀ x ∈ s, p x = true := by
  induction s with
  | nil => simp
  | cons x s ih => simp only [List.dropWhile_cons]; split <;> simp_all

theorem trim_first {x : Sign} {s : List Sign} (h : isBlank x.1 = false) : ∃ t, trimSigns (x :: s) = x :: t := by
  have h1 : (x :: s).dropWhile (isBlank ·.1) = x :: s := by simp [h]
  obtain ⟨back, hb⟩ := List.dropWhile_suffix (l := (x :: s).reverse) (isBlank ·.1)
  have hr := congrArg List.reverse hb
  rw [List.reverse_append, List.reverse_reverse] at hr
  have ht : trimSigns (x :: s) = ((x :: s).reverse.dropWhile (isBlank ·.1)).reverse := by rw [trimSigns, trimBy, h1]
  cases he : trimSigns (x :: s) with
  | nil =>
    exfalso
    rw [ht, List.reverse_eq_nil_iff, dropWhile_nil] at he
    have := he x (by simp)
    simp [h] at this
  | cons y t =>
    rw [← ht, he] at hr
    simp at hr
    exact ⟨t, by rw [hr.1]⟩

theorem tick_start {s : List Sign} (h : tickOf s ≠ none) : s.head? = some ('[', false) := by
  revert h
  fun_cases tickOf s <;> simp

theorem no_tick {x : Sign} {s : List Sign} (h : isBlank x.1 = false) (hx : x ≠ ('[', false)) : tickOf (trimSigns (x :: s)) = none := by
  obtain ⟨t, ht⟩ := trim_first (s := s) h
  rw [ht]
  apply Classical.byContradiction
  intro e
  exact hx (by simpa using tick_start e)

/-- The first sign of what stands in front of the colon, and of the colon. -/
theorem head_first (label : Line) (kind : Kind) (hl : trim label = label) (after : List Sign) :
    ∃ x s, headSigns label kind ++ (':', false) :: after = x :: s ∧ isBlank x.1 = false ∧ x ≠ ('[', false) ∧ x ≠ ('`', false) ∧ x ≠ ('~', false) := by
  cases label with
  | nil =>
    rcases head_cases [] kind with ⟨e, _⟩ | e <;> rw [e]
    · exact ⟨_, _, rfl, by decide, by decide, by decide, by decide⟩
    · exact ⟨_, _, by simp [bracketed, labelSigns, plain]; exact ⟨rfl, rfl⟩, by decide, by decide, by decide, by decide⟩
  | cons c rest =>
    have hc := (trimmed_of_trim hl).1 c rfl
    have : ∃ s, headSigns (c :: rest) kind ++ (':', false) :: after = (c, "\\:[`~".toList.contains c) :: s := by
      rcases head_cases (c :: rest) kind with ⟨e, _⟩ | e <;> rw [e]
      · exact ⟨_, rfl⟩
      · exact ⟨_, by simp [bracketed, labelSigns]; rfl⟩
    obtain ⟨s, e⟩ := this
    exact ⟨_, s, e, hc, by grind, by grind, by grind⟩

/-- A line that starts a question: under another it is no answer, and it
does not end the block. -/
def Starts (s : Line) : Prop := ∃ c rest, s = c :: rest ∧ isBlank c = false ∧ c ≠ '`' ∧ c ≠ '~'

theorem starts_raw {x : Sign} {s : List Sign} (h : isBlank x.1 = false) (h1 : x ≠ ('`', false)) (h2 : x ≠ ('~', false)) : Starts (raw (x :: s)) := by
  obtain ⟨c, b⟩ := x
  cases b with
  | true => exact ⟨'\\', _, rfl, by decide, by decide, by decide⟩
  | false => exact ⟨c, _, rfl, h, by rintro rfl; exact h1 rfl, by rintro rfl; exact h2 rfl⟩

theorem starts_append {s t : Line} (h : Starts s) : Starts (s ++ t) := by
  obtain ⟨c, rest, rfl, h⟩ := h
  exact ⟨c, rest ++ t, rfl, h⟩

theorem starts_not_empty {s : Line} (h : Starts s) : isEmpty s = false := by
  obtain ⟨c, rest, rfl, h, _⟩ := h
  simp [isEmpty, h]

theorem indent_start {s : Line} (h : isIndented s = true) : s.head? = some '\t' ∨ s.head? = some ' ' := by
  revert h
  fun_cases isIndented s <;> simp

theorem starts_not_indented {s : Line} (h : Starts s) : isIndented s = false := by
  obtain ⟨c, rest, rfl, h, _⟩ := h
  apply Bool.eq_false_iff.mpr
  intro e
  rcases indent_start e with e | e <;> simp at e <;> subst e <;> revert h <;> decide

/-! ## The line of a question is read back -/

theorem reads_field (label : Line) (kind : Kind) (after : Line) (hl : trim label = label) (h : kind.Valid) :
    readLine (raw (headSigns label kind ++ plain ":") ++ after)
      = .field label kind (answerOf (answerText kind after) []) := by
  have hs : signs (raw (headSigns label kind ++ plain ":") ++ after) = headSigns label kind ++ (':', false) :: signs after := by
    rw [signs_raw]
    · simp [plain]
    · intro x hx
      rcases List.mem_append.mp hx with hx | hx
      · exact head_good label kind h x hx
      · simp [plain] at hx; subst hx; simp [Good]
  obtain ⟨x, s, e, hb, h1, _⟩ := head_first label kind hl (signs after)
  have ht : tickOf (trimSigns (headSigns label kind ++ (':', false) :: signs after)) = none := by rw [e]; exact no_tick hb h1
  have hn : ∀ x ∈ headSigns label kind, (!isPlain ':' x) = true := fun x hx => by simp [head_no_colon label kind h x hx]
  have hc : isPlain ':' (':', false) = true := by decide
  simp only [readLine, hs, ht, List.dropWhile_append_of_pos hn, List.takeWhile_append_of_pos hn]
  simp only [List.dropWhile_cons, List.takeWhile_cons, hc, Bool.not_true, Bool.false_eq_true, ite_false, List.append_nil, reads_head label kind hl h, raw_signs]

theorem reads_text (label : Line) (hl : trim label = label) : readLine (if label = [] then ['\\'] else raw (labelSigns label)) = .text label := by
  by_cases e : label = []
  · subst e; decide
  · have hs : signs (raw (labelSigns label)) = labelSigns label := by
      have := signs_raw (labelSigns label) [] (labelSigns_good label)
      simpa [signs] using this
    have hn : (labelSigns label).dropWhile (!isPlain ':' ·) = [] := by
      rw [dropWhile_nil]; intro x hx; simp [label_no_colon label x hx]
    have ht : trimSigns (labelSigns label) = labelSigns label := trimSigns_same (by rw [chars_label]; exact trimmed_of_trim hl)
    have hk : tickOf (labelSigns label) = none ∧ labelSigns label ≠ [('\\', false)] := by
      obtain ⟨c, rest, rfl⟩ := List.exists_cons_of_ne_nil e
      have hc := (trimmed_of_trim hl).1 c rfl
      have := no_tick (x := (c, "\\:[`~".toList.contains c)) (s := rest.map fun c => (c, "\\:".toList.contains c)) hc (by grind)
      rw [show (c, "\\:[`~".toList.contains c) :: rest.map (fun c => (c, "\\:".toList.contains c)) = labelSigns (c :: rest) from rfl, ht] at this
      exact ⟨this, by simp only [labelSigns]; grind⟩
    simp only [e, ite_false, readLine, hs, ht, hk, hn, chars_label]

theorem reads_tick (label : Line) (on : Bool) (hl : trim label = label) :
    readLine (raw (plain (if on then "[x]" else "[ ]") ++ (if label = [] then [] else (' ', false) :: tickSigns label))) = .tick label on := by
  let name := if label = [] then [] else (' ', false) :: tickSigns label
  let all := plain (if on then "[x]" else "[ ]") ++ name
  have hg : ∀ x ∈ all, Good x := by
    intro x hx
    rcases List.mem_append.mp hx with hx | hx
    · refine good_plain _ ?_ x hx
      cases on <;> decide
    · simp only [name] at hx
      split at hx
      · simp at hx
      · rcases List.mem_cons.mp hx with rfl | hx
        · simp [Good]
        · exact tick_good label x hx
  have hs : signs (raw all) = all := by simpa [signs] using signs_raw all [] hg
  have hc : chars name = if label = [] then [] else ' ' :: label := by
    simp only [name]
    split
    · rfl
    · simp [chars, tickSigns, Function.comp_def]
  have hn : chars (trimSigns name) = label := by
    rw [chars_trim, hc]
    split
    · simp_all [trim, trimBy]
    · rw [show trim (' ' :: label) = trim label by simp [trim, trimBy, isBlank], hl]
  have ht : trimSigns all = all := by
    apply trimSigns_same
    have ha : chars all = (if on then "[x]" else "[ ]").toList ++ if label = [] then [] else ' ' :: label := by
      simp only [chars] at hc
      simp only [all, chars, List.map_append, hc]
      simp [plain, Function.comp_def]
    rw [ha]
    constructor
    · intro c h; cases on <;> simp at h <;> subst h <;> decide
    · intro c h
      by_cases e : label = []
      · subst e; cases on <;> simp at h <;> subst h <;> decide
      · obtain ⟨d, rest, rfl⟩ := List.exists_cons_of_ne_nil e
        have t := trimmed_of_trim hl
        apply t.2 c
        rw [List.getLast?_append] at h
        simpa [List.getLast?_cons] using h
  have hb : startsBlank name = true := by simp only [name]; split <;> simp [startsBlank, isBlank]
  have hk : tickOf all = some (on, name) := by
    cases on <;> simp [all, plain, tickOf, hb]
  show readLine (raw all) = _
  simp only [readLine, hs, ht, hk, hn]

/-! ## The lines of an answer -/

theorem further_length (a : List Line) : (furtherLines a).length = a.length := by
  induction a with
  | nil => rfl
  | cons s a ih => simp [furtherLines, ih]

theorem indented_reads (s : Line) : isIndented (indented s) = true ∧ withoutIndent (indented s) = s := ⟨rfl, rfl⟩

theorem further_read (a : List Line) : (furtherLines a).map withoutIndent = a := by
  induction a with
  | nil => rfl
  | cons s a ih =>
    simp only [furtherLines, List.map_cons, ih]
    split
    · rename_i h; rw [h.1]; rfl
    · rfl

theorem further_taken (a rest : List Line) (h : answerLength rest = 0) : answerLength (furtherLines a ++ rest) = a.length := by
  induction a with
  | nil => simpa [furtherLines] using h
  | cons s a ih =>
    simp only [furtherLines, List.cons_append]
    split
    · rename_i hs
      have : a ≠ [] := by rintro rfl; simp at hs
      obtain ⟨n, hn⟩ : ∃ n, a.length = n + 1 := ⟨a.length - 1, by have := List.length_pos_iff.mpr this; omega⟩
      simp [answerLength, isIndented, isEmpty, ih, hn]
    · simp [answerLength, indented_reads, ih]

theorem answer_taken (a rest : List Line) (h : answerLength rest = 0) : answerLength (answerLines a ++ rest) = (answerLines a).length := by
  cases a with
  | nil => simpa [answerLines] using h
  | cons s a => simp [answerLines, answerLength, indented_reads, further_taken a rest h, further_length]

theorem answer_read (a : List Line) (h : a ≠ [[]]) : answerOf [] (answerLines a) = a := by
  cases a with
  | nil => rfl
  | cons s a =>
    have : (answerLines (s :: a)).dropWhile (!isIndented ·) = answerLines (s :: a) := by simp [answerLines, indented_reads]
    simp only [answerOf, this]
    simp [answerLines, further_read, indented_reads, h]

/-! ## Forms -/

theorem write_start (q : Question) (h : q.Valid) : ∃ s more, write q = s :: more ∧ Starts s ∧
    ∀ rest, takesLines q = false ∨ answerLength rest = 0 →
      linesUnder s (more ++ rest) = more.length ∧ withLines (readLine s) more = q := by
  match q with
  | .text label =>
    refine ⟨_, _, rfl, ?_, fun rest _ => ?_⟩
    · by_cases e : label = []
      · subst e; exact ⟨'\\', [], rfl, by decide, by decide, by decide⟩
      · simp only [e, ite_false]
        obtain ⟨c, rest, rfl⟩ := List.exists_cons_of_ne_nil e
        exact starts_raw ((trimmed_of_trim h).1 c rfl) (by grind) (by grind)
    · simp [linesUnder, reads_text label h, takesLines, withLines]
  | .tick label on =>
    refine ⟨_, _, rfl, ?_, fun rest _ => ?_⟩
    · cases on <;> exact ⟨'[', _, rfl, by decide, by decide, by decide⟩
    · simp only [linesUnder, reads_tick label on h, takesLines, withLines]; simp
  | .field label kind answer =>
    obtain ⟨hl, hk, ha⟩ := h
    have start : ∀ t, Starts (raw (headSigns label kind ++ plain ":") ++ t) := by
      intro t
      obtain ⟨x, s, e, hb, _, h1, h2⟩ := head_first label kind hl []
      rw [show headSigns label kind ++ plain ":" = x :: s from e]
      exact starts_append (starts_raw hb h1 h2)
    have one (hn : answer ≠ [[]]) (h1 : answer.length ≤ 1) (hc : ∀ cs, kind = .choice cs → ∀ s ∈ answer, trim s = s) :
        readLine (raw (headSigns label kind ++ plain ":") ++ behindColon answer) = .field label kind answer := by
      rw [reads_field label kind _ hl hk]
      match answer with
      | [] => cases kind <;> simp [behindColon, answerText, withoutSpace, answerOf, trim, trimBy]
      | [first] =>
        have : first ≠ [] := by rintro rfl; exact hn rfl
        cases kind with
        | choice cs => simp [behindColon, answerText, withoutSpace, answerOf, this, hc cs rfl first (by simp)]
        | _ => simp [behindColon, answerText, withoutSpace, answerOf, this]
      | _ :: _ :: _ => simp at h1
    cases kind with
    | long limit =>
      have hr : readLine (raw (headSigns label (.long limit) ++ plain ":")) = .field label (.long limit) [] := by
        have := reads_field label (.long limit) [] hl hk
        simpa [behindColon, answerText, withoutSpace, answerOf] using this
      refine ⟨_, answerLines answer, rfl, by simpa using start [], fun rest hz => ?_⟩
      have hz : answerLength rest = 0 := by simpa [takesLines] using hz
      constructor
      · simp [linesUnder, hr, takesLines, answer_taken answer rest hz]
      · rw [hr]
        have hread := answer_read answer ha
        cases hw : answerLines answer with
        | nil => cases answer <;> simp_all [answerLines, withLines]
        | cons s more => rw [hw] at hread; simp [withLines, hread]
    | short limit =>
      have := one ha.1 ha.2 (by simp)
      refine ⟨_, [], rfl, start _, fun rest hz => ?_⟩
      rw [linesUnder, this]
      have hz : answerLength rest = 0 := by simpa [takesLines] using hz
      simp [takesLines, hz, withLines]
    | choice cs =>
      have := one ha.1 ha.2.1 (fun _ _ => ha.2.2)
      refine ⟨_, [], rfl, start _, fun rest _ => ?_⟩
      rw [linesUnder, this]; simp [takesLines, withLines]
    | number | date =>
      have := one ha.1 ha.2 (by simp)
      refine ⟨_, [], rfl, start _, fun rest _ => ?_⟩
      rw [linesUnder, this]; simp [takesLines, withLines]

theorem starts_no_answer {s : Line} {rest : List Line} (h : Starts s) : answerLength (s :: rest) = 0 := by
  simp [answerLength, starts_not_indented h, starts_not_empty h]

theorem write_no_answer (q : Question) (h : q.Valid) (rest : List Line) : answerLength (write q ++ rest) = 0 := by
  obtain ⟨s, more, e, hs, _⟩ := write_start q h
  rw [e]; exact starts_no_answer hs

theorem reads_one (q : Question) (rest : List Line) (h : q.Valid) (hz : takesLines q = false ∨ answerLength rest = 0) :
    readForm (write q ++ rest) = q :: readForm rest := by
  obtain ⟨s, more, e, hs, hr⟩ := write_start q h
  obtain ⟨hn, hq⟩ := hr rest hz
  rw [e, List.cons_append, readForm]
  simp [starts_not_empty hs, hn, hq]

/-- What is written from questions is read back as the same questions. -/
theorem reads_written (form : List Question) (h : ∀ q ∈ form, q.Valid) : readForm (form.flatMap write) = form := by
  have none : ∀ form : List Question, (∀ q ∈ form, q.Valid) → answerLength (form.flatMap write) = 0 := by
    intro form h
    cases form with
    | nil => rfl
    | cons q form => exact write_no_answer q (h q (by simp)) _
  induction form with
  | nil => simp [readForm]
  | cons q form ih =>
    have hf : ∀ q ∈ form, q.Valid := fun p hp => h p (by simp [hp])
    rw [List.flatMap_cons, reads_one q _ (h q (by simp)) (.inr (none form hf)), ih hf]

/-- No line that is written ends the block: each starts with something else
than a fence, is empty, or is indented too far to be one. -/
theorem stays_in_block (q : Question) (h : q.Valid) : ∀ s ∈ write q, s = [] ∨ Starts s ∨ ∃ t, s = indented t := by
  obtain ⟨s, more, e, hs, _⟩ := write_start q h
  have further : ∀ a : List Line, ∀ s ∈ furtherLines a, s = [] ∨ ∃ t, s = indented t := by
    intro a
    induction a with
    | nil => simp [furtherLines]
    | cons s a ih =>
      intro t ht
      rcases List.mem_cons.mp ht with rfl | ht
      · split
        · exact .inl rfl
        · exact .inr ⟨s, rfl⟩
      · exact ih t ht
  have under : ∀ t ∈ more, t = [] ∨ ∃ u, t = indented u := by
    match q with
    | .text _ | .tick _ _ | .field _ .number _ | .field _ .date _ | .field _ (.choice _) _ | .field _ (.short _) _ =>
      simp only [write, List.cons.injEq] at e
      simp [← e.2]
    | .field _ (.long _) answer =>
      simp only [write, List.cons.injEq] at e
      rw [← e.2]
      cases answer with
      | nil => simp [answerLines]
      | cons first rest =>
        intro t ht
        rcases List.mem_cons.mp ht with rfl | ht
        · exact .inr ⟨first, rfl⟩
        · exact further rest t ht
  intro t ht
  rw [e] at ht
  rcases List.mem_cons.mp ht with rfl | ht
  · exact .inr (.inl hs)
  · exact (under t ht).imp id .inr

/-! ## Whatever was written by hand, what is read can be written -/

theorem trim_twice (s : Line) : trim (trim s) = trim s := trimBy_twice _ s

theorem limit_valid {s : Line} {l : Limit} (h : limitOf s = some l) : l.Valid := by
  simp only [limitOf] at h
  split at h
  · split at h
    · rename_i hc
      simp only [Option.map_eq_some_iff] at h
      obtain ⟨u, _, rfl⟩ := h
      exact hc
    · simp at h
  · simp at h

theorem limited_make {s : Line} {make : Option Limit → Kind} (h : limited s = some make) : make = .short ∨ make = .long := by
  simp only [limited] at h
  split at h
  · exact .inl (by simpa using h.symm)
  · split at h
    · exact .inr (by simpa using h.symm)
    · simp at h

theorem choices_valid (s : List Sign) : ∀ c ∈ choicesOf s, trim c = c ∧ c ≠ [] := by
  intro c hc
  simp only [choicesOf, List.mem_filter, List.mem_map] at hc
  obtain ⟨⟨p, _, rfl⟩, h⟩ := hc
  exact ⟨by rw [chars_trim, trim_twice], by simpa using h⟩

theorem kind_valid {s : List Sign} {k : Kind} (h : kindOf s = some k) : k.Valid := by
  simp only [kindOf] at h
  split at h
  · cases h; trivial
  · split at h
    · cases h; trivial
    · split at h
      · cases h; exact choices_valid _
      · split at h
        · simp only [Option.map_eq_some_iff] at h
          obtain ⟨make, hm, rfl⟩ := h
          rcases limited_make hm with rfl | rfl <;> trivial
        · simp only [Option.bind_eq_some_iff, Option.map_eq_some_iff] at h
          obtain ⟨make, hm, l, hl, rfl⟩ := h
          rcases limited_make hm with rfl | rfl <;> exact limit_valid hl
        · simp at h

theorem head_valid (s : List Sign) : trim (labelAndKind s).1 = (labelAndKind s).1 ∧ (labelAndKind s).2.Valid := by
  simp only [labelAndKind]
  split
  · exact ⟨by rw [chars_trim, trim_twice], trivial⟩
  · split
    · exact ⟨by rw [chars_trim, trim_twice], trivial⟩
    · rename_i h; exact ⟨by rw [chars_trim, trim_twice], kind_valid h⟩

theorem answer_not_empty (first : Line) (under : List Line) : answerOf first under ≠ [[]] := by
  simp only [answerOf]
  split <;> split <;> simp_all

theorem answer_alone (first : Line) : answerOf first [] = if first = [] then [] else [first] := by
  simp [answerOf]

theorem answer_valid (k : Kind) (after : Line) : AnswerValid k (answerOf (answerText k after) []) := by
  have h := answer_not_empty (answerText k after) []
  have h1 : (answerOf (answerText k after) []).length ≤ 1 := by rw [answer_alone]; split <;> simp
  cases k with
  | long => exact h
  | choice =>
    refine ⟨h, h1, fun s hs => ?_⟩
    rw [answer_alone] at hs
    split at hs
    · simp at hs
    · simp at hs; rw [hs, answerText, trim_twice]
  | _ => exact ⟨h, h1⟩

theorem line_valid (s : Line) : (readLine s).Valid := by
  simp only [readLine]
  split
  · exact by rw [Question.Valid, chars_trim, trim_twice]
  · split
    · rw [Question.Valid]
      split
      · rfl
      · rw [chars_trim, trim_twice]
    · exact ⟨(head_valid _).1, (head_valid _).2, answer_valid _ _⟩

theorem under_valid (q : Question) (under : List Line) (h : q.Valid) (hu : under = [] ∨ takesLines q = true) : (withLines q under).Valid := by
  cases under with
  | nil => simpa [withLines] using h
  | cons u under =>
    have hu : takesLines q = true := by simpa using hu
    match q with
    | .text _ | .tick _ _ | .field _ .number _ | .field _ .date _ | .field _ (.choice _) _ => simp [takesLines] at hu
    | .field label (.short limit) answer =>
      exact ⟨h.1, by cases limit <;> exact h.2.1, answer_not_empty _ _⟩
    | .field label (.long limit) answer => exact ⟨h.1, h.2.1, answer_not_empty _ _⟩

theorem own_valid (s : Line) (rest : List Line) : (withLines (readLine s) (rest.take (linesUnder s rest))).Valid := by
  apply under_valid _ _ (line_valid s)
  simp only [linesUnder]
  split
  · exact .inr ‹_›
  · exact .inl rfl

theorem read_valid (lines : List Line) : ∀ q ∈ readForm lines, q.Valid := by
  fun_induction readForm lines with
  | case1 => simp
  | case2 s rest _ ih => exact ih
  | case3 s rest _ ih =>
    intro q hq
    rcases List.mem_cons.mp hq with rfl | hq
    · exact own_valid s rest
    · exact ih q hq

/-! ## Two parts of a form -/

theorem answer_append (above below : List Line) (h : answerLength below = 0) : answerLength (above ++ below) = answerLength above := by
  induction above with
  | nil => exact h
  | cons s above ih => simp only [List.cons_append, answerLength, ih]

theorem answer_within (lines : List Line) : answerLength lines ≤ lines.length := by
  induction lines with
  | nil => simp [answerLength]
  | cons s rest ih =>
    simp only [answerLength, List.length_cons]
    split
    · omega
    · split
      · split <;> omega
      · omega

theorem under_append (s : Line) (above below : List Line) (h : answerLength below = 0) : linesUnder s (above ++ below) = linesUnder s above := by
  simp only [linesUnder, answer_append above below h]

theorem under_within (s : Line) (rest : List Line) : linesUnder s rest ≤ rest.length := by
  simp only [linesUnder]; split
  · exact answer_within rest
  · omega

theorem reads_append (above below : List Line) (h : answerLength below = 0) : readForm (above ++ below) = readForm above ++ readForm below := by
  fun_induction readForm above with
  | case1 => rfl
  | case2 s rest he ih => rw [List.cons_append, readForm]; simp [he, ih]
  | case3 s rest he ih =>
    have hw := under_within s rest
    rw [List.cons_append, readForm]
    simp only [he, Bool.false_eq_true, ite_false, under_append s rest below h, List.take_append_of_le_length hw, List.drop_append_of_le_length hw, ih,
      List.cons_append]

theorem freed_no_answer (lines : List Line) : answerLength (freed lines) = 0 := by
  induction lines with
  | nil => rfl
  | cons s rest ih =>
    simp only [freed]
    split
    · simp [answerLength, isIndented, isEmpty, ih]
    · exact write_no_answer _ (own_valid s rest) _

/-- Behind the lines an answer takes stands none it could take. -/
theorem answer_done (lines : List Line) : answerLength (lines.drop (answerLength lines)) = 0 := by
  induction lines with
  | nil => rfl
  | cons s rest ih =>
    cases hi : isIndented s with
    | true => simpa [answerLength, hi] using ih
    | false =>
      cases he : isEmpty s with
      | true =>
        cases hn : answerLength rest with
        | zero => simp [answerLength, hi, he, hn]
        | succ n => rw [hn] at ih; simpa [answerLength, hi, he, hn] using ih
      | false => simp [answerLength, hi, he]

theorem under_takes (q : Question) (under : List Line) : takesLines (withLines q under) = takesLines q := by
  cases under with
  | nil => simp [withLines]
  | cons u under =>
    match q with
    | .text _ | .tick _ _ | .field _ .number _ | .field _ .date _ | .field _ (.choice _) _ | .field _ (.short _) _ | .field _ (.long _) _ => rfl

theorem own_done (s : Line) (rest : List Line) :
    takesLines (withLines (readLine s) (rest.take (linesUnder s rest))) = false ∨ answerLength (rest.drop (linesUnder s rest)) = 0 := by
  rw [under_takes, linesUnder]
  cases takesLines (readLine s) with
  | true => exact .inr (by simpa using answer_done rest)
  | false => exact .inl rfl

theorem freed_reads (lines : List Line) : readForm (freed lines) = readForm lines := by
  induction lines with
  | nil => rfl
  | cons s rest ih =>
    simp only [freed]
    split
    · rename_i he
      have hn : isEmpty [] = true := rfl
      rw [readForm, readForm]; simp only [he, hn, ite_true, ih]
    · rename_i he
      rw [reads_one _ _ (own_valid s rest) (own_done s rest)]
      conv => rhs; rw [readForm]
      simp [he]

/-- Two parts of a form, one under the other, are read as each is alone. -/
theorem join_keeps (above below : List Line) : readForm (join above below) = readForm above ++ readForm below := by
  simp only [join]
  split
  · exact reads_append above below ‹_›
  · rw [reads_append _ _ (freed_no_answer below), freed_reads]

/-! ## A change of one question -/

theorem answer_take (lines : List Line) (n : Nat) (h : answerLength lines ≤ n) : answerLength (lines.take n) = answerLength lines := by
  induction lines generalizing n with
  | nil => simp
  | cons s rest ih =>
    cases n with
    | zero => exact (Nat.le_zero.mp h).symm
    | succ n =>
      simp only [List.take_succ_cons, answerLength] at h ⊢
      split
      · rename_i hi; simp only [hi, ite_true] at h; rw [ih n (by omega)]
      · rename_i hi
        split
        · rename_i he
          have : answerLength rest ≤ n := by
            simp only [hi, he, ite_true, Bool.false_eq_true, ite_false] at h
            split at h <;> omega
          rw [ih n this]
        · rfl

theorem under_take (s : Line) (rest : List Line) (n : Nat) (h : linesUnder s rest ≤ n) : linesUnder s (rest.take n) = linesUnder s rest := by
  simp only [linesUnder] at h ⊢
  split
  · rename_i ht; simp only [ht, ite_true] at h; exact answer_take rest n h
  · rfl

/-- The lines in front of the question at `i` hold the questions in front of
it, its own hold it, and those behind it the rest. -/
theorem places_split (lines : List Line) (i a b : Nat) (h : (places lines)[i]? = some (a, b)) :
    a < b ∧ readForm (lines.take a) = (readForm lines).take i ∧ readForm (lines.drop b) = (readForm lines).drop (i + 1) ∧
    some (readForm ((lines.take b).drop a)) = (readForm lines)[i]?.map ([·]) := by
  fun_induction places lines generalizing i a b with
  | case1 => simp at h
  | case2 s rest he ih =>
    simp only [List.getElem?_map, Option.map_eq_some_iff, Prod.mk.injEq] at h
    obtain ⟨⟨a, b⟩, h, rfl, rfl⟩ := h
    obtain ⟨h0, h1, h2, h3⟩ := ih i a b h
    refine ⟨by omega, ?_, ?_, ?_⟩
    · rw [List.take_succ_cons, readForm]; conv => rhs; rw [readForm]
      simp [he, h1]
    · conv => rhs; rw [readForm]
      simp [he, h2]
    · conv => rhs; rw [readForm]
      simp [he, h3]
  | case3 s rest he own ih =>
    have whole : readForm (s :: rest) = withLines (readLine s) (rest.take (linesUnder s rest)) :: readForm (rest.drop (linesUnder s rest)) := by
      rw [readForm]; simp [he]
    have cut (n : Nat) (hn : linesUnder s rest ≤ n) : readForm (s :: rest.take n)
        = withLines (readLine s) (rest.take (linesUnder s rest)) :: readForm ((rest.drop (linesUnder s rest)).take (n - linesUnder s rest)) := by
      rw [readForm]
      simp only [he, Bool.false_eq_true, ite_false, under_take s rest n hn, List.take_take, Nat.min_eq_left hn, List.drop_take]
    have hown : own = linesUnder s rest + 1 := rfl
    cases i with
    | zero =>
      simp only [List.getElem?_cons_zero, Option.some.injEq, Prod.mk.injEq] at h
      obtain ⟨rfl, rfl⟩ := h
      refine ⟨by omega, by simp [readForm], by rw [whole, hown]; simp, ?_⟩
      rw [whole, hown, List.take_succ_cons, List.drop_zero, cut _ (Nat.le_refl _)]
      simp [readForm]
    | succ i =>
      simp only [List.getElem?_cons_succ, List.getElem?_map, Option.map_eq_some_iff, Prod.mk.injEq] at h
      obtain ⟨⟨a, b⟩, h, rfl, rfl⟩ := h
      obtain ⟨h0, h1, h2, h3⟩ := ih i a b h
      refine ⟨by omega, ?_, ?_, ?_⟩
      · rw [whole, hown, show a + (linesUnder s rest + 1) = (a + linesUnder s rest) + 1 by omega, List.take_succ_cons, cut _ (by omega)]
        simp [h1]
      · rw [whole, hown, show b + (linesUnder s rest + 1) = (linesUnder s rest + b) + 1 by omega, List.drop_succ_cons, ← List.drop_drop, h2]
        simp
      · rw [whole, hown, show b + (linesUnder s rest + 1) = (b + linesUnder s rest) + 1 by omega, show a + (linesUnder s rest + 1) = (linesUnder s rest + a) + 1 by omega,
          List.take_succ_cons, List.drop_succ_cons, ← List.drop_drop, List.drop_take, show b + linesUnder s rest - linesUnder s rest = b by omega, h3]
        simp

theorem places_length (lines : List Line) : (places lines).length = (readForm lines).length := by
  fun_induction places lines with
  | case1 => simp [readForm]
  | case2 s rest he ih => rw [readForm]; simp [he, ih]
  | case3 s rest he own ih => rw [readForm]; simp [he, ih]

/-- However the form was written by hand, a change of one question makes it
that question and leaves every other one as it was. -/
theorem change_keeps (lines : List Line) (i : Nat) (place : Nat × Nat) (q : Question) (h : (places lines)[i]? = some place) (hq : q.Valid) :
    readForm (change lines place q) = (readForm lines).set i q := by
  obtain ⟨_, h1, h2, _⟩ := places_split lines i place.1 place.2 h
  have hi : i < (readForm lines).length := by
    rw [← places_length]; exact (List.getElem?_eq_some_iff.mp h).1
  have own : readForm (write q) = [q] := by
    have := reads_one q [] hq (.inr rfl)
    simpa [readForm] using this
  rw [change, join_keeps, join_keeps, own, h1, h2, List.set_eq_take_append_cons_drop]
  simp [hi]

/-- A question taken out leaves the others. -/
theorem remove_keeps (lines : List Line) (i : Nat) (place : Nat × Nat) (h : (places lines)[i]? = some place) :
    readForm (remove lines place) = (readForm lines).eraseIdx i := by
  obtain ⟨_, h1, h2, _⟩ := places_split lines i place.1 place.2 h
  rw [remove, join_keeps, h1, h2, List.eraseIdx_eq_take_drop_succ]

/-! ## What the definitions answer, for `form/formModel.test.ts` -/

def shown (s : Line) : String := String.ofList (s.flatMap fun c => if c == '\t' then ['\\', 't'] else if c == '\\' then ['\\', '\\'] else [c])

def shownLines (ls : List Line) : String := "\\n".intercalate (ls.map shown)

def Limit.shown : Limit → String
  | ⟨most, .words⟩ => s!"{String.ofList most} words"
  | ⟨most, .characters⟩ => s!"{String.ofList most} characters"

def Kind.shown : Kind → String
  | .number => "number"
  | .date => "date"
  | .choice choices => "choose one=" ++ "|".intercalate (choices.map _root_.shown)
  | .short limit => "short answer" ++ (limit.map ("=" ++ ·.shown)).getD ""
  | .long limit => "long answer" ++ (limit.map ("=" ++ ·.shown)).getD ""

def Question.shown : Question → String
  | .text label => s!"text;{_root_.shown label};"
  | .tick label on => s!"tick box;{_root_.shown label};{if on then "yes" else ""}"
  | .field label kind answer => s!"{kind.shown};{_root_.shown label};{shownLines answer}"

def l (s : String) : Line := s.toList

/-- Pieces that lines are put together from, in every order. -/
def pieces : List Line := ["a", " ", ":", "\\", "(date)", "[x]", "`", "(", ")", ","].map l

def linesOf : Nat → List Line
  | 0 => [[]]
  | n + 1 => (linesOf n).flatMap fun s => pieces.map (· ++ s)

def heads : List Line :=
  ["short answer", "Long Answer", "one of a, b", "one of", "one of , a,,b ", "one offer", "one of a\\, b, c\\)", "number", "date", "date ", "text",
   "long answer, max 200 words", "short answer,max 1 word", "short answer, max 50 characters", "short answer, max 1 character", "long answer, max 0 words",
   "long answer, max 007 words", "long answer, max 1234567 words", "long answer, max 999999 words", "long answer, max words", "long answer, max 5", "long answer, max 5 lines",
   "long answer, max 5 words, max 6 words", "number, max 5 words", "long answer,", "LONG ANSWER, MAX 5 WORDS"].map l

def headed : List Line := heads.flatMap fun k => [l "A (" ++ k ++ l "): b", l "(" ++ k ++ l "):", l "A (x) (" ++ k ++ l ") : \t b "]

/-- Lines that stand under one another, in every order. -/
def someLines : List Line :=
  ["", "  ", "    ", "A: a", "A:", "A (long answer):", "B (number): 2", "[x] c", "    d", "  E: e", "\tf", "      g", "text", "   (short answer, max 9 words): h"].map l

def formsOf : Nat → List (List Line)
  | 0 => [[]]
  | n + 1 => (formsOf n).flatMap fun form => someLines.map (· :: form)

def readings : List String :=
  (((linesOf 1 ++ linesOf 2 ++ linesOf 3 ++ linesOf 4 ++ headed).map ([·])) ++ formsOf 3).map fun form =>
    s!"{shownLines form}\t{"\t".intercalate ((readForm form).map Question.shown)}"

def labels : List Line := ["", "a", "a b", "a:", "[x] a", "`a", "~", "a\\", "\\:", "a (date)", "a (one of b)", "a (b)", "(number)", "- a", "(short answer, max 5 words)"].map l

def fields : List (Kind × List Line) :=
  let limits : List (Option Limit) := [none, some ⟨l "200", .words⟩, some ⟨l "1", .words⟩, some ⟨l "1", .characters⟩, some ⟨l "50", .characters⟩]
  let answers : List (List Line) := [[], [l "b"], [l " b: (c) "], [l "```"]]
  let long : List (List Line) := answers ++ [[l "b", [], l "c"], [[], l "b"], [l "b", []], [[], []], [l "  b", l " ", l "c"]]
  answers.flatMap (fun a => [(.number, a), (.date, a)]) ++ [(.choice [], []), (.choice [l "b", l "c, (d): \\"], [l "b"])] ++
  limits.flatMap fun limit => answers.map (Kind.short limit, ·) ++ long.map (Kind.long limit, ·)

def someQuestions : List Question :=
  labels.flatMap fun label => [.text label, .tick label true, .tick label false] ++ fields.map fun (k, a) => .field label k a

def writings : List String := someQuestions.map fun q => s!"{q.shown}\t{shownLines (write q)}"

/-- A form, the question that is changed, what it is made, and the form after.
Nothing for the question takes it out. -/
def changes : List String :=
  let made : List Question := [.field (l "N") (.short none) [], .field (l "N") (.long none) [l "n", [], l "o"], .tick (l "N") true]
  (formsOf 3).flatMap fun form => (List.range (places form).length).flatMap fun i =>
    let place := (places form).getD i (0, 0)
    s!"{shownLines form}\t{i}\t\t{shownLines (remove form place)}" :: made.map fun q => s!"{shownLines form}\t{i}\t{q.shown}\t{shownLines (change form place q)}"

def main (args : List String) : IO Unit := do
  for row in (if args == ["write"] then writings else if args == ["change"] then changes else readings) do IO.println row
