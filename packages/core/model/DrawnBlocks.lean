/-!
The blocks a note draws in place of its text: code (a diagram or a form is
one), HTML, a formula on its own line and a line across the page
(`src/codemirror/core/fenceBlocks.ts`, `html/htmlBlocks.ts`,
`math/mathPlugin.ts`), proved for notes of any length, however they were
written by hand:

- an empty line parts a note: what is drawn above it and under it does not
  depend on the other side (`apart`);
- a block put in between empty lines is drawn as itself, and everything else
  is drawn as it was (`put_between`). So a block can be changed
  (`change_keeps`) or go (`remove_keeps`) and nothing else does;
- under a `$$` that nothing closes, one with no line of `$$` can be put in
  too, where none is below (`put_open`);
- text can stand right above a block (`put_under_text`).

What has to be so for it: the text above leaves no code, no comment and no
`<pre>` open. There no block can go in.

The lines here have lost the prefix of their quotes and items
(`BlockPrefix.lean`), and are not indented. Tags are in small letters. "Drawn"
is read as a block of its kind: HTML that shows nothing, or has a tag that is
not closed, then stays as text, which is the browser's to say. What is
inside a block, LaTeX or a diagram, is for the library that draws it.
`drawn-blocks.tsv` holds the editor to the reader.
-/

abbrev Line := List Char

/-! ## The kinds of line -/

def isBlank (s : Line) : Bool := s.all (· == ' ')

/-- How many backticks `s` starts with. -/
def ticks : Line → Nat
  | '`' :: rest => ticks rest + 1
  | _ => 0

/-- `s` opens a code block: three backticks or more, and no other after them. -/
def opensCode (s : Line) : Bool := 3 ≤ ticks s && (s.drop (ticks s)).all (· != '`')

/-- `s` closes a code block whose fence is `n` long. -/
def closesCode (n : Nat) (s : Line) : Bool := n ≤ ticks s && isBlank (s.drop (ticks s))

/-- One to six hashes and a space. -/
def isHeading (s : Line) : Bool :=
  let hashes := (s.takeWhile (· == '#')).length
  1 ≤ hashes && hashes ≤ 6 && (s.drop hashes).head? == some ' '

/-- A line across the page. Under text the editor does not read it as the
underline of a heading (`editorDialect.ts`). -/
def isRule (s : Line) : Bool := 3 ≤ s.length && s.all (· == '-')

/-- HTML that an empty line does not end: up to `-->`, or a closing tag. -/
inductive Raw where
  | comment
  | tag
deriving Repr, DecidableEq

def rawTags : List Line := ["pre", "script", "style", "textarea"].map String.toList

def blockTags : List Line :=
  ["address", "article", "aside", "blockquote", "center", "dd", "details", "dialog", "dir", "div", "dl", "dt",
   "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr",
   "li", "main", "menu", "nav", "ol", "p", "section", "summary", "table", "tbody", "td", "tfoot", "th", "thead",
   "tr", "ul"].map String.toList

/-- The name of a tag ends in front of `rest`. -/
def nameEnds : Line → Bool
  | [] => true
  | c :: _ => c == ' ' || c == '>'

def isNamed (tags : List Line) (s : Line) : Bool :=
  tags.any fun name => s.take name.length == name && nameEnds (s.drop name.length)

def opensHtml : Line → Bool
  | '<' :: '/' :: rest => isNamed blockTags rest
  | '<' :: rest => isNamed blockTags rest
  | _ => false

def opensRaw : Line → Option Raw
  | '<' :: '!' :: '-' :: '-' :: _ => some .comment
  | '<' :: rest => if isNamed rawTags rest then some .tag else none
  | _ => none

/-- `part` is somewhere in `s`. -/
def holds (part : Line) : Line → Bool
  | [] => part.isEmpty
  | c :: rest => (c :: rest).take part.length == part || holds part rest

def endsRaw : Raw → Line → Bool
  | .comment, s => holds "-->".toList s
  | .tag, s => rawTags.any fun name => holds ("</".toList ++ name ++ ['>']) s

def trimEnd (s : Line) : Line := (s.reverse.dropWhile (· == ' ')).reverse

/-- `$$` alone on a line. -/
def isMark (s : Line) : Bool := trimEnd s == ['$', '$']

/-- The formula of a line that is `$$ … $$`. -/
def oneLine (s : Line) : Option Line :=
  let t := trimEnd s
  if 5 ≤ t.length && t.take 2 == ['$', '$'] && t.drop (t.length - 2) == ['$', '$']
  then some ((t.drop 2).take (t.length - 4)) else none

