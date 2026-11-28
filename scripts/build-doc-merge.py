"""Assemble the three merged design docs from recovered originals and the saved short versions."""
import re, pathlib
D = pathlib.Path('/Users/cl/data/Cross_Platform_Work/Uni/tum/hackatum/avelios/HackaTUM_Simulating_Student/docs/vip-design')
S = pathlib.Path('/private/tmp/claude-501/-Users-cl-data-Cross-Platform-Work-Uni-tum-hackatum-avelios/56add0de-40c2-44dd-afd2-35bc33df564e/scratchpad/orig')

def lines(p): return p.read_text().split('\n')
def sl(L, a, b): return L[a-1:b]          # 1-indexed inclusive

def demote(block, by=1):
    """Demote markdown headings by `by` levels, skipping code fences."""
    out, fence = [], False
    for l in block:
        if l.lstrip().startswith('```'): fence = not fence
        if not fence and re.match(r'#{1,5} ', l): l = '#'*by + l
        out.append(l)
    return out

RA = lines(D/'_recovered/architecture.md'); RC = lines(D/'_recovered/case-file-schema.md')
RR = lines(D/'_recovered/requirements.md'); RI = lines(D/'_recovered/ideas-backlog.md')
SA = lines(S/'architecture.md'); SR = lines(S/'requirements.md'); SI = lines(S/'ideas-backlog.md')

NORM = ("> **Format note:** the JSON below uses the old structure (snake_case, `schema_version` 0.1/0.2 drafts). "
        "The **normative format is now `packages/shared/src/case.ts`** (CONTRACTS §1, v0.2, camelCase, "
        "`medical` + `personas[]`); the content is kept here for the rationale and design decisions.")

# ---------------- architecture ----------------
a = []
a += ["# VIP – Virtual Interview Patient · High-level architecture (draft 1)", ""]
a += [SA[2], ""]   # By CM ... proposals
a += ["Prototype (conversational layer) build plan and interfaces: docs/build/README.md and packages/shared/src/.", ""]
a += [SA[4], ""]   # three design documents links
a += ["> **Merge note (2026-11-28):** this file is the full original architecture (recovered) merged with the condensed version "
      "(kept as §0a) and the former `case-file-schema.md` (now §3.1.2–§3.1.9). `OD-#` in §7 are architecture-level decisions; "
      "`coordination/DECISIONS.md` has its own, differently numbered OD-1…OD-9 (team decisions). Submission deadline is "
      "**Sun 29 Nov 2026, 10:00**.", ""]
a += sl(RA, 3, 10)   # HackaTUM line, Inputs, Legend, ---
a += sl(RA, 11, 47)  # §0 (blank at 11?) 
# §0a condensed overview: short file from '## Overview' (line index) to end, retitled
i0 = SA.index('## Overview')
cond = SA[i0:]
cond[0] = '## 0a. Condensed overview and quick reference (from the short version, formerly titled "VIP architecture (proposal)")'
a += cond
a += ["", "---", ""]
a += sl(RA, 48, 335)  # §1 .. through §3 heading + "### 3.1" heading (line 334) and blank 335
# patch K5 technology line
for k, l in enumerate(a):
    if l.startswith('| Technology | **Decided: JSON files**'):
        l = l.replace('Runtime validation: open (JSON Schema deleted).',
                      '~~Runtime validation: open (JSON Schema deleted).~~ → **superseded:** runtime validation is Zod per the OD-7 recommendation (`coordination/DECISIONS.md`, backend TypeScript D-CM1).')
        l = l.replace('typed by the TypeScript hierarchy in `schema/case-file.ts` (MvpCase → Case → FullCase)',
                      'typed by the TypeScript hierarchy in `schema/case-file.ts` (MvpCase → Case → FullCase) (**now normative: `packages/shared/src/case.ts`, CONTRACTS §1, v0.2, camelCase**)')
        l = l.replace('Details: `case-file-schema.md`.', 'Details: §3.1.2–§3.1.9 below (formerly `case-file-schema.md`).')
        a[k] = l
a += ["> **Superseded by the full proposal in §3.1.2–§3.1.9 below (formerly `case-file-schema.md`, v0.2):** consolidated feature list, "
      "visibility per block (speaker / director / system), a complete example, and who reads what. The sketch in §3.1.1 is kept for history.", "",
      "> **Normative format:** `packages/shared/src/case.ts` (CONTRACTS §1, v0.2, camelCase, TypeScript + Zod per OD-7). The subsections below keep the "
      "original JSON/snake_case content for feature consolidation, rationale and design decisions.", "",
      "#### 3.1.1 Early sketch (schema 0.1, kept for history)", "", NORM, ""]
