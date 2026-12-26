/-!
The blocks a container's text is in (`src/codemirror/structure/replaceAcross.ts`
and `needsGap.ts`), proved for any number of blocks of any length: paragraphs,
headings, code blocks and tables written one under the other are read back as
the same blocks, and so are the blocks an edit across them leaves.

The lines here have lost the prefix of their quotes and items
(`BlockPrefix.lean`). `leaf-blocks.tsv` holds the editor's parser to the reader.
-/

abbrev Line := List Char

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

def trimmed (s : Line) : Line := ((s.dropWhile (· == ' ')).reverse.dropWhile (· == ' ')).reverse

/-- `s` without one `|` at its start. -/
def dropPipe : Line → Line
  | '|' :: rest => rest
  | s => s

/-- The cells of a table's row: what stands between its pipes. -/
def cells (s : Line) : List Line := (dropPipe (dropPipe (trimmed s)).reverse).reverse.splitOn '|'

/-- The row under a table's header: a pipe, and hyphens in each cell. -/
def isDelimiter (s : Line) : Bool :=
  s.contains '|' && s.all (fun c => c == '|' || c == '-' || c == ' ') &&
    (cells s).all fun cell => let dashes := trimmed cell; !dashes.isEmpty && dashes.all (· == '-')

/-! ## The reader -/

inductive Kind where
  | blank | text | heading | fence | code | table
deriving Repr, DecidableEq

/-- A line, whether a block starts on it, and the block's kind. -/
structure Read where
  starts : Bool
  kind : Kind
deriving Repr, DecidableEq

/-- What stands open above a line. -/
inductive Open where
  | nothing
  | text
  | code (n : Nat)
  | table
deriving Repr, DecidableEq

/-- The line after `s`, when there is one, makes `s` the header of a table. -/
def startsTable (s : Line) (below : List Line) : Bool :=
  match below with
  | next :: _ => isDelimiter next && (cells s).length == (cells next).length
  | [] => false

/-- A line that starts a block whatever text stands above it, and what it opens. -/
def interrupting (s : Line) : Option (Read × Open) :=
  if opensCode s then some (⟨true, .fence⟩, .code (ticks s))
  else if isHeading s then some (⟨true, .heading⟩, .nothing)
  else none

def readLine (above : Open) (s : Line) (below : List Line) : Read × Open :=
  match above with
  | .code n => if closesCode n s then (⟨false, .fence⟩, .nothing) else (⟨false, .code⟩, .code n)
  | .nothing =>
    if isBlank s then (⟨false, .blank⟩, .nothing)
    else match interrupting s with
      | some read => read
      | none => if startsTable s below then (⟨true, .table⟩, .table) else (⟨true, .text⟩, .text)
  | .text =>
    if isBlank s then (⟨false, .blank⟩, .nothing)
    else match interrupting s with
      | some read => read
      | none => if startsTable s below then (⟨true, .table⟩, .table) else (⟨false, .text⟩, .text)
  | .table =>
    if isBlank s then (⟨false, .blank⟩, .nothing) else (interrupting s).getD (⟨false, .table⟩, .table)

def readFrom (above : Open) : List Line → List Read
  | [] => []
  | s :: below => let (r, now) := readLine above s below; r :: readFrom now below

/-- A line is read from what is open above it and from the line below it. -/
theorem line_below (o : Open) (s next : Line) (below more : List Line) :
    readLine o s (next :: below) = readLine o s (next :: more) := by
  cases o <;> simp [readLine, startsTable]

/-- How the lines above the line `next` read does not depend on what follows
`next`: a parse that has reached the block after the one asked about can stop
(`core/treeAt.ts`). -/
theorem reads_above (o : Open) (above : List Line) (next : Line) (below more : List Line) :
    (readFrom o (above ++ next :: below)).take above.length = (readFrom o (above ++ next :: more)).take above.length := by
  induction above generalizing o with
  | nil => simp
  | cons s rest ih =>
    have same : readLine o s (rest ++ next :: below) = readLine o s (rest ++ next :: more) := by
      cases rest with
      | nil => exact line_below o s next below more
      | cons t ts => exact line_below o s t _ _
    simp only [List.cons_append, readFrom, List.length_cons, List.take_succ_cons, same, ih]

