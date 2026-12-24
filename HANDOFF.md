# Handoff: Event Planner Copilot

State on 24 December 2026, late evening. Phases 1 to 3 are built and reviewed; Phase 4 is next.

To continue, open this folder in Claude Code and send:

> Read HANDOFF.md and continue the build from "Next steps". Follow the owner's rules in it.

## What this is

A SaaS for event planners: build a price from vendor costs and similar past events, produce a printable client quote, and
follow an event to completion. Vendor quotes are read with AI and compared. Coming next (Phase 4): contract search with
sources, and an assistant that asks for approval before changing anything.

Stack: Python 3.12, FastAPI, SQLAlchemy, Postgres; Next.js 16, React 19, Tailwind 4; LangChain, LangGraph, MCP; login built
into the API; Gemini free tier. Everything must be free to use.

## Owner's rules

- Go through all phases without stopping. Send a short note when each phase is complete. The owner reviews at the end,
  after a final check of the whole project.
- Two agents at a time, never on the same files (asked for on 24 December).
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
| 1. Backend and pricing | Complete, reviewed |
| 2. Web app | Complete, reviewed |
| 3. Vendor quotes with AI | Complete, reviewed. Never tried with a real Gemini key |
| 4. Search, MCP and assistant | Being built. State: `.superpowers/sdd/phase-4/progress.md` |
| 5. Load test, sample data, docs, final check | Not planned or started |

- Accounts are in the app's own database. Supabase is no longer used; notes that mention it are out of date.
- Files are stored in a local folder (`STORAGE_FOLDER`).
- Postgres 15 or newer is required. Phase 4 needs Postgres 18 with pgvector.
- After an update, run `uv run alembic upgrade head`. Quotes read before 24 December, 22:45 should be read again, because the
  currency rules changed.
- Nothing has been tried with a real Gemini key. Add one to `backend/.env` and run `uv run python -m evals.quotes.run`
  in `backend/`.

## Next steps

1. **Phase 4:** follow `docs/superpowers/plans/2026-12-24-search-and-assistant.md`, Tasks 1 to 10 in order, each with a review.
   Read `.superpowers/sdd/phase-4/progress.md` first.
2. **Phase 5:** write the plan, then the full load test, sample data, docs and the final check.
3. **Final check** of the whole project, with the list at the end of this file.

## Where things are

| Path | Contents |
|---|---|
| `docs/superpowers/specs/` | Approved design |
| `docs/superpowers/plans/` | One plan per phase |
| `design/` | Mockups and design direction |
| `.superpowers/sdd/2026-12-24-backend-foundation-and-pricing/` | Phase 1 log, rules, reports, `phase-review-fixes.md` and its report |
| `.superpowers/sdd/phase-2/` | Phase 2 log, rules, reports, `web-fix-round.md`, `demo-stack.md` |
| `.superpowers/sdd/phase-3/`, `phase-4/` | Logs, rules (`resume-rules.md`), reviews and reports |

`.superpowers/` is a hidden folder and is ignored by git. It is in the handoff zip but not in a clone. Decisions are the
lines starting with "Ruling" in each `progress.md`. Some notes mention paths on the old computer; ignore those.

## Set up the new computer

Install Node 24, [uv](https://docs.astral.sh/uv/) and Postgres 18 with pgvector. Avoid
a folder name that ends in a space.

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

**Before going online**
- There is no "forgot password" email. Creating accounts has no hourly limit and shows whether an address has one.
- Large attacks need protection in front of the app. During one, an owner on a new network can be locked out.
- Behind a proxy, uvicorn needs `--forwarded-allow-ips`. Inline scripts are still allowed by the content security policy.
- Google may use what is sent to the free Gemini tier, so use sample data only.

**Prices**
- A quote in another currency can be saved but not chosen until its currency is changed.
- If neither the quote nor the AI names a currency, the quote counts as the workspace's. The same happens with a shared sign ("Rs"
  from Colombo) or an unlisted one (Kč, 円, บาท) when the AI is silent or wrong. The form shows the currency before confirming.
- Some tax phrases for only part of a price ("GST included with food") can pass as "tax included".
- With a visible planning fee, a client can work out the total vendor cost.
- The suggested "charged" amount for a finished event includes tax.
- The price page can overwrite a change made elsewhere in the moment between its check and its save.

**Reading PDFs**
- Table rows can break when words are tilted by more than 2 degrees. Futura and Optima can split a number; it is then flagged.
- A very dense 100-page file takes about 14 of the 20 seconds allowed.

**Quote screens**
- Signing out while a quote is saving loses the draft if that save fails.
- A failed save shows only when the form is opened again.
- After a lost reply, typing a different quote over the returned one changes the saved one.

**Other**
- Workspaces made under the old Supabase login can't be reached by new accounts.
- 12 test cases were changed to the new currency rule with the owner's approval (24 December).
- One test run used the test database address in `backend/.env` by mistake. Its name must end in `_test`, so app data was safe.
- Phase 4 adds a small Documents screen that has no mockup.
- Not tested: a real Gemini key, a real scanned PDF, Safari, Firefox, a screen reader, and Windows or Linux after the last fixes.
