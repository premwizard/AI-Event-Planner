# Setup

All commands run in `backend/`.

## Tools

- [uv](https://docs.astral.sh/uv/), which installs Python 3.12 and the dependencies
- Postgres 15 or later running locally; 18 is recommended, and Phase 4 (search) will need its
  pgvector extension

On Windows, add Postgres's `bin` folder to `PATH` so that `createdb` and `psql` are found, and name
the user in the database addresses: `postgresql+psycopg://postgres:<password>@localhost/event_planner`.
The demo in `frontend/` takes the same kind of address, without `+psycopg`, in `DEMO_DATABASE_URL`;
its database must be named `event_planner_demo`.

## Postgres version

On Postgres 14 `uv run alembic upgrade head` stops, changes nothing, and ends like this:

```
psycopg.errors.SyntaxError: syntax error at or near "("
LINE 21: ...S documents (id, workspace_id) ON DELETE SET NULL (document_...
```

Check your server with `psql -d postgres -c "SHOW server_version"`.

**A second Postgres on a Mac with Homebrew.** An older server can keep running on port 5432. This
starts 18 on port 5433 with its own data folder:

```sh
brew install postgresql@18
PG=/opt/homebrew/opt/postgresql@18/bin   # /usr/local/opt/... on an Intel Mac
$PG/initdb -D ~/postgres18
LC_ALL=en_US.UTF-8 $PG/pg_ctl -D ~/postgres18 -o "-p 5433" -l ~/postgres18.log start
$PG/createdb -p 5433 event_planner
$PG/createdb -p 5433 event_planner_test
```

Stop it with `$PG/pg_ctl -D ~/postgres18 stop`. It does not start by itself after a restart. Then
name the port in `backend/.env`:

```sh
DATABASE_URL=postgresql+psycopg://localhost:5433/event_planner
TEST_DATABASE_URL=postgresql+psycopg://localhost:5433/event_planner_test
```

The demo and the load test have their own settings, `DEMO_DATABASE_URL` (see the
[web app](../frontend/README.md#demo)) and `LOAD_DATABASE_URL` (see [Testing](testing.md#settings)).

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
| `STORAGE_FOLDER` | no | Where uploaded files are kept, default `~/.event-planner/files`. A full path, or one starting with `~/`. The API and the worker need the same one |
| `UPLOADS_PER_HOUR` | no | Uploads and retries for one workspace in a clock hour, default 20 |
| `AI_MODEL` | no | Provider and model that read quotes, such as `google_genai:gemini-3.8-flash` |
| `AI_API_KEY` | no | Key for that provider. Without it quotes are typed in by hand |
| `AI_TIMEOUT_SECONDS` | no | Longest wait for one answer, default 90 |
| `WORKER_JOBS` | no | Documents one worker reads at the same time, default 2 |

## Accounts

People create their own account in the web app. Accounts are kept in the app's database. No email
is sent: an address is not checked, and there is no "forgot password" link. To give someone a new
password, which also signs them out everywhere:

```sh
uv run python -m scripts.set_password planner@example.com
```

A new password needs at least 8 characters, and very common ones are refused.

Sign-ins are limited. The limits have no settings (see
[Architecture](architecture.md#login-and-sign-in-limits)):

- 10 tries for one account from one client in 10 minutes, and 100 from one client in an hour
- 500 an hour for one account from all clients that have not signed in to it before
- a full password queue answers 503 `server_busy` at once

A new password set with the command above also clears the account's counts.

Workspaces made before accounts moved into the app (under the earlier Supabase login) keep their
data, but no account can reach them.

## Migrations

```sh
uv run alembic upgrade head
```

Run this again after getting new code, before starting the API and the worker. The tests apply
migrations to the test database by themselves.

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

Without it uploads are accepted and wait until it runs. Several can run at once.

**Stopping it.** Press Ctrl+C, or send it SIGTERM (`kill PID`). It takes no new work, finishes the
documents it is reading and logs `worker_stopped`. Pressing again changes nothing, so this can take
about as long as `AI_TIMEOUT_SECONDS`. A service manager should wait a little longer than that
before it kills the worker. A killed worker's job is picked up by another worker after about half a
minute.

## Reading quotes with AI

1. Get a free key from [Google AI Studio](https://aistudio.google.com/apikey).
2. Put it in `backend/.env` as `AI_API_KEY`, and never in the code, chat or git.
3. Restart the worker.
4. Check it with eight invented quotes: `uv run python -m evals.quotes.run`.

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

## Behind a proxy

The sign-in limits count by client address, which uvicorn takes from `X-Forwarded-For` only when
the request comes from an address it trusts: by default `127.0.0.1` and `::1`.

- Proxy on the same machine: nothing to set, as long as it sends `X-Forwarded-For`.
- Proxy elsewhere: start the API with `--forwarded-allow-ips` and the proxy's address, or set
  `FORWARDED_ALLOW_IPS` in the shell (not in `.env`):

```sh
uv run uvicorn app.main:create_app --factory --forwarded-allow-ips 10.0.0.5
```

Without this, all planners count as one client and share its limits, such as 100 sign-in tries an
hour. Use `*` only if nothing but the proxy can reach the API, or anyone can invent addresses.

## Before going online

The app is built to run on the owner's computer. Settle these first:

- There is no "forgot password" email. Only the command under [Accounts](#accounts) resets one.
- Creating accounts has no hourly limit, and sign-up shows whether an address has an account.
- A large attack from many addresses needs protection in front of the API. It can fill the
  password queue, so that planners get `server_busy` and have to try again.
- The web app's content security policy allows inline scripts, and the login token is stored where
  scripts on the page can read it.
- An owner on a network they have not signed in from before, or just after a password reset, can be
  kept out during a large attack on their account.
- On the free Gemini tier Google may use what is sent. Send sample data only.
