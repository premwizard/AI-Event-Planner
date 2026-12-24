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
| `ai/` | the models, their instructions, search by meaning and the assistant's steps | reads and suggests; decides nothing |
| `mcp_server/` | the tools the assistant may use | tied to one event |

## Data model

The app's tables each have a UUID `id` and a `created_at`. The job queue adds its own
`procrastinate_` tables, and the assistant's saved graphs are in the `assistant` schema.

| Table | One row is | Main columns |
|---|---|---|
| `users` | someone who can sign in | email, password hash |
| `login_sessions` | one signed-in browser | user, token hash, expiry |
| `sign_in_tries` | a running count of sign-in tries | account hash, client hash, count, end of window |
| `known_clients` | a client that has signed in to an account | account hash, client hash, end date |
| `usage_counts` | uploads in the current hour | workspace, action, hour, count |
| `workspaces` | one planner's business | owner, name, currency, default charge, yearly increase, client tax rate |
| `events` | an event, upcoming or past | name, client, type, guests, date, stage, needed categories, charge, amount charged |
| `event_costs` | what one category really cost | event, category, amount |
| `event_tasks` | one thing to do | event, stage, title, due date, done |
| `price_overrides` | an amount the planner typed in | event, category, amount |
| `client_quotes` | a price as offered | event, version, total, snapshot (JSON) |
| `documents` | an uploaded file | event, kind, file name, storage key, status, failure, unread pages |
| `document_pages` | the text of one page | document, number, text |
| `vendor_quotes` | what a vendor asks | event, document, vendor, status, selected, total, currency, tax, deposit, end of offer, version, request id |
| `vendor_quote_items` | one line of a vendor quote | quote, category, service, description, amount, source |
| `document_passages` | a piece of a document for search | document, page, position, text, vector |
| `assistant_runs` | a question and its answer | event, question, answer, status, failure, request id |
| `assistant_sources` | a passage an answer points to | run, document, page, number, quote |
| `assistant_proposals` | a suggested change | run, event, kind, content, status, expiry |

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
2. the selected vendor quotes for it, added up, with their tax (`selected_quote`)
3. the median of the matching past costs (`past_events`)
4. nothing (`missing`)

A category that only a chosen quote covers is priced too, without joining the event's
`needed_categories`. The event's `cost_categories` (both together) is what completing asks for.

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

1. The API counts the upload, examines the file (size and content, not its name), stores it, and
   saves the document and its job in one transaction.
2. The worker takes the text out of a PDF in a separate process (see below).
3. The model copies facts into a fixed form with the words each one came from. It has no tools, and
   the document is marked as data, so instructions hidden in a quote can do no more than spoil a
   draft. Text over 120,000 characters is not sent (`ai_too_long`).
4. The code checks those words in the document. It also works out a line from quantity and unit
   price, and a deposit from a percentage. The model never calculates.
5. The planner corrects and confirms the draft. Only then can it be compared or chosen.

Tax and lines are compared with the stated total. A difference is shown and blocks confirming. Tax
is shared over the categories in proportion to their lines, and the parts add up to the total.

### Reading PDFs

- The reader runs in its own process, without settings or secrets, and in its own process group.
  Limits: 10 MB, 100 pages, 500,000 characters, 20 seconds, 400 MB of memory growth (enforced by a
  kernel limit on Linux, and only by a watching thread elsewhere).
- `app/services/pdf_layout.py` builds the lines itself, so that neighbouring numbers are not joined.
  It uses private parts of pypdf; `tests/unit/test_pdf_text.py` shows when an upgrade changes them.
- A page is reported as unread when it has a picture and no text, or under 100 characters and
  pictures over a quarter of the page.
- Cut-off, locked, damaged and picture-only PDFs are refused with a reason, and so are text files
  in pre-UTF-8 encodings.
- Not read and not reported: text drawn as shapes, and text typed into PDF form fields. A price
  table that is a small picture beside more text is not reported either.
- Stored files and new folders can be read only by the account that runs the app.

### What is verified

`verified: true` means that the quoted words are on a page (starting and ending outside any number) and that they
say the value: the amount, the date with day, month (English or German) and year, the currency, or the name. The
currency follows the rules in the next section.
"Tax included" needs a word for included right beside a word for tax, with no word against it and no exception. A
number with no sure meaning, such as `12 500`, `1.234` or `1.45 lakh`, never verifies anything. Quoted terms that
are not in the document are dropped.

It does not mean that the value is correct for the quote: the category and service of a line, its description, and
whether a line was missed are the model's work and for the planner to check. Confirming a quote means that the
planner has checked it.

### Currency, repeats and two editors

- Nothing is converted. A quote in another currency than the workspace's, or in an unclear one, can be saved and
  compared, but not chosen, and it gets no difference from past events.
