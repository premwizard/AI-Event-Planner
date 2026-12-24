# Event Planner Copilot

A web app for event planners: keep past events, price a new one from them, save the price you
offered the client, compare what vendors quote, ask questions about your contracts, and follow the
event from first inquiry to completion.

## What works today

All of this is in the API and the web app:

- Accounts with email and password, and one private workspace per account
- Events with stages, from inquiry to completion or cancellation
- A starting checklist for every event, plus your own tasks
- Past events, added one at a time or imported from a CSV file that
  skips events you already have, and corrected later
- A suggested price built from similar past events, with your own amounts taking priority
- Markup, flat fee or percent fee, and client tax
- Numbered client quotes that never change once saved, with a client-safe view for printing
- Vendor quotes from a PDF, pasted text or typing. AI fills in a draft with the place in the
  document each amount came from, and nothing counts before you have checked it
- Quotes for the same service side by side, with what is missing, what is paid twice and what
  similar past events cost. The vendors you choose go into the event's price
- A note of any PDF page that is a picture and was not read, and no mixing of currencies
- Contracts and notes that can be searched by meaning, in English and Hindi
- An assistant beside each event. It answers from your documents, prices and quotes and shows the
  passage and page behind an answer. It can suggest a task, a message or a vendor, and nothing is
  saved until you approve it. It never sends a message

## Quick start

You need [uv](https://docs.astral.sh/uv/) and a running Postgres server, version 15 or later
(18 recommended), with the [pgvector](https://github.com/pgvector/pgvector) extension; see
[Setup](docs/setup.md). On a Mac that still runs 14, see
[Postgres version](docs/setup.md#postgres-version) first.

```sh
cd backend
uv sync
cp .env.example .env
createdb event_planner
createdb event_planner_test
uv run alembic upgrade head
uv run uvicorn app.main:create_app --factory --reload
```

In a second terminal, also in `backend/`, start the worker, which reads uploaded documents:

```sh
uv run python -m app.jobs.worker
```

The API listens on port 8000. `/health` reports that the process is up, `/ready` that it can
reach the database, and `/docs` shows the interactive API reference.

To see the app with sample data and ready-made accounts, run `npm ci` and then `npm run demo` in
`frontend/`. This needs Node.js 22 or newer (see its [README](frontend/README.md#demo)).

The values in `.env.example` are enough to start the API and run the tests. No outside account or
key is needed. With a free Gemini key the worker also fills in vendor quotes and the assistant answers
questions; without one the assistant's field searches your documents. See
[Reading quotes with AI](docs/setup.md#reading-quotes-with-ai).

## Commands

Run these in `backend/`.

| Command | What it does |
|---|---|
| `uv run uvicorn app.main:create_app --factory --reload` | Start the API |
| `uv run python -m app.jobs.worker` | Start the worker that reads documents |
| `uv run python -m app.jobs.reindex` | Prepare older documents for search |
| `uv run python -m scripts.set_password EMAIL` | Give an account a new password |
| `uv run alembic upgrade head` | Apply database migrations |
| `uv run pytest` | Run the tests |
| `uv run ruff check .` | Lint |
| `uv run ruff format .` | Format |
| `uv run python scripts/check_file_length.py` | Fail on source files over 300 lines |
| `uv run python tests/load/run.py` | Measure response times with 50 users and 10 answers |
| `uv run python -m evals.quotes.run` | Check the AI's reading of eight sample quotes; needs a key |
| `uv run python -m evals.assistant.run` | Check the assistant's answers; needs a key. With `--search-only` it checks the search and needs none |

## Structure

```
event-planner/
  backend/
    app/
      main.py       application factory, CORS and request size limits
      core/         settings, database, errors, logging, login, paging
      models/       database tables
      schemas/      request and response shapes
      services/     business rules and queries
      routers/      HTTP endpoints
      jobs/         the queue and the worker that reads documents
      ai/           the AI model, its instructions, search by meaning and the assistant's steps
      mcp_server/   the tools the assistant may use
    evals/          sample quotes and questions with known answers, for the real AI service
    migrations/     Alembic migrations
    scripts/        repository checks
    tests/
      unit/         rules tested without a database
      integration/  the API against a real Postgres
      load/         the speed check
  frontend/         web app (Next.js)
  design/           static screen designs for the web app
  docs/             the guides below, the design and the plans
```

## Documentation

- [Setup](docs/setup.md): tools, settings, running, and what to do before going online
- [Architecture](docs/architecture.md): how a request flows, the data model, the pricing rules
- [API](docs/api.md): every endpoint with examples
- [Testing](docs/testing.md): tests, the load test and its results
- [Design](docs/superpowers/specs/2026-12-24-event-planner-design.md): what the product will be
