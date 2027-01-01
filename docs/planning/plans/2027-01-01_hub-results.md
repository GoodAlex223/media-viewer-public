# Collect the AI Pro hub's results (batch/hub-results)

**Started**: 2027-01-01 (Friday), alone until Saturday Jan 2, 09:00. **Branch**: `batch/hub-results` from `main` at `fa4bfd2`.
**Order of work**: the hub's hand-off, `~/Projects/ai-pro-hub/drafts/2026-12-31-collect-results/HANDOFF.md` (the common part and the media_viewer block) and `PICKS.md` beside it. What can lose ratings or picks comes first.

## 1. The user's rules for this batch

- A test that holds goes in. A proved fault of at most 0.5 SP is repaired, test first, one commit per fault. A bigger one, or one that changes how the app looks or works for the user, is only reported.
- Each important new line is broken once, and a test must fail. Breaking happens in a throwaway copy, never in this checkout.
- Commits stay on this PC: no push, no merge into `main`.
- Copies and made-up files only. E2E windows stay hidden, one test worker.
- At most one helper at a time, up to 3 `/code-review medium`, no extra paid usage.
- WEEKLY.md's rules and BACKLOG § Process Rules hold; where the message is stricter, it wins. This batch runs outside a planned week: the plan of Dec 21–25 is still the live one.

## 2. Steps

- [ ] 1. B101, lost ratings and picks (H1 to H4, M1 to M3, L1, L2)
- [ ] 2. B124 and B136, 24 proved faults (C01, C15, C22 first)
- [ ] 3. B102, the AI sort (H1 first)
- [ ] 4. B145 with the 17 ranking tests (no row), then B105, B66
- [ ] 5. B139, six old backlog entries
- [ ] 6. B163, 16 tests
- [ ] 7. The rest: mutant rounds 5 to 17 (rows A88, A106, A107, A111, A116, A121, B47, B65, B88, B89, B92, B93, B135), reviews (B51, B58, B67), reports (A67, A98 with B9, B22, B23, B31 with B83, B32 with B81, B43)
- [ ] 8. Backlog, closed copies in `docs/ai-pro/`, a full unit and E2E run, code review, the summary with all questions

## 3. Rulings

Filled in as the work goes.

## 4. Progress log

- 2027-01-01: every hub test ran once on today's code in a copy: the 24 findings tests fail as claimed, all gap tests in `tests/` pass.

## 5. Questions for the user

## 6. Future Improvements
