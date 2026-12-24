# API

The interactive reference is at `/docs` on a running API. Ids and data below are invented; `...` marks cuts.

## Basics

- **Login.** Every endpoint except `/health`, `/ready`, `/auth/sign-up` and `/auth/sign-in` needs `Authorization:
  Bearer <token>`. A missing or bad token gets 401 `invalid_login`.
- **Workspace.** Create one first; until then other endpoints answer 404 `workspace_required`. You only see your own
  data; another workspace's row is 404.
- **Formats.** Bodies are JSON, except CSV and document uploads. Money and rates come back as strings with two
  decimals; send strings or numbers with at most two. Dates are strictly `YYYY-MM-DD`, years 2000 to 2100. Timestamps
  are UTC. Unknown fields are refused with 422.
- **Lists** take `limit` (default 25, maximum 100) and `cursor`, and return `{"items": [...], "next_cursor": "..."}`.
  `next_cursor` is `null` on the last page.
- **Request size.** 1 MB. The CSV import allows a 1 MB file, and a document 10 MB, plus 64 KB of upload overhead.
  Larger requests get 413 `request_too_large`.
- **Health.** `GET /health` says the process is up, `GET /ready` that it reaches the database: `{"status": "ok"}`.
- **Every reply** carries `x-request-id`, which also appears in the server log.
- **`Retry-After`** (seconds) comes with 429 `too_many_tries`, and with 503 `server_busy` from sign-up and sign-in.
  CORS does not expose it, so a web page on another origin cannot read it.

Allowed values: `event_type` is `wedding`, `corporate`, `birthday` or `other`. A category is `venue`, `catering`,
`photography`, `decor`, `music` or `other`. `stage` is `inquiry`, `quoted`, `booked`, `planning`, `event_week`,
`completed` or `cancelled`. `charge_kind` is `markup`, `flat_fee` or `percent_fee`. `tax_included` is `yes`, `no` or
`unknown`.

## Errors

```json
{"error": {"code": "validation_error", "message": "Some values are not valid", "details": [{"field": "body.password", "message": "Use at least 8 characters."}]}}
```

`message` is safe to show to a user, and `details` is often empty.
| Status | `code` | Meaning |
|---|---|---|
| 400 | `invalid_cursor`, `wrong_credentials` | Damaged page cursor; email and password do not match |
| 401 | `invalid_login` | Token missing, expired or not valid |
| 404 | `workspace_required` | Create a workspace first |
| 404 | `event_not_found`, `task_not_found`, `client_quote_not_found`, `document_not_found`, `vendor_quote_not_found`, `proposal_not_found` | No such row in your workspace |
| 404, 405 | `file_missing`, `not_found`, `method_not_allowed` | A document's stored file is gone; no such path or method |
| 409 | `email_taken`, `workspace_exists` | Already there |
| 409 | `event_closed` | The event is completed or cancelled |
| 409 | `use_complete`, `event_not_finished` | Use `/complete`; the event's date has not come yet |
| 409 | `past_event_in_use` | It has saved client quotes, so it cannot be deleted |
| 409 | `price_changed`, `price_incomplete`, `price_too_large`, `price_unavailable` | The price cannot be saved |
| 409 | `quote_not_confirmed`, `currency_differs` | A chosen quote must be confirmed and in the workspace's currency, clearly so |
| 409 | `quote_changed` | The `version` sent is not the stored one |
| 409 | `proposal_decided`, `proposal_expired` | The suggestion was already approved or rejected; it is older than 7 days |
| 409 | `document_has_quote` | `details` is `[{"quote_id": "..."}]` |
| 409 | `document_not_failed` | Only a failed document can be tried again |
| 409 | `too_many_documents`, `too_many_quotes` | 200 documents and 100 vendor quotes per event |
| 413 | `request_too_large`, `file_too_large` | Body over the limit; CSV file over 1 MB |
| 422 | `validation_error`, `invalid_csv`, `quote_incomplete` | `details` says what is wrong |
| 422 | `empty`, `unsupported_type`, `old_encoding`, `too_large`, `too_much_text`, `one_file_only` | The upload was refused and not stored |
| 429 | `hourly_limit` | Too many uploads and retries in this clock hour |
| 429 | `too_many_tries` | Too many sign-in tries; wait as long as `Retry-After` says |
| 500 | `internal_error` | Something went wrong; quote the request id |
| 503 | `server_busy` | No free database connection, a statement took or waited too long, or too many passwords are being checked |
| 503 | `database_unavailable` | The database cannot be reached |

