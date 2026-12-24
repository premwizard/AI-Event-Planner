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
| `AUTH_ISSUER` | yes | Issuer of login tokens |
| `AUTH_JWKS_URL` | yes | Address of the public keys that verify login tokens |
| `AUTH_AUDIENCE` | no | Expected token audience, default `authenticated` |
| `DB_POOL_SIZE` | no | Connections kept open per API process, default 10 |
| `DB_MAX_OVERFLOW` | no | Extra connections allowed under load, default 5 |
| `DB_POOL_TIMEOUT_SECONDS` | no | Seconds a request waits for a free database connection, default 5 |
| `STATEMENT_TIMEOUT_MS` | no | Longest a single database statement may run, default 5000 |

## Supabase keys

The API checks Supabase login tokens sent as `Authorization: Bearer <token>`. The placeholders
in `.env.example` are enough to start the API and run the tests, which sign their own tokens.
Calling a signed-in endpoint by hand needs a real project.

For real values, create a free project at [supabase.com](https://supabase.com) and take the
project reference from its URL:

- `AUTH_ISSUER`: `https://<project-ref>.supabase.co/auth/v1`
- `AUTH_JWKS_URL`: the issuer followed by `/.well-known/jwks.json`

The project must sign tokens with an asymmetric key (ES256 or RS256), set under its JWT signing
keys. No secret key is needed, because tokens are checked with the public keys.

The API caches those keys. After five minutes it refreshes them in the background, and it asks
the key service no more than once every 30 seconds (5 seconds after a failure). A newly rotated
key can therefore take up to 30 seconds to be accepted.

**Removing a key is not immediate.** A signing key removed in Supabase can still be accepted
until the API completes its next key refresh, for up to one hour. Restarting the API clears it
immediately. Restart it after removing a key that may have leaked.

If the service cannot be reached, cached keys keep working for at most one hour after the last
successful fetch. After that, and for any token that needs a key not yet cached, the API answers
503 `login_unavailable`. Each failed refresh is logged with the type of the error.

`AUTH_JWKS_URL` must use `https`. Plain `http` is accepted only for `localhost`, `127.0.0.1` and
hosts ending in `.test`.

To keep the app database on Supabase instead of locally, set `DATABASE_URL` to the connection
string from the project's Connect panel. The transaction pooler is supported.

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

## More than one process

```sh
uv run uvicorn app.main:create_app --factory --workers 2
```

Each process has its own connection pool, so Postgres must accept
`processes x (DB_POOL_SIZE + DB_MAX_OVERFLOW)` connections: 30 for two processes with the
defaults.
