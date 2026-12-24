# Handoff: Event Planner Copilot

State on 25 December 2026. All five phases are built and reviewed. The owner's review is next.

To continue, open this folder in Claude Code and send:

> Read HANDOFF.md and continue from "Next steps". Follow the owner's rules in it.

## What this is

A SaaS for event planners: build a price from vendor costs and similar past events, produce a printable client quote, and
follow an event to completion. Vendor quotes are read with AI and compared. Contracts and notes can be searched, and an
assistant answers with its sources and asks for approval before it saves anything.

Stack: Python 3.12, FastAPI, SQLAlchemy, Postgres; Next.js 16, React 19, Tailwind 4; LangChain, LangGraph, MCP; login built
into the API; Gemini free tier. Everything must be free to use.

## Owner's rules

- Go through all phases without stopping. Send a short note when each phase is complete. The owner reviews at the end,
  after a final check of the whole project.
- Save time and tokens (asked for on 25 December): work directly, at most one agent for a large separate piece, one review
  per feature, and the full test suites once at the end. After a usage limit, continue without asking.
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
| 4. Search, MCP and assistant | Complete, reviewed. Never tried with a real Gemini key |
| 5. Load test, sample data, docs, final check | Complete |

Last full run, 25 December: 2,440 backend tests, 624 web tests and 24 browser tests pass. The load test meets its targets
with 50 users and 10 answers at a time ([results](docs/testing.md)).

- On 25 December the owner found the interface hard to navigate. Every event page now has one menu (`event-nav.tsx`), both
  lists have a find field, and the lists, price page and assistant say what they show. The mockups in `design/` are older than
  this; `design/direction.md` is up to date. The find fields search only the events already loaded.
- Accounts are in the app's own database. Supabase is no longer used; notes that mention it are out of date.
- Files are stored in a local folder (`STORAGE_FOLDER`).
- Postgres 15 or newer is required. Searching documents needs the pgvector extension; Postgres 18 was tested.
- `backend/.env` needs `EMBEDDING_MODEL`; copy the line from `.env.example`.
- After an update, run `uv run alembic upgrade head`, then `uv run python -m app.jobs.reindex` once for documents uploaded
  before search existed. Quotes read before 24 December, 22:45 should be read again, because the
  currency rules changed.

## Left on the owner's Mac

The daily database was set up on 25 December: Postgres 18 with pgvector on port 5433, data in `~/postgres18`, log in
`~/postgres18.log`. `backend/.env` points at it and has `EMBEDDING_MODEL`. It does not start by itself after a restart:

```sh
LC_ALL=en_US.UTF-8 /opt/homebrew/opt/postgresql@18/bin/pg_ctl -D ~/postgres18 -o "-p 5433" -l ~/postgres18.log start
```

To start the demo, run this in `frontend/`:

```sh
PATH=/opt/homebrew/opt/postgresql@18/bin:$PATH DEMO_DATABASE_URL=postgresql://localhost:5433/event_planner_demo npm run demo -- --sample-ai
```

Homebrew's own `postgresql@18` service shows an error because it wants port 5432 too. It holds other databases; leave it.

The daily Postgres 14 on port 5432 still has `event_planner_test`, `event_planner_t4_test`, `event_planner_t5_test`,
`event_planner_t7_test`, `event_planner_load` and `event_planner_demo` from 24 December. `backend/.env` no longer uses them, so
the owner can drop them. That server also holds other projects' databases.

## Next steps

Nothing is half finished. Start a new session for each new feature.

1. **The owner looks at the app** (demo, below) and decides on the list at the end of this file.
2. **Try a real Gemini key.** Put it in `backend/.env` and run in `backend/`: `uv run python -m evals.quotes.run` and
   `uv run python -m evals.assistant.run`. Each takes several minutes on the free tier.
3. **The owner commits the work.**
4. The property manager assistant is a product of its own in `property-manager/`, beside this folder. It has its own
   `HANDOFF.md`; continue it from there. An assistant for local businesses follows.

## Where things are

| Path | Contents |
|---|---|
| `docs/superpowers/specs/` | Approved design |
| `docs/superpowers/plans/` | One plan per phase |
| `design/` | Mockups and design direction |
| `.superpowers/sdd/2026-12-24-backend-foundation-and-pricing/` | Phase 1 log, rules, reports, `phase-review-fixes.md` and its report |
| `.superpowers/sdd/phase-2/` | Phase 2 log, rules, reports, `web-fix-round.md`, `demo-stack.md` |
| `.superpowers/sdd/phase-3/`, `phase-4/`, `phase-5/` | Logs, rules (`resume-rules.md`), reviews and reports |

`.superpowers/` is a hidden folder and is ignored by git. It is in the handoff zip but not in a clone. Decisions are the
lines starting with "Ruling" in each `progress.md`. Some notes mention paths on the old computer; ignore those.

## Set up a computer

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
`demo-password`. Add `-- --sample-ai` to try quote reading and the assistant without a key. Details are in
[frontend/README.md](frontend/README.md#demo).

Reading vendor quotes and the assistant need a Gemini key; reading any document also needs the worker (`docs/setup.md`). Put keys in the env files, never in chat or git.

## Tell the owner at the final review

**Before going online**
- There is no "forgot password" email. Creating accounts has no hourly limit and shows whether an address has one.
- Large attacks need protection in front of the app. During one, an owner on a new network can be locked out.
- Behind a proxy, uvicorn needs `--forwarded-allow-ips`. Inline scripts are still allowed by the content security policy.
- `/docs` and `/openapi.json` can be read without signing in.
- Dependencies were checked on 25 December. Only Pillow has a known problem (CVE-2026-137940, no fixed release yet), in a part
  the app does not use. Check again before going online.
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

**Search and assistant**
- Search shows the closest passages even when none answers the question (10 of 12 such questions in a test). The right page
  was found for 27 of 30 questions that have an answer.
- The assistant can only suggest changes, but its text could still claim that something was approved.
- Messages for clients are told to leave out costs and markup. No real model has been tried on this.
- An answer keeps its words after the document it came from is deleted.
- If an answer is lost, that event takes no new question for up to three minutes.
- The search model uses 0.7 to 1.1 GB in the API and again in the worker while busy, about 160 MB after 10 idle minutes.
- An offer's last day ends by UTC, up to 5.5 hours late in India.

**Other**
- Workspaces made under the old Supabase login can't be reached by new accounts.
- 12 test cases were changed to the new currency rule with the owner's approval (24 December).
- Two test runs used the test database address in `backend/.env` by mistake. Its name must end in `_test`, so app data was safe.
- Phase 4 adds a small Documents screen that has no mockup.
- Not tested: a real Gemini key, a real scanned PDF, Safari, Firefox, a screen reader, Windows or Linux after
  the last fixes, Docker, and running behind a proxy.
