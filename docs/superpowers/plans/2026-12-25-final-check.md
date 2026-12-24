# Final check: plan for Phase 5

**Goal:** Someone new can start the app from the README, see it with believable data, and rely on what is written about it.

The design asks for a load test, sample data, docs and a final check. The load test with streaming answers was already done
in Phase 4 (results in `docs/testing.md`).

- [x] **Sample papers:** the demo's Mehta wedding gets two catering quotes, a venue contract and notes, so that comparing,
      searching and asking can be tried at once. They are added through the real API.
- [x] **Fresh start:** follow README and `docs/setup.md` literally in a clean copy with new databases. Every wrong or missing
      step is corrected in the docs.
- [x] **Whole-project review:** a reviewer who built none of it looks at what the reviews per phase could not see: the seams
      between phases, security as a whole, speed with many users, and needless or duplicate code.
- [x] **Last run:** all suites, browser tests at 1440 and 390, load test, single migration head, no file over 300 lines.
- [x] **Handing over:** `HANDOFF.md` lists what was not tested and what the owner must decide. Everything started for the
      work is stopped and removed.
