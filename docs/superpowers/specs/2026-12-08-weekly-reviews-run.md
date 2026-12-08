# Group G3 — Weekly Reviews (2026-12-08 run): Run-card

**Date**: 2026-12-08 (Tuesday). The Dec 7–11 week's G3, three days ahead of its Friday slot; G1 and G2 had merged.
Verdict rows are dated `2026-12-08`.
**Branch**: `g3-weekly-reviews`, cut from `main` at `d5df343` (G2 closeout; equal to `origin/main` after a fetch), in
the main checkout. No other session shares it.
**Source**: ⚪ Overhead — WEEKLY.md Group G3 (5 SP, exempt from the source-quota denominator).
**Methodology reference**: [`2026-06-26-weekly-reviews-first-run-design.md`](2026-06-26-weekly-reviews-first-run-design.md)
§ _Methodology (canonical — current practice)_.
Previous run-card: [`2026-11-17-weekly-reviews-run.md`](2026-11-17-weekly-reviews-run.md).

---

## Why a run-card (not a full spec)

Methodology rule **#6**. The run started from the brainstorm's opening question: the user asked when the last
review ran and proposed running it now ("Maybe we run it now?", then "yes, start"). So, as on 2026-10-27 and
2026-11-17, the measurements came first and every ruling came from one checkpoint. This card is written after the
measurements. Its decisions are the checkpoint's ten rulings, approved as recommended ("Looks right").

## What is different about this run

Every figure names its probe; none is carried forward from an earlier run.

1. **Window: 21 days**, from PR #103's merge (`6a1685a`, 2026-11-17 16:35 +0200), the longest since 2026-09-24. Cleanup
   Week #6's Weekly Reviews (Nov 23–27) never ran, and Nov 30 – Dec 4 went unplanned. Merged inside it: the archive
   repository's PR #104 `c1fe162` (2026-11-22, the rating-data tail); then the move to the public repository (root
   `5b677c9`, 2026-12-03), whose PR #1 `bbb91f4` and #2 `fa24bad` are v2 P1b and #3 `6cb8182` is the G2 push gate
   (`git log --merges --first-parent main`).
2. **The host**: this session runs the terminal CLI (`CLAUDE_CODE_ENTRYPOINT=cli`), which reports **2.1.332**
   (`claude --version`). The newest VS Code extension folder is `anthropic.claude-code-2.1.332-win32-x64`, and its
   binary reports 2.1.332 too. The upstream `CHANGELOG.md` (through `gh`, last commit `ce0c995`, 2026-12-07) tops out
   at **2.1.339**, so both hosts are six releases behind.
3. **Two trials were outstanding, and both had lost their vehicle.** `/skill-doctor` was vehicled to Cleanup Week #6's
   read-out, which never ran; it runs in this run's read-out instead. The instruction-bloat pass was vehicled to Cleanup
   Week #6's `CLAUDE.md` audit, which moved to Cleanup Week #7 by the 2026-12-03 ruling; this run records the move.
4. **The plugin context-cost read-out is due**: it re-runs in each Cleanup Week, and #6's run was missed.
5. **Neither catalog added a plugin.** Official `anthropics/claude-plugins-official`: last commit on
   `marketplace.json` `916f9de` (2026-12-07), **316** plugins; a name diff against `1d8db0d` adds none and removes
   `convex`. Community `anthropics/claude-plugins-community`: last commit on the file `24479d5` (2026-11-23), **2,280**;
   against `06ec7b6`, none added, and `geo-audit-by-alignment-ai`, `seedflip` and `telegram` removed.
6. **§ 4 inbound has new material.** The sibling `claude-code-universal-config` is at `main` `3979d05`
   (2026-12-07 21:29 UTC), **218** commits since `1972869`. `grep -c -i "media.viewer"`: its `docs/planning/TODO.md`
   **65 → 77** lines and its `BACKLOG.md` **39 → 45**, both read at the two SHAs through
   `gh api …/contents/<path>?ref=<sha>` (the committed files, not a checkout).
