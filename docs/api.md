# API

The interactive reference is at `/docs` on a running API. Ids below are examples.

## Basics

**Login.** Every endpoint except `/health`, `/ready`, `/auth/sign-up` and `/auth/sign-in` needs
`Authorization: Bearer <token>`. A missing or bad token gets 401 `invalid_login`.

**Workspace.** Create one first. Until then other endpoints answer 404 `workspace_required`.
You only ever see your own data; another workspace's row is 404.

**Formats.**

- Bodies are JSON, except the uploads of a CSV file or a document.
- Money and rates are sent back as strings with two decimals. Send them as strings or numbers,
  with at most two decimals.
- Dates are strictly `YYYY-MM-DD`, in the years 2000 to 2100. Numbers and timestamps are refused.
- Timestamps are UTC.
- Unknown fields are refused with 422.

**Values.**

| Name | Allowed |
|---|---|
| `event_type` | `wedding`, `corporate`, `birthday`, `other` |
| category | `venue`, `catering`, `photography`, `decor`, `music`, `other` |
| `stage` | `inquiry`, `quoted`, `booked`, `planning`, `event_week`, `completed`, `cancelled` |
| `charge_kind` | `markup`, `flat_fee`, `percent_fee` |
| `tax_included` | `yes`, `no`, `unknown` |

**Lists** take `limit` (default 25, maximum 100) and `cursor`. They return
`{"items": [...], "next_cursor": "..."}`. Pass `next_cursor` back to get the next page; it is
`null` on the last one. A damaged cursor is 400 `invalid_cursor`.

**Request size.** At most 1 MB. The CSV import allows a 1 MB file plus 64 KB of upload
overhead, and a document may be 10 MB. Larger requests get 413 `request_too_large`.

**Every reply** carries `x-request-id`, which also appears in the server log.

## Errors

Every error has this shape:

```json
{"error": {"code": "validation_error", "message": "Some values are not valid", "details": [{"field": "body.guest_count", "message": "Input should be greater than 0"}]}}
```

`message` is safe to show to a user. `details` is often empty.

| Status | `code` | Meaning |
|---|---|---|
| 400 | `invalid_cursor` | The page cursor is damaged or belongs to another list |
| 400 | `wrong_credentials` | The email and password do not match |
| 401 | `invalid_login` | Token missing, expired or not valid |
| 404 | `workspace_required` | Create a workspace first |
| 404 | `event_not_found`, `task_not_found`, `client_quote_not_found`, `document_not_found`, `vendor_quote_not_found` | No such row in your workspace |
| 404 | `not_found` | No such path |
| 405 | `method_not_allowed` | The path does not take this method |
| 409 | `email_taken` | The email already has an account |
| 409 | `workspace_exists` | You already have a workspace |
| 409 | `event_closed` | The event is completed or cancelled |
| 409 | `use_complete` | Use the complete endpoint to reach `completed` |
| 409 | `event_not_finished` | The event's date has not come yet, so it cannot be completed |
| 409 | `past_event_in_use` | The past event has saved client quotes, so it cannot be deleted |
| 409 | `price_changed` | The price is no longer the `expected_total` that was sent |
| 409 | `price_incomplete` | A category has no amount; `details` names them |
| 409 | `price_too_large` | The total does not fit, so it cannot be saved |
| 409 | `price_unavailable` | The event's stored data cannot be priced |
| 409 | `quote_not_confirmed` | Only a confirmed vendor quote can be chosen |
| 409 | `document_not_failed` | Only a document that failed can be tried again |
| 409 | `document_has_quote` | The document already has a vendor quote |
| 409 | `too_many_documents`, `too_many_quotes` | An event can have 200 documents and 100 vendor quotes |
| 413 | `request_too_large` | The request body is over the limit |
| 413 | `file_too_large` | The CSV file is over 1 MB |
| 422 | `validation_error` | A value is not valid; `details` names the field |
| 422 | `invalid_csv` | The CSV was rejected and nothing was imported |
| 422 | `quote_incomplete` | The vendor quote cannot be confirmed yet; `details` says why |
| 422 | `empty`, `unsupported_type`, `too_large` | The document was refused and not stored |
| 429 | `hourly_limit` | Too many documents in the last hour |
| 429 | `too_many_tries` | Too many wrong passwords; wait a minute |
| 500 | `internal_error` | Something went wrong; quote the request id |
| 503 | `server_busy` | No database connection was free; try again |
| 503 | `database_unavailable` | The database cannot be reached |

