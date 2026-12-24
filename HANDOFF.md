# Handoff: Event Planner Copilot

State on 24 December 2026, when work moved to another computer. All agents were stopped with no edit half finished.

To continue, open this folder in Claude Code and send:

> Read HANDOFF.md and continue the build from "Next steps". Follow the owner's rules in it.

## What this is

A SaaS for event planners: build a price from vendor costs and similar past events, produce a printable client quote, and
follow an event to completion. Vendor quotes are read with AI and compared. Coming next: contract search with sources, and an assistant
that asks for approval before changing anything.

Stack: Python 3.12, FastAPI, SQLAlchemy, Postgres; Next.js 16, React 19, Tailwind 4; LangChain, LangGraph, MCP; login built
into the API; Gemini free tier. Everything must be free to use.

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
| 1. Backend and pricing | Complete, except that the fixes were not compared with their report (see below) |
| 2. Web app | Complete, except that the old list of review fixes could not be checked (see below) |
| 3. Vendor quotes with AI | Complete, but never tried with a real Gemini key |
| 4. Search, MCP and assistant | Plan is a draft. No code |
| 5. Load test, sample data, docs, final check | Not planned or started |

The work continued on Windows with Postgres 18. Done there:

- The API, its tests, the load test and the demo run on Windows (`app/core/event_loop.py`).
- The PDF reader works on Windows. It refused every rotated page as damaged; that is fixed.
- The Phase 1 docs and the web app's API types match the API. The load test meets its targets.
- `price_changed`, `past_event_in_use`, `event_not_finished` and `skipped` were tried against the
  running demo's API, not by clicking through the web app.
- PUT `/past-events/{id}` resetting `needed_categories` was read again and kept: it is the same rule
  as when a past event is added.

- Supabase was replaced, at the owner's request, by accounts in the app's own database. Password
  reset is a command (`scripts/set_password.py`), as no email is sent. Notes and plans that mention
  Supabase login or F1 are out of date; Phase 3 file storage should use the local folder.
- Phase 2: Tasks 3 and 4b were reviewed. One fault was found and fixed: an import whose answer was
  lost claimed that nothing was saved. Browser tests at 1440 and 390 wide pass, axe finds nothing on
  any screen, and the screens match `design/` apart from the parts of later phases.
- The mockup of the client quote describes each service. The app has no field for that yet; the
  owner has been asked.
- Phase 3: choosing a vendor saves at once and the bar below shows the event's new price, instead of
  the mockup's "Use Green Fork Kitchen" button, because several vendors can be chosen.
- Without settings the web app opens as a preview instead of showing an error.

**Missing:** `.superpowers/` was not copied to the new computer. It holds the list of 13 web fixes,
the review reports and the design notes for Phases 3 and 4. Copy it from the handoff zip.

Nothing has been tried with a real Gemini key. Add one to `backend/.env` and run
`uv run python -m evals.quotes.run` in `backend/`.

## Next steps

**Phase 1**
1. When `.superpowers/` is back, compare the fixes with `phase-review-fixes.md` and its report.

**Phase 2**
1. When `.superpowers/` is back, go through `web-fix-round.md`. Some items may already be fixed.

**Phase 3**
1. Run the evaluation with a real key, and adjust `app/ai/prompts.py` if it finds mistakes.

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

Reading vendor quotes needs a Gemini key and the worker (`docs/setup.md`). Put keys in the env files, never in chat or git.

## Tell the owner at the final review

- With a visible planning fee, a client can work out the total vendor cost.
- Inline scripts are still allowed by the content security policy. Revisit before going online.
- There is no "forgot password" email, and creating accounts is not limited. Settle both before
  going online.
- Google may use data sent to the free Gemini tier, so use sample data only.
- The price page can overwrite a change made elsewhere in the moment between its check and its save.
  If one vendor quote is edited in two tabs, the last save wins.
- The suggested "charged" amount for a finished event includes tax.