- The marks beside the amounts decide the currency, found by code (`quote_currency.py`). One clear mark, such as `USD` or
  `₹`, wins. Signs that several countries use (`$`, `¥`, `Rs`) take the currency the model names, or else the workspace's if it
  uses that sign.
- The planner is asked when the marks and the model disagree, when the model's answer cannot be read, or when several
  marks do not fit together and the line of the total does not settle it.
- A quote where neither the text nor the model names a currency is taken to be in the workspace's. So is one with a sign
  the app does not know, such as `Kč` or `บาท`, when the model names none.
- `request_id`, made by the browser, is unique per workspace: sending a new quote twice saves it
  once.
- `version` goes up on every change, under the event's lock. A change made to an older version is
  refused (`quote_changed`).

## Worker

Jobs are rows in Postgres. When the AI service is busy, the job waits longer after each try; other
failures stop at once with a reason. If the database is away on the last try, saving the result is
tried five more times.

Ctrl+C or SIGTERM lets the running jobs finish, however often it is sent; the worker sets no time
limit of its own. The PDF reader is outside the worker's process group, so these do not reach it.
A reader that is stopped from outside does not blame the file: it is read again. Every 15 seconds
each worker requeues the jobs of workers that have been silent for 30.

## Search

1. Saving the pages of a document also adds a job that cuts them into passages and embeds them. It runs
   after the reading jobs, and leaves a document alone that is already done.
2. A question is compared by meaning (vectors) and by words. Each hit must reach the minimum of its own search
   (`app/services/search.py`), then the two orders are merged.
3. Every query filters on the workspace and the event. Vectors of different models are never compared.
4. No database session is open while text is embedded.

## Assistant

1. The question is stored as a run. Limits per event, workspace and hour are counted in Postgres, under a lock on
   the workspace. Each API process also writes only `ANSWERS_AT_ONCE` answers at a time.
2. A graph (`app/ai/assistant_graph.py`) asks the model and runs its tools, at most six rounds, then asks once more
   without tools. The tools are an MCP server made for each question and tied to its event (`app/mcp_server/`).
3. No database connection is held while the model works. The answer is written by a task of its own
   (`app/core/answer_stream.py`), so a closed tab or a stopping server ends the model request and still saves the
   run as `stopped`.
4. `[1]` marks become sources only for passages the model was given in this answer. If every search was empty and
   no other tool was used, the answer is always "Your documents do not say." An answer that was cut off, or is
   longer than `MAX_ANSWER`, ends as failed.
5. After a suggestion the graph is saved, without any texts, and pauses. If another suggestion of the same round
   was refused, the model hears of it first and writes its text again. The stored suggestion decides, not the graph: approving works
   without the model, and also when the graph cannot go on.
6. The worker cleans up at its start and every hour: old suggestions, runs of a stopped server, and saved
   graphs that were not deleted when their run ended.

LangSmith tracing is always off, and logs hold neither questions nor answers.

## Workspace isolation

- A login owns exactly one workspace, enforced by a unique constraint.
- The workspace comes from the verified token, never from the request.
- Every query filters on it. Another workspace's row answers 404, the same as a row that does
  not exist.
- Child tables reference `(event_id, workspace_id)` together, so the database itself refuses a
  row that points into another workspace.

## Login and sign-in limits

`POST /auth/sign-in` checks the password and returns a random token, which the browser stores and
sends as `Authorization: Bearer <token>`. Only a hash of it is stored. A login lasts 30 days, and
signing out or setting a new password ends it at once.

Passwords are hashed with scrypt, at most two at a time in each process. Emails are normalised
(NFC, lower case) and passwords too (NFKC), so two ways of typing an accent are one.

**The queue**, per process, for sign-in and sign-up: at most 20 callers hashing or waiting, at most
5 of them from one client. Others get 503 `server_busy` with `Retry-After`, and that try is not
counted. A caller who disconnects loses the place.

**The counts**, in Postgres, so they hold across processes. Tries are counted before the account is
looked up, so known and unknown addresses get the same answers:

| Counted | Limit | Window |
|---|---|---|
| one account from one client | 10 | 10 minutes |
| one client, all accounts | 100 | 1 hour |
| one account, all clients | 500 | 1 hour |

- A refused try is not counted. A right password clears the first row and gives one try back in
  the other two.
- **Known clients:** a client that signed up or in to an account is remembered for it for 90 days.
  The 500 does not stop it; its own two limits still do. A new password forgets them.
- A client is an address; an IPv6 client is its /64 network. See
  [Behind a proxy](setup.md#behind-a-proxy).
- Emails and addresses are stored as SHA-256. Each sign-in deletes a few rows that are over.

Sign-up has the queue limit but no hourly limit.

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

The plans behind this are in the
[design](superpowers/specs/2026-12-24-event-planner-design.md).
