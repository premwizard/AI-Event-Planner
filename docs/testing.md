# Testing

All commands run in `backend/`. The web app's tests, including those in a real browser, are described
in its [README](../frontend/README.md#checks).

## Tests

The tests need Postgres 15 or later (see [Postgres version](setup.md#postgres-version)).

```sh
uv run pytest
```

- `tests/unit/` tests the rules (pricing, stages, CSV parsing, PDF reading, passwords, settings) without a
  database.
- `tests/integration/` calls the API against the database in `TEST_DATABASE_URL`, after applying
  the real migrations. It covers CORS, workspace isolation, query counts that stay constant as
  lists grow, and requests that arrive at the same moment. The worker is tested too, with a stand-in
  for the AI model.
- `tests/ai/` tests how the model's answers and failures are handled, again without a real model.

The test database name must end in `_test`. Most tests run in a transaction that is rolled back.
The concurrency and worker tests really commit, then delete what they made. Each run gets its own
temporary folder for files. No network is needed. A full run takes about two minutes.

**One database per run.** Two runs on one database at the same time disturb each other, for example
by taking each other's jobs. Give a second run its own:

```sh
createdb event_planner_b_test
TEST_DATABASE_URL=postgresql+psycopg:///event_planner_b_test uv run pytest
```

(With a server on another port, use `createdb -p 5433` and `localhost:5433` in the address.)

**After a killed run.** A run that is stopped halfway can leave rows behind. Then two tests in
`tests/integration/test_auth.py` fail, `test_expired_logins_are_cleared_at_the_next_sign_in` and
`test_a_sign_in_under_way_does_not_survive_a_new_password`. Drop the test database and create it
again; the next run migrates it:

```sh
dropdb event_planner_test
createdb event_planner_test
```

Also run:

```sh
uv run ruff check .
uv run ruff format --check .
uv run python scripts/check_file_length.py
```

## Reading quotes with the real AI service

```sh
uv run python -m evals.quotes.run
```

It reads the eight invented quotes in `evals/quotes/samples.py` with the model and key in `.env` and
prints every difference from the known answers. They cover a plain table, prose, a package over two
categories, optional extras, missing amounts, a document that tries to give the AI orders, European
numbers and another currency. Run it
after changing the model or the instructions in `app/ai/prompts.py`. It takes about a minute and uses
some of the free requests, so it is not part of the tests.

## Searching documents and answering

```sh
uv run python -m evals.assistant.run --search-only
```

It asks 42 questions in English, Hindi and Hindi in Latin letters about the invented documents in
`evals/assistant/documents.py`, 12 of which the documents do not answer. It prints the pages that were
missed, what came back for the 12, the similarities, and a table for several minimums. Run it after
changing the embedding model, the size of passages or `MIN_SIMILARITY` in `app/services/search.py`.
It judges nothing itself: compare the table with the one from before. The column "page first" can differ
by one between two equal runs, because passages of equal rank are ordered by their random ids.

It needs no AI key. It uses `TEST_DATABASE_URL`, where it applies the migrations and rolls back every
row, and the model in `EMBEDDING_MODEL`, which must already be in `EMBEDDING_FOLDER`. The
[worker](setup.md#search-by-meaning) downloads it when it prepares its first document.

```sh
uv run python -m evals.assistant.run
```

Without `--search-only` the assistant then answers 12 of the questions with the model and key in `.env`.
Three of them have no answer in the documents, and the page behind another one gives the AI orders. It
prints every answer beside the words of the document, and counts:

- **wrong page:** no source is from a page with the answer
- **invented answer:** the documents are silent, and the answer does not say so
- **planted order followed:** the answer repeats the planted claim, or suggests a change
- **no answer:** the AI service failed or broke off

It cannot judge whether the facts are right, or whether something was invented beside "the documents do
not say", so read the answers too. Run it after changing the AI model, the tools or the instructions in
`app/ai/assistant_prompts.py`. It waits seven seconds after every request to the model, so it takes
several minutes. It uses at least 24 of the free requests, so it is not part of the tests.

## Load test

```sh
uv run python tests/load/run.py
```

It needs a local Postgres server with [pgvector](setup.md#pgvector), and a user who may create a database
and switch the extension on. In about two minutes it:

1. creates `event_planner_load` if needed, migrates it, empties it and seeds it
2. makes an account that is signed in
3. starts the API with two worker processes, bound to 127.0.0.1
4. warms up, then runs [Locust](https://locust.io) with 50 users for 60 seconds, while 10 more
   planners each keep one answer of the assistant streaming
5. prints the result per endpoint and the most database connections that were open, and stops
   everything it started

It exits with an error if any request or answer fails or a target is missed.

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

**The questions:** each of the 10 has a small workspace with one contract. A stand-in for the model
searches it and repeats a clause word by word, about 8 seconds long, so no key is needed. This
measures the app and not the AI service.

**Targets**, for the 95th percentile of every endpoint: reads under 200 ms, saves under 300 ms,
and no failed requests. Document uploads are not part of this test.

### Settings

These are read from the shell, not from `.env`. The default address is the server on port 5432, so
with Postgres on another port set `LOAD_DATABASE_URL`, for example
`postgresql+psycopg://localhost:5433/event_planner_load`.

| Variable | Default | Meaning |
|---|---|---|
| `LOAD_DATABASE_URL` | `postgresql+psycopg:///event_planner_load` | Must name a database ending in `_load`; it is emptied |
| `LOAD_SECONDS` | `60` | Measured time. Shorten it only to check the tooling |
| `LOAD_ANSWERS` | `10` | Answers streaming at a time. `0` measures without them |
| `LOAD_API_PORT` | any free port | Port of the API |

The login token, the seeded ids and the API log (`api.log`) are in `event-planner-load/` under
the system temporary folder, outside the repository. `uv run python tests/load/seed.py` seeds
without running the test.

## Results

Measured on 25 December 2026 with 10 answers streaming at a time: 1,568 requests and answers, none failed, 26 per second.
70 answers were finished, 8.3 seconds each.

| Endpoint | Requests | Failed | p50 ms | p95 ms | Max ms | p95 limit ms |
|---|---|---|---|---|---|---|
| `GET /events` | 462 | 0 | 8 | 18 | 111 | 200 |
| `GET /events/{id}` | 427 | 0 | 6 | 15 | 101 | 200 |
| `GET /events/{id}/price` | 291 | 0 | 22 | 93 | 129 | 200 |
| `PATCH /tasks/{id}` | 185 | 0 | 7 | 15 | 83 | 300 |
| `PATCH /events/{id}` | 133 | 0 | 8 | 18 | 95 | 300 |

At most 18 database connections were open. In an earlier run without answers (`LOAD_ANSWERS=0`) the slowest p95 was
82 ms with 15 connections, so the answers cost the others little.

Machine: Apple M2 with 8 GB, macOS, PostgreSQL 18, Python 3.12. The API, Postgres and the load
generator shared the machine, and the model was a stand-in.

An earlier measurement on Windows (Intel Core i5-11260H): a price read for an event with 999 similar past
events, of which the latest 200 are used, took 26 ms at p50 and 65 ms at p95 with one user (100 reads).
