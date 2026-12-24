# Architecture

One FastAPI application, one worker and one Postgres database, which also holds the accounts and the
job queue. Neither keeps data in memory, so more copies can run side by side.

```
browser or client  ->  API (FastAPI)  ->  Postgres  <-  worker  ->  AI service
                           |                             |
                           +------  uploaded files  -----+
```

## Request flow

What happens to `GET /events/{id}/price`:

1. **CORS** (`app/main.py`). Only the origins in `CORS_ORIGINS` get the headers a browser needs.
   It is outermost, so error replies carry them too.
2. **Request context** (`app/core/logging.py`). Gives the request an id, returns it as
   `x-request-id`, writes one JSON log line with the status and duration, and turns a crash
   into the standard 500 reply.
3. **Body limit** (`app/core/body_limit.py`). Refuses oversized bodies before anything is
   stored, ahead of the login check.
4. **Router** (`app/routers/pricing.py`). Validates the path, query and body.
5. **Login** (`app/routers/dependencies.py`). Looks up the bearer token and finds the caller's
   workspace.
6. **Service** (`app/services/price_builder.py`). Loads the event and similar past events, then
   calls the calculation in `app/services/pricing.py`, which knows nothing about the web or the
   database.
7. **Schema** (`app/schemas/pricing.py`). Shapes the reply, with money as two-decimal strings.

## Folders in `backend/app/`

| Folder | Holds | Rule |
|---|---|---|
| `core/` | settings, database, errors, logging, login, paging, body limit | shared by every feature |
| `models/` | SQLAlchemy tables | no business rules |
| `schemas/` | request and response shapes, input validation | what the outside world sees |
| `services/` | business rules and queries | filter on the workspace; commit here |
| `routers/` | endpoints | HTTP only |
| `jobs/` | the queue, the jobs and the worker | a job may run twice, so it must be safe to repeat |
| `ai/` | the model, its instructions and the shape of its answer | returns what was read; decides nothing |

## Data model

Every table has a UUID `id` and a `created_at`.

| Table | One row is | Main columns |
|---|---|---|
| `users` | someone who can sign in | email, password hash, failed tries |
| `login_sessions` | one signed-in browser | user, token hash, expiry |
| `workspaces` | one planner's business | owner, name, currency, default charge, yearly increase, client tax rate |
| `events` | an event, upcoming or past | name, client, type, guests, date, stage, needed categories, charge, amount charged |
| `event_costs` | what one category really cost | event, category, amount |
| `event_tasks` | one thing to do | event, stage, title, due date, done |
| `price_overrides` | an amount the planner typed in | event, category, amount |
| `client_quotes` | a price as offered | event, version, total, snapshot (JSON) |
| `documents` | an uploaded file | event, kind, file name, storage key, status, failure |
| `document_pages` | the text of one page | document, number, text |
| `vendor_quotes` | what a vendor asks | event, document, vendor, status, selected, total, tax, deposit, end of offer |
| `vendor_quote_items` | one line of a vendor quote | quote, category, service, description, amount, source |

- A past event is an ordinary event in the `completed` stage, so pricing learns from imported
  events and from events finished in the app alike.
- Categories: venue, catering, photography, decor, music, other.
- Stages: inquiry, quoted, booked, planning, event_week, completed, cancelled.
- Money is `Numeric(12, 2)` in Postgres and `Decimal` in Python.

### Stages

A planner moves freely among inquiry, quoted, booked, planning and event_week, and may cancel
from any of them. Completing has its own endpoint because it needs the real costs. Completed and
cancelled are final: the event, its tasks and its price can no longer change. The reply to a
stage change says how many tasks were left unfinished in the previous stage; they do not block
the move.

## Pricing rules

**Which past events are used:** completed events in the same workspace, of the same type, with a
guest count within 30 percent of the new one (the margin is rounded down to whole guests). The
event itself is excluded, and only the 200 latest by event date are read.

**Each needed category takes the first that exists:**

1. an amount the planner typed in (`override`)
2. a selected vendor quote (`selected_quote`, reserved: vendor quotes are not built yet)
3. the median of the matching past costs (`past_events`)
4. nothing (`missing`)

**Adjusting a past cost:**

- Catering is per guest: `past cost / past guests * new guests`. Other categories are used as
  they are.
- Then the workspace's yearly increase is compounded once for each calendar year between the
  two event dates. A past event dated later than the new one is not discounted.

A category estimated from fewer than 3 events is marked `low_confidence`. `low` and `high` are
the smallest and largest adjusted amounts.

**Totals:**

- If any category is missing, every total is `null`, so a price is never silently too low.
- `cost` is the sum of the rounded lines, so it adds up on screen.
- The charge: `markup` gives `subtotal = cost * (1 + value / 100)` and no separate fee.
  `flat_fee` adds the value as a fee. `percent_fee` adds `cost * value / 100` as a fee.
