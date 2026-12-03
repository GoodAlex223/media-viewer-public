# Group G3 — Weekly Reviews (2026-11-17 run): Run-card

**Date**: 2026-11-17 (Tuesday). The Nov 16–20 week's G3, two days ahead of its Thu–Fri slot. Verdict rows are dated
`2026-11-17`.
**Branch**: `g3-weekly-reviews`, cut from `main` at `203d759` (G2 closeout; equal to `origin/main` after a fetch), in
the main checkout. G1 and G2 had merged, so no other session shares it.
**Source**: ⚪ Overhead — WEEKLY.md Group G3 (5 SP, exempt from the source-quota denominator).
**Methodology reference**: [`2026-06-26-weekly-reviews-first-run-design.md`](2026-06-26-weekly-reviews-first-run-design.md)
§ _Methodology (canonical — current practice)_.
Previous run-card: [`2026-11-06-weekly-reviews-run.md`](2026-11-06-weekly-reviews-run.md).

---

## Why a run-card (not a full spec)

Methodology rule **#6**. As on 2026-10-27, the user skipped the brainstorm questions, so the measurements came first
and every ruling came from one checkpoint. This card is written after the measurements. Its decisions are the
checkpoint's rulings: the user approved all eight items as recommended ("everything as recommended").

## What is different about this run

Every figure names its probe; none is carried forward from an earlier run.

1. **Window: ~10.5 days**, from PR #99's merge (`b6dd320`, 2026-11-06 20:43 +0200). Merged inside it
   (`git log --merges --first-parent b6dd320..main`): PR #100 G1 v2 P1a `4008890`, #101 the
   `run-media-viewer` skill `d9c0781` (no WEEKLY group) and #102 G2 `302b28e`.
2. **The host**: this session runs the terminal CLI (`CLAUDE_CODE_ENTRYPOINT=cli`), which reports **2.1.316**
   (`claude --version`). The newest installed VS Code extension folder is `anthropic.claude-code-2.1.326-win32-x64`.
   The upstream `CHANGELOG.md` (through `gh`) tops out at 2.1.326.
3. **One trial is outstanding, and its vehicle ran**: the Codex CLI review (§ 5 row of 2026-11-06) ran on P1a's PR,
   on `86ff420`, the commit the posted `/code-review max` round covered. Its record is the archived
   [P1a plan](../../archive/plans/2026-11-11_v2-p1a-module-host.md) § 8, _Codex CLI trial_, and its BACKLOG entry is
   already checked off with the answer "no". Only the § 5 read-out row is owed.
4. **The plugin context-cost read-out is not due.** It re-runs in each Cleanup Week, and Cleanup Week #6 is next week
   (Nov 23–27). Its other trigger, a claude.ai sync adding plugins, did not fire: `claude plugin list --json` shows
   three plugins enabled anywhere (`superpowers`, `security-guidance`, `claude-md-management`), all in the
   2026-11-06 table.