## Health

| Endpoint | Meaning |
|---|---|
| `GET /health` | The process is up |
| `GET /ready` | It can reach the database |

Both answer:

```json
{"status": "ok"}
```

## Accounts

| Endpoint | Does |
|---|---|
| `POST /auth/sign-up` | Create an account and sign in (201) |
| `POST /auth/sign-in` | Sign in |
| `POST /auth/sign-out` | End this login (204, no body) |

Signing up and in take the same body. A new password needs at least 8 characters.

```json
{"email": "asha@example.com", "password": "correct horse"}
```

```json
{"token": "kX3v...", "expires_at": "2027-01-23T10:00:00Z", "user_id": "0b0a6c1e-6f0a-4a55-9a43-0d6a1c1c7e52", "email": "asha@example.com"}
```

## Workspace

| Endpoint | Does |
|---|---|
| `POST /workspaces` | Create your workspace (201) |
| `GET /workspaces/me` | Read it |
| `PATCH /workspaces/me` | Change any of it except the currency |

`POST /workspaces` needs `business_name` and `currency` (three capital letters). Optional:
`charge_kind` (default `markup`), `charge_value` (20), `yearly_increase` (0) and
`client_tax_rate` (0). A markup is at most 1000 percent and a percent fee at most 100.

```json
{"business_name": "Asha Events", "currency": "INR"}
```

```json
{"id": "7e187b03-8eac-4865-8f27-e14a2c417088", "business_name": "Asha Events", "currency": "INR", "charge_kind": "markup", "charge_value": "20.00", "yearly_increase": "0.00", "client_tax_rate": "0.00"}
```

`PATCH /workspaces/me`, sending only what changes:

```json
{"yearly_increase": "6", "client_tax_rate": "18"}
```

The reply is the whole workspace.

## Events

| Endpoint | Does |
|---|---|
| `POST /events` | Create an event (201), with the starting tasks |
| `GET /events` | List, newest first. Optional `stage` filter |
| `GET /events/overview` | The events screen: each event with its next task |
| `GET /events/{id}` | Read one |
| `PATCH /events/{id}` | Change fields of an active event |
| `POST /events/{id}/stage` | Move to another stage |
| `POST /events/{id}/complete` | Record what it cost and finish it |

`POST /events`. All fields are required:

```json
{"name": "Meera and Ravi", "client_name": "Meera", "event_type": "wedding", "guest_count": 150, "event_date": "2027-03-20", "needed_categories": ["venue", "catering"]}
```

```json
{"id": "526000a2-1bd2-45c5-990a-c70839e34edd", "name": "Meera and Ravi", "client_name": "Meera", "event_type": "wedding", "guest_count": 150, "event_date": "2027-03-20", "stage": "inquiry", "needed_categories": ["venue", "catering"], "charge_kind": "markup", "charge_value": "20.00", "charged_amount": null, "costs": {}, "created_at": "2026-12-23T22:33:59.904724Z"}
```

`PATCH /events/{id}` takes any of the fields above, plus `charge_kind` and `charge_value`:

```json
{"guest_count": 160}
```

`GET /events` includes past events too; theirs have an empty `client_name`.

### Overview

`GET /events/overview?today=2027-02-10` takes your own date, because "late" depends on where you
are. It must be within a day of the date in UTC. `cursor` and `limit` work as in other lists. Each
item is an event with these fields added:

| Field | Meaning |
|---|---|
| `needs_attention` | A task is late or due today, or the event date has passed |
| `next_task` | `id`, `title` and `due_date`, or `null` |
| `open_task_dates` | Each day with unfinished work, once, earliest first |
| `late_count` | Number of late tasks |
| `latest_quote_total` | What the client was last quoted, or `null` |

### Stage

`completed` is refused here (409 `use_complete`); `cancelled` is allowed.

```json
{"stage": "quoted"}
```

The reply holds the event and the number of tasks left unfinished in the stage it came from:

```json
{"event": {"id": "526000a2-1bd2-45c5-990a-c70839e34edd", "name": "Meera and Ravi", "client_name": "Meera", "event_type": "wedding", "guest_count": 150, "event_date": "2027-03-20", "stage": "quoted", "needed_categories": ["venue", "catering"], "charge_kind": "markup", "charge_value": "20.00", "charged_amount": null, "costs": {}, "created_at": "2026-12-23T22:33:59.904724Z"}, "unfinished_tasks": 2}
```

