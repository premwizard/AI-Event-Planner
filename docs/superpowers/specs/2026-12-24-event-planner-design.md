# Event Planner Copilot: Design

Status: approved by the owner on 2026-12-24. The scale targets and printable quote details were added after that approval and are the author's proposals.

Items marked **(proposal)** were chosen by the author, not requested by the owner.

## Intent

A web app that helps event planners price an event, compare vendor quotes, and follow the event from first inquiry to completion. It must be useful enough to sell as a SaaS. It is also the owner's project for working with LangChain, LangGraph, RAG, tool calling and MCP, so each must do a real job.

First customers: small wedding planners running several events at once **(proposal)**.

## Goals

1. Suggest a client price for a new event using the planner's own past events.
2. Turn vendor quotes (PDF or pasted text) into comparable line items.
3. Answer contract questions with the source passage shown.
4. Track each event through clear stages, with tasks and deadlines.
5. Draft vendor and client messages that the planner approves.

## Non-goals for the first version

- Deployment: version one runs on the owner's Mac
- Gmail and Calendar connections, billing, team accounts, mobile app, client portal
- Sending messages: the planner copies an approved draft
- Scanned (image-only) PDFs: show a clear error and offer pasted text
- Multiple currencies per workspace: one is chosen at sign-up
- Sharing code with the later property manager and local business products

## Anti-goals

- A chatbot with a dashboard around it. Screens come first; the assistant supports them.
- Any price calculated by the language model.
- A generic template look.

## Constraints from the owner

- Python and FastAPI backend, Next.js frontend
- Free tools only while building and testing
- Settings in environment files; no hard-coded URLs; CORS handled
- Test cases, organised file structure, simple readable logic, useful comments
- No source file over 300 lines
- GitHub-style README and docs, no emoji
- Distinctive, UX-led interface; no stock or generated-looking component kit
- Simple screens with no unnecessary labels
- A strong backend that stays fast as users increase

## Approaches

| Approach | Trade-off | Decision |
|---|---|---|
| Python backend + Next.js | Two languages; best AI libraries and a proper product UI | Picked by the owner |
| TypeScript throughout | One language; fewer AI and document tools | Not picked |
| Python + Streamlit | Fastest demo; UI would be rebuilt to sell | Not picked |

## Stack

| Part | Choice | Free because |
|---|---|---|
| API | Python 3.12, FastAPI, SQLAlchemy, Alembic, uv | Open source |
| Agent | LangGraph, LangChain | Open source |
| Chat model | Gemini Flash-family model, set by env | Free tier, rate limited |
| Embeddings | Small local model through FastEmbed | Runs on the machine |
| Database | Postgres + pgvector | Local install for tests; Supabase free tier for the app |
| Login, files | Supabase Auth and Storage | Free tier |
| MCP | Official Python MCP SDK, LangChain MCP adapters | Open source |
| Web | Next.js, TypeScript, Tailwind, Radix unstyled primitives | Open source |
| Tests | pytest, Vitest, Playwright | Open source |

### Model choice

The app does not use a Claude Code subscription. Anthropic's documentation says developers building products should use API key authentication. The provider and model are env values read in one file, so moving to Claude or another provider needs a key and its LangChain package, not changes to features.

Free Gemini usage may be used by Google to improve its products, so testing uses sample data only. Real customer data requires a paid model tier. Automated tests use a fake model and use no quota. Rate-limit errors are retried briefly, then shown as "try again shortly" with work saved.

## Core behaviour

### Event stages

`Inquiry -> Quoted -> Booked -> Planning -> Event week -> Completed`, plus `Cancelled` from any stage before Completed.

- The planner moves the stage; the app never moves it automatically.
- Each stage has a short default task list the planner can edit. Tasks have an optional due date.
- Unfinished tasks produce a warning, not a block.
- On completion the planner confirms actual cost per category and the final amount charged. Only completed events feed future pricing.

### Suggested client price (proposal for the formula)

All arithmetic is plain Python using decimals.

1. Find the planner's completed events of the same type with a guest count within 30 percent.
2. For each needed category (venue, catering, photography, decor, music, other), take the median past cost. Catering is compared per guest; the rest per event.
3. Apply an optional yearly price increase set by the planner; default zero.
4. If vendor quotes have been selected for a category, use the sum of their line items in that category instead of the estimate.
5. Add categories, then the planner's charge, chosen per event: a markup percentage, a flat fee, or a percentage fee. Default is 20 percent markup, editable. A fee appears as its own line; markup does not.
6. Show the past events used, the low-to-high cost range, and what those clients were charged.

