# Backend Foundation and Pricing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A tested, fast API where a planner signs in, tracks events through stages, adds past events, and saves an explainable client price.

**Architecture:** Routers handle HTTP, services hold business rules and queries, models hold tables. Pricing is a pure function with no database access. The API is stateless and async.

**Tech Stack:** Python 3.12, uv, FastAPI, SQLAlchemy 2 async, psycopg 3, Alembic, Pydantic Settings, PyJWT, pytest, httpx, Ruff, Locust.

**Spec:** `docs/superpowers/specs/2026-12-24-event-planner-design.md`

## Plan sequence

1. **This plan:** backend foundation, events, past events, pricing
2. Web app for those features, after the owner approves mockups
3. Worker, uploads, quote extraction, review and comparison
4. Contract search, MCP server, assistant and approvals
5. Full load test, sample data and documentation pass

## Global Constraints

- All paths below are relative to `event-planner/`; run Python commands in `event-planner/backend/`.
- Free tools only. No hard-coded URLs, keys or origins. No CORS wildcard.
- No hand-written source file over 300 lines. Comments explain why.
- No emoji in code or docs.
- Money is `Decimal` in Python, `Numeric(12, 2)` in Postgres and a string in JSON. Round half up to 0.01 only on output amounts.
- All vendor costs include vendor tax.
- Every query filters on the workspace from the verified login. Another workspace's row returns 404.
- Every list uses cursor pagination: default 25, maximum 100.
- Error body is always `{"error": {"code": str, "message": str, "details": list}}`.

## Review Focus

- CSV saved by Excel, with a byte-order mark and amounts like `"4,200"`: imports correctly (Task 5).
- Planner double-clicks Save on a client quote: two numbered versions, never a server error (Task 7).
- Guest count of zero or below: rejected with 422, never a division error (Task 3).
- Login key service unreachable: 503, not "invalid login" (Task 2).
- Damaged page cursor: 400 with a clear message (Task 3).

## File Structure

```
backend/
  pyproject.toml, uv.lock, alembic.ini, .env.example
  app/main.py                  create_app, CORS, routers
  app/core/settings.py         environment settings
  app/core/database.py         engine and session
  app/core/errors.py           AppError and handlers
  app/core/logging.py          request id and duration logs
  app/core/auth.py             token check, current workspace
  app/core/pagination.py       cursor encoding
  app/models/                  base, enums, workspace, event, client_quote
  app/schemas/                 workspace, event, past_event, pricing
  app/routers/                 health, workspaces, events, tasks, past_events, pricing
  app/services/                workspaces, stages, events, tasks, past_events,
                               csv_import, pricing, price_builder, client_quotes
  migrations/
  scripts/check_file_length.py
  tests/conftest.py, factories.py, unit/, integration/, load/
README.md, .gitignore, docs/{setup,architecture,api,testing}.md
```

---

### Task 1: Running API with settings, CORS, errors and database

**Files:**
- Create: `.gitignore`, `README.md`, `docs/setup.md`, `backend/pyproject.toml`, `backend/.env.example`, `backend/app/main.py`, `backend/app/core/{settings,database,errors,logging}.py`, `backend/app/routers/health.py`, `backend/app/models/base.py`, `backend/alembic.ini`, `backend/migrations/env.py`, `backend/scripts/check_file_length.py`
- Test: `backend/tests/conftest.py`, `backend/tests/unit/test_settings.py`, `backend/tests/unit/test_file_length.py`, `backend/tests/integration/test_health.py`

**Interfaces:**
- Produces: `Settings` with `database_url: str`, `cors_origins: list[str]`, `auth_issuer: str`, `auth_jwks_url: str`, `auth_audience: str = "authenticated"`, `db_pool_size: int = 10`, `db_max_overflow: int = 5`, `statement_timeout_ms: int = 5000`; `get_settings() -> Settings`
- Produces: `create_app(settings: Settings | None = None) -> FastAPI`; `get_session() -> AsyncIterator[AsyncSession]`
- Produces: `AppError(status: int, code: str, message: str, details: list | None = None)`
- Produces: `Base` with `id: UUID` and `created_at: datetime` (UTC)
- Produces fixtures: `client`, `session`; each test rolls back its changes