### Complete

`costs` must include every category in `needed_categories`. An event cannot be completed before its
date (409 `event_not_finished`). One day early is accepted, for time zones ahead of UTC.

```json
{"charged_amount": "200000", "costs": {"venue": "65000", "music": "25000"}}
```

```json
{"id": "f219f561-e238-4df3-b93e-c16f45b07f84", "name": "Office party", "client_name": "Acme", "event_type": "corporate", "guest_count": 100, "event_date": "2027-02-05", "stage": "completed", "needed_categories": ["venue", "music"], "charge_kind": "markup", "charge_value": "20.00", "charged_amount": "200000.00", "costs": {"venue": "65000.00", "music": "25000.00"}, "created_at": "2026-12-23T22:34:00.016500Z"}
```

Leaving a cost out:

```json
{"error": {"code": "validation_error", "message": "Some values are not valid", "details": [{"field": "body.costs.music", "message": "Enter what this cost"}]}}
```

Changing a completed or cancelled event:

```json
{"error": {"code": "event_closed", "message": "This event is completed and can no longer be changed", "details": []}}
```

## Tasks

| Endpoint | Does |
|---|---|
| `GET /events/{id}/tasks` | List, oldest first |
| `POST /events/{id}/tasks` | Add one (201) |
| `PATCH /tasks/{task_id}` | Change `title`, `stage`, `due_date` or `done` |
| `DELETE /tasks/{task_id}` | Delete (204, no body) |

`title` is required when adding. `stage` defaults to the event's current stage and must be an
active one. `due_date` may be `null`. `done` must be `true` or `false`.

```json
{"title": "Book the mehendi artist", "due_date": "2027-02-01"}
```

```json
{"id": "86d5b144-85fa-4c00-abd1-51fcb4a66e0b", "event_id": "526000a2-1bd2-45c5-990a-c70839e34edd", "stage": "inquiry", "title": "Book the mehendi artist", "due_date": "2027-02-01", "done": false, "created_at": "2026-12-23T22:33:59.937210Z"}
```

```json
{"done": true}
```

## Past events

| Endpoint | Does |
|---|---|
| `GET /past-events` | List completed events, latest date first |
| `POST /past-events` | Add one (201) |
| `PUT /past-events/{id}` | Correct one |
| `DELETE /past-events/{id}` | Delete one (204, no body) |
| `POST /past-events/import` | Import a CSV file (201) |

Completed events made in the app are listed here too. `charged_amount` is optional, `costs`
needs at least one category, the date cannot be in the future, and unknown fields are refused.

```json
{"name": "Sharma wedding", "event_type": "wedding", "event_date": "2025-02-10", "guest_count": 120, "charged_amount": "420000", "costs": {"venue": "100000", "catering": "240000"}}
```

```json
{"id": "923e24c7-40cd-4020-aa0c-816aacce3a17", "name": "Sharma wedding", "event_type": "wedding", "guest_count": 120, "event_date": "2025-02-10", "charged_amount": "420000.00", "costs": {"venue": "100000.00", "catering": "240000.00"}}
```

`PUT` takes the same body as `POST` and replaces everything, so send every field. It also sets
`needed_categories` to the categories that have a cost. Saved client quotes do not change.

`DELETE` is refused for an event with saved client quotes (409 `past_event_in_use`). Both answer
404 for an event that is not completed.

### CSV import

Send `multipart/form-data` with one file in a field named `file`:

```sh
curl -H "Authorization: Bearer $TOKEN" -F "file=@past.csv" http://localhost:8000/past-events/import
```

The first row must name these columns, separated by commas:

```
name,event_type,event_date,guest_count,charged,venue,catering,photography,decor,music,other
Annual dinner,corporate,2025-12-05,90,"2,10,000",60000,110000,,,,
```

A blank cost means the service was not used, and `charged` may be blank. Amounts with commas
need quotes. At most 1 MB and 1,000 events, saved as UTF-8.

```json
{"imported": 1, "skipped": [], "events": [{"id": "47640576-c3f0-41ce-b3a9-159e7428935d", "name": "Annual dinner", "event_type": "corporate", "guest_count": 90, "event_date": "2025-12-05", "charged_amount": "210000.00", "costs": {"venue": "60000.00", "catering": "110000.00"}}]}
```

An event you already have is left out and listed in `skipped`, so importing a file twice adds
nothing. Two events are the same when name (ignoring capitals), type, date and guest count match.
Costs are not compared:

```json
{"row": 2, "name": "Annual dinner", "event_date": "2025-12-05"}
```

One bad row rejects the whole file. Up to 50 problems are listed, with spreadsheet row numbers:

```json
{"error": {"code": "invalid_csv", "message": "Nothing was imported. Fix the problems listed and upload the file again.", "details": [{"row": 2, "column": "event_date", "message": "Enter a real date as YYYY-MM-DD, for example 2025-02-10."}, {"row": 2, "column": "guest_count", "message": "Guest count must be a whole number above zero."}]}}
```

## Price and client quotes

| Endpoint | Does |
|---|---|
| `GET /events/{id}/price` | The suggested price |
| `PUT /events/{id}/price` | Set the charge and your own amounts |
| `POST /events/{id}/price/preview` | The price with a charge and amounts you are trying; saves nothing |
| `POST /events/{id}/client-quotes` | Save the current price as the next version (201) |
| `GET /events/{id}/client-quotes` | List versions, newest first |
| `GET /client-quotes/{quote_id}` | A saved quote with all its detail |
| `GET /client-quotes/{quote_id}/print` | What the client may see |

The rules and a worked example are in [Architecture](architecture.md#pricing-rules).

`GET /events/{id}/price`, shortened. The fields left out are listed below:

```json
{"lines": [{"category": "venue", "amount": "134832.00", "low": "112360.00", "high": "159000.00", "basis": "past_events", "match_count": 3, "low_confidence": false}, {"category": "catering", "amount": "337080.00", "low": "333900.00", "high": "370788.00", "basis": "past_events", "match_count": 3, "low_confidence": false}], "cost": "471912.00", "cost_low": "446260.00", "cost_high": "529788.00", "fee": "0.00", "subtotal": "566294.40", "tax": "101932.99", "total": "668227.39", "complete": true, "charge_kind": "markup", "charge_value": "20.00", "similar_events": [{"id": "45fdaa8d-045d-46c5-a934-19c8af8e8af9", "name": "Khan wedding", "guest_count": 180, "year": 2026, "charged_amount": "660000.00"}]}
```

(`similar_events` lists every match; one is shown.) `basis` is `override`, `selected_quote`,
`past_events` or `missing`. When a line is missing, its amount and all the totals are `null` and
`complete` is `false`.

The reply also has:

| Field | Meaning |
|---|---|
| `missing` | Categories without an amount |
| `known_cost`, `known_charge`, `known_total` | The same sums for the priced lines only; `null` when there are none |
| `lines[].per_guest` | The amount per guest, for catering only |
| `lines[].evidence` | The past events behind the line: `event_id`, `name`, `guest_count`, `amount` (adjusted) and `per_guest` |

`PUT /events/{id}/price` replaces the charge and all your amounts, so send all three fields.
Use `"overrides": {}` to go back to suggestions. It replies like `GET`.
`POST /events/{id}/price/preview` takes the same body.

```json
{"charge_kind": "percent_fee", "charge_value": "10", "overrides": {"venue": "140000"}}
```

`POST /events/{id}/client-quotes` may be sent without a body. To be sure the client is offered the
price you saw, send it; if the price has changed since, nothing is saved (409 `price_changed`):

```json
{"expected_total": "619249.84"}
```

The reply, also returned by
`GET /client-quotes/{quote_id}`, includes vendor costs and is for the planner only:

```json
{"id": "13e59bfc-51b6-4572-aeb2-fa77a31cf36e", "version": 1, "total": "619249.84", "created_at": "2026-12-23T22:33:59.984507Z", "event_id": "526000a2-1bd2-45c5-990a-c70839e34edd", "snapshot": {"format": 1, "business_name": "Asha Events", "currency": "INR", "client_name": "Meera", "event_name": "Meera and Ravi", "event_type": "wedding", "event_date": "2027-03-20", "guest_count": 150, "charge_kind": "percent_fee", "charge_value": "10.00", "client_tax_rate": "18.00", "yearly_increase": "6.00", "price": {"lines": [{"category": "venue", "amount": "140000.00", "low": "140000.00", "high": "140000.00", "basis": "override", "match_count": 3, "low_confidence": false}, {"category": "catering", "amount": "337080.00", "low": "333900.00", "high": "370788.00", "basis": "past_events", "match_count": 3, "low_confidence": false}], "cost": "477080.00", "cost_low": "473900.00", "cost_high": "510788.00", "fee": "47708.00", "subtotal": "524788.00", "tax": "94461.84", "total": "619249.84"}, "similar_events": [{"id": "45fdaa8d-045d-46c5-a934-19c8af8e8af9", "name": "Khan wedding", "guest_count": 180, "year": 2026, "charged_amount": "660000.00"}]}}
```

The list returns only the summary:

```json
{"items": [{"id": "13e59bfc-51b6-4572-aeb2-fa77a31cf36e", "version": 1, "total": "619249.84", "created_at": "2026-12-23T22:33:59.984507Z"}], "next_cursor": null}
```

The print view has no costs or markup. `planning_fee` is `null` for a markup.

```json
{"business_name": "Asha Events", "client_name": "Meera", "event_name": "Meera and Ravi", "event_date": "2027-03-20", "guest_count": 150, "currency": "INR", "services": ["venue", "catering"], "planning_fee": "47708.00", "tax": "94461.84", "total": "619249.84", "version": 1, "created_at": "2026-12-23T22:33:59.984507Z"}
```

Saving while a category has no amount:

```json
{"error": {"code": "price_incomplete", "message": "Enter an amount for every category before saving a quote", "details": [{"field": "music", "message": "Enter an amount"}]}}
```

## Documents

| Endpoint | What it does |
|---|---|
| `POST /events/{id}/documents` | Upload a PDF or text file and start reading it (202) |
| `GET /events/{id}/documents` | List, newest first |
| `GET /documents/{id}` | Its status, and its `quote_id` once there is a quote |
| `GET /documents/{id}/pages` | The text of each page |
| `GET /documents/{id}/file` | The original file |
| `POST /documents/{id}/retry` | Read a failed document again (202) |
| `DELETE /documents/{id}` | Delete it (204) |

Upload as a form with the fields `file` and `kind`. Send pasted text as a small text file.

```sh
curl -H "Authorization: Bearer $TOKEN" -F file=@quote.pdf -F kind=quote \
  http://localhost:8000/events/$EVENT/documents
```

The reply comes at once, and a [worker](setup.md#worker) does the reading. Ask for the document again
every few seconds until `status` is `ready` or `failed`. It goes from `queued` to `reading` first.
`failure` has a `code` and a `message` for the planner. It is also set on a queued document that is
waiting because the AI service is busy.

## Vendor quotes

| Endpoint | What it does |
|---|---|
| `GET /events/{id}/vendor-quotes` | List, newest first, without the lines |
| `POST /events/{id}/vendor-quotes` | Add one by hand (201) |
| `GET /vendor-quotes/{id}` | One quote with its lines, sources and problems |
| `PUT /vendor-quotes/{id}` | Replace everything, and optionally confirm it |
| `DELETE /vendor-quotes/{id}` | Delete it (204) |
| `PUT /vendor-quotes/{id}/selected` | Choose it for the event's price, or not |
| `GET /events/{id}/quote-comparison?category=catering` | Compare the confirmed quotes |

A quote is a `draft` until it is saved with `"confirm": true`:

```json
{"vendor_name": "Green Fork Kitchen", "total": "219450.00", "tax_included": "no", "tax_amount": "10450.00", "deposit": "109725.00", "expires_on": "2026-12-28", "terms": "", "notes": "", "items": [{"category": "catering", "service": "food", "description": "Seasonal dinner, two courses", "amount": "209000.00"}], "confirm": true}
```

- An item may keep its `id`, so that its place in the document is kept. A discount is an amount below
  zero.
- `service` must belong to the category. The interactive reference lists them all.
- To type in a document that could not be read, send its `document_id` with the `POST`.

`problems` lists what is wrong, each with `code`, `field`, `message` and `blocking`. A blocking one,
such as a line without a category or lines that do not add up to the total, must be solved first.
`difference` is the lines and tax minus the total. Amounts are never corrected silently.

`sources` and each item's `source` give the page and words an amount came from. `verified` is `true`
only when the server found those words, with that amount, in the document.

Choosing takes `{"selected": true}`. Several vendors may be chosen for one category, and their amounts
are added. The price then has the basis `selected_quote` and names them in `lines[].vendors`. A typed
amount still wins.

In the comparison `category_amount` is the category's part of the quote with its share of the tax,
`past_difference` is that against the middle of similar past events, and `paid_twice` names services
that more than one chosen vendor would be paid for. `drafts` counts quotes left out because nobody has
checked them.