7. **195** of 304 per-project memory files changed since `6a1685a`'s merge time (`LastWriteTimeUtc` against
   2026-11-17T14:35:54Z), **42** of them `feedback_*` or `reference_*`. **158** files were written on 2026-11-19 in one
   pass that reached session notes from March, so for those the write time dates the pass, not a lesson (the
   2026-11-17 run's key discovery 2). The **27** `feedback_*` and `reference_*` notes written from 2026-11-20 on were
   triaged one by one.

## Decisions

All approved by the user at the 2026-12-08 checkpoint, as recommended ("Looks right").

**D1 — Run order.** § 5 (the read-out, then the trial) → §1 → §2 → §3 → § 4 → **one checkpoint** → docs → commit → PR.

**D2 — § 5 read-out: no disposition changes.** Table in REVIEW-QUEUE § 5 (read-out 2026-12-08).
- **Enabled set**, re-measured from `~/.claude/settings.json`, `.claude/settings.json` and
  `.claude/settings.local.json`: the plugin switches match the 2026-11-17 re-measure. `claude plugin list --json` (91 entries) now lists the
  built-in plugins, which it omitted on 2026-11-06: `cc-plugin-agents-md`, `cc-plugin-plugin-authoring`,
  `cc-plugin-privacy` (new since the 2026-11-06 tab reading), `cc-plugin-telemetry` and `cc-plugin-you-should-know`.
  `claude plugin details cc-plugin-diff@builtin` now answers "not found", and the list no longer shows it.
- **Cost** (`claude plugin details`): `superpowers` 7.0.0 ~848, `claude-md-management` ~177, `security-guidance`
  2.0.17 ~0 (four hooks), each built-in ~0 (`plugin-authoring`'s one skill < 20). Enabled always-on ≈ **1,025**,
  unchanged since the 2026-11-06 disable.
- **Use**: `~/.claude.json` `skillUsage` (machine-wide) has superpowers skills through 2026-12-08,
  `claude-md-management:claude-md-improver` last on 2026-10-16 (11 uses) and no `revise-claude-md` entry.
  `session-report`'s `analyze-sessions.mjs --json --since 30d`, run read-only from the catalog clone (875 lines,
  importing only `fs`, `os`, `path` and `readline`, no write), took 78 s over 2026-11-08 → 12-08. This repo's
  folder: **110** sessions, 7,303 API calls, **2.18B** input tokens (98.3% cached), 8.75M output, and 55 subagent
  calls for 416M tokens (19% of the input).
- **Not used recently** (the `/plugin` Installed tab): **not read this run** (deviation 2). `/skill-doctor`'s own list
  of plugins not used recently names one, `claude-md-management`, at 52 days.
- **Dispositions**: every enabled plugin stays on; every disabled one stays off. `claude-md-management` stays: its next
  use is the `CLAUDE.md` audit in Cleanup Week #7. The three synced skills `/skill-doctor` flags (D3) stay on: under
  20 tokens each.

**D3 — § 5 trial: `/skill-doctor` reads out `keep`, closed.** The skills doc's § _Find unused skills_ was re-read
verbatim this time (a Firecrawl scrape, `onlyMainContent`, 448,627 characters, so not cut at 40,000 as on 2026-11-17):
"Run `/skill-doctor` to see what each of your skills costs and how often it gets used, so you can decide which ones to
turn off. … The report covers the skills in your session other than bundled skills and enterprise skills. It flags
skills in the listing that have never been invoked and says where to turn them off. … The report also lists plugins
you haven't used recently." It ran headless, `claude -p '/skill-doctor'` from PowerShell, in **8 s** (deviation 1).
- **What it reported**: a table of the session's 39 skills (source, one-line context cost, tokens over 7 days, uses,
  last use), with these flags: "3 skills synced from claude.ai loaded but never used. Each one adds to the system prompt
  every turn. Disable in /skills, or turn them off on claude.ai — a deleted synced copy is re-downloaded on the next
  sync." (`anthropic-skills:pdf`, `skill-creator` and `xlsx`, each < 20); `claude-md-management:revise-claude-md`
  never used (~30); and under "Plugins not used recently", `claude-md-management`, "last used 52 days ago".