- [ ] **Step 1:** Run `git init -b main` in `event-planner/`, then `uv init --python 3.12` in `backend/` and add the stack's dependencies. `.gitignore` covers `.env`, `.venv`, `node_modules`, caches; `.env.example` stays tracked.
- [ ] **Step 2: Write failing tests**

```python
def test_missing_database_url_names_the_setting(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with pytest.raises(ValidationError, match="database_url"):
        Settings(_env_file=None)

def test_wildcard_origin_is_rejected(valid_env):
    with pytest.raises(ValidationError, match="wildcard"):
        Settings(_env_file=None, cors_origins=["*"])

async def test_allowed_origin(client):
    r = await client.get("/health", headers={"Origin": "http://allowed.test"})
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == "http://allowed.test"
    assert r.headers["x-request-id"]

async def test_unknown_origin_gets_no_cors_header(client):
    r = await client.get("/health", headers={"Origin": "http://other.test"})
    assert "access-control-allow-origin" not in r.headers

async def test_ready_is_503_when_database_is_down(client_with_dead_database):
    r = await client_with_dead_database.get("/ready")
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "database_unavailable"

def test_file_length_check(tmp_path):
    (tmp_path / "long.py").write_text("x = 1\n" * 301)
    assert find_long_files([tmp_path], limit=300) == [tmp_path / "long.py"]
```

- [ ] **Step 3:** Run `uv run pytest`. Expected: FAIL on imports.
- [ ] **Step 4:** Implement the interfaces. Use psycopg with `prepare_threshold=None` so Supabase's transaction pooler works. Set the timeout with `SET LOCAL statement_timeout` when a session begins. `/health` does not touch the database; `/ready` runs `SELECT 1`. Logs are JSON lines with request id, method, path, status and duration; never tokens or bodies.
- [ ] **Step 5:** Run `createdb event_planner_test`, then `uv run pytest && uv run ruff check . && uv run python scripts/check_file_length.py`. Expected: all pass.
- [ ] **Step 6:** Write the README (purpose, status, quick start, structure, links) and `docs/setup.md` (Postgres, Supabase keys, env values). Commit: `feat: add API foundation`.

### Task 2: Login and workspaces

**Files:**
- Create: `backend/app/core/auth.py`, `backend/app/models/{enums,workspace}.py`, `backend/app/schemas/workspace.py`, `backend/app/services/workspaces.py`, `backend/app/routers/workspaces.py`, one migration
- Test: `backend/tests/integration/{test_auth,test_workspaces}.py`; extend `conftest.py`

**Interfaces:**
- Consumes: `get_session`, `AppError`, `Settings`
- Produces: `ChargeKind` = `markup | flat_fee | percent_fee`
- Produces: `Workspace(owner_user_id: UUID unique, business_name, currency: str, charge_kind=markup, charge_value=Decimal("20"), yearly_increase=Decimal("0"), client_tax_rate=Decimal("0"))`; rates are percentages
- Produces: `current_user_id() -> UUID` and `current_workspace() -> Workspace` dependencies
- Produces endpoints: `POST /workspaces`, `GET /workspaces/me`, `PATCH /workspaces/me`
- Produces fixtures: `make_token(user_id, **claims)`, `planner_client`, `other_planner_client`

- [ ] **Step 1: Write failing tests**, signing tokens with a generated ES256 key:

```python
@pytest.mark.parametrize("bad", ["missing", "expired", "wrong_issuer", "wrong_audience", "wrong_key"])
async def test_bad_login_is_401(client, bad_auth, bad):
    r = await client.get("/workspaces/me", headers=bad_auth(bad))
    assert r.status_code == 401

async def test_key_service_down_is_503(client_with_dead_jwks, good_auth):
    r = await client_with_dead_jwks.get("/workspaces/me", headers=good_auth)
    assert (r.status_code, r.json()["error"]["code"]) == (503, "login_unavailable")

async def test_new_workspace_defaults(new_user_client):
    r = await new_user_client.post("/workspaces", json={"business_name": "Asha Events", "currency": "INR"})
    assert r.status_code == 201
    assert (r.json()["charge_kind"], r.json()["charge_value"]) == ("markup", "20.00")

async def test_second_workspace_is_409(planner_client):
    r = await planner_client.post("/workspaces", json={"business_name": "B", "currency": "USD"})
    assert r.status_code == 409
```

