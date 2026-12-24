# Testing

All commands run in `backend/`.

## Tests

```sh
uv run pytest
```

- `tests/unit/` tests the rules (pricing, stages, CSV parsing, PDF reading, keys, settings) without a
  database.
- `tests/integration/` calls the API against the database in `TEST_DATABASE_URL`, after applying
  the real migrations. It covers CORS, workspace isolation, query counts that stay constant as
  lists grow, and requests that arrive at the same moment.

The test database name must end in `_test`. Most tests run in a transaction that is rolled back.
The concurrency tests really commit, then delete what they made. Tokens are signed with a key
generated for the run, and no network or Supabase project is needed.

Also run:

```sh
uv run ruff check .
uv run ruff format --check .
uv run python scripts/check_file_length.py
```

## Load test

```sh
uv run python tests/load/run.py
```

It needs a local Postgres server and nothing else. In about two minutes it:

1. creates `event_planner_load` if needed, migrates it, empties it and seeds it
2. makes a signing key, and serves its public half from a small local key server, so the API
   checks tokens exactly as it does in production
3. starts the API with two worker processes, bound to 127.0.0.1
4. warms up, then runs [Locust](https://locust.io) with 50 users for 60 seconds
5. prints the result per endpoint and stops everything it started

It exits with an error if any request fails or a target is missed.

**The data:** one workspace with 1,000 events (about 60 percent completed with costs, 35 percent
active and 5 percent cancelled, mostly weddings), and four other workspaces with 500 events each.

**The users:** all 50 work in the 1,000-event workspace. Each waits 1 to 3 seconds between
requests, as a planner reading the screen would, which gives about 25 requests per second.

| Share | Request |
|---|---|
| 30% | `GET /events`, sometimes filtered by stage |
| 30% | `GET /events/{id}` |
| 20% | `GET /events/{id}/price` |
| 12% | `PATCH /tasks/{id}` |
| 8% | `PATCH /events/{id}` |

**Targets**, for the 95th percentile of every endpoint: reads under 200 ms, saves under 300 ms,
and no failed requests. The upload target in the design belongs to document uploads, which are
not built yet.

### Settings

These are read from the shell, not from `.env`.

| Variable | Default | Meaning |
|---|---|---|
| `LOAD_DATABASE_URL` | `postgresql+psycopg:///event_planner_load` | Must name a database ending in `_load`; it is emptied |
| `LOAD_SECONDS` | `60` | Measured time. Shorten it only to check the tooling |
| `LOAD_API_PORT` | any free port | Port of the API |
| `LOAD_KEYS_PORT` | any free port | Port of the key server |

The private key, the seeded ids and the API log (`api.log`) are in `event-planner-load/` under
the system temporary folder, outside the repository. `uv run python tests/load/seed.py` seeds
without running the test.

## Results

Measured on 24 December 2026: 1,466 requests, none failed, 25 requests per second.

| Endpoint | Requests | Failed | p50 ms | p95 ms | Max ms | p95 limit ms |
|---|---|---|---|---|---|---|
| `GET /events` | 416 | 0 | 7 | 12 | 49 | 200 |
| `GET /events/{id}` | 452 | 0 | 6 | 11 | 62 | 200 |
| `GET /events/{id}/price` | 289 | 0 | 28 | 70 | 107 | 200 |
| `PATCH /tasks/{id}` | 180 | 0 | 8 | 25 | 49 | 300 |
| `PATCH /events/{id}` | 129 | 0 | 7 | 14 | 35 | 300 |

Machine: Intel Core i5-11260H, Windows 11, PostgreSQL 18, Python 3.12. The API, Postgres and the
load generator shared the machine.

A price read for an event with 999 similar past events, of which the latest 200 are used, took
26 ms at p50 and 65 ms at p95 with one user (100 reads).