/-! ## Reading a note -/

/-- What is drawn. -/
inductive Drawn where
  | code (info : Line) (body : List Line)
  | html (lines : List Line)
  | rule
  | formula (lines : List Line)
  | large (tex : Line)
deriving Repr, DecidableEq

/-- What stands open above a line, for markdown. -/
inductive Open where
  | nothing
  | text
  | code (n : Nat) (info : Line) (body : List Line)
  | html (lines : List Line)
  | raw (kind : Raw) (lines : List Line)
deriving Repr, DecidableEq

namespace Open

/-- A line under it can be a line of `$$`. -/
def isProse : Open → Bool
  | nothing | text => true
  | _ => false

/-- An empty line ends it. -/
def endsAtBlank : Open → Bool
  | nothing | text | html _ => true
  | _ => false

/-- What it draws when it ends. -/
def rest : Open → List Drawn
  | html lines => [.html lines]
  | _ => []

end Open

/-- A `$$` is open too: the lines under it, and what is drawn of them if
nothing closes it. -/
abbrev OpenMath := Option (List Line × List Drawn)

structure State where
  above : Open
  math : OpenMath
deriving Repr, DecidableEq

/-- A line with text, under no code and no HTML. -/
def startLine (s : Line) : Open × List Drawn :=
  if opensCode s then (.code (ticks s) (s.drop (ticks s)) [], [])
  else match opensRaw s with
    | some kind => if endsRaw kind s then (.nothing, [.html [s]]) else (.raw kind [s], [])
    | none =>
      if opensHtml s then (.html [s], [])
      else if isHeading s then (.nothing, [])
      else (.text, (oneLine s).toList.map .large)

/-- What markdown makes of a line: what is open after it, and what it ends. -/
def readLine : Open → Line → Open × List Drawn
  | .code n info body, s => if closesCode n s then (.nothing, [.code info body]) else (.code n info (body ++ [s]), [])
  | .html lines, s => if isBlank s then (.nothing, [.html lines]) else (.html (lines ++ [s]), [])
  | .raw kind lines, s => if endsRaw kind s then (.nothing, [.html (lines ++ [s])]) else (.raw kind (lines ++ [s]), [])
  | .text, s | .nothing, s => if isBlank s then (.nothing, []) else if isRule s then (.nothing, [.rule]) else startLine s

/-- The lines of `$$` pair from the top. A formula is drawn over all it holds. -/
def step (st : State) (s : Line) : State × List Drawn :=
  let (above, out) := readLine st.above s
  if st.above.isProse && isMark s then
    match st.math with
    | none => (⟨above, some ([], [])⟩, [])
    | some (lines, _) => (⟨above, none⟩, [.formula lines])
  else
    match st.math with
    | none => (⟨above, none⟩, out)
    | some (lines, held) => (⟨above, some (lines ++ [s], held ++ out)⟩, [])