a += sl(RA, 338, 392)
# schema file
a += ["#### 3.1.2 Case file: data structure proposal (version status)", "",
      "> **Note (newer sources):** the version numbers and file names in the block below (v0.3 essentials, `schema/case-file.ts`, `cases/angina-001.json`, "
      "JSON Schema deleted, no runtime validation) describe an earlier layout. **Current:** `packages/shared/src/case.ts` (CONTRACTS §1, v0.2, camelCase); "
      "runtime validation with Zod per OD-7 (recommendation).", ""]
a += sl(RC, 3, 8)
a += [""]
a += ["#### 3.1.3 v0.2 (full proposal, for reference)", ""] + sl(RC, 12, 17)
a += ["#### 3.1.4 Consolidated feature list", ""] + sl(RC, 20, 77)
a += ["#### 3.1.5 Design principles", ""] + sl(RC, 80, 88)
a += ["#### 3.1.6 Structure (top level)", ""] + sl(RC, 91, 108)
a += [NORM, ""]
a += ["#### 3.1.7 Example (stable angina, abbreviated)", "", NORM, ""] + sl(RC, 111, 276)
a += ["#### 3.1.8 Who reads what", ""] + sl(RC, 279, 289)
a += ["#### 3.1.9 Open points", ""] + sl(RC, 292, 296)
a += [""]
a += sl(RA, 393, 692)
txt = '\n'.join(a)
txt = txt.replace('Replaces the sketch in `architecture.md` §3.1 once accepted.', 'Replaces the sketch in `architecture.md` §3.1 once accepted.')
# validation bullet note
txt = txt.replace('- ~~**Validation format**~~ → **decided: JSON files typed by TypeScript interfaces** (JSON Schema deleted).',
  '- ~~**Validation format**~~ → **decided: JSON files typed by TypeScript interfaces** (JSON Schema deleted); **now:** runtime validation with Zod per the OD-7 recommendation (`coordination/DECISIONS.md`, D-CM1).')
(D/'architecture.md').write_text(txt.rstrip('\n') + '\n')

# ---------------- requirements ----------------
r = SR[:SR.index('## Open points')]
r += SR[SR.index('## Open points'):]
r += ["- **Numbering:** `OD-#` above are `coordination/DECISIONS.md` numbers; the `OD-#` in `architecture.md` §7 are architecture-level and numbered separately.",
      "- **Case-file open points** (from the former `case-file-schema.md`): see \"Case file open points\" at the end of the full catalogue below.",
      "", "---", "",
      "## VIP – Virtual Interview Patient · Requirements & Open Questions: detailed requirements and questions (full catalogue)", "",
      "The summary above uses the H-/S- IDs. This catalogue keeps the **original IDs** (A·, B·, C-…, D·, E·, F·, G·, H·, Q-…, R·) so that cross-references from `architecture.md`, `research/` and the case schema still resolve. "
      "Case-file feature requirements are consolidated in `architecture.md` §3.1.4.", ""]
body = demote(sl(RR, 2, 311))
body = body[1:] if body and body[0] == '' else body
r += body
r += ["", "### Case file open points (from the former `case-file-schema.md` §6)", ""] + sl(RC, 292, 296)
r += ["  - *Note:* the validation-format point is superseded as to validation: runtime validation is Zod per the OD-7 recommendation (`coordination/DECISIONS.md`, D-CM1); normative case format is `packages/shared/src/case.ts` (CONTRACTS §1, v0.2, camelCase)."]
txt = '\n'.join(r)
txt = txt.replace('(research 12). | ', '(research 12). | ')
(D/'requirements.md').write_text(txt.rstrip('\n') + '\n')

# ---------------- ideas ----------------
s = list(SI)
s += ["", "---", "",
      "## VIP – Virtual Interview Patient · Concept (early ideas, 2026-11-27): full original idea collection", "",
      "Kept in full below (status table above is the current summary). Item IDs R1–R14 and Q1–Q10 here are the early idea numbering, "
      "distinct from the R-research and Q- question IDs in `requirements.md`.", ""]
body = demote(sl(RI, 2, 227))
s += body
txt = '\n'.join(s)
(D/'ideas-backlog.md').write_text(txt.rstrip('\n') + '\n')