Also assert: a signed-in user without a workspace gets 404 `workspace_required`; `PATCH` rejects a currency change and negative rates with 422.

- [ ] **Step 2:** Run the two files. Expected: FAIL.
- [ ] **Step 3:** Implement. Accept only ES256 and RS256. Cache signing keys, and fetch them in a thread so the event loop is not blocked. Currency is a three-letter uppercase code.
- [ ] **Step 4:** Run `uv run alembic upgrade head && uv run pytest`. Expected: PASS. Commit: `feat: add login and workspaces`.

### Task 3: Events and stages

**Files:**
- Create: `backend/app/models/event.py`, `backend/app/core/pagination.py`, `backend/app/schemas/event.py`, `backend/app/services/{stages,events}.py`, `backend/app/routers/events.py`, `backend/tests/factories.py`, one migration
- Test: `backend/tests/unit/test_stages.py`, `backend/tests/integration/{test_events,test_isolation}.py`

**Interfaces:**
- Consumes: `current_workspace`
- Produces: `Stage` = `inquiry | quoted | booked | planning | event_week | completed | cancelled`; `EventType` = `wedding | corporate | birthday | other`; `Category` = `venue | catering | photography | decor | music | other`
- Produces: `Event(workspace_id, name, client_name, event_type, guest_count, event_date: date, stage, needed_categories: list[Category], charge_kind, charge_value, charged_amount: Decimal | None)`; charge values copy the workspace defaults on creation
- Produces: `EventCost(workspace_id, event_id, category, amount)`, unique on event and category
- Produces: `check_move(current: Stage, target: Stage) -> None`; `get_event(session, workspace_id, event_id) -> Event`
- Produces: `Page[T]` = `{items, next_cursor}`; `encode_cursor(created_at, id) -> str`; `decode_cursor(str) -> tuple[datetime, UUID]`
- Produces endpoints: `POST /events`, `GET /events?stage=&cursor=&limit=`, `GET /events/{id}`, `PATCH /events/{id}`, `POST /events/{id}/stage`, `POST /events/{id}/complete`

Stage rule: a planner may move freely among the five active stages. `cancelled` is reachable from any active stage. `completed` is reachable only through `/complete`. Both are final.

- [ ] **Step 1: Write failing tests**

```python
def test_active_stages_move_freely():
    check_move(Stage.INQUIRY, Stage.BOOKED)
    check_move(Stage.BOOKED, Stage.QUOTED)

@pytest.mark.parametrize("current,target", [
    (Stage.COMPLETED, Stage.PLANNING), (Stage.CANCELLED, Stage.INQUIRY), (Stage.PLANNING, Stage.COMPLETED)])
def test_blocked_moves(current, target):
    with pytest.raises(AppError) as e:
        check_move(current, target)
    assert e.value.status == 409

@pytest.mark.parametrize("guests", [0, -5])
async def test_guest_count_must_be_positive(planner_client, event_body, guests):
    r = await planner_client.post("/events", json=event_body | {"guest_count": guests})
    assert r.status_code == 422

async def test_bad_cursor_is_400(planner_client):
    assert (await planner_client.get("/events?cursor=damaged")).status_code == 400

async def test_pages_have_no_gaps_or_repeats(planner_client, thirty_events):
    first = (await planner_client.get("/events")).json()
    second = (await planner_client.get(f"/events?cursor={first['next_cursor']}")).json()
    ids = [e["id"] for e in first["items"] + second["items"]]
    assert (len(first["items"]), len(ids), len(set(ids))) == (25, 30, 30)

async def test_other_workspace_event_is_404(other_planner_client, event):
    assert (await other_planner_client.get(f"/events/{event.id}")).status_code == 404

async def test_complete_requires_every_needed_cost(planner_client, event):
    r = await planner_client.post(f"/events/{event.id}/complete", json={"charged_amount": "9000", "costs": {}})
    assert r.status_code == 422
```