- **Against the incumbent** (the read-out's four sources): `skillUsage` shows `revise-claude-md` only by its absence;
  `claude plugin details` prices plugin skills only; `session-report`'s `by_skill` counts invocations; the tab reading
  covers plugins. The synced skills were outside the incumbent's table: the 2026-11-06 read-out's note 2 recorded them
  as unused and filed them to the open 🟤 _"Extend the context-cost audit to claude.ai connectors and synced skills"_,
  with no disposition.
- **Reading**: on the trial question as written, **yes**: it flagged three skills to turn off, with where to do it,
  that the incumbent's dispositions did not. The gain over the incumbent is coverage and cost: one 8-second command
  prices every skill in the listing (project, user and synced), which the open 🟤 asked for by hand. The saving it
  points at is small (under 60 tokens a turn for the three). → **`keep`, as a fifth source** of the read-out (Policy
  line in § 5). It answers the synced-skills half of that 🟤 entry; the connectors half stays open.
- **Not discriminated**: whether its "Plugins not used recently" matches the tab's group, since the tab was not read
  (deviation 2). Until a run compares them, the user's tab reading stays in the method.

**D4 — §1 picks.**
- **§1a `skill-creator` (official, Anthropic) → `pass`.** The catalog diff added nothing, so §1a widened by author, as on
  2026-11-17: the catalog's 42 Anthropic-authored plugins minus every reviewed or in-use name leave three general ones,
  `project-artifact`, `receipts` and `skill-creator`. `skill-creator` was taken because the skills doc's § _Evaluate and
  iterate on a skill_ names it and this repo keeps two project skills. Read at `916f9de`: `SKILL.md` 33,168 bytes,
  three agents, nine Python files and two HTML pages; last change `2a40fd2` (2026-04-23). **Run-time downloads**: none
  found (`npx`, `npm install`, `pip install`, `brew install`, `curl`, `wget`, `git clone`, `uvx` over the `SKILL.md`,
  every script, the three agents and the two pages). It runs nested `claude -p` sessions (`run_eval.py`, `improve_description.py`), its viewer frees its port
  with `lsof`, which Windows lacks, and its report page loads Google Fonts. **Deciding**: a newer copy of the same skill
  already syncs from claude.ai into every session (38,455 bytes under `~/.claude/skills/synced/`; its test cases are a
  folder each, where the catalog copy keeps one `evals/evals.json`). It is one of the three D3 flags as never used. For
  writing skills, the incumbent is `superpowers:writing-skills`.
- **§1b `affaan-m/ECC` (community; in neither Anthropic catalog) → `pass`.** The top unreviewed hit of the fresh check
  (two `WebSearch`; the roundups are undated or from the first half of 2026), formerly `everything-claude-code`. `gh
  api repos/affaan-m/ECC`: 318,599 stars, MIT, created 2026-01-18, pushed 2026-12-07, 297 open issues. At `4adeee6`
  (6,756 tree entries), `.claude-plugin/plugin.json` v2.2.3 declares **72 agents, 328 skills and 99 legacy command
  shims**, and `hooks/hooks.json` has **28 hook entries**: `PreToolUse` 10 (two on `.*`, one on `Bash`, one on
  `PowerShell`), `PostToolUse` 2 (both `.*`), `Stop` 8, `UserPromptSubmit` 2, `SessionStart` 2, `PostToolUseFailure` 2,
  `PreCompact` 1 and `SessionEnd` 1. So four hooks run on every tool call (deviation 3). **Run-time downloads** (306
  files under `scripts/hooks/` and `scripts/lib/`, fetched at the SHA): no hook installs a package itself. Messages
  tell the user to `pip install insa-its` or `gateguard-ai`, or `npm install --no-save <dep>`, because a marketplace
  install never runs `npm install`. The `Stop` hook `stop-format-typecheck.js` runs `npx tsc --noEmit` wherever a
  `tsconfig.json` exists (with no local TypeScript, `npx tsc` fetches a package named `tsc`), and
  `scripts/lib/resolve-formatter.js` falls back to `npx` when no local formatter exists. Neither fires here today: no
  `tsconfig.json`, and Prettier is local. **Deciding**: 328 skills in the listing are the per-turn cost § 5 measures;
  its flow duplicates superpowers'; its hooks would sit on every tool call beside `guard-preload-bash.js`; and it would
  track a third party's moving ref, §3's 2026-10-27 revisit condition.

**D5 — §2 `REVIEW.md` for the local `/code-review` → `adopt`, a trial.** The fresh check read the changelog from
2.1.327 to 2.1.339 (through `gh`): 1,975 entry lines; 298 are Added, Changed, Removed or Deprecated; 225 were read,
leaving out third-party providers, OpenTelemetry, SSH, Linux, macOS, JetBrains, Remote Control, mods and the desktop
and cloud surfaces. Candidates with a surface here: `REVIEW.md` support in `/code-review` (2.1.333 for the root file,
2.1.334 for subdirectories); `/code-review` reporting only bugs and `CLAUDE.md` violations, marked Important,
Pre-existing or Nit (2.1.328); `/status` listing hook matchers that never match (2.1.327); a Built-in tab in `/plugin`
(2.1.333); and auto-mode changes (2.1.327, 2.1.336, 2.1.337, 2.1.339). The docs, read verbatim (Firecrawl scrapes of
`code-review-customize` and `code-review-local`): "`REVIEW.md`: instructions for reviews alone. Use it to say what your
team wants flagged, at what severity, and what to skip."; "The local `/code-review` command also follows your root
`REVIEW.md`, in Claude Code v2.1.333 or later"; it reads "the root `REVIEW.md` from your `origin` remote's default
branch, as of your last fetch"; and, for findings that turn out wrong, "require evidence before a class of finding is
posted. For example, write 'behavior claims need a `file:line` citation in the source, not an inference from
naming.'"
- **Why it fits**: forked `/code-review` runs below `max` posted candidates that a first-hand check refuted, **13 of
  44** across PR #81, #89, #91, #92 and #102 (the 2026-11-17 hand-off's counts, refutations only). That is the class
  the doc's evidence rule targets. A review-only file also takes review rules out of the always-loaded `CLAUDE.md`,
  which Cleanup Week #7's audit is about. The repo has no `REVIEW.md` (`git ls-files`). `main` on the public repository
  is not protected (`gh api …/branches/main`: `protected` false; 0 rulesets); the doc's protection rules are for the
  managed Code Review, and the local page names none.
- **Vehicle**: Cleanup Week #7's first code PR other than the `CLAUDE.md` audit group, which carries the bloat trial,
  reviewed twice on **one commit** (revised after the checkpoint, below); a second vehicle, when the bar calls for
  one, is the next code PR after it. First, with Claude Code at 2.1.333 or later
  on the host that runs both reviews, `/code-review` at a level below `max` on that commit while `origin`'s default
  branch has no `REVIEW.md` at the last fetch. Then `REVIEW.md` merges to `main` in its own small PR, a `git fetch`
  picks it up, and `/code-review` runs again on the same commit at the same level. The order matters because the
  review reads `REVIEW.md` from `origin`'s default branch "as of your last fetch". Unless the bar then reads `keep`,
  the file comes off `main` again in its own small PR (a revert) and a `git fetch` follows, so no review outside the
  trial runs with an unproven file once the bar is read, and the next vehicle starts without it (revised after the
  PR #4 review, below).
- **Constraint** (a side agent's note at the checkpoint, checked against the changelog): 2.1.337 makes `claude -p` and
  SDK runs "end with `is_error: true` and exit 1 when auto mode could not check an action", and 2.1.339 makes auto mode
  "ask you in more cases, instead of refusing, when its safety check can't run". The update this trial needs is for
  this machine's interactive host. Any unattended runs with a pinned version (rating_bot's night runs) keep that pin
  until one trial night on the new version.
- **Incumbent**: the first of the two reviews, the same commit at the same level without `REVIEW.md` (the §5 Policy's
  "on the same input"). The 13 of 44 above is why the trial is worth running, not what it is measured against.
- **Question**: every candidate of both reviews is checked first-hand. Did the review with `REVIEW.md` post fewer
  refuted candidates than the one without, while confirming about as many findings? **Bar, set before any run** (revised
  after the PR #4 review, below). **How a candidate counts**: once, and two candidates merged into one count as one; **confirmed** when
  the defect it claims holds at its location, even with an overstated severity or a wrong detail; **refuted**
  otherwise: a claim false at its location, a true fact that is not the claimed defect ("not upheld"), or a claim a
  first-hand check cannot settle. After the first vehicle: **`keep`** when the review with `REVIEW.md` refutes at
  least 4 fewer candidates and confirms at most 1 fewer finding; otherwise a second vehicle, with no verdict yet.
  After the second, on the two vehicles' totals: **`keep`** when the reviews with `REVIEW.md` refute at least 4 fewer
  and confirm at most 2 fewer; **`drop`** when they refute as many candidates or more (no gain), or confirm 4 or more
  fewer findings (its rules screened out real ones); otherwise **`inconclusive`**, the user's call between a third
  vehicle and `drop`. `keep`'s confirmed-findings tolerance is the tighter one because the burden is on the file: a
  rule that screens out weak claims can screen out real ones too. When the reviews average more than 10 candidates,
  the refuted margins and `drop`'s confirmed margin are 5. By chance alone (each review's count an independent
  binomial: 8 candidates, 30% refuted, nothing changed), a refuted margin of 4 is met about 3% of the time in one
  vehicle and 9% on two vehicles' totals. The bar is read twice, so a false `keep` for the whole trial is about 10%
  (13% at 10 candidates; 11% at 15, with the margin of 5), against 20% for the one-vehicle margin of 2 it replaces.
  With equal candidate counts, fewer refuted means more confirmed, so `keep`'s tolerance binds only when the review
  with `REVIEW.md` posts fewer candidates, which is the harm it guards against; `drop`'s confirmed margin has the
  refuted margin's chance figures. So the trial can show only a large effect: if `REVIEW.md` halved refutations, it
  would read `keep` about a third of the time. _The bar's numbers are my call; the user chose the same-commit design._
  A review at `max`, which verifies its own candidates, does not count.
- **Cost**: one extra review run per vehicle, and a second vehicle unless the first reads `keep`; per vehicle, a small
  PR that puts `REVIEW.md` on `main` and, unless `keep`, one that takes it off. PR #104's full-PR `xhigh` reviews cost
  about 333–349k tokens each; a `high` run or a smaller PR costs less. **Whether the trial is worth this cost is the
  user's call at Cleanup Week #7 planning** (user ruling 2026-12-08, after a side agent's note that the PR #4 review
  fix raised the cost without asking).
- **Revised after the checkpoint** (a side agent's note, then a user ruling the same day): the checkpoint approved a
  comparison with the 13 of 44 rate on past PRs. That breaks the § 5 Policy's "on the same input", and with 5–10
  candidates it can read `keep` by chance (with 8 candidates and nothing changed, 1 or fewer refuted happens about 25%
  of the time at a 30% rate). The user chose the same-commit design (deviation 4).
- **Revised after the PR #4 review** (before any run; three round-1 findings, then two round-2 findings). The bar above replaces one that read
  `keep` on a one-vehicle margin of 2, met by chance about 20% of the time at 8 candidates, close to the 25% that
  retired the past-PR design, and read `drop` on one lost finding even when refutations fell. Its first `keep` clause,
  a confirmed finding "that one of its rules asked for", is dropped: both planned rules screen out weak claims, and
  neither asks for a kind of finding. And nothing took the file off `main` after a `drop`, or before a second
  vehicle's first review; the Vehicle bullet now does. Round 2: the round-1 fix put a confirmed-findings margin of 4
  on both sides, so a review with `REVIEW.md` that kept one of four real findings and posted nothing else read `keep`
  after one vehicle; `keep` now tolerates at most 1 fewer confirmed finding per vehicle. And the bar had no rule for
  a candidate neither refuted nor confirmed ("not upheld", partly wrong); How a candidate counts now sets one.
- Outstanding trials 2 → 1 (D3) → **2**, under the cap of 3.
- **Parked in §2 Next-up**: `/doctor`'s Extensions and `CLAUDE.md` checks, and `/doctor prompt-audit`. The skills doc:
  "**Extensions**: unused skills, MCP servers, and plugins compared with their context cost, and slow hooks". That
  covers the connectors half of the open 🟤 and could feed next week's audit, which already carries a trial.

**D6 — §3 Codex's fail-closed hooks (CLI 0.173.0) → `pass`.** One `WebSearch` for November 2026 practice returned
undated listicles. The Codex changelog (`learn.chatgpt.com/docs/changelog?type=codex-cli`, a Firecrawl scrape), CLI
0.169.1 → 0.174.0 (2026-11-17 → 12-04), New Features read: 0.173.0, "Supported synchronous command and MCP tool hooks
can set `onFailure` to `block`. A failed `PreToolUse` check then prevents the tool from running." Already practised
here: `"onFailure": "block"` on `guard-preload-bash.js` since 2026-10-19, kept on 2026-10-27 (§ 5). Claude Code
extended the field to `mcp_tool` hooks in 2.1.328. Nothing else in the window has a surface here (cloud tasks, the TUI
workspace, Vertex AI and Bedrock providers, voice).

**D7 — § 4 inbound.**
- **The three 2026-11-17 hand-offs close.**
  - The read-only folder flag: **`filed at origin`**. At `3979d05` it is the open 🟠 TODO _"Clear the read-only flag
    when `git worktree remove` fails on Windows"_ (`:683`), from the sibling's 2026-11-29 intake. Its 2026-12-06 note
    records the same failure there on 2026-12-03.
  - Relaying keeps qualifiers: **`applied`**. TODO _"Keep a subagent's qualifiers when relaying its finding"_ (`:704`)
    is ticked: [PR #106](https://github.com/GoodAlex223/claude-code-universal-config/pull/106), merge `67224d0`,
    2026-12-02, rules 2–4 of `POLICIES/code-review.md` § _Relaying Another Agent's Findings_, and the global
    `CLAUDE.md`'s _Relayed review findings_ statement.
  - A forked review's candidates are checked first-hand: **`applied`**. TODO _"Check a forked `/code-review`'s
    candidates first-hand before relaying them"_ (`:726`) is ticked by the same PR: rule 1, "at every level, `max`
    included", with the correction that `xhigh` on the default row does not verify either.
  - `Relaying Another Agent` 3/3, live / sibling.
- **New lines naming this repo**: TODO 12, all of them these statuses and the closure of the design batch (n/a,
  2026-11-17). BACKLOG 6:
  - the 2026-11-29 intake that filed the hand-back (`:250`);
  - a mutation-tool trial that names rating_bot or media_viewer as candidates, "not checked at filing" (`:364`), not a
    request yet;
  - unused override and manual-fix comment rules, measured absent here too (`:489`);
  - the `/security-review` decision, still parked (`:1135`);
  - the `fewer-permission-prompts` trial (`:1639`–`:1675`), whose 13 read-only rules went into the global settings,
    so "media_viewer needs no run of its own".
- **Unchanged**: the Telegram row (user-maintained) and the three parked inbound items (`mattpocock/skills`, the
  Березницкий workflow tier, `/security-review`), not re-measured (_my call_).

**D8 — § 4 outbound: three `propagate` by hand-off, and one sent privately.** The bar is the one the 2026-11-06 run
applied: general, absent at the target by a grep with a positive control, and more than one incident. Scope matched:
live `~/.claude` and `home-claude/` at sibling `3979d05` (from `gh api …/tarball/<sha>`) hold the same **50** Markdown
files in the six probe paths: 48 byte-identical, and two identical once CRLF is stripped (`POLICIES/git.md`,
`TEMPLATES/todo-task.md`, as on 2026-11-17). Controls, in occurrences, live / sibling: `subagent` 25/25,
`side effect` 1/1 (a template's test example), `Artifact` 3/3 (the plan template's "Closeout Artifacts").
1. **The sibling's weekly-planning prompt describes a brainstorming step the skill no longer has.**
   `docs/prompts/weekly-planning.md:67` at `3979d05`: "Run it as the skill prescribes: announce the classification
   first (a weekly plan is normally **bounded** …)", and `:219`'s row "Discussion Phase dialogue shape (classification
   announced, one question at a time, approval gate)". The installed superpowers 7.0.0 `brainstorming/SKILL.md` has
   `classif` 0 times (control: `Size the Work` once). It opens with a skip offer and one open question, and sizes the
   work later. Incidents: the 2026-12-03 planning session (a side agent's note, WEEKLY Dec 7–11 § G3) and this run's
   brainstorm. `announce the classification` 0/0 in the six paths: the text lives only in the prompt. Target: the
   prompt.
2. **A new rule that takes over what an older one governed silently withdraws what the old one provided.** Per-project
   memory `feedback_new_rule_withdraws_old_property.md`. Incidents in four PRs: PR #70 (two, 2026-09-13), PR #78
   (a no-overwrite loop withdrew `rename(x, x)`'s no-op), PR #104 (per-folder write chains withdrew main's single
   order on a fixed tmp) and v2 P1b (a new staleness key withdrew the quit's save). `withdraw` 0/0,
   `was never asserted` 0/0. Target: `POLICIES/critical-thinking.md` or `POLICIES/code-review.md`, the sibling's
   choice.
3. **The Artifact tool's `edits` publishes the file it edits.** Per-project memory
   `feedback_artifact_edits_publishes_repo_files.md`. Two incidents on 2026-12-06: review fixes to a plan, then a
   status edit, each published the repo file as a private claude.ai page. `Artifact` 3/3, all "Closeout Artifacts".
   The harness's own instructions recommend `edits` for pages already published, so the trap stays. Target: a
   tool-use note in `WORKFLOW.md` or the global `CLAUDE.md`.
4. **A rule about test fixtures, handed over privately** (the user's ruling, checkpoint item 9). It is sent outside
   this public repository, and its incident is not described here. `fixture` 5/5 (all pytest, `LANGUAGES/python.md`),
   `synthetic` 0/0.

Routed as Appendix A items 1–3 and four TODO § Spawned Tasks rows; REVIEW-QUEUE's outcome log reads
`unapplied — handed over 2026-12-08`. **Not sent**: the Fable 5.1 → 5.2 lineup, which is already open at the sibling
(🔵 _"Re-verify WORKFLOW § 1.0 for Fable 5.2 — its revisit trigger fired on 2026-11-09"_, BACKLOG `3979d05:997`); and
three one-incident notes, parked: ask before each later review round's forked review (PR #104), a background poller
killed when memory runs low (PR #94), and `Measure-Object -Line` skipping blank lines (2026-12-06). The eight outbound
items already parked in § 4 Next-up (one of them the user's call) stay parked, not re-measured (_my call_). Shipped work adds nothing: P1b, the push gate and the
rating-data tail are project code, and the public move's naming rule is already parked as the user's call.

**D9 — Ride-alongs: none.** The open 🟤 _"Extend the context-cost audit to claude.ai connectors and synced skills"_
gets a dated note (D3 answers its synced-skills half), not a tick.

**D10 — Delivery.** Docs: this card, REVIEW-QUEUE, BACKLOG, TODO, WEEKLY (G3's boxes; the Summary-Table Status waits
for the closeout) and the `docs/README.md` index link (`check-docs-index.js`). One branch, one PR on
`GoodAlex223/media-viewer-public`, **pushed only on the user's approval**. Review runs in a separate session, asked
first. The pre-push gate should print `SKIP` for a docs-only range.

## Scope guards (YAGNI)

- **Exactly four** verdict rows in §§1–3 (1a, 1b, 2, 3).
- **Trials name a vehicle, an incumbent and a pre-set bar at filing** (§ 5 Policy). Reviews install nothing; no probe
  downloaded and ran a package (the plugin sources were read through `gh`, never run), so none needed authorising
  (methodology rule #7).
- **Web**: lightweight inline research: 4 `WebSearch`, 5 Firecrawl page scrapes. No deep-research harness.
- **Out-of-repo writes: none.** No sibling edit, no `~/.claude` edit beyond this repo's memory files.
- **Frozen Reviewed-log, Trial-log and outcome-log rows are never rewritten**; corrections are appended and dated.

## Verification

Docs only. Verification means **evidence for each written claim**, plus the commit hooks.

- Every figure names its probe; every sweep carries a positive control; live-versus-sibling counts use matched scopes.
- Claims about a plugin come from its source through `gh`, not its README. Claims about the sibling cite `3979d05`.
- Before shipping, grep this run's prose for self-attestations and prove each one.
- Column-count check over every Markdown table touched, counting every unescaped pipe, code spans included.
- The pre-commit hook passes; the pre-push gate prints `SKIP`, or the E2E run passes.

---

## Outcome (2026-12-08 run)

Run in D1 order, with one checkpoint (ten rulings, all as recommended). Web: **4 `WebSearch`** and **5 Firecrawl
scrapes** (the skills doc, three Code Review pages, the Codex changelog). The catalogs, the changelog, both plugins'
sources and the sibling's files came through `gh`.

| § | Item | Verdict | Deciding evidence |
| --- | --- | --- | --- |
| 5 | Plugin context cost and use (read-out) | no changes | ≈ 1,025 always-on, as on 2026-11-06; `cc-plugin-privacy` new, `cc-plugin-diff` gone; 110 sessions, 2.18B input tokens in 30 days. |
| 5 | `/skill-doctor` (trial of 2026-11-17) | **keep**, closed | 8 s headless; flagged three never-used synced skills with where to turn them off, which the incumbent's table left out. |
| 1a | `skill-creator` (official, Anthropic) | pass | A newer copy of the same skill already syncs from claude.ai; one of the three never-used flags. |
| 1b | `affaan-m/ECC` | pass | 328 skills, 72 agents, 28 hook entries (four on every tool call); a moving third-party ref; `npx` fallbacks in its hooks. |
| 2 | `REVIEW.md` for the local `/code-review` | **adopt**, a trial | Review-only rules, read from `main`, 2.1.333 or later; one commit reviewed without and then with it. |
| 3 | Codex's fail-closed hooks (0.173.0) | pass | Already practised here since 2026-10-19. |
| 4 out | 4 merges, 27 memory notes | 3 propagate by hand-off, 1 private | Same 50 Markdown files on both sides; each absent with a control. |
| 4 in | Sibling lines naming media_viewer: TODO 65 → 77, BACKLOG 39 → 45 | 1 `filed at origin`, 2 `applied` | All three 2026-11-17 hand-offs reached the sibling; two shipped in its PR #106. |

### What changed in the repo

- REVIEW-QUEUE: §1 baselines (`916f9de`, 316; `24479d5`, 2,280), the in-use re-measure, two verdict rows; §2 a verdict
  row and a Next-up item; §3 a verdict row; § 4 an outbound row, seven outcome rows, an inbound row and a Next-up item;
  § 5 a Policy line, a stocktake update, three Trial-log rows and the read-out table.
- BACKLOG: one 🟤 trial entry; the `/skill-doctor` trial entry checked off; dated notes on the bloat-pass trial and the
  connectors-and-synced-skills entry. TODO: three § Spawned Tasks rows closed, four added. WEEKLY: G3's boxes.
  `docs/README.md`: this card indexed.

### Out-of-repo change log

- **Written outside the repo**: scratch files in this session's scratchpad (catalog, plugin and sibling fetches, the
  changelog, the doc scrapes, the analyzer's JSON). This repo's per-project memory, four files: a new note,
  `reference_msys_rewrites_slash_args.md` (deviation 1), with its line in `index_tooling_quirks.md` and the tooling
  count in `MEMORY.md` 42 → 43; and a paragraph in `feedback_trial_question_names_incumbent.md` (an incumbent runs on
  the same input, never against a past rate; deviation 4), with its `MEMORY.md` line. No `~/.claude` config edit, no
  sibling edit, no install.
- **After the run** (PR #4's review and the closeout): two more paragraphs in
  `feedback_trial_question_names_incumbent.md` (compute a bar's chance figures before filing it; ask before pushing a
  change that raises a trial's cost), with its `MEMORY.md` line; and a trim of `MEMORY.md` from 18,934 to 18,030
  bytes, 33 index lines shortened with all 110 links kept (a link check, with a planted deletion as its control). The
  reviewer session wrote its own memory notes.
- **Run, read-only**: `claude --version`, `claude plugin list --json`, `claude plugin details` for ten plugins,
  `claude -p '/skill-doctor'` twice (two short headless sessions in this repo's folder), `analyze-sessions.mjs`, and
  `gh api` reads of public repositories and the user's own.

### Deviations from this run-card

1. **The first headless `/skill-doctor` run reached the model as a folder path.** Run from Git Bash, MSYS path
   conversion rewrote the argument `/skill-doctor` into a path under the Git install folder. The nested session took
   it for a folder, asked to read it and run `git log` there, was refused, and asked what to do. It changed nothing.
   Re-run from PowerShell, which passes the argument as typed. Recorded in the per-project tooling-quirks memory.
2. **The `/plugin` tab readings were not taken.** The user was asked twice for the Installed tab's _Not used recently_
   group and the `/skill-doctor` Stats tab, and approved the checkpoint without them. The read-out's tab column reads
   "not read", and D3's question of whether `/skill-doctor`'s plugin list matches the tab stays open.
3. **The checkpoint said ECC puts "two hooks on every tool call"; the count is four**: two `PreToolUse` and two
   `PostToolUse` entries on `.*`. D4 and the §1b row use the correct figure.
4. **The `REVIEW.md` trial's incumbent changed after the checkpoint.** The approved design compared one future review
   with the 13 of 44 rate on five past PRs. After the push to PR #4, a side agent's note pointed out that this breaks
   the § 5 Policy's "on the same input" and can read `keep` by chance; the user chose a same-commit comparison. D5,
   the § 5 Trial-log row and the BACKLOG entry were revised in a second commit, before the review.

### Key discoveries

1. **The CLI now reports the built-in plugins**: `claude plugin list --json` lists five, so the read-out's built-in
   line no longer needs the tab. 2.1.333 also adds a Built-in tab to `/plugin`, which neither host here has yet.
2. **`/doctor` now audits extensions**: per the skills doc, it compares "unused skills, MCP servers, and plugins" with
   their context cost and flags slow hooks, and its `CLAUDE.md` check offers to move always-loaded guidance into skills
   and nested files. That overlaps both this read-out and next week's audit (parked in §2 Next-up).
3. **Both hosts lag the changelog by six releases**, and two of this run's leads (`REVIEW.md`, the Built-in tab) need
   2.1.333. The auto-mode changes in 2.1.337 and 2.1.339 make the update a decision for unattended runs, not only an
   upgrade.

## Improvements (extracted at closeout)

Closeout 2026-12-08, after the merge (`c0dcf5b`, public PR #4, three review rounds: 5 findings, then 2, then none,
and one held-back wording fix). One item, extracted to BACKLOG 🟤 `[2026-12-08] From: G3 closeout`:

1. **The § 5 Policy says nothing about a bar's chance figures.** Two versions of this run's `REVIEW.md` bar read `keep`
   by chance at 25% and then 20%, and each was caught only by a side agent or the review. A Policy line could require a
   trial's bar to state its chance of a false `keep` and a false `drop` at the expected candidate count, set before any
   run. It is a rule change, so it goes to the next run.

Otherwise nothing to extract. The run routed its open items in-run: the parked
candidates to §2 and § 4 Next-up, the tab-reading question to the § 5 Policy line that keeps the user's reading in
the method, and the `REVIEW.md` trial, with the user's decision on its cost at Cleanup Week #7 planning, to its
BACKLOG entry.

---

## Appendix A — hand-off note for `claude-code-universal-config`

Supplied by the user to the sibling's intake, as before. Measured at sibling `main` `3979d05` (2026-12-07) and the live
`~/.claude`, which match in the six probe paths (50 Markdown files).

1. **Your weekly-planning prompt describes a brainstorming step the skill no longer has.**
   `docs/prompts/weekly-planning.md:67` says "Run it as the skill prescribes: announce the classification first (a
   weekly plan is normally **bounded** …)", and the table row at `:219` lists "classification announced". The
   installed superpowers 7.0.0 brainstorming skill has no classification step (`classif` 0 times in its `SKILL.md`):
   it opens with a skip offer and one open question, and picks a size once it understands the request. Seen in
   media_viewer's planning session of 2026-12-03 (a side agent's note) and its brainstorm of 2026-12-08. Suggested
   fix: describe the skill's current opening, or drop the description and point at the skill.
2. **A new rule that takes over what an older one governed silently withdraws what the old one provided.** When you
   add a rule, selector, wrapper, queue or key that governs something an existing one already governs, list what the
   old one was providing, read the commit or comment that introduced it, and test that property; a green suite only
   covers the assertions someone wrote. Incidents in media_viewer: PR #70 (two CSS takeovers, 2026-09-13), PR #78 (a
   no-overwrite loop around `rename` lost `rename(x, x)`'s no-op), PR #104 (per-folder write chains lost main's single
   write order) and v2 P1b (a new staleness key lost the quit's save). Absent: `withdraw` 0, `was never asserted` 0
   (control `subagent` 25). Target: `POLICIES/critical-thinking.md` or `POLICIES/code-review.md`, your choice.
3. **The Artifact tool's `edits` publishes the file it edits.** Applying `edits` to a repo file publishes that file as
   a claude.ai page. In media_viewer it happened twice in one session (2026-12-06), to a plan file. Rule: edit repo
   files with Edit or Write only, and use `edits` only on a page the session published on purpose. Absent: `Artifact`
   3 (all "Closeout Artifacts" in the plan template). Target: a tool-use note in `WORKFLOW.md` or the global
   `CLAUDE.md`.
