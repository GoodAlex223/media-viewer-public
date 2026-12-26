# G3: our own AI Pro results, Fetch and Group copies

**Status**: Approved by the user, 2026-12-26 ("yes"); merged 2026-12-27 (squash `21ff84f`, public PR #12; [plan](../../archive/plans/2026-12-26_g3-ai-pro-results.md)). A short design: docs only, one PR. The Fetch decisions in § 3 are the user's picks of 2026-12-26; the calls marked _my call_ are listed for the user at approval.
**Branch**: `docs/g3-ai-pro-results`, cut from `main` at `2d9067e`.
**Scheduled**: [WEEKLY.md](../../planning/WEEKLY.md) G3 (Dec 24–25, 3.5 SP; started on Saturday Dec 26, before the Dec 27 re-plan).
**Origin**: two AI Pro requests of this repo, kept at the 2026-12-14 sitting: [the Fetch downloader research](../../ai-pro/2026-11-30-fetch-downloader-research.md) and [the near-duplicate threshold run](../../ai-pro/2026-11-30-near-dup-threshold-colab.md). A third result joins them: the hub's own downloader comparison (its 2026-12-19 request, kept in the `2026-12-18-top-up.md` record), written for the same BACKLOG entry.

---

## 1. Intent

Fetch exists for one loop: paste links, the files land in an Inbox folder, the user rates them in the viewer. The v2 spec left its engine "provisional until the downloader research lands". The research has landed, so G3 turns it into a decision, and records what the Colab run says about Group copies. No code.

**Success**: the v2 spec says what Fetch runs and why; the claims that decision rests on are checked at their source; 🔵 [2026-11-10] "Run the downloader research…" can close; P3b's place in the 2027 plan is confirmed; `media_parser` has a hand-off it can start from; the Group copies entry carries the run's figures with what they can and cannot show.

## 2. Goals, non-goals, anti-goals

- **Goals**: the changes in § 6, and the hand-off in Appendix A.
- **Non-goals**: no code here or in `media_parser`; no change to the order of the 2027 plan; no design of the Fetch panel or of `media_parser`'s output format (their own plans).
- **Anti-goals**: a report's claim written into the spec unchecked; the names of sites from the user's lists, or anything from `media_parser`'s private files, in this public repo; a benchmark figure recorded as if it described the user's folders.

## 3. Fetch: approaches and the user's picks

**What downloads the files. Picked: `media_parser` alone** (user, 2026-12-26).

| Way | For | Against |
| --- | --- | --- |
| The app runs gallery-dl and yt-dlp itself (the spec until now) | Works for anyone who clones the app; no private dependency | No page scans: 5 of the 122 links in the user's two saved lists need one. The app would repeat what `media_parser` already does: routing, retries, tool quirks |
| **`media_parser` alone (picked)** | Has a route for all 122; one connection to build; one place to maintain and update the tools | Others cannot use Fetch until it is public; it needs an output a program can read |
| Both, `media_parser` as an optional extra | Works before `media_parser` is public | Two sets of connections to build and keep alive. The user turned it down for that: with `media_parser` public, the direct ones add nothing |

The spec's reason for not reusing `media_parser` ("a generic `img`/`a` scraper with no timeouts, retries or safe writes") was true in October and is not now: it was rebuilt from November on, runs both tools, scans pages, retries, and never overwrites.

What follows from the pick:

- **Who installs the tools**: the user, once, in `media_parser`'s own Python environment; one `pip` command updates both. The spec's rule stands: the app never downloads or updates a tool. Both reports advise the app to download them on first use, but they assume a packaged app for non-technical people, and this one runs from source. P8, if it ever ships an installer, reopens it.
- **The UI** (user, 2026-12-26): the Fetch panel is `media_parser`'s UI. No separate window is built there. If the command line is too uncomfortable to wait until late May, January's stop can start Fetch first. That lands it about early March, not at once (28 SP with the ranking test, at the plan's pace), and that date leaves out the work in `media_parser`. The user was told so on 2026-12-26 and sent the hand-off on without a window.
- **Publishing**: the user will make `media_parser` public after cleaning it up. That gates other people's use of Fetch, not building it or the user's own use.
- **Unchanged**: the per-job scratch folder, promotion into the Inbox, and "an item counts as downloaded only once promoted" (D34, § 8.6); no shell, no passthrough, tools ignore personal config (§ 8.5); no site scrapers inside the app (§ 12.5): page scanning is `media_parser`'s.
- **P3b keeps its place and size** (_my call_): block 2, about 9 SP, late May. One adapter replaces two, and the work in `media_parser` is not in the 9: its own draft design (2026-12-27) estimates about 14 SP for items 3–6 of Appendix A, and items 7–9 are not sized yet. P3b's plan re-sizes it. ROADMAP stops calling the date provisional on this research.

## 4. Fetch: what was checked at its source

Checked 2026-12-26. "Report" is the Gemini one, "comparison" the hub's.

| Claim | Verdict |
| --- | --- |
| gallery-dl is GPL-2.0-only and its development moved to Codeberg | Holds (its licence file, PyPI, both READMEs) |
| yt-dlp's source is Unlicense, its Windows `.exe` GPLv3+ as a whole | Holds (yt-dlp README) |
| yt-dlp needs Python 3.11+, and a JavaScript runtime for full YouTube support; only Deno is on by default | Holds (PyPI, README, its EJS wiki page). `media_parser` already passes Node when Deno is absent |
| Reading Chrome's cookies fails on Windows | Holds: yt-dlp #10927 is still open. Fetch offers Firefox or a cookies file |
| `media_parser` never imports gallery-dl, so it can be MIT | **Wrong.** Three of its files import it (Appendix A, item 2). The report took this from our own prompt, which said the tools only run as child processes |
| The FSF holds Apache-2.0 incompatible with GPLv2 | Holds, by the Apache Foundation's own page. gnu.org did not answer on 2026-12-26, so the FSF's FAQ on child processes is **not checked first-hand**; both reports cite it |
| gallery-dl has the broadest Civitai support (comparison) | Holds with a gap: a model page stops after 20 images (gallery-dl #9969, open). `media_parser` works around it |

Found while checking, for P3b: yt-dlp's `--cookies FILE` also writes to that file (so does gallery-dl's, by `media_parser`'s test of 2026-12-27), so a cookies file the user picks must be passed as a copy, kept in the job's temp folder under `userData` and never in the Inbox. Spec § 9 says "file not copied"; it gets a dated note.

Not checked, and not relied on: installer sizes, antivirus detections, code-signing prices, and the survey of other desktop apps.

## 5. Group copies: what the run shows

The run (12,269 flower and texture photos, 12 synthetic edits) suggests a threshold of 0.9752 for 1 false pair in a million, where it finds 48% of edited copies. **Neither number is usable.** The run counts any two photos from the datasets as unrelated, and they are not: its file lists the 50 highest "false" pairs, which are 31 distinct pairs of photos, and all 31 were viewed on 2026-12-26. Every one is the same picture (exact, cropped or recoloured) or the same subject shot moments apart. None is unrelated. At 1 in a million the threshold rests on about 47 pairs, so duplicates like these push it up and the copies found down.

So the run does not show that Group copies is weak, and it gives no threshold. **Limit of this check**: 133 pairs passed the threshold and the file lists only the top 50; the half the threshold was set on lists none.

What stands either way:

- **The spec's 99.6% is measured at a threshold nobody could use.** It admits 1 unrelated pair in 1,000, which the run estimates at about 188,000 false pairs in a 20,000-file folder. The spec's figure gets a dated note saying so.
- **fp32 stays, as the safe choice.** The bnb4 file fails the rule as it was set: it finds 4.2 points fewer copies at 1 in 100,000, and the rule allowed 1. That gap has the same weakness as the threshold above: on its 3,060-image subset about 47 top pairs decide it, and they likely hold duplicates too, though the run lists none for the subset. At 1 in 10,000 the gap is 0.4 points (0.9132 against 0.9090), inside the rule. So bnb4 is not shown to be worse, only not shown to be good enough.
- **One threshold may not be enough** (_my call_). P4c still tunes on a real folder first. If that finds too few copies at a usable false-pair rate, the next step is a second check on the shortlisted pairs, not a looser threshold. P4c's plan decides; its place (block 5) does not change.

## 6. Where the changes land

| File | Change |
| --- | --- |
| [v2 spec](2026-10-22-v2-modules-design.md) | A § 21 row, with dated notes at § 5–§ 6.2 (the example manifest and files), § 8.4–§ 8.6, § 9, § 12.1, § 12.5, § 18, § 19, D14 and D34, in the form the 2027 plan's row used |
| BACKLOG | 🔵 [2026-11-10] closed at the closeout; dated notes on the Fetch module, "Show media from links…" (its question on reusing `media_parser` is answered), the platform add-ons and Group copies |
| ROADMAP, GOALS, MILESTONES | The Fetch lines; the date of a Fetch-first start wherever January offers it |
| `docs/ai-pro/` | Both requests to `done`, each with what held and what did not; a closed copy of the hub's request |
| TODO § Spawned Tasks | One row for `media_parser`, pointing at Appendix A |
| README index | Rows for this design and for the closed copy; final wording at the closeout |
| WEEKLY, DONE | At the closeout, as usual |

The rest of the entry's prepared run, reading `media_parser` and sketching the module's interface, is answered by § 3 and Appendix A. A separate `docs/research/` report is not written (_my call_): § 4 holds what the decision rests on.

## 7. Left to the builder

The wording of each note; how P3a's tool catalogue describes a Python program rather than an `.exe`; the event names in Appendix A.

---

## Appendix A — hand-off note for `media_parser`

Written for the user to give to `media_parser`. Read there at `0b09f0f` (2026-12-26), read-only. The user passed on the first version, and `media_parser` wrote two draft designs from it on 2026-12-27. PR #12's review then changed it; the text below is the corrected whole, and the addendum after it is what was new for `media_parser` (passed on by the user on 2026-12-27).

```text
=== Hand-off from media_viewer to media_parser (2026-12-26, corrected 2026-12-27) ===

Why: media_viewer's Fetch module (planned for late May 2027, soft) will run media_parser as its only
downloader. Paste links in media_viewer, media_parser downloads, the files land in an Inbox folder and
get rated there. The user also decided to make media_parser public. Both decisions: the user, 2026-12-26.

A. Before it can be public

1. Clean-up: follow PROJECT.md "Before Publishing".
2. Licence. There is no licence file, and gallery-dl is GPL-2.0-only. Three files import it instead of only
   running it as a child process:
   - mediafetch/tools.py, gallerydl_supports(): the "is this URL supported?" check;
   - mediafetch/launchers/gallery_dl_civitai.py: changes gallery-dl in memory and runs it;
   - tests/test_civitai_launcher.py.
   By the two AI Pro reports, the FSF treats such an import as one combined work (its page was not read
   first-hand). The same program also imports Playwright and requests (Apache-2.0), which the FSF holds
   incompatible with GPLv2 (the Apache Foundation's page says so).
   Suggested: take the check out of the program (a child process that takes a list of URLs), put the
   launcher and its test under GPL-2.0-only and the rest under MIT. The user decides. This is a reading
   of the licences, not legal advice.

B. What Fetch needs (before Fetch is built; does not wait for A)

3. Output a program can read. Today stdout is text for a person. Add an option (say --json) that prints
   one JSON object per line and nothing else on stdout: the URL and its route, items found, each file
   saved (full path, source page), each skip, each failure with its reason, and a final summary.
4. No personal tool config. Fetch must not load the user's own gallery-dl and yt-dlp config files, because
   those can run commands. Add an option that passes gallery-dl --config-ignore and yt-dlp --ignore-config,
   plus options for what the config was used for: a cookies file, or a browser to read cookies from, and
   the Civitai settings. Chrome's cookies cannot be read on Windows (yt-dlp #10927); Firefox's can.
   The tools also write to the cookies file they are given, so give them a copy.
5. Archive entries the caller can confirm. Fetch counts a file as downloaded only once media_viewer has
   moved it into the Inbox; a cancelled job must fetch it again. Today --archive records a file as soon as
   it is saved. Needed: the archive entry of each saved file, and of each post page --follow finished, in
   the JSON output, and a way to record entries afterwards (say --archive-add). A page is confirmed once
   all its files are. media_viewer then never writes media_parser's archive files itself.
6. A run that survives its files being moved. media_viewer moves each finished file into the Inbox while the
   run goes on. Today a file counts as saved only if it is still there when the tool ends: a fully moved
   gallery-dl run reads "found nothing", and a yt-dlp run raises an error and falls back to a page scan.
7. A version it can report without a download (say --version): its own and both tools'. media_viewer reads
   it before every job and shows it, so the user knows when to update.
8. A delay between requests and a download rate limit, set by the caller. Both tools have them (gallery-dl
   --sleep-request and --limit-rate, yt-dlp --sleep-requests and --limit-rate); page scans and direct
   downloads need them too.
9. Same name, different file. Fetch takes the names as they come and adds (n) in the Inbox on a clash. Inside
   one job, check that gallery-dl does not skip a new file because another gallery's file already has its
   name: by default it skips a name that exists.

C. Not needed

10. No window or web page of its own: the Fetch panel in media_viewer will be the UI (the user,
    2026-12-26). The command line and the Telegram bot stay as they are.

Order: 1 and 2 before publishing; 3 to 9 before Fetch is built. The user may start Fetch first, at a
decision point in January; it would then land about early March, plus the work here.
=== end ===
```

**The addendum**, for the two draft designs of 2026-12-27, which already cover the rest:

```text
=== Addendum from media_viewer to media_parser (2026-12-27) ===

A review of the hand-off found things it left out. Your two designs of 2026-12-27 already cover most of
them (files moved during a run, finished pages, the test file under GPL). Three are still missing from
the Fetch design:

1. A version Fetch can read without a download (say --version, one JSON line with --json): media_parser's
   own, gallery-dl's and yt-dlp's. media_viewer reads it before every job and shows it.
2. A delay between requests and a download rate limit, set by the caller. gallery-dl has --sleep-request and
   --limit-rate, yt-dlp has --sleep-requests and --limit-rate; page scans and direct downloads need them too.
3. Same name, different file: inside one job, check that gallery-dl does not skip a new file because another
   gallery's file already has its name (it skips a name that exists by default). media_viewer handles
   clashes in the Inbox itself.

One place to be careful: your design has Fetch point TEMP at the job's own folder, for the cookies copies.
media_viewer will use a job folder in its own app data for that, never one inside the Inbox, which may be
synced.
=== end ===
```