- `tax = subtotal * client tax rate / 100`, and `total = subtotal + tax`.
- Rounding is to two places, halves away from zero.

### Worked example

A wedding for 150 guests on 2027-03-20 needs venue and catering. The yearly increase is 6
percent, the markup 20 percent and client tax 18 percent. Three past weddings are within 30
percent of 150 guests (105 to 195):

| Past event | Date | Guests | Venue | Catering |
|---|---|---|---|---|
| Sharma | 2025-02-10 | 120 | 100000 | 240000 |
| Iyer | 2025-11-22 | 160 | 120000 | 352000 |
| Khan | 2026-01-18 | 180 | 150000 | 378000 |

The 2025 events are 2 years back (`1.06 x 1.06 = 1.1236`), the 2026 one is 1 year back (`1.06`).

| Past event | Venue adjusted | Catering adjusted |
|---|---|---|
| Sharma | 100000 x 1.1236 = 112360 | 240000 / 120 x 150 x 1.1236 = 337080 |
| Iyer | 120000 x 1.1236 = 134832 | 352000 / 160 x 150 x 1.1236 = 370788 |
| Khan | 150000 x 1.06 = 159000 | 378000 / 180 x 150 x 1.06 = 333900 |
| **Median** | **134832** | **337080** |

```
cost     = 134832.00 + 337080.00 = 471912.00
subtotal = 471912.00 x 1.20      = 566294.40
tax      = 566294.40 x 0.18      = 101932.99
total                            = 668227.39
```

The [API examples](api.md#price-and-client-quotes) show this same event.

### Client quotes

Saving a quote stores a numbered snapshot of everything behind the price. Later changes to the
event, the workspace or past events do not alter it. The print view is built from the snapshot
field by field and never includes vendor costs or the markup. With a flat or percent fee the fee
is shown, so a client can work out the total vendor cost as `total - tax - planning_fee`; a
markup shows no fee.

## Vendor quotes

1. The API checks the file's type and size, stores it, and saves the document and its job in one
   transaction, so no file is left that nobody will read.
2. The worker takes the text out of the PDF in a separate process with limits on time and memory.
3. The model copies facts into a fixed form and gives the words each one came from. It has no tools,
   and the document is marked as data, so instructions hidden in a quote can do nothing but spoil a
   draft.
4. The code looks for those words and that amount in the document. What it cannot find is marked for
   the planner to check. The model never calculates.
5. The planner corrects and confirms the draft. Only then can the quote be compared or chosen.

Tax and lines are compared with the stated total. A difference is shown and blocks confirming. Tax is
shared over the categories in proportion to their lines, and the parts always add up to the total.

When the AI service is busy, the job waits longer after each try. Other failures stop at once
with a reason. A worker that dies leaves its job to another one.

## Workspace isolation

- A login owns exactly one workspace, enforced by a unique constraint.
- The workspace comes from the verified token, never from the request.
- Every query filters on it. Another workspace's row answers 404, the same as a row that does
  not exist.
- Child tables reference `(event_id, workspace_id)` together, so the database itself refuses a
  row that points into another workspace.

## Login

`POST /auth/sign-in` checks the password and returns a random token, which the browser stores and
sends as `Authorization: Bearer <token>`. Every request looks it up, so signing out or changing a
password takes effect at once.

- Passwords are hashed with scrypt, at most two at a time in each process.
- Only a hash of each token is stored. A login lasts 30 days.
- After 10 wrong passwords in a row an account waits one minute before the next try.
- Creating accounts is not limited yet. Add a limit before the API is open to the internet.

## Design choices

| Choice | Reason |
|---|---|
| Pricing is a plain function | It can be tested without a database, and the numbers are the product |
| Money is sent as strings | A JavaScript number cannot hold every amount exactly |
| Cursor paging (default 25, maximum 100) | Nothing is skipped or repeated while rows are added, and late pages stay fast |
| Indexes start with `workspace_id` | Every query filters on it |
| Bounded connection pool with a timeout | Under overload callers get `503 server_busy` quickly instead of queueing |
| Statement timeout | A runaway query cannot hold a connection |
| Rows are locked before a change | Two requests at once cannot close an event and edit it, or take the same quote version |
| Charge copied onto each event | Changing the workspace default does not reprice existing events |
| CORS origins listed one by one | No wildcard; login is a header, not a cookie |
| The job queue is in Postgres | A document and its job are saved together, and nothing else has to be installed |
| Files are behind a small storage class | A folder now; another kind of storage later without touching the rest |
| The model is named in the settings | It can be replaced without changing code |
| Login tokens looked up in Postgres | Signing out works at once, and there is no signing key to guard |

Planned work (document search, the assistant) is described in the
[design](superpowers/specs/2026-12-24-event-planner-design.md).