/-! ## Blocks, and how they are written -/

inductive Block where
  | para (first : Line) (more : List Line)
  | heading (line : Line)
  | code (n : Nat) (info : Line) (body : List Line)
  | table (header delimiter : Line) (rows : List Line)
deriving Repr, DecidableEq

namespace Block

def fence (n : Nat) : Line := List.replicate n '`'

def write : Block → List Line
  | para first more => first :: more
  | heading line => [line]
  | code n info body => (fence n ++ info) :: body ++ [fence n]
  | table header delimiter rows => header :: delimiter :: rows

/-- How its lines are to be read. -/
def reads : Block → List Read
  | para _ more => ⟨true, .text⟩ :: more.map fun _ => ⟨false, .text⟩
  | heading _ => [⟨true, .heading⟩]
  | code _ _ body => ⟨true, .fence⟩ :: (body.map fun _ => ⟨false, .code⟩) ++ [⟨false, .fence⟩]
  | table _ _ rows => ⟨true, .table⟩ :: ⟨false, .table⟩ :: rows.map fun _ => ⟨false, .table⟩

/-- What it leaves open below it. -/
def leaves : Block → Open
  | para .. => .text
  | table .. => .table
  | _ => .nothing

/-- An empty line has to stand between `a` and `b`, or `b` is more of `a`. -/
def needsGap (a b : Block) : Bool :=
  a.leaves != .nothing && match b with
    | para .. | table .. => true
    | _ => false

end Block

open Block

/-- A line that is text wherever it stands under text. -/
def Plain (s : Line) : Prop := isBlank s = false ∧ interrupting s = none

/-- None of `lines` is a table's header. -/
def noHeader : List Line → Bool
  | s :: more => !startsTable s more && noHeader more
  | [] => true

def Block.Valid : Block → Prop
  | para first more => (∀ s ∈ first :: more, Plain s) ∧ noHeader (first :: more) = true
  | heading line => isBlank line = false ∧ opensCode line = false ∧ isHeading line = true
  | code n info body => 3 ≤ n ∧ (∀ c ∈ info, c ≠ '`') ∧ ∀ s ∈ body, closesCode n s = false
  | table header delimiter rows => Plain header ∧ startsTable header [delimiter] = true ∧ ∀ s ∈ delimiter :: rows, Plain s

/-- A note: its blocks, each with the empty lines below it. -/
abbrev Note := List (Block × Nat)

def writeAll : Note → List Line
  | [] => []
  | (b, gap) :: rest => b.write ++ List.replicate gap [] ++ writeAll rest

def readsAll : Note → List Read
  | [] => []
  | (b, gap) :: rest => b.reads ++ List.replicate gap ⟨false, .blank⟩ ++ readsAll rest

/-- An empty line stands wherever one has to. -/
def Apart : Note → Prop
  | (a, gap) :: (b, gap') :: rest => (needsGap a b = true → 1 ≤ gap) ∧ Apart ((b, gap') :: rest)
  | _ => True

/-- The note with an empty line put in where one has to be and none is. -/
def spaced : Note → Note
  | (a, gap) :: (b, gap') :: rest => (a, if needsGap a b then max 1 gap else gap) :: spaced ((b, gap') :: rest)
  | note => note

/-! ## Fences -/

theorem ticks_fence (n : Nat) (s : Line) (h : s.head? ≠ some '`') : ticks (fence n ++ s) = n := by
  induction n with
  | zero =>
    cases s with
    | nil => rfl
    | cons c rest =>
      have hc : c ≠ '`' := by simpa using h
      simp only [fence, List.replicate_zero, List.nil_append]
      unfold ticks; split
      · rename_i heq; exact absurd (List.cons.inj heq).1 hc
      · rfl
  | succ n ih => simp only [fence, List.replicate_succ, List.cons_append, ticks] at ih ⊢; rw [ih]