Also assert: completing with all costs stores them, `charged_amount` and stage `completed` in one transaction; the isolation test repeats for `PATCH`, `/stage` and `/complete`; listing 5 and 25 events runs the same number of queries.

- [ ] **Step 2:** Run the three files. Expected: FAIL.
- [ ] **Step 3:** Implement. Order lists by `(created_at, id)` descending. Indexes: `(workspace_id, created_at, id)`, `(workspace_id, stage, created_at, id)`, `(workspace_id, event_type, stage, guest_count)`.
- [ ] **Step 4:** Migrate and run `uv run pytest`. Expected: PASS. Commit: `feat: add events and stages`.

### Task 4: Tasks and deadlines

**Files:**
- Create: `backend/app/schemas/task.py`, `backend/app/services/tasks.py`, `backend/app/routers/tasks.py`, one migration
- Modify: `backend/app/models/event.py`, `backend/app/services/events.py`
- Test: `backend/tests/integration/test_tasks.py`

**Interfaces:**
- Consumes: `get_event`, `Stage`, `Page`
- Produces: `EventTask(workspace_id, event_id, stage, title, due_date: date | None, done: bool)`; `add_default_tasks(session, event) -> None`
- Produces endpoints: `GET /events/{id}/tasks`, `POST /events/{id}/tasks`, `PATCH /tasks/{id}`, `DELETE /tasks/{id}`
- Changes: `POST /events/{id}/stage` returns `{event, unfinished_tasks: int}`, counting unfinished tasks in the stage being left

Default tasks, created with the event:

| Stage | Titles |
|---|---|
| inquiry | Confirm date and guest count; Ask for budget and priorities |
| quoted | Collect vendor quotes; Send client price |
| booked | Sign client contract; Pay vendor deposits |
| planning | Confirm menu; Finalise schedule |
| event_week | Confirm vendor arrival times; Share final guest count |

- [ ] **Step 1: Write failing tests:** new event has 10 tasks; moving `inquiry` to `quoted` with two unfinished tasks succeeds with `unfinished_tasks == 2`; task can be edited, finished and deleted; another workspace gets 404 for all four endpoints; blank title is 422.
- [ ] **Step 2:** Run the file. Expected: FAIL.
- [ ] **Step 3:** Implement with an index on `(workspace_id, event_id, created_at, id)`.
- [ ] **Step 4:** Run `uv run pytest`. Expected: PASS. Commit: `feat: add event tasks`.

### Task 5: Past events and CSV import

**Files:**
- Create: `backend/app/schemas/past_event.py`, `backend/app/services/{past_events,csv_import}.py`, `backend/app/routers/past_events.py`
- Test: `backend/tests/unit/test_csv_import.py`, `backend/tests/integration/test_past_events.py`

**Interfaces:**
- Consumes: `Event`, `EventCost`, `Page`
- Produces: `PastEventIn(name, event_type, event_date, guest_count, charged_amount: Decimal | None, costs: dict[Category, Decimal])`
- Produces: `parse_past_events(data: bytes) -> list[PastEventIn]`, raising `AppError(422, "invalid_csv", ..., details=[{"row", "column", "message"}])`
- Produces endpoints: `GET /past-events`, `POST /past-events`, `POST /past-events/import`

Past events are `Event` rows in stage `completed`, so completed and imported events feed pricing the same way. They receive no default tasks. CSV header: `name,event_type,event_date,guest_count,charged,venue,catering,photography,decor,music,other`. Dates are `YYYY-MM-DD`. Blank cost means "not used". Limits: 1 MB and 1,000 rows. Any bad row rejects the whole file.

- [ ] **Step 1: Write failing tests**

```python
HEADER = "name,event_type,event_date,guest_count,charged,venue,catering,photography,decor,music,other\n"

def test_excel_file_with_bom_and_commas():
    data = ("\ufeff" + HEADER + 'Rao,wedding,2025-02-10,150,"14,500","4,200",6300,,,,\n').encode()
    event = parse_past_events(data)[0]
    assert event.costs == {Category.VENUE: Decimal("4200"), Category.CATERING: Decimal("6300")}
    assert event.charged_amount == Decimal("14500")

def test_errors_name_row_and_column():
    data = (HEADER + "Rao,wedding,10/02/2025,150,,1,,,,,\n").encode()
    with pytest.raises(AppError) as e:
        parse_past_events(data)
    assert (e.value.details[0]["row"], e.value.details[0]["column"]) == (2, "event_date")
```