Tax basis (author's call): past costs, estimates and quote totals all include vendor tax, because that is what the planner pays. Quotes that do not state their tax are flagged. An optional client tax rate, default zero, is added as its own line after markup.

Fewer than three matching events in a category: mark it "low confidence". None: ask the planner to enter an estimate. New users can add past events by form or CSV so pricing is useful from day one. The planner can override any number; saved client quotes are versioned snapshots.

### Printable client quote

A saved client quote opens as a clean print page that the browser can save as PDF. It shows the planner's business name, client, event, included services, planning fee if used, client tax and final price. It never shows vendor costs, markup or internal notes. Services are listed without individual prices, so the total cannot reveal markup.

### Vendor quotes

Upload or paste -> model extracts vendor, line items (each with a category), total, tax, deposit, expiry and terms into a fixed schema -> code checks that lines add up -> planner corrects and confirms -> quote joins the comparison. Missing fields stay blank and are never guessed.

The comparison shows vendors in one category side by side: total, cost per guest, difference from the past-event median, deposit, expiry and missing items. The planner can select one or more.

Packages (author's call): category belongs to the line item, so a venue-plus-catering quote covers both without double counting. A category can also have several vendors, such as a florist and a lighting company under decor. A package price that is not broken down must be split by the planner during review.

### Contract search (RAG)

Quotes, contracts and planner notes are split into passages with page numbers, embedded and stored. Search combines vector and keyword matching, always filtered by workspace and optionally by event. Answers cite file and page. If no passage supports an answer, the assistant says so.

RAG is for text. Prices, dates and totals always come from database tables.

### Assistant (LangGraph)

A panel inside an event, aware of that event.

```
question -> choose tools -> run tools -> enough evidence?
                 ^------------- no -----------|
                                              yes -> answer with sources
change or draft requested -> show proposal -> planner approves / edits / rejects -> save
```

- Read tools: event summary, budget, compare quotes, similar events, search documents
- Write tools, always paused for approval: add task, save message draft, select vendor quote
- At most six tool rounds, then it reports what it found
- State is saved in Postgres so an approval survives a refresh
- Document text is untrusted: it cannot grant permission or skip approval

### MCP

One MCP server exposes these same tools by calling the same service functions as the API. The assistant connects through the MCP adapter. The signed-in workspace is supplied by the backend, never by the model. In this version the server is internal, not public.

## Screens

1. **Events**: events grouped by what needs attention, not a wall of stat cards
2. **Event workspace**: stage track, budget, tasks, vendors, assistant panel
3. **Price builder**: categories, past-event evidence and live total
4. **Quote comparison**: side-by-side vendors with differences highlighted
5. **Quote review**: original document beside extracted fields
6. **Past events**: history and CSV import
7. Sign in and settings (currency, markup, yearly increase)

```
Price builder                                 Mehta wedding, 180 guests
-----------------------------------------------------------------------
Category       Past events         This event        Basis
Venue          4,200 - 5,100       4,800             Selected quote
Catering       38 - 46 / guest     7,560             4 similar events
Photography    1,500 - 1,900       1,700             Low confidence (2)
-----------------------------------------------------------------------
Cost 14,060      Markup 20%        Client price 16,872     [Save quote]
```

UI principles: show a label only when the meaning is unclear without it; no decorative badges, taglines, helper text or repeated headings; form fields always keep accessible names. Own visual language and components built on accessible unstyled primitives; information-dense but calm; keyboard usable; WCAG AA contrast; responsive; designed empty, loading and error states. The owner approves mockups of screens 2, 3 and 4 before frontend work starts.

## Structure

```
event-planner/
  README.md
  docs/                architecture, setup, api, testing
  backend/
    .env.example
    app/
      main.py          app creation and CORS
      core/            settings, database, auth, errors
      models/          database tables
      schemas/         request and response shapes
      routers/         HTTP only, no business logic
      services/        pricing, quotes, events, documents
      jobs/            background work
      ai/              model factory, graph, prompts, extraction, retrieval
      mcp_server/      MCP tools calling services
    migrations/
    tests/             unit, integration, ai
  frontend/
    .env.example
    src/app/           pages
    src/components/    shared UI
    src/features/      events, pricing, quotes, documents, assistant
    src/lib/           API client and settings
    tests/
```

Rules: a check fails when a hand-written source file exceeds 300 lines. Comments explain why, not what each line does. Missing required settings stop startup with a clear message. Allowed CORS origins come from env, with no wildcard.

## Scale and speed

The API keeps no state in memory, so more copies can run behind a load balancer.

- **Slow work leaves the request.** Quote extraction and document embedding run in a separate worker through a Postgres-backed job queue (Procrastinate), so no extra service is needed. Uploads return at once with a status. Jobs retry safely without creating duplicates.
- **Database.** Async access, a bounded connection pool, indexes starting with workspace, a vector index, cursor pagination on every list, and no query per row. Statement timeouts stop runaway queries.
- **Assistant.** Replies stream to the browser. Model calls have timeouts, limited retries and a concurrency cap.
- **Fairness.** Per-workspace limits on uploads and assistant requests, stored in Postgres so they hold across API copies.
- **Caching.** Embeddings are reused by content hash. No shared response cache until measurements show a need.
- **Visibility.** Structured logs with request id and duration, plus health and readiness endpoints.

Targets, measured locally with 50 simultaneous users and 1,000 seeded events:

| Action | 95th percentile |
|---|---|
| Ordinary reads | under 200 ms |
| Ordinary saves | under 300 ms |
| Upload accepted (1 MB file, excluding storage provider time) | under 500 ms |

Model response time depends on the provider and is measured separately. The free model tier will be the first limit on real usage; growth needs a paid tier, not a redesign.

## Security

Every table row belongs to a workspace, and every query filters on the workspace from the verified login. One user owns one workspace in this version. Uploads are limited to PDF or text and 10 MB. Secrets stay in ignored env files.

## Testing

- Unit: pricing (including few or no matches), quote totals, stage rules
- Integration: API with local Postgres, CORS, and one workspace unable to read another's data
- AI with a fake model: extraction schema, tool loop limit, approval pause and resume, no-evidence answer
- Small manual evaluation with the real model on sample quotes with known answers
- Load: a repeatable script checking the targets above, and a test that query counts stay constant as lists grow
- Frontend: component tests, plus one end-to-end path from new event to saved client price

## Build order

1. Project setup, settings, login, events and stages
2. Past events and price builder (needs no AI)
3. Quote extraction, review and comparison
4. Contract search with sources
5. MCP tools, assistant and approvals
6. Load test, documentation pass and sample data

Tests, docs and UI are completed within each step. Each step ends in something usable.

## Success

A planner can add past events, create a new one, upload two competing quotes, choose one, save a client price they can explain, and get a cited contract answer, with all tests passing.

## Left to the builder

Exact model name, passage size, search weighting, database indexes, libraries for PDF text, and API paths.