theorem drop_fence (n : Nat) (s : Line) : (fence n ++ s).drop n = s := by
  rw [List.drop_left' (by simp [fence])]

theorem info_head {info : Line} (h : ∀ c ∈ info, c ≠ '`') : info.head? ≠ some '`' := by
  cases info with
  | nil => simp
  | cons c rest => simpa using h c (by simp)

theorem opens_code {n : Nat} {info : Line} (hn : 3 ≤ n) (h : ∀ c ∈ info, c ≠ '`') :
    opensCode (fence n ++ info) = true ∧ ticks (fence n ++ info) = n := by
  have ht := ticks_fence n info (info_head h)
  refine ⟨?_, ht⟩
  simp only [opensCode, ht, drop_fence, Bool.and_eq_true, decide_eq_true_eq, List.all_eq_true, bne_iff_ne]
  exact ⟨hn, h⟩

theorem closes_code (n : Nat) : closesCode n (fence n) = true := by
  have ht := ticks_fence n [] (by simp)
  have hd := drop_fence n []
  simp only [List.append_nil] at ht hd
  simp [closesCode, ht, hd, isBlank]

theorem fence_not_blank {n : Nat} (hn : 3 ≤ n) (s : Line) : isBlank (fence n ++ s) = false := by
  obtain ⟨m, rfl⟩ : ∃ m, n = m + 1 := ⟨n - 1, by omega⟩
  simp [isBlank, fence, List.replicate_succ]

/-- The longest run of backticks a line of `body` starts with. -/
def longest (body : List Line) : Nat := body.foldr (fun s n => max (ticks s) n) 0

theorem ticks_le_longest {body : List Line} {s : Line} (h : s ∈ body) : ticks s ≤ longest body := by
  induction body with
  | nil => cases h
  | cons t rest ih =>
    simp only [longest, List.foldr_cons] at ih ⊢
    rcases List.mem_cons.mp h with rfl | h
    · omega
    · have := ih h; omega

/-- A code block whose fences are longer than `n` and than any in its code. -/
def holding (n : Nat) (info : Line) (body : List Line) : Block := code (max n (longest body + 1)) info body

/-- Fences so long hold any code at all. -/
theorem fence_holds (n : Nat) (info : Line) (body : List Line) (hn : 3 ≤ n) (hi : ∀ c ∈ info, c ≠ '`') :
    (holding n info body).Valid := by
  refine ⟨by omega, hi, fun s hs => ?_⟩
  have := ticks_le_longest hs
  simp only [closesCode, Bool.and_eq_false_iff, decide_eq_false_iff_not]
  left; omega

/-! ## Reading blocks back -/

theorem read_text (more below : List Line) (h : ∀ s ∈ more, Plain s) (hn : noHeader more = true)
    (hl : ∀ s, startsTable s below = false) :
    readFrom .text (more ++ below) = (more.map fun _ => ⟨false, .text⟩) ++ readFrom .text below := by
  induction more with
  | nil => rfl
  | cons s rest ih =>
    have ⟨hb, hi⟩ := h s (by simp)
    simp only [noHeader, Bool.and_eq_true, Bool.not_eq_true'] at hn
    have ht : startsTable s (rest ++ below) = false := by
      cases rest with
      | nil => exact hl s
      | cons => exact hn.1
    simp only [List.cons_append, readFrom, readLine, hb, hi, ht, List.map_cons]
    simp [ih (fun t ht => h t (by simp [ht])) hn.2]

theorem read_rows (rows below : List Line) (h : ∀ s ∈ rows, Plain s) :
    readFrom .table (rows ++ below) = (rows.map fun _ => ⟨false, .table⟩) ++ readFrom .table below := by
  induction rows with
  | nil => rfl
  | cons s rest ih =>
    have ⟨hb, hi⟩ := h s (by simp)
    simp only [List.cons_append, readFrom, readLine, hb, hi, List.map_cons]
    simp [ih fun t ht => h t (by simp [ht])]

theorem read_code (n : Nat) (body below : List Line) (h : ∀ s ∈ body, closesCode n s = false) :
    readFrom (.code n) (body ++ fence n :: below) = (body.map fun _ => ⟨false, .code⟩) ++ ⟨false, .fence⟩ :: readFrom .nothing below := by
  induction body with
  | nil => simp [readFrom, readLine, closes_code]
  | cons s rest ih =>
    simp only [List.cons_append, readFrom, readLine, h s (by simp), List.map_cons]
    simp [ih fun t ht => h t (by simp [ht])]

/-- A block is read as itself under nothing open. Below a paragraph no line
makes a header of its last. -/
theorem read_block (b : Block) (below : List Line) (hv : b.Valid)
    (hl : b.leaves = .text → ∀ s, startsTable s below = false) :
    readFrom .nothing (b.write ++ below) = b.reads ++ readFrom b.leaves below := by
  cases b with
  | para first more =>
    obtain ⟨hm, hn⟩ := hv
    have ⟨hb, hi⟩ := hm first (by simp)
    simp only [noHeader, Bool.and_eq_true, Bool.not_eq_true'] at hn
    have ht : startsTable first (more ++ below) = false := by
      cases more with
      | nil => exact hl rfl first
      | cons => exact hn.1
    simp only [write, List.cons_append, readFrom, readLine, hb, hi, ht, reads, leaves]
    simp [read_text more below (fun s hs => hm s (by simp [hs])) hn.2 (hl rfl)]
  | heading line =>
    obtain ⟨hb, hc, hh⟩ := hv
    simp [write, readFrom, readLine, interrupting, hb, hc, hh, reads, leaves]
  | code n info body =>
    obtain ⟨hn, hi, hbody⟩ := hv
    have ⟨ho, ht⟩ := opens_code hn hi
    simp only [write, List.cons_append, List.append_assoc, List.nil_append, readFrom, readLine, fence_not_blank hn, interrupting, ho, ht, reads, leaves]
    simp [read_code n body below hbody]
  | table header delimiter rows =>
    obtain ⟨⟨hb, hi⟩, ht, hr⟩ := hv
    have ht' : startsTable header (delimiter :: rows ++ below) = true := ht
    have hrows := read_rows (delimiter :: rows) below hr
    simp only [write, List.cons_append, readFrom, readLine, hb, hi, reads, leaves] at ht' hrows ⊢
    simp only [ht', List.map_cons, List.cons_append] at hrows ⊢
    simp [hrows]

/-- A block that needs no empty line under `a` reads there as under nothing. -/
theorem read_under (a b : Block) (below : List Line) (hb : b.Valid) (h : needsGap a b = false) :
    readFrom a.leaves (b.write ++ below) = readFrom .nothing (b.write ++ below) := by
  cases b with
  | para | table =>
    cases a <;> simp_all [needsGap, leaves]
  | heading line =>
    obtain ⟨hl, hc, hh⟩ := hb
    cases a <;> simp [write, readFrom, readLine, interrupting, leaves, hl, hc, hh]
  | code n info body =>
    obtain ⟨hn, hi, _⟩ := hb
    have ⟨ho, ht⟩ := opens_code hn hi
    cases a <;> simp [write, readFrom, readLine, interrupting, leaves, fence_not_blank hn, ho, ht]

theorem read_blank (o : Open) (below : List Line) (h : ∀ n, o ≠ .code n) :
    readFrom o ([] :: below) = ⟨false, .blank⟩ :: readFrom .nothing below := by
  cases o with
  | code n => exact absurd rfl (h n)
  | _ => simp [readFrom, readLine, isBlank]

theorem read_blanks (gap : Nat) (o : Open) (below : List Line) (h : ∀ n, o ≠ .code n) :
    readFrom o (List.replicate (gap + 1) [] ++ below) = List.replicate (gap + 1) ⟨false, .blank⟩ ++ readFrom .nothing below := by
  induction gap generalizing o with
  | zero => simpa using read_blank o below h
  | succ n ih =>
    rw [List.replicate_succ, List.cons_append, read_blank o _ h, ih .nothing (by simp), ← List.cons_append, ← List.replicate_succ]

theorem leaves_no_code (b : Block) (n : Nat) : b.leaves ≠ .code n := by cases b <;> simp [leaves]

theorem delimiter_plain {s : Line} (h : isDelimiter s = true) : interrupting s = none := by
  simp only [isDelimiter, Bool.and_eq_true, List.all_eq_true] at h
  obtain ⟨⟨hbar, hall⟩, _⟩ := h
  cases s with
  | nil => simp at hbar
  | cons c rest =>
    have hc := hall c (by simp)
    have h1 : c ≠ '`' := by rintro rfl; simp at hc
    have h2 : c ≠ '#' := by rintro rfl; simp at hc
    have ht : ticks (c :: rest) = 0 := by
      unfold ticks; split
      · rename_i heq; exact absurd (List.cons.inj heq).1 h1
      · rfl
    simp [interrupting, opensCode, ht, isHeading, h2]

/-- Over a heading or a fence no line is a table's header. -/
theorem no_header_over {line : Line} (h : interrupting line ≠ none) (below : List Line) (s : Line) :
    startsTable s (line :: below) = false := by
  cases hq : isDelimiter line with
  | true => exact absurd (delimiter_plain hq) h
  | false => simp [startsTable, hq]

theorem no_header_over_blank (below : List Line) (s : Line) : startsTable s ([] :: below) = false := by
  simp [startsTable, isDelimiter]

/-- Blocks written one under the other are read back as the same blocks. -/
theorem reads_blocks (note : Note) (h : ∀ b ∈ note, b.1.Valid) (hg : Apart note) :
    readFrom .nothing (writeAll note) = readsAll note := by
  match note with
  | [] => rfl
  | (a, gap + 1) :: rest =>
    have ih := reads_blocks rest (fun c hc => h c (by simp [hc])) (by
      cases rest with
      | nil => trivial
      | cons => exact hg.2)
    simp only [writeAll, readsAll, List.append_assoc]
    rw [read_block a _ (h (a, gap + 1) (by simp)) (fun _ => by simpa [List.replicate_succ] using no_header_over_blank _),
      read_blanks gap _ _ (leaves_no_code a), ih]
  | [(a, 0)] =>
    have := read_block a [] (h (a, 0) (by simp)) (fun _ _ => rfl)
    simpa [writeAll, readsAll, readFrom] using this
  | (a, 0) :: (b, gap) :: rest =>
    have hb : b.Valid := h (b, gap) (by simp)
    have hn : needsGap a b = false := by
      cases hq : needsGap a b with
      | false => rfl
      | true => exact absurd (hg.1 hq) (by omega)
    have ih := reads_blocks ((b, gap) :: rest) (fun c hc => h c (by simp [hc])) hg.2
    have hl : a.leaves = .text → ∀ s, startsTable s (writeAll ((b, gap) :: rest)) = false := by
      intro ht
      cases b with
      | para | table => simp [needsGap, ht] at hn
      | heading line =>
        obtain ⟨_, hc, hh⟩ := hb
        exact no_header_over (by simp [interrupting, hc, hh]) _
      | code n info body =>
        have ⟨ho, _⟩ := opens_code hb.1 hb.2.1
        exact no_header_over (by simp [interrupting, ho]) _
    have hu : readFrom a.leaves (writeAll ((b, gap) :: rest)) = readFrom .nothing (writeAll ((b, gap) :: rest)) := by
      simp only [writeAll, List.append_assoc]
      exact read_under a b _ hb hn
    have := read_block a _ (h (a, 0) (by simp)) hl
    rw [hu, ih] at this
    simpa only [writeAll, readsAll, List.replicate_zero, List.append_nil] using this

theorem spaced_apart (note : Note) : Apart (spaced note) := by
  match note with
  | [] => trivial
  | [_] => trivial
  | (a, gap) :: (b, gap') :: rest =>
    have ih := spaced_apart ((b, gap') :: rest)
    cases rest with
    | nil => exact ⟨fun h => by simp only [h, ite_true]; omega, trivial⟩
    | cons => exact ⟨fun h => by simp only [h, ite_true]; omega, ih⟩

/-- Putting empty lines in leaves the blocks. -/
theorem spaced_blocks (note : Note) : (spaced note).map (·.1) = note.map (·.1) := by
  match note with
  | [] => rfl
  | [_] => rfl
  | (a, gap) :: (b, gap') :: rest =>
    have ih := spaced_blocks ((b, gap') :: rest)
    simp only [spaced, List.map_cons] at ih ⊢
    rw [ih]

/-! ## An edit across blocks

A selection from inside one block to inside a later one. The first keeps what
stands in front of the selection, with what is typed after it, and the last
keeps what stands behind it. The blocks between go. -/

/-- What is left of a block's lines in front of letter `c` of line `i`, and `text`. -/
def linesUpTo (lines : List Line) (i c : Nat) (text : Line) : List Line := lines.take i ++ [(lines.getD i []).take c ++ text]

/-- What is left of them from that letter on. -/
def linesFrom (lines : List Line) (i c : Nat) : List Line := (lines.getD i []).drop c :: lines.drop (i + 1)

/-- The whole of a code block's fences stays, longer where its code needs it. -/
def codeUpTo (n : Nat) (info : Line) (body : List Line) (i c : Nat) (text : Line) : Block := holding n info (linesUpTo body i c text)
def codeFrom (n : Nat) (info : Line) (body : List Line) (i c : Nat) : Block := holding n info (linesFrom body i c)

theorem reads_not_blank (b : Block) : ∀ r ∈ b.reads, (r.kind != .blank) = true := by
  intro r h
  cases b <;> simp only [reads, List.cons_append, List.mem_cons, List.mem_append, List.mem_map, List.not_mem_nil, or_false] at h
  case para => rcases h with rfl | ⟨_, _, rfl⟩ <;> rfl
  case heading => rcases h with rfl; rfl
  case code => rcases h with rfl | ⟨_, _, rfl⟩ | rfl <;> rfl
  case table => rcases h with rfl | rfl | ⟨_, _, rfl⟩ <;> rfl

/-- Without its empty lines, what is read is the blocks' own lines. -/
theorem blocks_kept (note : Note) : (readsAll note).filter (·.kind != .blank) = (note.map (·.1)).flatMap reads := by
  induction note with
  | nil => rfl
  | cons entry rest ih =>
    obtain ⟨a, gap⟩ := entry
    have ha := List.filter_eq_self.mpr (reads_not_blank a)
    simp only [readsAll, List.filter_append, ha, ih, List.map_cons, List.flatMap_cons]
    simp

/-- The edit writes the blocks in front of the selection, the two at its ends
as they are left, and the blocks behind it. Every line of them is read in
the block it was in. -/
theorem edit_keeps (before kept after : Note) (hb : ∀ b ∈ before, b.1.Valid) (hk : ∀ b ∈ kept, b.1.Valid) (ha : ∀ b ∈ after, b.1.Valid) :
    (readFrom .nothing (writeAll (spaced (before ++ kept ++ after)))).filter (·.kind != .blank)
      = (before.map (·.1)).flatMap reads ++ (kept.map (·.1)).flatMap reads ++ (after.map (·.1)).flatMap reads := by
  have all : ∀ b ∈ spaced (before ++ kept ++ after), b.1.Valid := by
    intro b h
    have hm : b.1 ∈ (before ++ kept ++ after).map (·.1) := by
      rw [← spaced_blocks]; exact List.mem_map_of_mem h
    simp only [List.map_append, List.mem_append, List.mem_map] at hm
    rcases hm with (⟨c, hc, he⟩ | ⟨c, hc, he⟩) | ⟨c, hc, he⟩ <;> rw [← he]
    · exact hb c hc
    · exact hk c hc
    · exact ha c hc
  rw [reads_blocks _ all (spaced_apart _), blocks_kept, spaced_blocks]
  simp

/-- From one code block to another, whatever the code, the selection and the
text typed: both keep their two fences. -/
theorem edit_across_code (before after : Note) (hb : ∀ b ∈ before, b.1.Valid) (ha : ∀ b ∈ after, b.1.Valid)
    (n m : Nat) (info info' : Line) (body body' : List Line) (i c j d gap : Nat) (text : Line)
    (hn : 3 ≤ n) (hm : 3 ≤ m) (hi : ∀ c ∈ info, c ≠ '`') (hi' : ∀ c ∈ info', c ≠ '`') :
    let first := codeUpTo n info body i c text
    let last := codeFrom m info' body' j d
    (readFrom .nothing (writeAll (spaced (before ++ [(first, 0), (last, gap)] ++ after)))).filter (·.kind != .blank)
      = (before.map (·.1)).flatMap reads ++ (first.reads ++ last.reads) ++ (after.map (·.1)).flatMap reads := by
  intro first last
  rw [edit_keeps before _ after hb _ ha]
  · simp
  · intro b h
    simp only [List.mem_cons, List.not_mem_nil, or_false] at h
    rcases h with rfl | rfl
    · exact fence_holds n info _ hn hi
    · exact fence_holds m info' _ hm hi'

/-! ## What the definitions answer, for `structure/leafModel.test.ts` -/

def Kind.shown : Kind → String
  | .blank => "blank" | .text => "text" | .heading => "heading" | .fence => "fence" | .code => "code" | .table => "table"

def Read.shown (r : Read) : String := (if r.starts then "+" else "") ++ r.kind.shown

def shownLines (ls : List Line) : String := "\\n".intercalate (ls.map String.ofList)

def l (s : String) : Line := s.toList

def specimens : List Block :=
  [para (l "ab") [], para (l "ab") [l "cd"], heading (l "# ab"), code 3 [] [l "ab", l "cd"], code 4 (l "js") [l "```ab", [], l "cd"],
   table (l "| a | b |") (l "| - | - |") [l "| c | d |"]]

/-- Lines the reader is asked about in every order. -/
def someLines : List Line := [[], l "ab", l "# ab", l "```", l "````", l "``` js", l "| a |", l "| - |"]

def notesOf : Nat → List (List Line)
  | 0 => [[]]
  | n + 1 => (notesOf n).flatMap fun note => someLines.map (· :: note)

def readings : List String :=
  (notesOf 4).map fun note => s!"{shownLines note}\t{" ".intercalate ((readFrom .nothing note).map Read.shown)}"

/-- The places a selection can start or end at in a block: line and letter. -/
def places (b : Block) : List (Nat × Nat) :=
  let all (ls : List Line) := (List.range ls.length).flatMap fun i => (List.range ((ls.getD i []).length + 1)).map fun c => (i, c)
  match b with
  | para first more => all (first :: more)
  | code _ _ body => all body
  | _ => []

def upTo (b : Block) (i c : Nat) (text : Line) : Block :=
  match b with
  | para first more => match linesUpTo (first :: more) i c text with
    | first :: more => para first more
    | [] => b
  | code n info body => codeUpTo n info body i c text
  | _ => b

/-- Nothing where the selection takes the block to its end. -/
def fromPlace (b : Block) (i c : Nat) : List Block :=
  let atEnd (ls : List Line) := i + 1 == ls.length && c == (ls.getD i []).length
  match b with
  | para first more => if atEnd (first :: more) then [] else match linesFrom (first :: more) i c with
    | first :: more => [para first more]
    | [] => []
  | code n info body => if atEnd body then [] else [codeFrom n info body i c]
  | _ => []

def isCode : Block → Bool
  | code .. => true
  | _ => false

/-- Whether a paragraph keeps text on each of its lines. -/
def hasText : Block → Bool
  | para first more => (first :: more).all fun s => !isBlank s
  | _ => true

/-- `at` counts a block's lines from the first a selection can stand on. -/
def lineOf (b : Block) (i : Nat) : Nat := if isCode b then i + 1 else i

/-- The note, the lines and letters the selection runs between, what is typed,
and the note after. -/
def edits : List String :=
  specimens.flatMap fun a => specimens.flatMap fun b => [[], [heading (l "# mid")]].flatMap fun (mid : List Block) =>
    if !(isCode a || isCode b) then [] else
    [([], 0), (l "z", 0), (l "z", 2)].flatMap fun ((text, gap) : Line × Nat) =>
      let below := table (l "| x | y |") (l "| - | - |") []
      let tail : Note := [(below, 0)]
      let above : Note := (a, 0) :: mid.map (·, 0)
      let note := writeAll (spaced (above ++ [(b, gap)] ++ tail))
      let start := (writeAll (spaced (above ++ [(b, 0)]))).length - b.write.length
      (places a).flatMap fun (i, c) => (places b).filterMap fun (j, d) =>
        let first := upTo a i c text
        let last := fromPlace b j d
        if !(first :: last).all hasText then none else
        -- Where all of the last block goes, the empty lines below it stay.
        let kept : Note := if last.isEmpty then [(first, (if needsGap b below then max 1 gap else gap))] else (first, 0) :: last.map (·, gap)
        some s!"{shownLines note}\t{lineOf a i} {c}\t{start + lineOf b j} {d}\t{String.ofList text}\t{shownLines (writeAll (spaced (kept ++ tail)))}"

def main (args : List String) : IO Unit := do
  for row in (if args == ["edits"] then edits else readings) do IO.println row