Also assert: missing header column, non-UTF-8 file, negative amount, row with no costs, and 1,001 rows each give 422; a file with one bad row saves nothing; a file over 1 MB gives 413.

- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3:** Implement with the standard `csv` module and bulk inserts.
- [ ] **Step 4:** Run `uv run pytest`. Expected: PASS. Commit: `feat: add past events and CSV import`.

### Task 6: Pricing rules

**Files:**
- Create: `backend/app/services/pricing.py`
- Test: `backend/tests/unit/test_pricing.py`

**Interfaces:**
- Consumes: `Category`, `ChargeKind`
- Produces frozen dataclasses:
  - `PastEvent(id: UUID, name: str, guest_count: int, year: int, costs: dict[Category, Decimal], charged: Decimal | None)`
  - `PriceInput(guest_count: int, year: int, categories: list[Category], charge_kind, charge_value, yearly_increase, client_tax_rate, selected: dict[Category, Decimal], overrides: dict[Category, Decimal])`
  - `PriceLine(category, amount: Decimal | None, low: Decimal | None, high: Decimal | None, basis: Basis, match_count: int, low_confidence: bool)`
  - `PriceResult(lines, cost, cost_low, cost_high, fee, subtotal, tax, total, complete: bool, similar: list[PastEvent])`; `fee` is zero for markup
- Produces: `Basis` = `override | selected_quote | past_events | missing`; `is_similar_size(new: int, past: int) -> bool`; `suggest_price(data: PriceInput, past: list[PastEvent]) -> PriceResult`

Rules: basis priority is override, selected quote, past events, missing. Catering compares cost per guest, then multiplies by the new guest count. Increase is `amount * (1 + rate/100) ** max(0, new_year - past_year)`. Low confidence means one or two matches with basis `past_events`. When any line is missing, `complete` is false and all totals are `None`. For override or selected quote, that amount is also the line's low and high in `cost_low` and `cost_high`. The caller supplies past events already filtered by type; this function applies the size rule.

- [ ] **Step 1: Write failing tests**

```python
def test_size_match_includes_thirty_percent_edges():
    assert is_similar_size(100, 70) and is_similar_size(100, 130)
    assert not is_similar_size(100, 69) and not is_similar_size(100, 131)

def test_catering_scales_per_guest(price_input, past):
    result = suggest_price(price_input(guests=180, categories=[CATERING]),
                           [past(150, catering="5700"), past(160, catering="6720"), past(200, catering="9200")])
    assert result.lines[0].amount == Decimal("7560.00")   # median 42 per guest

def test_markup_matches_the_design_example(price_input):
    result = suggest_price(price_input(charge=("markup", "20"),
        overrides={VENUE: "4800", CATERING: "7560", PHOTOGRAPHY: "1700"}), [])
    assert (result.cost, result.total) == (Decimal("14060.00"), Decimal("16872.00"))

@pytest.mark.parametrize("kind,value,fee,tax,total", [
    ("flat_fee", "1500", "1500.00", "2070.00", "13570.00"),
    ("percent_fee", "10", "1000.00", "1980.00", "12980.00")])
def test_fee_and_tax(price_input, kind, value, fee, tax, total):
    r = suggest_price(price_input(charge=(kind, value), tax_rate="18", overrides={VENUE: "10000"}), [])
    assert (r.fee, r.tax, r.total) == (Decimal(fee), Decimal(tax), Decimal(total))
```

Also assert: two matches are low confidence and three are not; no match gives `missing`, `complete is False`, `total is None`; 10 percent increase over two years turns 1000 into 1210.00; an event later than the new one gets no decrease; override beats selected quote, which beats past events; `similar` contains only size-matched events.

