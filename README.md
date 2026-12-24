# Event Planner Copilot

A web app for event planners: keep past events, price a new one from them, save the price you
offered the client, and follow the event from first inquiry to completion.

The API and the web app's screens work today. Browser tests for the web app are still to come.

## What works today

All of this is in the API and the web app:

- Login with Supabase tokens, and one private workspace per login
- Events with stages, from inquiry to completion or cancellation
- A starting checklist for every event, plus your own tasks
- Past events, added one at a time or imported from a CSV file that
  skips events you already have, and corrected later
- A suggested price built from similar past events, with your own amounts taking priority
- Markup, flat fee or percent fee, and client tax
- Numbered client quotes that never change once saved, with a client-safe view for printing

Not built yet: vendor quote upload and comparison, contract search and the assistant.

## Quick start

You need [uv](https://docs.astral.sh/uv/) and a running Postgres server.

```sh
cd backend
uv sync
cp .env.example .env
createdb event_planner
createdb event_planner_test
uv run alembic upgrade head
uv run uvicorn app.main:create_app --factory --reload
```

The API listens on port 8000. `/health` reports that the process is up, `/ready` that it can
reach the database, and `/docs` shows the interactive API reference.

To see the app with sample data and no accounts, run `npm ci` and then `npm run demo` in `frontend/`.

The values in `.env.example` are enough to start the API and run the tests. To call a signed-in
endpoint yourself you need a free Supabase project; see [Setup](docs/setup.md#supabase-keys).

## Commands

Run these in `backend/`.

| Command | What it does |
|---|---|
| `uv run uvicorn app.main:create_app --factory --reload` | Start the API |
| `uv run alembic upgrade head` | Apply database migrations |
| `uv run pytest` | Run the tests |
| `uv run ruff check .` | Lint |
| `uv run ruff format .` | Format |
| `uv run python scripts/check_file_length.py` | Fail on source files over 300 lines |
| `uv run python tests/load/run.py` | Measure response times with 50 users |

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

- [Setup](docs/setup.md): tools, settings, Supabase, running
- [Architecture](docs/architecture.md): how a request flows, the data model, the pricing rules
- [API](docs/api.md): every endpoint with examples
- [Testing](docs/testing.md): tests, the load test and its results
- [Design](docs/superpowers/specs/2026-12-24-event-planner-design.md): what the product will be
