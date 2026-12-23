# Handoff: Event Planner Copilot

State on 24 December 2026, when work moved to another computer. All agents were stopped with no edit half finished.

To continue, open this folder in Claude Code and send:

> Read HANDOFF.md and continue the build from "Next steps". Follow the owner's rules in it.

## What this is

A SaaS for event planners: build a price from vendor costs and similar past events, produce a printable client quote, and
follow an event to completion. Coming next: reading vendor quotes with AI, contract search with sources, and an assistant
that asks for approval before changing anything.

Stack: Python 3.12, FastAPI, SQLAlchemy, Postgres; Next.js 16, React 19, Tailwind 4; LangChain, LangGraph, MCP; Supabase
login; Gemini free tier. Everything must be free to use.

## Owner's rules

- Go through all phases without stopping. Send a short note when each phase is complete. The owner reviews at the end,
  after a final check of the whole project.
- Use several subagents in parallel. Two agents must not edit the same files. On an 8 GB machine, seven was the limit.
- The owner manages git. Claude does not commit, push or create repositories.
- Simple, clean, commented code. No file over 300 lines. Tests for everything.
- No hard-coded URLs, keys or model names; use env files. Handle CORS.
- Docs in GitHub style, no emoji.
- The interface must be polished and simple, focused on UX, with no unwanted labels and no generic AI-made look.
- The backend must stay fast as users increase.
- Runs on the owner's computer first. A property manager assistant and a local business assistant are later products.

## Status

| Phase | State |
|---|---|
| 1. Backend and pricing | Built. Review fixes are in but not yet reviewed; docs are out of date |
| 2. Web app | All screens built. 13 review fixes not started, two tasks not reviewed, browser tests not written |
| 3. Vendor quotes with AI | Plan ready. PDF and text reading written but untested; the rest not started |
| 4. Search, MCP and assistant | Plan is a draft. No code |
| 5. Load test, sample data, docs, final check | Not planned or started |

Last check, on this exact code: 615 backend tests and 358 web tests passed; ruff, eslint and typecheck clean. No test
covers `document_text.py` or `document_reader.py`. Nothing has been tried with a real Supabase project or Gemini key.

## Next steps

**Phase 1**
1. Review the fixes listed in `phase-review-fixes.md` against its report. One choice needs confirming: PUT
   `/past-events/{id}` also resets `needed_categories` to the categories that have costs.
2. Update `docs/api.md`, `docs/architecture.md` and `README.md` for the new API behaviour. The report lists it.
3. Time a price read with 1,000 past events (the match cap went from 50 to 200), then repeat the 60-second load test.
4. Regenerate the web app's API types: `npm run api-types` in `frontend/`.
5. Tell the owner that Phase 1 is complete.

**Phase 2**
1. Do all 13 items in `web-fix-round.md`. A plan for each is in `task-4a-report.md`. F1 matters most: a secret Supabase key
   placed in a public setting would be shipped to browsers.
2. Review Task 3 (price builder, client quote) and Task 4b (event workspace, past events). Neither has been reviewed.
3. Try the new API behaviour with the real backend: `price_changed`, `past_event_in_use`, `event_not_finished`, `skipped`.
4. Task 5 of the plan: browser tests at 1440 and 390 wide, accessibility checks, comparison with `design/`, docs.

**Phase 3**
1. Write tests for the PDF reader. Its limits, timeout and refusals have never been run.
2. Build file storage, then the AI quote reading. Research and design notes are in the two reports.
3. Continue with the plan's tasks.

**Phase 4**
1. Finish the draft plan: interfaces, steps, constraints and the items marked OPEN.
2. Use Postgres 18 with pgvector. Homebrew's pgvector does not support Postgres 14.
3. Build passage splitting and result ranking first; both designs are in the report.

**Phase 5**: write the plan, then the full load test, sample data, docs and the final check.

## Where things are

| Path | Contents |
|---|---|
| `docs/superpowers/specs/` | Approved design |
| `docs/superpowers/plans/` | One plan per phase |
| `design/` | Mockups and design direction |
| `.superpowers/sdd/2026-12-24-backend-foundation-and-pricing/` | Phase 1 log, rules, reports, `phase-review-fixes.md` and its report |
| `.superpowers/sdd/phase-2/` | Phase 2 log, rules, reports, `web-fix-round.md`, `demo-stack.md` |
| `.superpowers/sdd/phase-3/`, `phase-4/` | Rules, research and design notes |

`.superpowers/` is a hidden folder and is ignored by git. It is in the handoff zip but not in a clone. Decisions are the
lines starting with "Ruling" in each `progress.md`. Some notes mention paths on the old computer; ignore those.

## Set up the new computer

Install Node 24, [uv](https://docs.astral.sh/uv/) and Postgres 18 with pgvector. Development so far used Postgres 14, so
run the full tests once after the change. Avoid a folder name that ends in a space, as the old one did.

```sh
createdb event_planner
createdb event_planner_test

cd backend
cp .env.example .env
uv sync
uv run alembic upgrade head
uv run pytest -q
uv run ruff check .

cd ../frontend
cp .env.example .env.local
npm ci
npm test
```

`docs/setup.md` explains each backend setting. To see the app without any accounts, run `npm run demo` in `frontend/` and
open http://localhost:3100. Sign in as `ready@demo.test` (sample data) or `new@demo.test` (empty) with the password
`demo-password`. Details are in `demo-stack.md`.

Real use needs a free Supabase project and, from Phase 3, a Gemini key. Put keys in the env files, never in chat or git.

## Tell the owner at the final review

- With a visible planning fee, a client can work out the total vendor cost.
- Inline scripts are still allowed by the content security policy. Revisit before going online.
- A signing key removed in Supabase can be accepted for up to an hour unless the API is restarted.
- Google may use data sent to the free Gemini tier, so use sample data only.
- The price page can overwrite a change made elsewhere in the moment between its check and its save.
- The suggested "charged" amount for a finished event includes tax.
