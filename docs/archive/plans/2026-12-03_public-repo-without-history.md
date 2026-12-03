# Public Repo Without History - Implementation Plan

**Task Reference**: none in TODO or WEEKLY (raised in chat, 2026-12-03); GitHub Support ticket #5028989; memory
`project_repo_private_until_support_ticket`
**Created**: 2026-12-03
**Status**: Complete (2026-12-03). Phase 5 was dropped the same day by the owner (see the note there)
**Last Updated**: 2026-12-03

---

## 1. Task Overview

**Goal**: Continue development in a new public repository, `GoodAlex223/media-viewer-public`, which starts from one
commit holding today's files and none of the history. `GoodAlex223/media-viewer` stays private, with its full
history, its pull requests and the open Support ticket. If Support ever purges the old commits, the work done in the
public repository moves back into the old one with every commit ID kept.

**Context**: On 2026-11-19 the history was rewritten to remove a file and force-pushed, and the repository was made
private. Its closed pull requests still reference the old commits, and GitHub keeps serving them until Support clears
those references (ticket #5028989, "Clear Cached Views", opened 2026-11-19).

**Checked 2026-12-03:**
- Support had not replied after two weeks.
- The removed file and an old commit still resolve through the API.
- PRs #42, #70 and #103 list only pre-rewrite commit IDs; 61 PRs in #42–#103 do.

GitHub Docs (read 2026-12-03): on GitHub Free, Standard support is not available, and Support takes only account,
security and abuse issues, with no stated response time. So the wait has no end date.

**Success Criteria**:
- [x] `media-viewer-public` is public and has one branch, `main`, whose root commit has the same tree as the old
      repository's last commit.
- [x] The public repository serves neither the removed file nor any pre-snapshot commit (404), and its files passed the
      Phase 1 audit.
- [x] This checkout pushes to the public repository (`origin`) and still reads the old history (`archive`). Both
      pre-push checks work against the new `origin`.
- [x] The docs say which repository old commit IDs and PR numbers belong to, and how public-repository PRs are cited.
- [x] The move-back procedure (Phase 5) is written down, and its join commit was rehearsed on a throwaway copy.

---

## 2. Analysis

### Problem Restatement

Make the project public again without waiting on Support, without losing anything, and without making a later return
to the original repository expensive.

### Approaches Considered

| Approach | Pros | Cons |
|----------|------|------|
| A. Wait for Support | Nothing to do; one repository | No end date; GitHub Free has no Standard support |
| B. New public repository with the rewritten history | Keeps commit IDs and `blame`; free of the removed file (no ref reaches it) | Republishes the owner's personal email address in the metadata of about 1,500 commits, and 12 commits that add or remove the local profile path |
| C. New public repository without history (**selected**, owner's decision 2026-12-03) | Nothing old is published; no wait | Old commit IDs and PR numbers resolve only in the private repository; PR numbers restart at #1 |
| D. Delete the old repository and re-create it | One repository | Loses every PR and its review threads; GitHub Docs do not say deletion clears cached data |

### Selected Approach

C, with these decisions:

- **D1 (owner, 2026-12-03)**: the new repository is `media-viewer-public`. The old one keeps the name `media-viewer`,
  untouched, so the 71 links in 24 docs still open for the owner, and a move back needs no rename.
- **D2**: the public root commit has the same tree as the old repository's last commit. Every cleanup the audit asks
  for lands first as an ordinary commit on the old line, pushed to the private repository, and only then is the
  snapshot taken. That turns the Phase 5 join into a check that two trees are equal.
- **D3**: the snapshot is made in this checkout with `git commit-tree <old tip>^{tree}`: no new clone and no file
  changes. Local `main` moves to it, and the old line stays readable as `archive/main`.
- **D4**: no commit goes to the old repository after the snapshot, so the move back stays a fast-forward.
- **D5**: public-repository PRs are cited by merge commit ID (`✅ <merge-SHA>`, which the close-out convention
  already accepts), never by a bare "PR #N". Their numbering restarts at #1 and collides with the old #1–#104. Use
  a full URL where a link is needed.
- **D6**: ticket #5028989 stays open. The owner posts a short check-in that also consents to Support accessing the
  private repository, which GitHub Docs say Support needs for private resources.

### Assumptions

- The rewritten history holds no copy of the removed file. Verified 2026-12-03: `git rev-list --objects --all` reaches the
  removed file from no ref.
- The repository has 0 forks (GitHub API, 2026-12-03), so no fork network keeps the file. Clones or archives made
  while it was public cannot be recalled by any approach.

### Edge Cases

| Edge Case | Handling |
|-----------|----------|
| First push to an empty repository: the line ratchet cannot fetch `origin/main` and fails closed | `SKIP=ratchet` for that one push (the documented bypass), with the reason in the log; later pushes measure normally |
| The E2E gate on a new remote branch | Let it decide. The tree equals one whose code passed E2E when it was last pushed; if the gate says RUN, run it or `SKIP=e2e` with that reason, the owner's call at push time |
| `git push --all` or a mirror push | Push `main` only. `refs/stash` and the reflog still hold old objects (`stash@{1}`) and must never be pushed |
| Git Credential Manager pushes as the other GitHub identity (a 403 once) | Watch the first push's auth; never rewrite credentials silently (memory `reference_github_auth_identities`) |
| Commit metadata republishes the owner's email address | Set a repository-local `user.email` to the GitHub noreply address before the snapshot commit |
| `README.md`'s clone URL names `media_viewer`, which returns 404 today | Point it at `media-viewer-public` |
| A later session reads "PR #N" or an old commit ID in the docs | The docs note and memory say PR #1–#104 and commit IDs before the snapshot belong to the private repository |
| Support purges while work continues in the public repository | Phase 5 |

### Risks

| Risk | Impact | Mitigation |
|------|--------|------------|
| Something private in today's files gets published | High | The Phase 1 audit, then publish private first and let the owner look before switching it to public |
| The snapshot carries the wrong tree | Med | Compare `S^{tree}` with `archive/main^{tree}` before the push |
| A later join is not a fast-forward | Low | D4, and the Phase 2 rehearsal |

---

## 3. Implementation Plan

### Files Affected

| File | Action | Purpose |
|------|--------|---------|
| `README.md` | Modify | Clone URL → `media-viewer-public` |
| `docs/README.md` | Modify | A note: which repository old commit IDs and PR numbers belong to |
| `PROJECT.md` | Modify | The repository's location and D5's citation rule |
| `CLAUDE.md` | Only if needed | A durable rule belongs in `PROJECT.md` first; touch `CLAUDE.md` only if a rule must load in every session |
| 20 files that name the owner's folders | Modify | `Folder_<digit>` in place of each name, as the owner's 2026-10-30 ruling allows: 16 docs, `index.html`'s placeholder text, 3 test files (the unit tests and the recent-folders E2E use them as sample names) and `tests/e2e/visual-evidence.test.js` |
| `docs/superpowers/specs/assets/g4-drop-zone-after.png`, `g4-header-menu-after.png` | Re-capture | The screenshots show the folder names; re-taken with the renamed test folders |
| 6 docs that quote the real name or the personal email address | Modify | `<real name>`, `<personal email>`, or "the owner" (found by the audit) |
| `docs/archive/plans/2026-11-11_v2-p1a-module-host.md` | Modify | The profile path → `<user>` (found by the audit) |
| `LICENSE`, `package.json` | None | Both already carry the handle |
| `docs/planning/plans/README.md` | Modify | This plan's row |
| Memory | Modify | Repository identity, remotes, D5, the ticket memory |

**Live-surface preflight:** `README.md` (the clone URL); `docs/README.md` (old PR links); `PROJECT.md`;
`CLAUDE.md` (grep found no repository URL, so it is checked only for a PR-citation rule); the close-out convention
for D5 in `~/.claude/rules/planning-closeout.md`, which already accepts `✅ <merge-SHA>`. All but the global rules
file are in the table above.

### Dependencies

- The owner approves creating the repository and switches it to public. By the owner's rule, Claude never changes a
  repository's visibility.

### Model and Effort

| | Choice | Why |
|---|---|---|
| SP | ~2 → ~2.5 | The audit's decisions and the folder-name redactions add a pass |
| Execution | Opus 5.5 · the session's effort | Git plumbing and doc edits; nothing in the app changes |
| Switch | none | |
| Final review | The owner, on GitHub, before switching it to public | The risk is what gets published, not code |

### Phases

#### Phase 0: Decisions (owner)
- [x] Commit identity for the public repository: the GitHub noreply email address, and the GitHub handle as the name
      (owner, 2026-12-03)
- [x] `LICENSE` copyright holder: the GitHub handle (owner, 2026-12-03). Both already carry it, so nothing changes:
      `LICENSE` has read `GoodAlex223` since it was added (`576e2bf9`, 2026-10-28), and `package.json`'s `author` is
      `goodalex223` (🟡 [periodic] "Anonymize author field in package.json", resolved 2026-06-11). The question put to
      the owner wrongly said both carried the real name.
- [x] The 20 files that name the owner's folders (the owner's numbered liked-folder names): replace each with a
      placeholder or a description by property, changing nothing else on the line (owner, 2026-12-03, under the
      2026-10-30 ruling)
- [x] Name: `media-viewer-public` (D1)
- [x] Post the check-in on ticket #5028989 (D6) (owner, 2026-12-03)

#### Phase 1: Audit and clean up on the old line (Claude)
- [x] Commit the 2026-12-03 BACKLOG intake and this plan, and push to the private repository (`402dce16`,
      `c66d2890`; the ratchet was at its ceiling, 11,674 lines, and the E2E gate skipped, since only docs changed)
- [x] Audit today's files (2026-12-03, results in the log):
  - `scripts/check-secrets.js`'s own functions over every committed text file, read as one all-added diff from the
    empty tree, with a planted control (the CLI reads only the staged diff, which a throwaway index cannot fill
    with whole files);
  - greps for the profile path (in path form), email addresses, the real name, the owner's file names and folder
    names, and every Windows path;
  - the 26 binary files, which the text scan skips: each screenshot looked at, each fixture's origin checked;
  - `docs/security/`: High and Critical findings as stubs only (memory `feedback_public_repo_security_stubs`).
- [x] Apply Phase 0's decisions, the audit's redactions and the doc edits in the table above as ordinary commits,
      and push to the private repository (`0a51ecf4`, `f3855341`, pushed `c66d2890..f3855341`; the ratchet was at
      its ceiling, and the E2E gate ran the full suite: 288 passed, 7 skipped (the opt-in evidence captures), 11.7 min)

#### Phase 2: Snapshot (Claude)
- [x] Set the repository-local `user.email` (and `user.name`) per Phase 0: `GoodAlex223
      <83703026+GoodAlex223@users.noreply.github.com>`, GitHub's noreply form built from the account's public ID
      (2026-12-03). This plan's last commit on the old line is the first one made with it.
- [x] `S=$(git commit-tree origin/main^{tree} -m "…")`, with the message naming the old tip's ID: S = `f62f66bb`,
      from the old tip `95b60a08`
- [x] Verify that `S^{tree}` equals the old tip's tree and that `git rev-list --objects S` does not reach the removed file:
      the trees are equal, S is 1 commit with no parent and 531 objects, and the removed file is not among them. The
      check can fire: it finds the removed file from the old first-changed commit, which is still in the local store.
      The tip's tree was re-checked first (no personal strings; the secret scan hit only its planted control)
- [x] Rehearse Phase 5's join and fast-forward on a throwaway bare copy (results in the log)
- [x] Remotes: rename `origin` to `archive`; add `origin` → `media-viewer-public`; point local `main` at S (the tree
      is identical, so the working tree does not change). There is no upstream until the first push sets one with
      `-u`; the old one pointed at `archive/main` and was removed

#### Phase 3: Create and push (each step with the owner's approval)
- [x] Create `GoodAlex223/media-viewer-public`, private and empty (no README, licence or `.gitignore`)
- [x] `SKIP=ratchet,e2e git push -u origin main` (`main` only). The ratchet cannot fetch an empty repository and
      fails closed. The E2E gate cannot diff a history unrelated to anything on the remote, so it falls back to a
      full run (seen in the Phase 2 rehearsal). The run would prove nothing new: S's tree is `95b60a08`'s, whose app
      code passed the full suite at `f3855341` (288 passed), and `95b60a08` changed only this plan. The owner decides
      at push time.
- [x] Keep the Phase 2 log out of that first push, so it carries exactly S. The log goes up in the next commit,
      whose push tests both checks normally (Phase 4)
- [x] Verify on GitHub: one commit; the only branch is `main`; the removed file returns 404 there; spot-check the file list
- [x] Decided (owner, 2026-12-03): the setting stays off, after the review. So a merge made on GitHub will carry the personal address in the public history. Was: the owner turns on "Keep my email addresses private" (GitHub → Settings → Emails) before the first pull
      request is merged there. A merge made on GitHub (the button or `gh pr merge`) is written by GitHub with the
      account's email, not this checkout's `user.email`: 101 of the old history's merge commits were made that way
      and carry the personal address (counted 2026-12-03). Reading the setting needs the `user` scope, which `gh`
      lacks, so the owner checks it.
- [x] Leave "Block command line pushes that expose my email" off for now (it stays off). It refuses a push whose new commits carry
      the personal address, and this PC's global `user.email` is still that address: the Phase 1 commits
      (`0a51ecf4`, `f3855341`) carry it, and so would other projects' commits. It is safe once the global setting
      is the noreply address too, which is the owner's call, since it changes every project on this PC
- [x] The owner looks it over and switches it to public. The owner reviewed it ("It is ok", 2026-12-03), then asked
      Claude to switch it, a one-time request: the standing rule that the owner changes visibility stays. Switched
      with `gh repo edit --visibility public` after a last check (3 commits, all noreply, only `main`, no tags).
      Checked without a login: the repository's API and page return 200, and the private `media-viewer` 404

#### Phase 4: After publishing
- [x] The next push runs both checks normally: `5b677c93..134bd4fc`, the ratchet measured 11,674 lines (at the ceiling) and the E2E gate skipped (docs only)
- [x] Memory: repository identity, remotes, D5; update `project_repo_private_until_support_ticket`
- [x] BACKLOG 🟡 "Decide on commit-author PII (real name + email in every commit) — accepted risk, revisit before any
      public release": resolve it at close-out. The public repository publishes no commit that carries them, and the
      old history stays private (resolved in the close-out commit)
- [x] `gh repo set-default GoodAlex223/media-viewer-public`: with two GitHub remotes, `gh` otherwise asks which
      repository a command means
- [x] Optional, the owner's call: repository settings (issues, wiki), and CI (TODO 🟠 "Run the E2E suite without
      windows…", option 3: hosted runners are free for public repositories). Handed to the owner at close-out;
      nothing changed here, and the CI option stays with its TODO entry

#### Phase 5: Move back (only if Support purges)

> **Superseded 2026-12-03 (owner): Phase 5 will not run.** `media-viewer-public` is the permanent home, and the old
> repository stays private as the archive of the history and PRs #1–#104. Moving back would re-publish what this
> plan kept private, and Support clearing the PR references removes none of it: the personal email on 1,500 of the
> old line's 1,502 commits, the owner's folder names (added or removed in 50 commits), the profile path (22
> commits, counting both slash forms; the log's "12" counted only one), and the earlier, detailed notes about the
> 2026-11-19 rewrite (2 commits). Step 4 below listed only part of that. Raised by a side agent the same day.

1. Verify in the old repository: the removed file returns 404, PRs #42–#103 no longer list pre-rewrite commit IDs, and
   an old commit returns 404.
2. `J=$(git commit-tree origin/main^{tree} -p archive/main -p origin/main -m "Join the public history")`. The first
   parent is the old tip, so `blame` on unchanged lines reaches the old history. The second parent keeps every
   public commit with its ID.
3. `git push archive J:main`, a fast-forward because `archive/main` is J's first parent.
4. The owner switches `media-viewer` to public and archives `media-viewer-public`, which becomes read-only and keeps
   its PR pages. The remotes swap back, and the docs note is updated. Moving back republishes the old history's
   metadata (the owner's email address, the 12 profile-path commits, the PR threads); the owner decides then.

---

## 4. Implementation Log

- **2026-12-03, planned.** The owner chose approach C over waiting, after the ticket check above. The owner then
  asked to keep the ticket open and to move back if it is ever resolved, and chose the name `media-viewer-public`.
  Measured for this plan:
  - no branch, tag or stash ref reaches the removed file;
  - 0 forks and 0 stars;
  - 1,496 commits on `main`, with the owner's personal email address on nearly all of them;
  - 12 commits add or remove the profile path, and no current file contains it (wrong: that grep looked for the
    backslash form only; the Phase 1 audit found the forward-slash form in one archived plan);
  - 20 files name the owner's folders;
  - 0 tags;
  - `media-viewer-public` is free.

- **2026-12-03, Phase 0 closed.** The owner posted the ticket check-in. A side agent's note, checked against the old
  history: GitHub itself made 101 merge commits there, each with the personal address, so a repository-local
  `user.email` cannot cover merges made on GitHub. Phase 3 now has the owner's account setting.
- **2026-12-03, Phase 1 audit** (over the committed tree at `c66d2890`, 478 files):
  - Secrets: none. 453 text files and 210,153 lines through `check-secrets.js`'s functions; the planted token was
    the only hit. Wider shapes (Anthropic, Hugging Face, npm, GitLab, bearer tokens, private keys and literal
    password, secret or key assignments) matched only test fixtures that build tokens at runtime, and docs about
    them.
  - Real name and personal email address: in 6 docs (the 2026-06-11 privacy audit's report, plan and spec, its
    BACKLOG entry and DONE entry, and the 2026-05-30 planning spec's author line).
  - Profile path: in one archived plan, `2026-11-11_v2-p1a-module-host.md`, twice. The other 67 distinct Windows
    paths are made-up test paths or already `<user>`.
  - Folder names: 245 occurrences in 20 files. The two G4 "after" screenshots also show them.
  - File names: none of the owner's. The long media names are Wikimedia Commons files listed in the AI-sorting
    prototype's manifests.
  - Binaries: the 16 screenshots show the app on generated images and temp folders. Every fixture is generated or
    synthetic.
  - The notebook carries no outputs, and `.superpowers/`, `.vscode/` and `prototypes/` hold nothing personal.
  - Security write-ups: no open High or Critical finding. Every High in the `claude-security` trial's group is
    fixed, so full detail is allowed.
- **2026-12-03, Phase 1 edits.** Each changed file differs from `HEAD` only by the swaps, checked by re-applying them
  to `HEAD`'s copy and comparing bytes. The recent-folders unit tests pass (122), and so does
  `tests/e2e/recent-folders.test.js` (23). The two G4 screenshots were re-taken with
  `G4_EVIDENCE_STAGE=after npx playwright test tests/e2e/visual-evidence.test.js -g "recent folders"`. They show
  today's interface (the icons, the F1 hint), not the one from G4's time, and that is noted here, not in the spec.

- **2026-12-03, Phase 2 done.** The last commit on the old line, `95b60a08` (this plan, made with the noreply
  identity), was pushed to the private repository with the E2E gate skipping (docs only). Then the snapshot S =
  `f62f66bb` was made, and the remotes were switched (`archive` = `media-viewer` at `95b60a08`, `origin` =
  `media-viewer-public`, `main` = S).
  - **The join rehearsal**, in throwaway bare repositories in the scratchpad:
    - an "archive" held the old tip, a "public" one held S, and a commit P on top of S changed one file;
    - `J = commit-tree P^{tree} -p <old tip> -p P` went to the archive as a plain push (`95b60a0..14d0246`), and the
      archive's `main` became J;
    - the old tip, S and P all stayed ancestors under their own IDs, and J's tree is P's;
    - 1,504 commits = the old line's 1,501 + S + P + J;
    - `git blame` on `README.md` gives an old commit (`843b48fd`), not S, and the first-parent log of
      `README.md` reaches the old history;
    - control: pushing S over J was refused as non-fast-forward, so the plain push above shows a real fast-forward.
  - **A pre-push hook gotcha.** A push from this checkout to a scratch repository runs the Husky pre-push hook too.
    The first rehearsal push started a full E2E run, which was stopped and its orphaned test runner checked gone.
    The pushes were redone with `SKIP=ratchet,e2e`, and the join itself ran in a third scratch repository with no
    hooks. On the push of S, an unrelated history, the E2E gate said "could not determine changed files — running
    E2E (fail-safe)", which is why Phase 3's first push takes `SKIP=ratchet,e2e`.

- **2026-12-03, Phase 3, first attempt discarded.** The owner approved creating the repository and a first push with
  `SKIP=ratchet,e2e`, and S (`f62f66bb`) went up to a private, empty `media-viewer-public`. A side agent's note then
  pointed out that several docs described the removed file in a way that told a reader where to look in old copies,
  and those docs had been written after the repository went private (2026-11-19 and 11-22), so they had never been
  public. A follow-up commit could not fix that, because GitHub keeps a replaced commit reachable by its ID. So the
  owner deleted the repository, and chose neutral wording with no file named: `DONE.md` (the G2 entry and its
  header comment), `WEEKLY.md`, the G2 rating-data-tail plan, the commit-ID map's header, `docs/README.md`'s row
  for it, and this plan. The wording lands on the old line first (D2), so the private repository's last commit
  becomes this one, and the snapshot is made again from it. D4 holds from that snapshot on.
- **2026-12-03, Phase 3 done (up to the owner's review).** The rewording went to the private repository as
  `61f46a37` (`95b60a08..61f46a37`; `SKIP=ratchet`, since `origin` was the deleted repository, and the E2E gate
  skipped on its own: docs only), which is now the old line's last commit. The new snapshot S = `5b677c93` was made
  from it and checked again (equal trees, 1 commit, no parent, noreply identity, the removed file unreachable while
  the old commit still reaches it, and the tree's leak grep and secret scan clean). The repository was re-created
  private and empty, and `SKIP=ratchet,e2e git push -u origin main` sent S alone. Checked on GitHub through the API:
  - private, one branch (`main`), no tags, one commit, whose tree equals the local one;
  - 478 files, as locally, in a complete (untruncated) listing;
  - the removed file's blob and the discarded first snapshot `f62f66bb` both return not found, and an old commit
    from the private repository does too. Control: today's `static.jxl` blob returns its size (6,344), so the
    lookup can answer;
  - the commit's author email is the noreply address.

  `gh repo set-default` now names `media-viewer-public`.

## Key Discoveries

- A privacy audit has to read the write-ups of past exposures, not only names, emails and paths. Notes that said
  which file had been removed, and what it was, would have told a reader with an old copy where to look. A
  follow-up commit cannot take such a note back once pushed, since GitHub keeps a replaced commit reachable by its
  ID, so the first copy's repository was deleted and re-created.
- A merge made on GitHub is written with the account's email, whatever the checkout's `user.email` says.
- The Husky pre-push hook runs on a push to any remote, a scratch bare repository included, and the E2E gate falls
  back to a full run on a history it cannot diff.
- `README.md`'s clone URL names `media_viewer`, which returns 404 (the repository is `media-viewer`). It predates this
  task; Phase 1 fixes it.
- The 2026-11-19 rewrite's `filter-repo/` output folder in the scratch mirror is empty, so the first changed commit
  comes from `docs/archive/commit-id-map-2026-11-19.txt`.

## Future Improvements

- Extracted to BACKLOG 🟤 [2026-12-03] at close-out. 🟤 `scripts/check-secrets.js` knows five token shapes (AWS, GitHub, Slack, Google, private keys). The app downloads
  its CLIP model from Hugging Face, and the project uses Anthropic tools, yet neither token shape is in the list
  (`hf_…`, `sk-ant-…`). The audit's wider grep found none, so this is a gap, not a leak.

## Close-out

| Artifact | Done / N/A + reason |
|---|---|
| `BACKLOG.md` | Done: 🟡 "Decide on commit-author PII…" resolved; 🟤 [2026-12-03] the secret-scanner token shapes; 🟡 [2026-12-03] the Support-ticket watch, which carries Phase 5 |
| `TODO.md` | N/A: the task was never in TODO (raised in chat), and it spawned no actionable TODO item |
| `DONE.md` | Done: the 2026-12-03 entry |
| `WEEKLY.md` | N/A: no WEEKLY group; the task was unscheduled and raised in chat |
| `docs/README.md` | Done: under Archived Plans. No spec: the plan carried the design |
| `docs/archive/plans/` | Done: moved with `git mv` |

Cited commit IDs: those on the old line (`402dce16`, `c66d2890`, `0a51ecf4`, `f3855341`, `95b60a08`, `61f46a37`,
`576e2bf9`) are ancestors of `archive/main`; `5b677c93`, `134bd4fc` and `3a95ee08` are ancestors of `main`; `f62f66bb`
was the discarded first snapshot and is in neither, by design.