def run (st : State) : List Line → State × List Drawn
  | [] => (st, [])
  | s :: more =>
    let (st', out) := step st s
    let (last, out') := run st' more
    (last, out ++ out')

def start : State := ⟨.nothing, none⟩

/-- What is drawn of what the note ends in. -/
def atEnd (st : State) : List Drawn :=
  (match st.math with | some (_, held) => held | none => []) ++ st.above.rest

/-- What a note draws. -/
def drawn (note : List Line) : List Drawn := (run start note).2 ++ atEnd (run start note).1

/-- What stands open under a note. -/
def leaves (note : List Line) : State := (run start note).1

/-! ## An empty line parts a note -/

theorem run_append (st : State) (a b : List Line) :
    run st (a ++ b) = ((run (run st a).1 b).1, (run st a).2 ++ (run (run st a).1 b).2) := by
  induction a generalizing st with
  | nil => simp [run]
  | cons s more ih => simp [run, ih, List.append_assoc]

theorem blank_no_mark : isMark [] = false := by decide

theorem read_blank {o : Open} (h : o.endsAtBlank = true) : readLine o [] = (.nothing, o.rest) := by
  cases o <;> simp_all [Open.endsAtBlank, readLine, isBlank, Open.rest]

theorem step_blank {st : State} (h : st.above.endsAtBlank = true) (hm : st.math = none) :
    step st [] = (start, atEnd st) := by
  simp [step, read_blank h, blank_no_mark, hm, start, atEnd]

/-- What is drawn above an empty line and under it does not depend on the other. -/
theorem apart (above below : List Line) (h : (leaves above).above.endsAtBlank = true) (hm : (leaves above).math = none) :
    drawn (above ++ [] :: below) = drawn above ++ drawn below := by
  simp only [leaves] at h hm
  simp [drawn, run_append, run, step_blank h hm, List.append_assoc]

/-! ### Under a `$$` that nothing closes -/

/-- No line of `note` is a `$$` that would close one, read under `o`. -/
def noMark (o : Open) : List Line → Bool
  | [] => true
  | s :: more => !(o.isProse && isMark s) && noMark (readLine o s).1 more

theorem run_unmarked (o : Open) (note : List Line) (h : noMark o note = true) :
    ∃ o' out, run ⟨o, none⟩ note = (⟨o', none⟩, out) ∧
      ∀ lines held, run ⟨o, some (lines, held)⟩ note = (⟨o', some (lines ++ note, held ++ out)⟩, []) := by
  induction note generalizing o with
  | nil => exact ⟨o, [], by simp [run], by simp [run]⟩
  | cons s more ih =>
    simp only [noMark, Bool.and_eq_true, Bool.not_eq_true'] at h
    obtain ⟨o', out, h1, h2⟩ := ih _ h.2
    refine ⟨o', (readLine o s).2 ++ out, ?_, fun lines held => ?_⟩
    · simp [run, step, h.1, h1]
    · simp [run, step, h.1, h2, List.append_assoc]

theorem apart_open (above below : List Line) (h : (leaves above).above.endsAtBlank = true) (hb : noMark .nothing below = true) :
    drawn (above ++ [] :: below) = drawn above ++ drawn below := by
  cases hm : (leaves above).math with
  | none => exact apart above below h hm
  | some open' =>
    obtain ⟨lines, held⟩ := open'
    obtain ⟨o', out, h1, h2⟩ := run_unmarked .nothing below hb
    simp only [leaves] at h hm
    have hs : step (run start above).1 [] = (⟨.nothing, some (lines ++ [[]], held ++ (run start above).1.above.rest)⟩, []) := by
      simp [step, read_blank h, blank_no_mark, hm]
    have h1' : run start below = (⟨o', none⟩, out) := h1
    simp [drawn, run_append, run, hs, h2, h1', atEnd, hm, List.append_assoc]

/-! ## Blocks, and how they are written -/

inductive Block where
  | code (n : Nat) (info : Line) (body : List Line)
  | html (first : Line) (more : List Line)
  /-- HTML with an end of its own, on one line or on several. -/
  | rawLine (kind : Raw) (line : Line)
  | raw (kind : Raw) (first : Line) (body : List Line) (last : Line)
  | rule (n : Nat)
  | formula (lines : List Line)
  | large (tex : Line)
deriving Repr, DecidableEq

def fence (n : Nat) : Line := List.replicate n '`'

namespace Block

def write : Block → List Line
  | code n info body => (fence n ++ info) :: body ++ [fence n]
  | html first more => first :: more
  | rawLine _ line => [line]
  | raw _ first body last => first :: body ++ [last]
  | rule n => [List.replicate n '-']
  | formula lines => ['$', '$'] :: lines ++ [['$', '$']]
  | large tex => [['$', '$'] ++ tex ++ ['$', '$']]

/-- What it is drawn as. -/
def shown : Block → Drawn
  | code _ info body => .code info body
  | html first more => .html (first :: more)
  | rawLine _ line => .html [line]
  | raw _ first body last => .html (first :: body ++ [last])
  | rule _ => .rule
  | formula lines => .formula lines
  | large tex => .large tex

end Block

/-- A line that can be in a formula: it does not end it, and opens nothing
that a line of `$$` would then be inside. -/
def isTex (s : Line) : Bool := !isMark s && !opensCode s && (opensRaw s).isNone && !opensHtml s

def Block.Valid : Block → Prop
  | code n info body => 3 ≤ n ∧ (∀ c ∈ info, c ≠ '`') ∧ ∀ s ∈ body, closesCode n s = false
  | html first more => opensHtml first = true ∧ opensRaw first = none ∧ ∀ s ∈ more, isBlank s = false
  | rawLine kind line => opensRaw line = some kind ∧ endsRaw kind line = true
  | raw kind first body last => opensRaw first = some kind ∧ endsRaw kind first = false ∧ (∀ s ∈ body, endsRaw kind s = false) ∧ endsRaw kind last = true
  | rule n => 3 ≤ n
  | formula lines => ∀ s ∈ lines, isTex s = true
  | large tex => tex ≠ []

/-! ## What the first letter of a line tells -/

theorem ticks_other {c : Char} (rest : Line) (h : c ≠ '`') : ticks (c :: rest) = 0 := by
  unfold ticks; split
  · rename_i heq; exact absurd (List.cons.inj heq).1 h
  · rfl

theorem no_code {c : Char} (rest : Line) (h : c ≠ '`') : opensCode (c :: rest) = false := by
  simp [opensCode, ticks_other rest h]

theorem raw_starts {s : Line} {kind : Raw} (h : opensRaw s = some kind) : ∃ rest, s = '<' :: rest := by
  unfold opensRaw at h; split at h
  · exact ⟨_, rfl⟩
  · exact ⟨_, rfl⟩
  · cases h

theorem html_starts {s : Line} (h : opensHtml s = true) : ∃ rest, s = '<' :: rest := by
  unfold opensHtml at h; split at h
  · exact ⟨_, rfl⟩
  · exact ⟨_, rfl⟩
  · cases h

theorem no_raw {c : Char} (rest : Line) (h : c ≠ '<') : opensRaw (c :: rest) = none := by
  cases hq : opensRaw (c :: rest) with
  | none => rfl
  | some kind => obtain ⟨_, he⟩ := raw_starts hq; exact absurd (List.cons.inj he).1 h

theorem no_html {c : Char} (rest : Line) (h : c ≠ '<') : opensHtml (c :: rest) = false := by
  cases hq : opensHtml (c :: rest) with
  | false => rfl
  | true => obtain ⟨_, he⟩ := html_starts hq; exact absurd (List.cons.inj he).1 h

theorem no_blank {c : Char} (rest : Line) (h : c ≠ ' ') : isBlank (c :: rest) = false := by simp [isBlank, h]
theorem no_rule {c : Char} (rest : Line) (h : c ≠ '-') : isRule (c :: rest) = false := by simp [isRule, h]
theorem no_heading {c : Char} (rest : Line) (h : c ≠ '#') : isHeading (c :: rest) = false := by simp [isHeading, h]

/-- A line that starts with a sign other than a space, a `-` or a `$` reads
the same under text as under nothing, and is no line of `$$`. -/
theorem read_prose {o : Open} (ho : o.isProse = true) {c : Char} (rest : Line) (h1 : c ≠ ' ') (h2 : c ≠ '-') :
    readLine o (c :: rest) = startLine (c :: rest) := by
  cases o <;> simp_all [Open.isProse, readLine, no_blank, no_rule]

theorem trimEnd_cons {c : Char} (rest : Line) (h : c ≠ ' ') : ∃ t, trimEnd (c :: rest) = c :: t := by
  refine ⟨(rest.reverse.dropWhile (· == ' ')).reverse, ?_⟩
  simp only [trimEnd, List.reverse_cons, List.dropWhile_append]
  split
  · rename_i he
    have : rest.reverse.dropWhile (· == ' ') = [] := by simpa using he
    simp [this, h]
  · simp

theorem no_mark {c : Char} (rest : Line) (h1 : c ≠ ' ') (h2 : c ≠ '$') : isMark (c :: rest) = false := by
  obtain ⟨t, ht⟩ := trimEnd_cons rest h1
  simp [isMark, ht, h2]

/-! ## Each block alone -/

/-- `note`, read under `o`, draws `shown` alone and leaves nothing open that
an empty line does not end. -/
def Draws (o : Open) (note : List Line) (shown : Drawn) : Prop :=
  (run ⟨o, none⟩ note).1.above.endsAtBlank = true ∧ (run ⟨o, none⟩ note).1.math = none ∧
    (run ⟨o, none⟩ note).2 ++ atEnd (run ⟨o, none⟩ note).1 = [shown]

theorem ticks_fence (n : Nat) (s : Line) (h : s.head? ≠ some '`') : ticks (fence n ++ s) = n := by
  induction n with
  | zero =>
    cases s with
    | nil => rfl
    | cons c rest => simpa [fence] using ticks_other rest (by simpa using h)
  | succ n ih => simp only [fence, List.replicate_succ, List.cons_append, ticks] at ih ⊢; rw [ih]

theorem drop_fence (n : Nat) (s : Line) : (fence n ++ s).drop n = s := by
  rw [List.drop_left' (by simp [fence])]

theorem info_head {info : Line} (h : ∀ c ∈ info, c ≠ '`') : info.head? ≠ some '`' := by
  cases info with
  | nil => simp
  | cons c rest => simpa using h c (by simp)

theorem opens_code {n : Nat} {info : Line} (hn : 3 ≤ n) (h : ∀ c ∈ info, c ≠ '`') : opensCode (fence n ++ info) = true := by
  simp only [opensCode, ticks_fence n info (info_head h), drop_fence, Bool.and_eq_true, decide_eq_true_eq, List.all_eq_true, bne_iff_ne]
  exact ⟨hn, h⟩

theorem closes_code (n : Nat) : closesCode n (fence n) = true := by
  have ht := ticks_fence n [] (by simp)
  have hd := drop_fence n []
  simp only [List.append_nil] at ht hd
  simp [closesCode, ht, hd, isBlank]

theorem run_code (n : Nat) (info : Line) (acc body : List Line) (h : ∀ s ∈ body, closesCode n s = false) :
    run ⟨.code n info acc, none⟩ (body ++ [fence n]) = (start, [.code info (acc ++ body)]) := by
  induction body generalizing acc with
  | nil => simp [run, step, readLine, closes_code, Open.isProse, start]
  | cons s more ih =>
    have := ih (acc ++ [s]) fun t ht => h t (by simp [ht])
    simp [run, step, readLine, h s (by simp), Open.isProse, this]

theorem draws_code {o : Open} (ho : o.isProse = true) {n : Nat} {info : Line} {body : List Line} (h : (Block.code n info body).Valid) :
    Draws o (Block.code n info body).write (Block.code n info body).shown := by
  obtain ⟨hn, hi, hb⟩ := h
  have hr : step ⟨o, none⟩ (fence n ++ info) = (⟨.code n info [], none⟩, []) := by
    obtain ⟨m, rfl⟩ : ∃ m, n = m + 1 := ⟨n - 1, by omega⟩
    have hs : fence (m + 1) ++ info = '`' :: (fence m ++ info) := by simp [fence, List.replicate_succ]
    have hp := read_prose ho (fence m ++ info) (c := '`') (by decide) (by decide)
    have hm := no_mark (fence m ++ info) (c := '`') (by decide) (by decide)
    rw [← hs] at hp hm
    simp [step, hp, hm, startLine, opens_code hn hi, ticks_fence _ info (info_head hi), drop_fence]
  have := run_code n info [] body hb
  simp only [Draws, Block.write, List.cons_append, run, hr, this]
  simp [start, Open.endsAtBlank, atEnd, Open.rest, Block.shown]

theorem run_html (acc more : List Line) (h : ∀ s ∈ more, isBlank s = false) :
    run ⟨.html acc, none⟩ more = (⟨.html (acc ++ more), none⟩, []) := by
  induction more generalizing acc with
  | nil => simp [run]
  | cons s rest ih =>
    have := ih (acc ++ [s]) fun t ht => h t (by simp [ht])
    simp [run, step, readLine, h s (by simp), Open.isProse, this]

theorem draws_html {o : Open} (ho : o.isProse = true) {first : Line} {more : List Line} (h : (Block.html first more).Valid) :
    Draws o (Block.html first more).write (Block.html first more).shown := by
  obtain ⟨hf, hr, hm⟩ := h
  obtain ⟨rest, rfl⟩ := html_starts hf
  have hs : step ⟨o, none⟩ ('<' :: rest) = (⟨.html ['<' :: rest], none⟩, []) := by
    simp [step, read_prose ho rest (c := '<') (by decide) (by decide), no_mark rest (c := '<') (by decide) (by decide),
      startLine, no_code rest (c := '<') (by decide), hr, hf]
  simp [Draws, Block.write, run, hs, run_html _ more hm, Open.endsAtBlank, atEnd, Open.rest, Block.shown]

theorem run_raw (kind : Raw) (acc body : List Line) (last : Line) (h : ∀ s ∈ body, endsRaw kind s = false) (hl : endsRaw kind last = true) :
    run ⟨.raw kind acc, none⟩ (body ++ [last]) = (start, [.html (acc ++ body ++ [last])]) := by
  induction body generalizing acc with
  | nil => simp [run, step, readLine, hl, Open.isProse, start]
  | cons s more ih =>
    have := ih (acc ++ [s]) fun t ht => h t (by simp [ht])
    simp [run, step, readLine, h s (by simp), Open.isProse, this]

theorem step_raw {o : Open} (ho : o.isProse = true) {kind : Raw} {line : Line} (h : opensRaw line = some kind) :
    step ⟨o, none⟩ line = if endsRaw kind line then (start, [.html [line]]) else (⟨.raw kind [line], none⟩, []) := by
  obtain ⟨rest, rfl⟩ := raw_starts h
  cases hk : endsRaw kind ('<' :: rest) <;>
    simp [step, read_prose ho rest (c := '<') (by decide) (by decide), no_mark rest (c := '<') (by decide) (by decide),
      startLine, no_code rest (c := '<') (by decide), h, hk, start]

theorem draws_raw_line {o : Open} (ho : o.isProse = true) {kind : Raw} {line : Line} (h : (Block.rawLine kind line).Valid) :
    Draws o (Block.rawLine kind line).write (Block.rawLine kind line).shown := by
  simp [Draws, Block.write, run, step_raw ho h.1, h.2, start, Open.endsAtBlank, atEnd, Open.rest, Block.shown]

theorem draws_raw {o : Open} (ho : o.isProse = true) {kind : Raw} {first last : Line} {body : List Line} (h : (Block.raw kind first body last).Valid) :
    Draws o (Block.raw kind first body last).write (Block.raw kind first body last).shown := by
  obtain ⟨hf, he, hb, hl⟩ := h
  have := run_raw kind [first] body last hb hl
  have hs : step ⟨o, none⟩ first = (⟨.raw kind [first], none⟩, []) := by simp [step_raw ho hf, he]
  simp only [Draws, Block.write, List.cons_append, run, hs, this]
  simp [start, Open.endsAtBlank, atEnd, Open.rest, Block.shown]

theorem draws_rule {o : Open} (ho : o.isProse = true) {n : Nat} (hn : 3 ≤ n) : Draws o (Block.rule n).write (Block.rule n).shown := by
  obtain ⟨m, rfl⟩ : ∃ m, n = m + 1 := ⟨n - 1, by omega⟩
  have hr : isRule ('-' :: List.replicate m '-') = true := by simp [isRule]; omega
  have hl : readLine o ('-' :: List.replicate m '-') = (.nothing, [.rule]) := by
    cases o <;> simp_all [Open.isProse, readLine, no_blank (List.replicate m '-') (c := '-') (by decide)]
  simp [Draws, Block.write, List.replicate_succ, run, step, hl, no_mark (List.replicate m '-') (c := '-') (by decide) (by decide),
    Open.endsAtBlank, atEnd, Open.rest, Block.shown]

/-- Under a line of a formula stands text or nothing. -/
theorem tex_prose {o : Open} (ho : o.isProse = true) {s : Line} (h : isTex s = true) : (readLine o s).1.isProse = true := by
  simp only [isTex, Bool.and_eq_true, Bool.not_eq_true', Option.isNone_iff_eq_none] at h
  obtain ⟨⟨⟨_, hc⟩, hr⟩, hh⟩ := h
  have hs : (startLine s).1.isProse = true := by
    cases hq : isHeading s <;> simp [startLine, hc, hr, hh, hq, Open.isProse]
  cases o with
  | nothing | text => simp only [readLine]; split <;> (try split) <;> first | rfl | exact hs
  | _ => cases ho

theorem run_tex {o : Open} (ho : o.isProse = true) (acc lines : List Line) (held : List Drawn) (h : ∀ s ∈ lines, isTex s = true) :
    ∃ o' held', o'.isProse = true ∧ run ⟨o, some (acc, held)⟩ lines = (⟨o', some (acc ++ lines, held')⟩, []) := by
  induction lines generalizing o acc held with
  | nil => exact ⟨o, held, ho, by simp [run]⟩
  | cons s more ih =>
    have hs := h s (by simp)
    have hm : isMark s = false := by
      simp only [isTex, Bool.and_eq_true, Bool.not_eq_true'] at hs; exact hs.1.1.1
    obtain ⟨o', held', ho', hr⟩ := ih (tex_prose ho hs) (acc ++ [s]) (held ++ (readLine o s).2) fun t ht => h t (by simp [ht])
    exact ⟨o', held', ho', by simp [run, step, hm, hr]⟩

theorem read_mark {o : Open} (ho : o.isProse = true) : readLine o ['$', '$'] = (.text, []) := by
  cases o <;> simp_all [Open.isProse] <;> decide

theorem draws_formula {o : Open} (ho : o.isProse = true) {lines : List Line} (h : (Block.formula lines).Valid) :
    Draws o (Block.formula lines).write (Block.formula lines).shown := by
  have hm : isMark ['$', '$'] = true := by decide
  obtain ⟨o', held', ho', hr⟩ := run_tex (o := .text) rfl [] lines [] h
  have hs : step ⟨o, none⟩ ['$', '$'] = (⟨.text, some ([], [])⟩, []) := by simp [step, read_mark ho, ho, hm]
  have hl : step ⟨o', some (lines, held')⟩ ['$', '$'] = (⟨.text, none⟩, [.formula lines]) := by simp [step, read_mark ho', ho', hm]
  simp only [List.nil_append] at hr
  simp [Draws, Block.write, run, hs, run_append, hr, hl, Open.endsAtBlank, atEnd, Open.rest, Block.shown]

theorem trimEnd_marked (s : Line) : trimEnd (s ++ ['$', '$']) = s ++ ['$', '$'] := by
  simp [trimEnd]

theorem draws_large {o : Open} (ho : o.isProse = true) {tex : Line} (h : tex ≠ []) :
    Draws o (Block.large tex).write (Block.large tex).shown := by
  have hl : 1 ≤ tex.length := List.length_pos_iff.mpr h
  have ht : trimEnd ('$' :: '$' :: (tex ++ ['$', '$'])) = '$' :: '$' :: (tex ++ ['$', '$']) := trimEnd_marked ('$' :: '$' :: tex)
  have hm : isMark ('$' :: '$' :: (tex ++ ['$', '$'])) = false := by
    simp only [isMark, ht]
    cases tex <;> simp
  have hd : ('$' :: '$' :: (tex ++ ['$', '$'])).drop (tex.length + 2) = ['$', '$'] := by
    simp
  have hone : oneLine ('$' :: '$' :: (tex ++ ['$', '$'])) = some tex := by
    simp only [oneLine, ht, List.length_cons, List.length_append, List.length_nil]
    have e1 : tex.length + (0 + 1 + 1) + 1 + 1 - 2 = tex.length + 2 := by omega
    have e2 : tex.length + (0 + 1 + 1) + 1 + 1 - 4 = tex.length := by omega
    rw [e1, e2, hd]
    simp
    omega
  have hs : step ⟨o, none⟩ ('$' :: '$' :: (tex ++ ['$', '$'])) = (⟨.text, none⟩, [.large tex]) := by
    simp [step, read_prose ho _ (c := '$') (by decide) (by decide), hm, startLine, no_code _ (c := '$') (by decide),
      no_raw _ (c := '$') (by decide), no_html _ (c := '$') (by decide), no_heading _ (c := '$') (by decide), hone]
  simp [Draws, Block.write, run, hs, Open.endsAtBlank, atEnd, Open.rest, Block.shown]

/-- A block reads as itself under nothing and under text. -/
theorem draws_block (b : Block) (hv : b.Valid) {o : Open} (ho : o.isProse = true) :
    Draws o b.write b.shown := by
  cases b with
  | code => exact draws_code ho hv
  | html => exact draws_html ho hv
  | rawLine => exact draws_raw_line ho hv
  | raw => exact draws_raw ho hv
  | rule => exact draws_rule ho hv
  | formula => exact draws_formula ho hv
  | large => exact draws_large ho hv

/-! ## A block in a note -/

theorem block_then (b : Block) (hv : b.Valid) (below : List Line) : drawn (b.write ++ [] :: below) = b.shown :: drawn below := by
  obtain ⟨h1, h2, h3⟩ := draws_block b hv (o := .nothing) rfl
  rw [apart b.write below h1 h2]
  exact congrArg (· ++ drawn below) h3

theorem block_last (b : Block) (hv : b.Valid) : drawn b.write = [b.shown] :=
  (draws_block b hv (o := .nothing) rfl).2.2

/-- A block put in between two empty lines is drawn as itself, and what is
above it and under it is drawn as it was, whatever that is. -/
theorem put_between (above below : List Line) (b : Block) (hv : b.Valid)
    (h : (leaves above).above.endsAtBlank = true) (hm : (leaves above).math = none) :
    drawn (above ++ [] :: b.write ++ [] :: below) = drawn above ++ b.shown :: drawn below := by
  have := apart above (b.write ++ [] :: below) h hm
  simp only [List.append_assoc, List.cons_append] at this ⊢
  rw [this, block_then b hv]

/-- The same at the end of a note. -/
theorem put_last (above : List Line) (b : Block) (hv : b.Valid)
    (h : (leaves above).above.endsAtBlank = true) (hm : (leaves above).math = none) :
    drawn (above ++ [] :: b.write) = drawn above ++ [b.shown] := by
  rw [apart above b.write h hm, block_last b hv]

theorem noMark_append (o : Open) (a b : List Line) (ha : noMark o a = true) (hb : noMark (run ⟨o, none⟩ a).1.above b = true) :
    noMark o (a ++ b) = true := by
  induction a generalizing o with
  | nil => simpa [run] using hb
  | cons s more ih =>
    simp only [noMark, Bool.and_eq_true, Bool.not_eq_true'] at ha
    have hs : (step ⟨o, none⟩ s).1 = ⟨(readLine o s).1, none⟩ := by simp [step, ha.1]
    simp only [run, hs] at hb
    simp [noMark, ha.1, ih _ ha.2 hb]

/-- Under a `$$` that nothing closes, a block with no line of `$$` goes in as
well: it closes nothing. -/
theorem put_open (above below : List Line) (b : Block) (hv : b.Valid)
    (h : (leaves above).above.endsAtBlank = true) (hw : noMark .nothing b.write = true) (hb : noMark .nothing below = true) :
    drawn (above ++ [] :: b.write ++ [] :: below) = drawn above ++ b.shown :: drawn below := by
  have he := (draws_block b hv (o := .nothing) rfl).1
  have hn : noMark .nothing (b.write ++ [] :: below) = true := by
    refine noMark_append _ _ _ hw ?_
    simp only [noMark, blank_no_mark, Bool.and_false, Bool.not_false, Bool.true_and, read_blank he]
    exact hb
  have := apart_open above (b.write ++ [] :: below) h hn
  simp only [List.append_assoc, List.cons_append] at this ⊢
  rw [this, block_then b hv]

/-- Changing a block changes nothing else that is drawn. -/
theorem change_keeps (above below : List Line) (old new : Block) (ho : old.Valid) (hn : new.Valid)
    (h : (leaves above).above.endsAtBlank = true) (hm : (leaves above).math = none) :
    ∃ before after, drawn (above ++ [] :: old.write ++ [] :: below) = before ++ old.shown :: after ∧
      drawn (above ++ [] :: new.write ++ [] :: below) = before ++ new.shown :: after :=
  ⟨drawn above, drawn below, put_between above below old ho h hm, put_between above below new hn h hm⟩

/-- Nor does taking it out. -/
theorem remove_keeps (above below : List Line) (b : Block) (hv : b.Valid)
    (h : (leaves above).above.endsAtBlank = true) (hm : (leaves above).math = none) :
    ∃ before after, drawn (above ++ [] :: b.write ++ [] :: below) = before ++ b.shown :: after ∧
      drawn (above ++ [] :: below) = before ++ after :=
  ⟨drawn above, drawn below, put_between above below b hv h hm, apart above below h hm⟩

/-- Text typed right above a block, with no empty line between, leaves it drawn. -/
theorem put_under_text (above below : List Line) (b : Block) (hv : b.Valid)
    (h : (leaves above).above.isProse = true) (hm : (leaves above).math = none) :
    drawn (above ++ b.write ++ [] :: below) = drawn above ++ b.shown :: drawn below := by
  obtain ⟨h1, h2, h3⟩ := draws_block b hv h
  have hst : (run start above).1 = ⟨(leaves above).above, none⟩ := by rw [← hm]; rfl
  have hrest : atEnd ⟨(leaves above).above, none⟩ = [] := by
    cases hq : (leaves above).above <;> simp_all [atEnd, Open.rest, Open.isProse]
  have hl : leaves (above ++ b.write) = (run ⟨(leaves above).above, none⟩ b.write).1 := by
    show (run start (above ++ b.write)).1 = _
    rw [run_append, hst]
  have hd : drawn (above ++ b.write) = drawn above ++ [b.shown] := by
    simp only [drawn, run_append, hst, hrest, List.append_nil, List.append_assoc, h3]
  rw [apart _ below (by rw [hl]; exact h1) (by rw [hl]; exact h2), hd]
  simp

/-! ## What the definitions answer, for `core/drawnBlocksModel.test.ts` -/

def shownLines (ls : List Line) : String := "\\n".intercalate (ls.map String.ofList)

def Drawn.text : Drawn → String
  | .code info body => s!"code {String.ofList info}:{shownLines body}"
  | .html lines => s!"html :{shownLines lines}"
  | .rule => "rule :"
  | .formula lines => s!"math :{shownLines lines}"
  | .large tex => s!"math :{String.ofList tex}"

/-- Lines the reader is asked about in every order. -/
def someLines : List Line :=
  ["", "ab", "$$", "$$x$$", "```", "``` js", "<div>", "</div>", "<!-- a", "b -->", "---", "# h"].map String.toList

def notesOf : Nat → List (List Line)
  | 0 => [[]]
  | n + 1 => (notesOf n).flatMap fun note => someLines.map (· :: note)

def main : IO Unit := do
  for note in notesOf 4 do IO.println s!"{shownLines note}\t{"\t".intercalate ((drawn note).map Drawn.text)}"