5. **The official catalog changed by one plugin, the community catalog not at all.** Official
   `anthropics/claude-plugins-official`: last commit on `marketplace.json` `1d8db0d` (2026-11-16), **317** plugins.
   A name diff against the `a1ecfbc` baseline adds `theme-examples` (#7116) and `sap-ux-fiori-tools`, and removes
   `airwallex-dev` (#7095) and `sap-fiori-mcp-server`. The SAP pair is one rename (#7120). Community
   `anthropics/claude-plugins-community`: last commit on the file still `06ec7b6`, and the HEAD fetch is
   byte-identical to it (`cmp`): **2,283**. `security-guidance`, enabled here, went from 2.0.17 to 2.0.20 in the
   window (`c39087c`, `90ae09a`).
6. **§ 4 inbound has new material.** The sibling `claude-code-universal-config` is at `main` `1972869`
   (2026-11-17 02:17 UTC), 77 commits since 2026-11-06. `grep -c -i "media.viewer"`: its `docs/planning/TODO.md`
   **48 → 65** lines and its `BACKLOG.md` **37 → 39**, from `59ffd0d` to `1972869`. Both were read through
   `gh api …/contents/<path>?ref=<sha>` (the committed files, not a checkout).
7. **39** per-project memory files changed since `b6dd320` (`LastWriteTimeUtc` against a true-UTC cutoff,
   `[datetime]::Parse('2026-11-06T18:43:02Z').ToUniversalTime()`), **26** of them `feedback_*` or `reference_*`, out
   of 280 files.

## Decisions

All approved by the user at the 2026-11-17 checkpoint, as recommended.

**D1 — Run order.** § 5 read-out → §1 → §2 → §3 → § 4 → ride-alongs → **one checkpoint** → docs → commit → PR.

**D2 — § 5: the Codex CLI review reads out `drop (free tier)`, closed; no second vehicle.** The trial question was
fixed before it ran: did Codex report a defect, confirmed first-hand, that the posted review of the same commit did
not? Nothing beyond the posted review's findings reads `drop`, and the free tier makes it `drop (free tier)`. Codex
made 2 findings. One was refuted with a real junction and a real directory symlink. The other had a real mechanism but
could cause no failure, because the constructor reads `localStorage` unguarded first. It found none of the
incumbent's 16. The cost was low (6 min 53 s, about 1% of the free monthly limit), but the rule reads gain, not cost.
`openai/codex-plugin-cc` stays parked in §1 Next-up, to revisit only if the user takes a paid OpenAI plan.

**D3 — §1 picks.**
- **§1a `code-simplifier` (official, Anthropic) → `pass`.** The catalog diff's one new plugin, `theme-examples`, draws
  animated backdrops in the Claude desktop app, so §1a widened again. On 2026-10-27 and 2026-11-06 it widened to four
  of the catalog's categories; this time it widened by author, to the catalog's 42 Anthropic-authored plugins minus
  every reviewed or in-use name. `code-simplifier` is one agent file (`agents/code-simplifier.md`,
  3,129 bytes, `model: opus`), with no hooks and no scripts. Its "project standards" are hard-coded for another
  stack: "Prefer `function` keyword over arrow functions", "explicit return type annotations", "proper React
  component patterns". The incumbent, the built-in `/simplify`, reads this repo's own conventions.
- **§1b `hamelsmu/claude-review-loop` → `pass`.** The top hit of the fresh web check. A `Stop` hook
  (`hooks/stop-hook.sh`, 19,462 bytes) blocks the session's end and has Claude run Codex reviewers. That is the
  capability D2 just measured, so it gains nothing here. It also runs Codex with
  `--dangerously-bypass-approvals-and-sandbox` by default (`REVIEW_LOOP_CODEX_FLAGS`, L11 and L294), writes
  `~/.codex/config.toml` on first use, carries no license (`gh api`: `license` null), and was last pushed
  2026-03-15. **Run-time downloads** (D8a): the hook and setup script install nothing themselves and expect `codex`
  and `jq` on `PATH`. But the hook's prompt for its UX reviewer, which runs whenever `app/`, `pages/`, `public/` or
  `index.html` exists (this repo has `index.html`), tells Codex "Install agent-browser if needed: npm install -g
  agent-browser" (`stop-hook.sh` L218): a global install by an agent running with its sandbox off (deviation 1).

**D4 — §2 `/skill-doctor` → `adopt`, a trial.** Taken from §2's Next-up over the changelog's fresh check (2.1.319 to
2.1.326, through `gh`; its Added and Changed lines, minus those for third-party providers, OpenTelemetry, SSH,
Linux, macOS and JetBrains). Nothing there changes a practice here. The one item checked against this repo:
2.1.326 makes a hook's `"decision": "block"` hold in more cases, and `guard-preload-bash.js` prints only an `ask`
decision. Per the skills doc (§ _Find unused skills_; read through a summarising fetch of a page cut off at 40,000
characters, so the trial re-reads it verbatim first), `/skill-doctor` reports "what each of your skills costs and how
often it gets used". It flags skills never invoked, says where to turn them off, and lists plugins not used
recently. It needs v2.1.252 or later and feature-flag fetching. *You should know* needs feature-flag fetching too
(REVIEW-QUEUE §2's correction of 2026-10-27), and it surfaced notes in this repo's sessions on 2026-10-16.
- **Vehicle**: Cleanup Week #6's recurring read-out (Nov 23–27), in that run's own session.
- **Incumbent**: the read-out's existing sources: `~/.claude.json` `skillUsage`, `session-report`'s `by_skill` rows,
  `claude plugin details` (Always-on) and the user's reading of the *Not used recently* group.
- **Question**: did `/skill-doctor` flag a skill or plugin to turn off that those four did not? Yes → `keep`; only
  what they already show → `drop`; not available in the session → `inconclusive`.

**D5 — §3 "agent instruction bloat" (Thoughtworks Technology Radar Vol. 35, Caution, updated 2026-11-04) →
`adopt`, a trial.** The blip, verbatim: "First, convert any instructions you can into deterministic hooks or checks.
Then, reevaluate instructions against each new model and delete those it no longer needs; progression testing,
rather than regression testing." This repo's `CLAUDE.md` passed its old 69,000-byte trigger on 2026-11-02 (73,397
bytes today, `wc -c`, under the re-set 85,000), and the audit that crossing called for is owed in Cleanup Week #6
(🟡 _"Audit `CLAUDE.md`…"_).
- **Vehicle**: that audit.
- **Incumbent**: the audit's own method: the byte trigger, path-conditional rules moved to `.claude/rules/`, prose
  trims, and the rule-loss check with a planted control.
- **The added pass**: tag each rule as (a) already enforced by a check (lint rule, hook, source-level test), (b)
  convertible to one, (c) a codebase fact the model cannot know, or (d) behaviour the model shows unprompted. Class
  (a) can be shortened to a pointer at its check. Class (b) is filed as 🟤 work. Class (d) is deleted only with the
  user's sign-off on each rule.
- **Question**: did the pass remove or file a rule that the incumbent method would have kept, with the rule-loss
  check clean? Yes → `keep`; nothing beyond the incumbent → `drop`.

The two trials share no session (D4 in the Weekly Reviews run, D5 in the audit's group). With D2 closed, outstanding
trials go 1 → 0 → **2**, under the cap of 3.

**D6 — § 4 outbound: three `propagate`, by hand-off only.** The bar is the one the 2026-11-06 run applied: general,
absent at the target by a grep with a positive control, and more than one incident. Scope matched: live `~/.claude`
and `home-claude/` at sibling `1972869` (from `gh api …/tarball/<sha>`) hold the same **50** Markdown files in the
six probe paths. Every one is content-identical once CRLF is stripped: 48 match byte for byte, and two match only
after stripping (`POLICIES/git.md`, `TEMPLATES/todo-task.md`, as on 2026-11-06). Controls, in occurrences:
`worktree` 6/6, `subagent` 20/20.
1. **The Windows read-only folder flag breaks `git worktree remove`.** Every folder on this machine carries
   `ReadOnly`, so the removal stops with "Permission denied": the worktree is unregistered and its files stay on disk.
   Clear it with `Remove-Item -Recurse -Force` after the junction scan. Memory `reference_readonly_dirs_break_worktree_remove.md`.
   Incidents: the Oct 25 and Nov 6 sessions' leftover worktree folders, and the `g6-closeout` worktree on
   2026-11-11. `worktree remove` 2/2: both hits are the junction rule, `POLICIES/git.md:165` and `:173`. `read-only`
   or `readonly` 5/5: `POLICIES/security.md` tables and `LANGUAGES/typescript.md` code. Target: `POLICIES/git.md`,
   beside the junction rule.
2. **Relaying a subagent's finding keeps its qualifiers, and a condensed case list says it is a sample.** Memory
   `feedback_relay_preserves_qualifiers.md`. Incidents: G4's review (2026-08-30, "2 of 4 (or 2 of 5…)" relayed as
   "2 of 4"), G2 PR 1 (2026-10-20, a brief narrower than what the user approved), PR #100 (2026-11-14, a
   condensed list the author fixed to the letter). `hedge` 0/0; `qualifier` 2/2, both about search qualifiers
   (`critical-thinking.md:61`, `:65`). Target: `POLICIES/code-review.md` or the subagent guidance in
   `WORKFLOW.md`, the sibling's choice.
3. **A forked `/code-review` below `xhigh` deduplicates but does not verify, so each item is a candidate to check
   first-hand.** Promoted from §4 Next-up (parked 2026-10-27). Memory `feedback_forked_review_candidates_unverified.md`.
   Refuted first-hand: PR #81 3 of 10, PR #89 4 of 9, PR #91 3 of 10 (plus 3 partly wrong), PR #92 1 of 9 (plus 2
   cut to nits), PR #102 (`high`) 2 of 6; PR #99 (`high`) 2 of 8 corrected. The `max` runs on PR #94, #95 and #101,
   which verify, had none refuted (PR #101 had 3 of 15 corrected).
   `dedup` 0/0, `unverified` 0/0. Target: `POLICIES/code-review.md`.

Routed as Appendix A items 1–3 and three TODO § Spawned Tasks rows; REVIEW-QUEUE's outcome log reads
`unapplied — handed over 2026-11-17`. The six other parked outbound items stay parked, not re-measured (_my call_).
Shipped work adds nothing: P1a and G2 are project code, and PR #101's `run-media-viewer` skill is the pattern the
built-in `run` skill already looks for ("First looks for a project skill that already covers launching the app").

**D7 — § 4 inbound.**
- **The three 2026-11-06 hand-offs close as `filed at origin`.** At `1972869` they are open 🟠 TODO rows from the
  sibling's 2026-11-10 intake (its BACKLOG, "Third batch (same day): media_viewer's Weekly Reviews hand-back of
  **06.11.26**"): _"Check a guard for partial and over-broad coverage"_ (`:333`), _"In a shared checkout, check the
  head SHA and local HEAD before a verdict, and run mutants in a frozen copy"_ (`:344`) and _"Build backslashes and
  escapes from a script on this Windows host, then check the bytes"_ (`:357`).
- **The design-video sub-batch and `mdiSnFLzQaI` are dropped here.** They were parked event-driven, until the sibling
  ruled on them. It has now: its rows for this repo say "this repo's own REVIEW-QUEUE review dropped 2026-11-10 for
  shelf life" (`1972869:1006`, `:1136`), and its BACKLOG reaps `mdiSnFLzQaI` as "shelf life — a tool-list short from
  September, never reviewed" (`:9039`). No design track is on this repo's roadmap.
- **Parked, event-driven**: `mattpocock/skills` (the sibling's own review "still pending", `1972869:1054`); the
  Березницкий video review and the workflow tier for maintained applications built from it (🟠 `:372` and `:391`;
  "no § Spawned Tasks rows until the workflow's design exists"); and _"Decide whether the built-in
  `/security-review` earns a step in the workflow"_ (sibling BACKLOG `:212`, "Decide here and per project").
- **Noted, nothing to do**: the sibling's closure of this repo's two 2026-11-06 rows (guard timeouts `n/a`, the
  "minimum 2" count `applied-out-of-tree`); the Jenkins row it closed (dropped here 2026-09-24); a laptop-battery note
  from this repo's manual-testing intake (`:74`); and its hookify cost note, which records `settings.local.json` here
  setting hookify `false` (BACKLOG `:621`).

**D8 — Ride-alongs: the two XS 🟤 `[2026-11-06] From: G6 closeout` lines**, each done in this PR and checked off:
(a) a §1 review reads a candidate's skills and hooks for run-time downloads (D3 applies it); (b) the recurring
read-out covers built-in plugins (a line in § 5's Policy, applied next week).

**D9 — Delivery.** Docs: this card, REVIEW-QUEUE, BACKLOG, TODO, WEEKLY (G3's boxes; the Summary-Table Status waits
for the closeout) and the `docs/README.md` index link (`check-docs-index.js`). One branch, one PR, **pushed only on
the user's approval**. Review runs in a separate session, asked first. The pre-push gate should print `SKIP` for a
docs-only range.

## Scope guards (YAGNI)

- **Exactly four** verdict rows in §§1–3 (1a, 1b, 2, 3).
- **Trials name a vehicle and an incumbent at filing** (§ 5 Policy). Reviews install nothing; no probe downloaded a
  package, so none needed authorising (methodology rule #7).
- **Web**: lightweight inline research. No deep-research harness, no fan-out beyond single page fetches.
- **Out-of-repo writes: none.** No sibling-repo edits, no `~/.claude` edits beyond this repo's memory files.
- **Frozen Reviewed-log, Trial-log and outcome-log rows are never rewritten**; corrections are appended and dated.

## Verification

Docs only. Verification means **evidence for each written claim**, plus the commit hooks.

- Every figure names its probe; every sweep carries a positive control; live-versus-sibling counts use matched scopes.
- Claims about a plugin come from its source through `gh`, not its README alone. Claims about the sibling cite
  `1972869`.
- Before shipping, grep this run's prose for self-attestations and prove each one.
- Column-count check over every Markdown table touched, counting every unescaped pipe, code spans included.
- The pre-commit hook passes; the pre-push gate prints `SKIP`, or the E2E run passes.

---

## Outcome (2026-11-17 run)

Run in D1 order, with one checkpoint (eight rulings, all as recommended). Web: **4 `WebSearch`** and **3 page-fetch
subagents** (10 fetches over 10 pages: the skills and discover-plugins docs, the Radar's home and techniques pages
and six blips). The catalogs, the changelog, `anthropics/claude-plugins-official`'s plugin sources,
`hamelsmu/claude-review-loop` and the sibling's files came through `gh`.

| § | Item | Verdict | Deciding evidence |
| --- | --- | --- | --- |
| 5 | Codex CLI as a second-opinion reviewer (trial of 2026-11-06) | **drop (free tier)**, closed | 2 findings at `86ff420`: one refuted on disk, one with no failure it could add; none of the incumbent's 16. 6 min 53 s, ~1% of the free limit. |
| 1a | `code-simplifier` (official, Anthropic) | pass | One agent with another stack's hard-coded standards; the built-in `/simplify` reads this repo's own. The diff's new plugin is desktop-only. |
| 1b | `hamelsmu/claude-review-loop` | pass | The capability § 5 just measured, run with Codex's sandbox and approvals off by default; no license; last push 2026-03-15. |
| 2 | `/skill-doctor` and the `/plugin` Stats tab | **adopt**, a trial | Per-skill cost and never-invoked flags; vehicle Cleanup Week #6's read-out; incumbent the read-out's four sources. |
| 3 | Agent instruction bloat (Thoughtworks Radar Vol. 35) | **adopt**, a trial | "Convert any instructions you can into deterministic hooks or checks", then delete what the model no longer needs; vehicle the owed `CLAUDE.md` audit. |
| 4 out | 3 merges, 26 memory notes | 3 propagate by hand-off | Same 50 Markdown files on both sides; each item absent with a control and backed by three or more incidents. |
| 4 in | Sibling lines naming media_viewer: TODO 48 → 65, BACKLOG 37 → 39 | 3 rows `filed at origin`; design batch dropped; 3 items parked | The sibling filed all three 2026-11-06 hand-offs and dropped its own design-batch review. |

### What changed in the repo

- REVIEW-QUEUE: §1 baselines (`1d8db0d`, 317; `06ec7b6`, 2,283), the run-time-downloads line (D8a), the in-use
  re-measure, two verdict rows, the Codex Next-up note; §2 and §3 one row each, §2's Next-up item removed; § 4 an
  outbound row, six outcome rows, an inbound row, Next-up changes; § 5 the built-in-plugins line (D8b), a stocktake
  update, the Codex read-out row and two trial rows.
- BACKLOG: two 🟤 trial entries; the two `[2026-11-06]` G6-closeout lines checked off. TODO: three rows closed, three
  rows added. WEEKLY: G3's boxes. `docs/README.md`: this card indexed.

### Out-of-repo change log

- **Written outside the repo**: scratch files in this session's scratchpad (catalog and sibling fetches, the changelog).
  No `~/.claude` config edit, no sibling edit, no install.
- **Run, read-only**: `claude --version`, `claude plugin list --json`, and `gh api` reads of public repositories and
  the user's own.

### Deviations from this run-card

1. **The first run-time-download search of `claude-review-loop` missed one.** It searched the hook for `npx`, `pip`,
   `curl` and `wget` only and found nothing, and the first draft of D3, the §1b row and the BACKLOG resolution said
   "none". The claims check before the commit widened the patterns (`npm install`, `brew install`, `apt`, `git
   clone`) and covered the setup script and commands too. It found `npm install -g agent-browser` in the hook's
   prompt to Codex's UX reviewer. All three texts were corrected before the first commit, and the new §1 convention
   line (D8a) now names `npm install` and a hook's prompts to an agent.
2. **The `max` runs in D6 item 3 "held" was too strong.** PR #101's first-hand check refuted none of its 15 but
   corrected 3 (memory `feedback_forked_review_candidates_unverified.md`); the texts now say so.
3. **D5 first said `CLAUDE.md` "passed its byte trigger".** Measured before the commit, it is 73,397 bytes, under the
   re-set 85,000 (`scripts/check-claude-md-size.js`); the audit is owed because it passed the old 69,000 trigger
   on 2026-11-02. D5 and the §3 row now say that.

### PR #103 review, round 1 (2026-11-17)

Docs-only, so no `/code-review` fan-out (methodology rule #3): a first-hand check of each claim at head `016018d`
([`issuecomment-6949715189`](https://github.com/GoodAlex223/media-viewer/pull/103#issuecomment-6949715189)). The
reviewer was this run's own session after a `/compact`, not a separate one as D9 planned: the user's call ("Then you
can run a review"). Seven findings, all fixed; four notes held back.

1. **Fixed.** The forked-review case list (D6 item 3, Appendix A item 3, the § 4 outbound row, the TODO row) now has
   PR #102 (`high`) 2 of 6. The memory note held that data point before this run; PR #102's round-1 comment marks two
   held-back items "Refuted".
2. **Fixed.** The Outcome's "13 fetches" is 10: unique `WebFetch` calls in the three subagents' transcripts are
   2 + 6 + 2. The 13 was their reported `tool_uses` (3 + 3 + 7), which count each one's hand-back call.
3. **Fixed.** The §2 row dated the `/skill-doctor` Next-up bullet to 2026-10-09; `b60feaf` added it on 2026-09-24.
4. **Fixed.** D3 and the §1a row now say that §1a widened by author this time, not by category as on 2026-10-27 and
   2026-11-06.
5. **Fixed.** The §2 row no longer attributes "only reports" to the skills doc, which does not say it.
6. **Fixed.** Appendix A item 2: the true count was "2 of 5", not "5".
7. **Fixed.** D4 no longer extends the v2.1.252 floor to *You should know*; its source supports only the
   feature-flag half.

Held back, no change: the 80% quote stops mid-sentence but is exact; `1972869:1136` lacks the word "REVIEW-QUEUE"
that `:1006` has, with the same fact; the UX reviewer's trigger also covers `src/app/` and `src/pages/`, and the text
names a sufficient set; the skills-doc quotes stay summary-derived until the trial's verbatim re-read.

### PR #103 review, round 2, and the merge (2026-11-17)

At head `52fadae`: **no issues found**
([`issuecomment-6951111956`](https://github.com/GoodAlex223/media-viewer/pull/103#issuecomment-6951111956)). All
seven replies were confirmed against the files at that commit. Two notes were held back, with no change: fix 1 left
one Appendix A line at about 136 characters, which renders the same; and the round-1 section quotes the user's "Them
you can run a review" with the typo fixed.

**Merged `6a1685a` on 2026-11-17** with `--merge`, on the user's go-ahead given before the push ("Push, re-check,
then merge"), pinned to the full head SHA (`gh pr merge --match-head-commit`). The branch was deleted on the remote
and locally. Closeout: this section, the Improvements line below, DONE, WEEKLY `✅ PR #103` and the `docs/README.md`
row, in one commit on `main`.

**Close-out comment, 2026-11-18, after the merge**
([`issuecomment-6973894782`](https://github.com/GoodAlex223/media-viewer/pull/103#issuecomment-6973894782)), at the
user's request. Round 2 had ruled on the seven fixes, but not on the response's check bullets, the held-back notes
one by one, or the findings limit. The close-out covers all three: every bullet is Confirmed or Accepted, and the
checks were re-run on `main` (unit 3,351 passed and 1 skipped; the E2E gate prints `SKIP` for both pushed ranges;
24 table rows with 0 mismatches; the docs index exits 0; the ratchet is at 11,569). No candidate was dropped, and the
findings limit was not hit, since no `/code-review` ran.

### Key discoveries

1. **The Thoughtworks Technology Radar is a primary source for §3.** Vol. 35 (2026-11-04) has dozens of technique
   blips on coding agents, across all four rings (the techniques page was read partly through a summary, so this run
   gives no exact count). Several match practices this repo already runs: _grilling_ (Trial) is the brainstorm's
   questions, _subagents for better context management_ (Trial) is the subagent-driven flow, and _harness quality
   evaluation_ (Assess) is `tests/guard-preload-bash.test.js` and `tests/lint-guard.test.js`.
2. **A memory note's write time is not its lesson's date.** Of the 26 changed notes, several hold lessons from
   August to October that gained a new incident in the window (`feedback_relay_preserves_qualifiers.md` dates from
   2026-08-30). A sweep keyed on write time finds new incidents of old lessons as well as new lessons. That is useful,
   since a third incident can lift a lesson over the bar, but the count overstates how many lessons are new.

## Improvements (extracted at closeout)

None found. Closeout 2026-11-17: nothing to extract.

---

## Appendix A — hand-off note for `claude-code-universal-config`

> From media_viewer's Weekly Reviews, 2026-11-17. For issue-intake. Measured at your `main` `1972869`, read through
> the GitHub API (your committed files, not a checkout). Live `~/.claude` and your `home-claude/` hold the same 50
> Markdown files in `CLAUDE.md`, `WORKFLOW.md`, `POLICIES/`, `rules/`, `TEMPLATES/` and `LANGUAGES/`,
> content-identical once CRLF is stripped (controls `worktree` 6, `subagent` 20, in occurrences on both sides).
>
> 1. **New: on this Windows machine, the read-only folder flag breaks `git worktree remove`.** Every folder carries
>    the `ReadOnly` attribute, and Windows refuses to delete a read-only folder, so `git worktree remove <path>` stops
>    with `error: failed to delete '<path>': Permission denied`. By then git has deleted the admin files, so the
>    worktree is unregistered while its files stay on disk. Remedy: scan the leftover tree for junctions first (your
>    `POLICIES/git.md:165` rule), then `Remove-Item -LiteralPath <dir> -Recurse -Force`, which clears the flag.
>    Incidents in media_viewer: the leftover worktree folders of the 2026-10-25 and 2026-11-06 sessions, and the
>    `g6-closeout` worktree on 2026-11-11. Absent: the two `worktree remove` hits are the junction rule (`git.md:165`,
>    `:173`), and the five `read-only` or `readonly` hits are `security.md` tables and TypeScript code. Target:
>    `POLICIES/git.md`, beside the junction rule.
> 2. **New: relaying a subagent's finding keeps its qualifiers.** Before writing a count or "only N" into a finding,
>    re-read the agent's words for a hedge ("or", "counting", "at least") and carry it across, or run the check that
>    removes it. Before dispatching, diff each ruling in a brief against what the user approved. When a finding's
>    evidence is a list of cases, post every case or say the list is a sample: the author fixes the posted list to the
>    letter. Incidents in media_viewer: G4's review (2026-08-30, "2 of 4 (or 2 of 5…)" relayed as "2 of 4"; the true
>    count was 2 of 5), G2 PR 1 (2026-10-20, a brief narrower than the user's approval) and PR #100 (2026-11-14, a
>    condensed bypass list). Absent: `hedge` 0; the two `qualifier` hits are about search qualifiers
>    (`critical-thinking.md:61`, `:65`). Target: `POLICIES/code-review.md`, or the subagent guidance in `WORKFLOW.md`,
>    yours to choose.
> 3. **New: a forked `/code-review` below `xhigh` returns deduplicated, unverified candidates.** Check each one
>    first-hand before relaying or posting it; `max` verifies its own. Refuted on a first-hand check in media_viewer:
>    PR #81 3 of 10, PR #89 4 of 9, PR #91 3 of 10 (plus 3 partly wrong), PR #92 1 of 9 (plus 2 cut to nits), PR #102
>    (`high`) 2 of 6; PR #99 (`high`) had 2 of 8 corrected. The `max` runs on PR #94, #95 and #101 had none refuted (PR #101 had 3 of 15
>    corrected). Absent: `dedup` 0, `unverified` 0.
>    Target: `POLICIES/code-review.md`.
> 4. **Your three 🟠 rows from media_viewer's 2026-11-06 hand-back are seen** (`:333`, `:344`, `:357`). media_viewer
>    closes its side as `filed at origin`.
> 5. **The design-video sub-batch and `mdiSnFLzQaI` are dropped at media_viewer too**, following your 2026-11-10
>    shelf-life drop. Your rows "→ review for media_viewer" (`:1006`, `:1136`) can close. `mattpocock/skills`, the
>    Березницкий workflow tier and the `/security-review` decision stay parked at media_viewer until you rule on them.