## Accounts

`POST /auth/sign-up` (201) creates an account and signs in, `POST /auth/sign-in` signs in, and `POST /auth/sign-out`
(204) ends this login.

```jsonc
// body of sign-up and sign-in
{"email": "asha@example.com", "password": "a long invented phrase"}
// reply
{"token": "...", "expires_at": "2027-01-23T16:27:25Z", "user_id": "0b0a6c1e-...", "email": "asha@example.com"}
```

A new password needs 8 to 200 characters and must not be a very common one (422, "This password is too common. Choose
another."). Sign-up says 409 `email_taken` for a known address. Too many sign-ins get 429 `too_many_tries`, for
unknown addresses too; the limits are in [Architecture](architecture.md#login-and-sign-in-limits).

## Workspace

`POST /workspaces` (201) creates yours, `GET /workspaces/me` reads it, and `PATCH /workspaces/me` changes anything but
the currency. `business_name` and `currency` (three capital letters) are required. Optional: `charge_kind` (default
`markup`), `charge_value` (20), `yearly_increase` (0), `client_tax_rate` (0). A markup is at most 1000 percent and a
percent fee at most 100.

```jsonc
{"business_name": "Lantern Events", "currency": "INR", "yearly_increase": "6", "client_tax_rate": "18"}
// reply
{"id": "e4826af6-...", "business_name": "Lantern Events", "currency": "INR", "charge_kind": "markup", "charge_value": "20.00", "yearly_increase": "6.00", "client_tax_rate": "18.00"}
```

## Events and tasks

| Endpoint | Does |
|---|---|
| `POST /events` | Create an event (201), with the starting tasks |
| `GET /events` | List, newest first (optional `stage`) |
| `GET /events/overview?today=YYYY-MM-DD` | The same list for the events screen, each with its next task (no `stage`) |
| `GET /events/{id}`, `PATCH /events/{id}` | Read one; change fields of an active event |
| `POST /events/{id}/stage`, `/complete` | Move to another stage; record what it cost and finish it |
| `GET`, `POST /events/{id}/tasks` | List tasks, oldest first; add one (201) |
| `PATCH`, `DELETE /tasks/{task_id}` | Change `title`, `stage`, `due_date`, `done`; delete (204) |

`POST /events` needs all fields. `PATCH` takes any of them, plus `charge_kind` and `charge_value`.

```jsonc
{"name": "Tara and Dev", "client_name": "Tara", "event_type": "wedding", "guest_count": 150, "event_date": "2027-03-20", "needed_categories": ["venue", "catering"]}
// reply of GET one, POST, PATCH and complete, and "event" in the stage reply
{"id": "37dff259-...", "name": "Tara and Dev", ..., "stage": "inquiry", "needed_categories": ["venue", "catering"], "charge_kind": "markup", "charge_value": "20.00", "charged_amount": null, "costs": {}, "created_at": "2026-12-24T16:27:25Z", "cost_categories": ["venue", "catering"]}
```

`cost_categories` is `needed_categories` plus what the chosen vendor quotes cover. Completing asks for a cost for
each. It changes when a quote is chosen, unchosen, edited or deleted, so load the event again then. Lists do not have
it.

**Lists.** `GET /events` includes past events, which have an empty `client_name`. **Overview:** `today` is your date,
within a day of UTC's (else 422). Each item adds `needs_attention`, `next_task` (`id`, `title`, `due_date`, or `null`),
`open_task_dates`, `late_count` and `latest_quote_total`.

**Stage.** `{"stage": "quoted"}` replies `{"event": {...}, "unfinished_tasks": 2}`, the count for the stage left.
`completed` is refused (409 `use_complete`); `cancelled` is allowed.

**Complete.** Not before the event's date (one day early is accepted, for time zones ahead of UTC).

```jsonc
{"charged_amount": "200000", "costs": {"venue": "65000"}}
// 422 when a chosen music quote is not covered
{"error": {"code": "validation_error", "message": "Some values are not valid", "details": [{"field": "body.costs.music", "message": "Enter what this cost"}]}}
```

**Tasks.** `{"title": "Book the mehendi artist", "due_date": "2027-02-01"}`. `title` is required when adding; `stage`
defaults to the event's and must be an active one; `due_date` may be `null`.

## Past events

`GET /past-events` lists completed events, latest date first. `POST /past-events` (201) adds one. `PUT
/past-events/{id}` replaces every field and sets `needed_categories` to those with a cost. `DELETE /past-events/{id}`
(204) also takes a cancelled event, and is refused with saved client quotes (409 `past_event_in_use`).

```jsonc
{"name": "Rao wedding", "event_type": "wedding", "event_date": "2025-02-10", "guest_count": 120, "charged_amount": "420000", "costs": {"venue": "100000", "catering": "240000"}}
```

`charged_amount` is optional, `costs` needs at least one category, and the date cannot be in the future. The reply
adds `id` and shows amounts with two decimals.

**CSV import.** `POST /past-events/import` (201). Send one file in a field named `file` (`curl -H "Authorization: Bearer $TOKEN" -F file=@past.csv
...`):

```
name,event_type,event_date,guest_count,charged,venue,catering,photography,decor,music,other
Annual dinner,corporate,2025-12-05,90,"2,10,000",60000,110000,,,,
```

A blank cost means the service was not used; `charged` may be blank; amounts with commas need quotes. At most 1 MB and
1,000 events, in UTF-8. An event you already have (name ignoring capitals, type, date and guests) is skipped. One bad
row rejects the whole file (up to 50 problems are listed).

```jsonc
{"imported": 1, "skipped": [{"row": 3, "name": "Annual dinner", "event_date": "2025-12-05"}], "events": [...]}
// 422
{"error": {"code": "invalid_csv", "message": "Nothing was imported. Fix the problems listed and upload the file again.", "details": [{"row": 2, "column": "event_date", "message": "Enter a real date as YYYY-MM-DD, for example 2025-02-10."}]}}
```

## Price and client quotes

| Endpoint | Does |
|---|---|
| `GET /events/{id}/price` | The suggested price, by these [rules](architecture.md#pricing-rules) |
| `PUT /events/{id}/price` | Set the charge and your own amounts |
| `POST /events/{id}/price/preview` | The same body, saving nothing |
| `POST /events/{id}/client-quotes` | Save the price as the next version (201) |
| `GET /events/{id}/client-quotes` | List versions, newest first |
| `GET /client-quotes/{quote_id}` | A saved quote with all detail, for the planner only |
| `GET /client-quotes/{quote_id}/print` | What the client may see, [rules](architecture.md#client-quotes) |

```jsonc
// GET price, one line of three
{"lines": [{"category": "catering", "amount": "417450.00", "low": "417450.00", "high": "417450.00", "basis": "selected_quote", "match_count": 3, "low_confidence": false, "per_guest": "2783.00", "evidence": [{"event_id": "ae448bbf-...", "name": "Rao wedding", "guest_count": 120, "amount": "337080.00", "per_guest": "2247.20"}], "past_amount": "337080.00", "vendors": ["Green Fork Kitchen", "Harbor Table"], "tax_not_stated": true}], "cost": "592282.00", "cost_low": "569810.00", "cost_high": "616450.00", "fee": "0.00", "subtotal": "710738.40", "tax": "127932.91", "total": "838671.31", "complete": true, "missing": [], "known_cost": "592282.00", "known_charge": "118456.40", "known_total": "838671.31", "charge_kind": "markup", "charge_value": "20.00", "similar_events": [{"id": "da28e2d0-...", "name": "Bose wedding", "guest_count": 180, "year": 2026, "charged_amount": null}]}
// body of PUT and preview
{"charge_kind": "percent_fee", "charge_value": "10", "overrides": {"venue": "140000"}}
```

- `basis`: `override` (your own amount), `selected_quote`, `past_events` or `missing`. With a line missing, its amount
  and the totals are `null` and `complete` is `false`. `missing` names them, and `known_cost`, `known_charge`,
  `known_total` cover the priced lines only.
- `per_guest` is for catering. `evidence` lists the past events behind the line, with adjusted amounts. `past_amount`
  is their median, also when another amount is used.
- `vendors` names the chosen vendors. `tax_not_stated` is true when the line comes from a chosen quote that gives no
  amount for tax that may come on top.

`PUT` replaces the charge and all your amounts, so send all three fields; `"overrides": {}` returns to suggestions. A
category you type an amount for joins `needed_categories`. It stays there when the amount is dropped (only an edit of
the event removes it), so `/complete` then asks for its cost.

`POST .../client-quotes` needs no body. Send `{"expected_total": "619249.84"}` to save only if the price is still that
(409 `price_changed`).

```jsonc
// reply, also of GET /client-quotes/{id}
{"id": "e4cd4d92-...", "version": 1, "total": "619249.84", "created_at": "...", "event_id": "57b8dbb5-...", "snapshot": {"format": 1, "business_name": "Lantern Events", "currency": "INR", "client_name": "Tara", ..., "price": {"lines": [...], "cost": "477080.00", "fee": "47708.00", "subtotal": "524788.00", "tax": "94461.84", "total": "619249.84"}, "similar_events": [...]}}
// print view: no costs or markup; "planning_fee" is null for a markup
{"business_name": "Lantern Events", "client_name": "Tara", "event_name": "Tara and Dev", "event_date": "2027-03-20", "guest_count": 150, "currency": "INR", "services": ["venue", "catering"], "planning_fee": "47708.00", "tax": "94461.84", "total": "619249.84", "version": 1, "created_at": "..."}
// saving with an amount missing
{"error": {"code": "price_incomplete", "message": "Enter an amount for every category before saving a quote", "details": [{"field": "music", "message": "Enter an amount"}]}}
```

## Documents

| Endpoint | Does |
|---|---|
| `POST /events/{id}/documents` | Upload a PDF or text file and queue the reading (202) |
| `GET /events/{id}/documents` | List, newest first |
| `GET /documents/{id}` | Status, and `quote_id` once there is a quote |
| `GET /documents/{id}/pages`, `/file` | `[{"number": 1, "text": "..."}]`; the original file |
| `POST /documents/{id}/retry` | Read a failed document again (202) |
| `DELETE /documents/{id}` | Delete (204). A draft quote goes too; a confirmed one stays |

```sh
curl -H "Authorization: Bearer $TOKEN" -F file=@quote.pdf -F kind=quote \
  http://localhost:8000/events/$EVENT/documents
```

`kind` is `quote` (default), `contract` or `note`; only quotes are read with AI. Send pasted text as a text file. Poll
the document until `status` is `ready` or `failed` (it goes through `queued` and `reading`); a
[worker](setup.md#worker) does the work.

```jsonc
{"id": "e82c3379-...", "event_id": "5a3f441d-...", "kind": "quote", "filename": "marigold.pdf", "content_type": "application/pdf", "size": 2538, "status": "ready", "failure": null, "page_count": 2, "unread_pages": [2], "created_at": "2026-12-24T16:27:36Z", "quote_id": "6017bf8b-..."}
```

- `unread_pages` are pages that are pictures with little or no text. What they say was not read. Text that was
  found on such a page is used if it holds an amount.
- Uploading the same file again returns the earlier document. A failed one is queued again.
- A refused file still counts towards the hourly limit.
- `failure` is `{"code", "message"}`, also on a `queued` document waiting because the AI service is busy. Codes:
  `empty`, `unsupported_type`, `old_encoding`, `too_large`, `too_many_pages`, `too_much_text`, `too_slow`,
  `too_complex`, `encrypted`, `damaged`, `image_only`, `ai_busy`, `ai_not_set_up`, `ai_refused`, `ai_unreadable`,
  `ai_too_long`, `event_closed`, `file_missing`, `interrupted`.

## Search

`GET /events/{id}/search?q=` (2 to 300 characters) finds at most six passages in the documents of one event, the best
first. The list is empty when nothing fits well enough.

```jsonc
{"passages": [{"document_id": "e82c3379-...", "filename": "contract.pdf", "page": 2, "heading": "Payment", "quote": "A deposit of 1,45,000 is due on signing."}]}
```

- `quote` is the passage as it stands in the document, and `heading` the heading above it, or `null`.
- The question may be in another language than the document. Without the [embedding model](setup.md) only words are
  compared.
- A document can be searched shortly after its text was read, also when the AI could not make a quote of it.

## Assistant

| Endpoint | Does |
|---|---|
| `GET /events/{id}/assistant` | `ready` (false without an AI key), the number of searchable `documents`, and the latest 30 `runs`, oldest first |
| `POST /events/{id}/assistant/questions` | `{"question", "request_id"}`: 1 to 1000 characters, and a uuid made by the client. Answers with an event stream |
| `POST /proposals/{id}/approve` | `{"content", "quote_version"}`: makes the change exactly as sent. `quote_version` is null except for a quote |
| `POST /proposals/{id}/reject` | Discards the suggestion |

```text
event: started   data: {"run_id"}
event: step      data: {"tool", "documents"}   drop the text shown so far; `tool` may be empty
event: text      data: {"text"}                the next piece of the answer
event: done      data: {"run"}                 the stored run, also when it waits for a decision
event: failed    data: {"run"}                 with run.failure: {"code", "message"}
```

- A comment line is sent at least every 15 seconds. Closing the connection ends the work.
- Refused before the stream: 409 `ai_not_set_up`, `question_running` (one per event, two per workspace),
  `question_repeated` (the `request_id` is known), `event_closed`; 429 `hourly_limit`; 503 `ai_busy` when the
  process already writes `ANSWERS_AT_ONCE` answers, which does not count towards the hour.
- `failure` codes: `ai_busy`, `ai_refused`, `ai_unreadable`, `ai_cut_off` (the answer has no real end), `stopped`. The next question removes failed runs that
  have no suggestions.
- Deciding: 409 `proposal_decided`, `proposal_expired` (after 7 days), `quote_changed`, `event_closed`.

## Vendor quotes

| Endpoint | Does |
|---|---|
| `GET /events/{id}/vendor-quotes` | List, newest first, without lines |
| `POST /events/{id}/vendor-quotes` | Add one by hand (201) |
| `GET`, `PUT /vendor-quotes/{id}` | One quote with lines, sources and problems; replace it, optionally confirm |
| `DELETE /vendor-quotes/{id}` | Delete it and its document (204) |
| `PUT /vendor-quotes/{id}/selected` | `{"selected": true}` chooses it for the price |
| `GET /events/{id}/quote-comparison?category=catering` | Compare the confirmed quotes |

```jsonc
// POST body. "confirm": true makes it confirmed; otherwise it is a draft.
{"vendor_name": "Green Fork Kitchen", "total": "219450.00", "tax_included": "no", "tax_amount": "10450.00", "deposit": "109725.00", "expires_on": "2027-01-15", "currency": "INR", "terms": "", "notes": "", "items": [{"category": "catering", "service": "food", "description": "Seasonal dinner", "amount": "209000.00"}], "confirm": true, "request_id": "0b5e6a0e-6f0c-4f0e-9d0e-0d8f1b1f2a10"}
// reply
{"id": "9c7b6846-...", "event_id": "37dff259-...", "document_id": null, "vendor_name": "Green Fork Kitchen", "status": "confirmed", "selected": false, "total": "219450.00", "expires_on": "2027-01-15", "created_at": "...", "categories": ["catering"], "tax_included": "no", "tax_amount": "10450.00", "deposit": "109725.00", "currency": "INR", "version": 1, "terms": "", "notes": "", "items": [{"id": "2e5f8f2e-...", "category": "catering", "service": "food", "description": "Seasonal dinner", "amount": "209000.00", "source": null}], "sources": {}, "problems": [], "difference": "0.00"}
```

- `request_id` (optional uuid, made by the client): the same id again returns the quote already saved, with 201, also
  after the event was closed. The first body wins. Ids are per workspace.
- `document_id` (optional, `POST` only): type in a quote beside a document that could not be read.
- `currency`: three capital letters. Empty or `null` means the workspace's. A `PUT` that leaves it out keeps the
  stored one. Nothing is converted. A document may name a currency unclearly (a bare `$` in an INR workspace): the quote then has an
  `other_currency` warning and cannot be chosen until a `PUT` sends `currency`. Its own `currency` shows the
  workspace's meanwhile, and the comparison shows `null`.
- `version` goes up with every `PUT`, not when choosing. Send it back on `PUT` to get 409 `quote_changed` instead of
  overwriting another change; without it the last save wins.
- An item's `id` keeps its place in the document. A discount is an amount below zero. `service` must belong to the
  category (see `/docs`).
- A confirmed quote stays confirmed, and every later save must still be free of blocking problems.

`problems` entries have `code`, `field`, `message`, `blocking`. Blocking: `no_vendor`, `no_items`, `no_amount`,
`no_category`, `no_total`, `total_differs`, `negative_category`. Warnings: `tax_not_stated`, `tax_amount_missing`,
`deposit_above_total`, `expired`, `other_currency`, `unverified`. `difference` is lines and tax minus the total.

`sources` and each item's `source` hold `page`, `words` and `verified`. See [what is
verified](architecture.md#what-is-verified).

```jsonc
// 422 on confirming
{"error": {"code": "quote_incomplete", "message": "This quote is not ready to confirm", "details": [{"field": "total", "message": "The lines are 100.00 under the quote total"}]}}
// 409 on choosing a quote in another currency
{"error": {"code": "currency_differs", "message": "This quote is in USD, and your prices are in INR", "details": []}}
// 409 on PUT with an old version
{"error": {"code": "quote_changed", "message": "This quote was changed somewhere else. Load it again before you change it", "details": []}}
// 409 on POST for a document that has a quote
{"error": {"code": "document_has_quote", "message": "This document already has a quote", "details": [{"quote_id": "bab47610-..."}]}}
```

**Choosing** needs a confirmed quote in the workspace's currency. Several vendors may be chosen for one category and
their amounts are added. A typed amount still wins. The reply is the full quote plus `paid_twice` and `may_overlap`
over all its categories.

```jsonc
// comparison, shortened
{"category": "catering", "guest_count": 150, "services": ["food", "other"], "past_amount": "337080.00", "past_per_guest": "2247.20", "past_count": 3, "quotes": [{"id": "9c7b6846-...", "vendor_name": "Green Fork Kitchen", "selected": true, "currency": "INR", "total": "219450.00", "category_amount": "219450.00", "per_guest": "1463.00", "past_difference": "-117630.00", "tax_included": "no", "tax_amount": "10450.00", "deposit": "109725.00", "deposit_percent": 50, "expires_on": "2027-01-15", "days_left": 22, "terms": "", "services": {"food": "209000.00"}}], "paid_twice": [], "may_overlap": ["food", "other"], "drafts": 0}
```

`category_amount` is the category's part of the quote with its share of tax. `past_difference` is that minus the
median of past events, `null` without any or for another currency. `paid_twice` names services that more than one
chosen vendor is paid for; `may_overlap` is the softer warning when another chosen vendor has an `other` line.
`drafts` counts quotes left out as unchecked.

## Proposals

A proposal is a change the assistant suggests. Nothing happens until you approve it.

| Endpoint | Does |
|---|---|
| `POST /proposals/{id}/approve` | Make the change, with the `content` you send |
| `POST /proposals/{id}/reject` | Turn it down. No body |

| `kind` | `content` | Approving |
|---|---|---|
| `add_task` | `title`, `due_date` (or `null`) | Adds the task, in the event's stage |
| `message_draft` | `recipient`, `body` (1 to 4000 characters) | Keeps the draft. Nothing is sent |
| `select_quote` | `quote_id`, `vendor_name`, `total`, `currency`, `paid_twice` | Chooses the vendor quote for the price |

```jsonc
// body of approve. "quote_version" is only for select_quote
{"content": {"title": "Book the mehendi artist", "due_date": "2027-02-01"}, "quote_version": null}
// reply of both
{"id": "5d0c1a7e-...", "kind": "add_task", "content": {"title": "Book the mehendi artist", "due_date": "2027-02-01"}, "quote_version": null, "status": "approved", "expires_at": "2026-12-31T16:27:25Z"}
```

- `status` is `pending`, `approved`, `rejected` or `expired`. A proposal expires after 7 days.
- Send all fields of `content`. A task and a message may be edited first. A quote may not: send `content` and
  `quote_version` as you got them, or get 409 `quote_changed`. Only `paid_twice` may differ, as it is worked out again
  on each read.
- `quote_changed` also comes when the quote was edited since. Choosing it can fail as in [Vendor
  quotes](#vendor-quotes): `quote_not_confirmed`, `currency_differs`, `vendor_quote_not_found`.
- Approving the same content again, or rejecting again, returns the same reply and changes nothing. Any other second
  decision gets 409 `proposal_decided`, and one that comes too late 409 `proposal_expired`.
- A closed event refuses approving (409 `event_closed`), not rejecting.
- `content` of another kind gets 422 `validation_error`.