- [ ] **Step 2:** Run the file. Expected: FAIL.
- [ ] **Step 3:** Implement with `statistics.median`; no database or HTTP imports.
- [ ] **Step 4:** Run the file. Expected: PASS. Commit: `feat: add pricing rules`.

### Task 7: Price builder and saved client quotes

**Files:**
- Create: `backend/app/models/client_quote.py`, `backend/app/schemas/pricing.py`, `backend/app/services/{price_builder,client_quotes}.py`, `backend/app/routers/pricing.py`, one migration
- Test: `backend/tests/integration/{test_price_builder,test_client_quotes}.py`

**Interfaces:**
- Consumes: `suggest_price`, `get_event`, `Workspace`
- Produces: `PriceOverride(workspace_id, event_id, category, amount)`, unique on event and category; `ClientQuote(workspace_id, event_id, version: int, total, snapshot: dict)`, unique on event and version
- Produces: `build_price(session, workspace, event) -> PriceResult`; `selected_quote_totals(session, event) -> dict[Category, Decimal]`, returning `{}` until plan 3 adds vendor quotes
- Produces endpoints: `GET /events/{id}/price`, `PUT /events/{id}/price` (body: `charge_kind`, `charge_value`, `overrides`; replaces all overrides), `POST /events/{id}/client-quotes`, `GET /events/{id}/client-quotes`, `GET /client-quotes/{id}`, `GET /client-quotes/{id}/print`
- Print response has exactly: `business_name, client_name, event_name, event_date, guest_count, currency, services, planning_fee, tax, total, version, created_at`

- [ ] **Step 1: Write failing tests**

```python
async def test_double_save_creates_two_versions(planner_client, priced_event):
    url = f"/events/{priced_event.id}/client-quotes"
    responses = await asyncio.gather(planner_client.post(url), planner_client.post(url))
    assert [r.status_code for r in responses] == [201, 201]
    assert sorted(r.json()["version"] for r in responses) == [1, 2]

async def test_print_view_hides_internal_numbers(planner_client, markup_quote):
    body = (await planner_client.get(f"/client-quotes/{markup_quote.id}/print")).json()
    assert set(body) == PRINT_FIELDS
    assert body["planning_fee"] is None
    assert body["services"] == ["venue", "catering"]
```

Also assert: saving an incomplete price is 409 `price_incomplete`; changing overrides later leaves a saved quote unchanged; only the same type and workspace feed the price; cancelled and active events do not; other workspaces get 404 on every endpoint; building a price from 3 or 50 past events runs the same number of queries. The double-save test uses separate committed sessions and cleans up after itself.

- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3:** Implement. Lock the event row while assigning a version. Filter type, stage and size in SQL, and use the 50 most recent matches.
- [ ] **Step 4:** Run `uv run pytest`. Expected: PASS. Commit: `feat: add price builder and client quotes`.

### Task 8: Speed check and documentation

**Files:**
- Create: `backend/tests/load/{seed,locustfile}.py`, `docs/{architecture,api,testing}.md`
- Modify: `README.md`, `docs/setup.md`

**Interfaces:**
- Consumes: all endpoints above
- Produces: `uv run python tests/load/seed.py`, which creates 1,000 events in a separate `event_planner_load` database and local signing keys

- [ ] **Step 1:** Write the seed script. It refuses to run unless the database name ends in `_load`.
- [ ] **Step 2:** Write the Locust test: 50 users, 80 percent reads (`/events`, `/events/{id}`, `/events/{id}/price`) and 20 percent saves (task and event edits). It exits with an error if any request fails, the 95th percentile for reads reaches 200 ms, or for saves reaches 300 ms.
- [ ] **Step 3:** Start the API with two workers and run the test for 60 seconds. Expected: targets met. If not, inspect slow queries with `EXPLAIN ANALYZE`, fix the cause and rerun; do not relax the target.
- [ ] **Step 4:** Write the docs: architecture (request flow, folder roles, pricing rules), API (endpoints with examples), testing (commands and measured results with the machine used). Follow the README's quick start in a fresh clone and confirm it works.
- [ ] **Step 5:** Run `uv run pytest && uv run ruff check . && uv run python scripts/check_file_length.py`. Expected: PASS. Commit: `docs: add guides and load test results`.
