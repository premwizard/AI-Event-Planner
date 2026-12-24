# Setup

All commands run in `backend/`.

## Tools

- [uv](https://docs.astral.sh/uv/), which installs Python 3.12 and the dependencies
- Postgres running locally

On Windows, add Postgres's `bin` folder to `PATH` so that `createdb` and `psql` are found, and name
the user in the database addresses: `postgresql+psycopg://postgres:<password>@localhost/event_planner`.
The demo in `frontend/` takes the same kind of address, without `+psycopg`, in `DEMO_DATABASE_URL`;
its database must be named `event_planner_demo`.

## Databases

Create one database for the app and one for the tests:

```sh
createdb event_planner
createdb event_planner_test
```

The tests refuse to run against a database whose name does not end in `_test`.

The load test creates a third database, `event_planner_load`, by itself. See
[Testing](testing.md#load-test).

## Environment

Copy the example file and edit it:

```sh
cp .env.example .env
```

`.env` holds secrets and is listed in `.gitignore`. Variables set in the shell override it. The
API does not start if a required value is missing, and the error names the setting.

| Variable | Required | Meaning |
|---|---|---|
| `DATABASE_URL` | yes | App database. `postgresql://` addresses are accepted |
| `TEST_DATABASE_URL` | for tests | Test database, name ending in `_test` |
| `CORS_ORIGINS` | yes | Web origins allowed to call the API, comma separated. No `*` |
| `DB_POOL_SIZE` | no | Connections kept open per API process, default 10 |
| `DB_MAX_OVERFLOW` | no | Extra connections allowed under load, default 5 |
| `DB_POOL_TIMEOUT_SECONDS` | no | Seconds a request waits for a free database connection, default 5 |
| `STATEMENT_TIMEOUT_MS` | no | Longest a single database statement may run, default 5000 |
| `STORAGE_FOLDER` | no | Where uploaded files are kept, default `.event-planner/files` in your home folder. The API and the worker need the same one |
| `UPLOADS_PER_HOUR` | no | Documents one workspace may upload or try again in an hour, default 20 |
| `AI_MODEL` | no | Provider and model that read quotes, such as `google_genai:gemini-3.8-flash` |
| `AI_API_KEY` | no | Key for that provider. Without it quotes are typed in by hand |
| `AI_TIMEOUT_SECONDS` | no | Longest wait for one answer, default 90 |
| `WORKER_JOBS` | no | Documents one worker reads at the same time, default 2 |

## Accounts

People create their own account in the web app. Accounts are kept in the app's database, so there
is nothing else to set up. No email is sent: an address is not checked, and there is no "forgot
password" link. To give someone a new password, which also signs them out everywhere:

```sh
uv run python -m scripts.set_password planner@example.com
```

## Migrations

```sh
uv run alembic upgrade head
```

The tests apply migrations to the test database by themselves.

## Run

```sh
uv run uvicorn app.main:create_app --factory --reload
```

On Windows, starting a single process without `--reload` also needs
`--loop app.core.event_loop:new_event_loop`, because the default event loop does not work with the
Postgres driver.

The API listens on port 8000. Check it from another terminal:

```sh
curl http://localhost:8000/ready
```

`{"status":"ok"}` means the API is up and can reach the database. The interactive reference is
at `http://localhost:8000/docs`, and [API](api.md) lists every endpoint with examples.

## Worker

Uploaded documents are read by a separate process, so a slow one never holds up the API. Start it in
its own terminal:

```sh
uv run python -m app.jobs.worker
```

Without it uploads are accepted and wait until it runs. Several can run at once. A document that was
being read when a worker stopped is picked up again by itself.

## Reading quotes with AI

1. Get a free key from [Google AI Studio](https://aistudio.google.com/apikey).
2. Put it in `backend/.env` as `AI_API_KEY`, and never in the code, chat or git.
3. Restart the worker.
4. Check it with six invented quotes: `uv run python -m evals.quotes.run`.

> [!WARNING]
> Google may use what is sent on the free tier to improve its products. Upload sample quotes only,
> not those of real vendors or clients.

The free tier allows a limited number of requests. When it runs out, the worker waits and tries again
several times, and the planner can type the quote in at any time.

## More than one process

```sh
uv run uvicorn app.main:create_app --factory --workers 2
```

Each process has its own connection pool, so Postgres must accept
`processes x (DB_POOL_SIZE + DB_MAX_OVERFLOW)` connections: 30 for two processes with the
defaults. Each worker needs a few more.
