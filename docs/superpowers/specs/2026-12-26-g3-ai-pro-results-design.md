# G3: our own AI Pro results, Fetch and Group copies

**Status**: Approved by the user, 2026-12-26 ("yes"). A short design: docs only, one PR. The Fetch decisions in § 3 are the user's picks of 2026-12-26; the calls marked _my call_ are listed for the user at approval.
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
- **The UI** (user, 2026-12-26): the Fetch panel is `media_parser`'s UI. No separate window is built there. If the command line is too uncomfortable to wait until late May, January's stop can start Fetch first. That lands it about early March, not at once (25 SP before it ships, 28 with the ranking test, at the plan's pace). A side agent's note raised this on 2026-12-26, after the user's pick; whether the hand-off asks for a small window after all is the user's call.
- **Publishing**: the user will make `media_parser` public after cleaning it up. That gates other people's use of Fetch, not building it or the user's own use.
- **Unchanged**: the per-job scratch folder, promotion into the Inbox, and "an item counts as downloaded only once promoted" (D34, § 8.6); no shell, no passthrough, tools ignore personal config (§ 8.5); no site scrapers inside the app (§ 12.5): page scanning is `media_parser`'s.
- **P3b keeps its place and size** (_my call_): block 2, about 9 SP, late May. One adapter replaces two, and the work in `media_parser` is not in the 9. P3b's plan re-sizes it. ROADMAP stops calling the date provisional on this research.

## 4. Fetch: what was checked at its source

Checked 2026-12-26. "Report" is the Gemini one, "comparison" the hub's.

| Claim | Verdict |
| --- | --- |
| gallery-dl is GPL-2.0-only and its development moved to Codeberg | Holds (its licence file, PyPI, both READMEs) |
| yt-dlp's source is Unlicense, its Windows `.exe` GPLv3+ as a whole | Holds (yt-dlp README) |
| yt-dlp needs Python 3.11+, and a JavaScript runtime for full YouTube support; only Deno is on by default | Holds (PyPI, README, its EJS wiki page). `media_parser` already passes Node when Deno is absent |
| Reading Chrome's cookies fails on Windows | Holds: yt-dlp #10927 is still open. Fetch offers Firefox or a cookies file |
| `media_parser` never imports gallery-dl, so it can be MIT | **Wrong.** It imports it in two places (Appendix A, item 2). The report took this from our own prompt, which said the tools only run as child processes |
| The FSF holds Apache-2.0 incompatible with GPLv2 | Holds, by the Apache Foundation's own page. gnu.org did not answer on 2026-12-26, so the FSF's FAQ on child processes is **not checked first-hand**; both reports cite it |
| gallery-dl has the broadest Civitai support (comparison) | Holds with a gap: a model page stops after 20 images (gallery-dl #9969, open). `media_parser` works around it |

Found while checking, for P3b: yt-dlp's `--cookies FILE` also writes to that file, so a cookies file the user picks must be passed as a job-local copy. Spec § 9 says "file not copied"; it gets a dated note.

Not checked, and not relied on: installer sizes, antivirus detections, code-signing prices, and the survey of other desktop apps.

## 5. Group copies: what the run shows

The run (12,269 flower and texture photos, 12 synthetic edits) suggests a threshold of 0.9752 for 1 false pair in a million, where it finds 48% of edited copies. **Neither number is usable.** The run counts any two photos from the datasets as unrelated, and they are not: its file lists the 50 highest "false" pairs, which are 31 distinct pairs of photos, and all 31 were viewed on 2026-12-26. Every one is the same picture (exact, cropped or recoloured) or the same subject shot moments apart. None is unrelated. At 1 in a million the threshold rests on about 47 pairs, so duplicates like these push it up and the copies found down.

So the run does not show that Group copies is weak, and it gives no threshold. **Limit of this check**: 133 pairs passed the threshold and the file lists only the top 50; the half the threshold was set on lists none.

What stands either way:

- **The spec's 99.6% is measured at a threshold nobody could use.** It admits 1 unrelated pair in 1,000, which the run estimates at about 188,000 false pairs in a 20,000-file folder. The spec's figure gets a dated note saying so.
- **fp32 stays.** The bnb4 file fails the rule fixed before the run: it finds 4.2 points fewer copies at 1 in 100,000, and the rule allowed 1.
- **One threshold may not be enough** (_my call_). P4c still tunes on a real folder first. If that finds too few copies at a usable false-pair rate, the next step is a second check on the shortlisted pairs, not a looser threshold. P4c's plan decides; its place (block 5) does not change.

## 6. Where the changes land

| File | Change |
| --- | --- |
| [v2 spec](2026-10-22-v2-modules-design.md) | A § 21 row, with dated notes at § 5–§ 6.2 (the example manifest and files), § 8.4–§ 8.6, § 9, § 12.1, § 12.5, D14 and D34, in the form the 2027 plan's row used |
| BACKLOG | 🔵 [2026-11-10] closed at the closeout; dated notes on the Fetch module, "Show media from links…" (its question on reusing `media_parser` is answered), the platform add-ons and Group copies |
| ROADMAP | § 2027 Plan: the Fetch lines |
| `docs/ai-pro/` | Both requests to `done`, each with what held and what did not; a closed copy of the hub's request |
| TODO § Spawned Tasks | One row for `media_parser`, pointing at Appendix A |
| WEEKLY, DONE, README index | At the closeout, as usual |

The rest of the entry's prepared run, reading `media_parser` and sketching the module's interface, is answered by § 3 and Appendix A. A separate `docs/research/` report is not written (_my call_): § 4 holds what the decision rests on.

## 7. Left to the builder

The wording of each note; how P3a's tool catalogue describes a Python program rather than an `.exe`; the event names in Appendix A.

---

## Appendix A — hand-off note for `media_parser`

Written for the user to give to `media_parser`. Read there at `0b09f0f` (2026-12-26), read-only.

```text
=== Hand-off from media_viewer to media_parser (2026-12-26) ===

Why: media_viewer's Fetch module (planned for late May 2027, soft) will run media_parser as its only
downloader. Paste links in media_viewer, media_parser downloads, the files land in an Inbox folder and
get rated there. The user also decided to make media_parser public. Both decisions: the user, 2026-12-26.

A. Before it can be public

1. Clean-up. Follow PROJECT.md "Before Publishing"; nothing there changes.
   - The user decides which site names stay. Its own search finds real sites in 26 of 48 tracked files.
   - Remove the personal details it lists (test logs, plan logs, local paths).
   - Publish a fresh repository from the cleaned files. Never switch the current one to public.
2. Licence. There is no licence file, and gallery-dl is GPL-2.0-only. It is imported, not only run as a
   child process, in two places:
   - mediafetch/tools.py, gallerydl_supports(): the "is this URL supported?" check;
   - mediafetch/launchers/gallery_dl_civitai.py: changes gallery-dl in memory and runs it.
   The FSF treats such an import as one combined work. The same program also imports Playwright and
   requests (Apache-2.0), which the FSF holds incompatible with GPLv2.
   Suggested: move the check into a small script beside the launcher, run as a child process that takes a
   list of URLs; put those two scripts under GPL-2.0-only and the rest under MIT. The user decides. This
   is a reading of the licences, not legal advice.

B. What Fetch needs (before Fetch is built; does not wait for A)

3. Output a program can read. Today stdout is text for a person. Add an option (say --json) that prints
   one JSON object per line and nothing else on stdout: the URL and its route, items found, each file
   saved (full path, source page), each skip, each failure with its reason, and a final summary.
4. No personal tool config. Fetch must not load the user's own gallery-dl and yt-dlp config files, because
   those can run commands. Add an option that passes gallery-dl --config-ignore and yt-dlp --ignore-config,
   plus options for what the config was used for: a cookies file, or a browser to read cookies from, and
   the Civitai settings. Chrome's cookies cannot be read on Windows (yt-dlp #10927); Firefox's can.
   yt-dlp also writes to the cookies file it is given, so give it a copy.
5. Archive entries the caller can confirm. Fetch counts a file as downloaded only once media_viewer has
   moved it into the Inbox; a cancelled job must fetch it again. Today --archive records a file as soon as
   it is saved. Needed: each saved file's archive entry in the JSON output, and a way to record entries
   afterwards (say --archive-add). media_viewer then never writes media_parser's archive files itself.

C. Not needed

6. No window or web page of its own: the Fetch panel in media_viewer will be the UI (the user,
   2026-12-26). The command line and the Telegram bot stay as they are.

Order: 1 and 2 before publishing; 3 to 5 before Fetch. The user may start Fetch first, at a decision
point in January; it would then land about early March, so 3 to 5 are worth sizing first.
=== end ===
```
