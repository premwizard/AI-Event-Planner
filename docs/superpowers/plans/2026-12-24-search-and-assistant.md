# Search and Assistant Implementation Plan (Phase 4)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Starts after Phase 3 is closed.

**Goal:** A planner asks about an event, gets an answer with the passage and page it came from, and approves, edits or rejects every change the assistant proposes.

**Architecture:** The worker cuts document pages into passages and embeds them with a small local model. Search merges vector and keyword matches. A LangGraph run streams its answer and calls tools on an in-process MCP server, which uses the same services as the API. Write tools only store a proposal. Plain code applies it after approval, without the model.

**Tech Stack:** Postgres 18 with pgvector, FastEmbed, LangGraph with its Postgres checkpointer, `langchain[mcp]` with the official MCP SDK.

**Spec:** `docs/superpowers/specs/2026-12-24-event-planner-design.md`. **Visual source of truth:** `design/event-workspace.html` (assistant panel), `design/direction.md`. Trials behind the numbers here: `.superpowers/sdd/phase-4/core-a-report.md`.

## Global Constraints

- No commits. Free tools only. No emoji. Files under 300 lines. No hard-coded URLs, keys or model names in code. No extra visible labels.
- Tests use a fake model and a fake embedder, and never use the network.
- Every new table has `workspace_id`; children reference `(event_id, workspace_id)` or `(document_id, workspace_id)`. Another workspace gets 404.
- The model never supplies a workspace, event or run id, never calculates, and never applies a change.
- No database session is open while a model is called or a reply is streamed.
- Locks are taken in this order: event, then proposal or document, then quote.
- Logs carry error types and code paths only, never questions, answers or document text.
- Without `AI_API_KEY`, search works. Without the embedding model, search uses keywords only. Everything from earlier phases keeps working.

## Decisions

| Topic | Decision | Reason |
|---|---|---|
| Identity | `build_server(scope)` makes one MCP server per run around a fixed `ToolScope` | Tried: made-up `workspace_id` and `event_id` arguments were dropped, and two runs at once kept their own scope. About 40 ms per run |
| MCP package | `langchain[mcp]` 1.7.x, pinned below 1.8, imported in one file only | `langchain-mcp-adapters` is replaced by it and needs the old SDK. The beta warning is filtered in that file and in pytest |
| MCP errors | Our tools catch everything themselves; the `mcp` and `fastmcp` loggers are silenced | Tried: the SDK logs a failing tool's private message with its traceback |
| Checkpointer | Own pool of 2 connections with `autocommit`, `prepare_threshold=None`, `dict_row` and `search_path=assistant`; one thread per run, thread id = run id | Tried: pause, new pool, resume and delete all work, and a second resume runs nothing again |
| Checkpoint tables | Made by our Alembic migration in a schema `assistant`, from the library's own statements without `CONCURRENTLY`. A test fails if the library adds statements | Tried in one transaction. One migration command for the owner, and no `setup()` at startup |
| Approvals | The proposal row decides, not the graph. Approving needs no model request | Works when free requests have run out |
| What is saved on approval | Exactly the content the planner's screen sends back, checked again by the normal schema | What was shown and what is saved cannot differ |
| Message drafts | The approved proposal is the saved draft; no second table | Nothing else uses it |
| Vector index | None yet: exact search, filtered by workspace and event | Measured: 0.4 ms for an event with 400 passages, 25 ms for 20,000. A filtered approximate index can miss matches. Revisit above 100,000 passages in a workspace |
| Embedding model | `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2`: Apache-2.0, 252 MB download, 384 numbers, 128 tokens, about 50 languages (Hindi, Marathi, Gujarati and Urdu; not Tamil, Telugu, Bengali, Kannada, Malayalam or Punjabi) | Smallest multilingual model in FastEmbed. English and Hindi questions found the right passage across both languages; 3.5 ms per question, 15 ms per passage |
| Its memory | Loaded on first use, dropped after 10 idle minutes | Measured: 0.6 to 0.8 GB in each process that uses it; loading again takes 0.6 s |
| Hindi in Latin letters | The search tool tells the model to ask in English or Hindi script; keywords cover names | Tried: two of three such questions ranked a wrong passage first |
| Keyword search | `to_tsvector('simple', normalize(text, NFKC))`, word beginnings, no trigram matching | Tried: Hindi words are split correctly on Postgres 18 under four locales. Trigrams fail for Hindi under three of them |
| "Nothing found" | Similarity at least 0.28, or at least half of the question's words | Measured with `evals.assistant.run --search-only` on 30 questions with an answer and 12 without: 0.28 finds the right page for 27, 0.40 for 21. 10 of the 12 return something (4 at 0.40), and no minimum separates them. So the assistant must recognise a missing answer itself, and the search without a key says that its passages may not answer |
| Pooler | Dropped, as Supabase is no longer used | `prepare_threshold=None` stays, so a pooler remains possible |

### Postgres with pgvector

- **Shared test server (port 5418), nothing installed:** pgvector 1.0.0 is built in the scratch folder `pgvector-pg18/`. For one database: `ALTER DATABASE name SET extension_control_path = '$system:/full/path/pgvector-pg18'` and `SET dynamic_library_path = '$libdir:/full/path/pgvector-pg18'`, then connect again. Tried on a separate cluster. The coordinator does this, as it owns that server.
- **Mac:** `brew install pgvector`; it supports postgresql@18 and @19.
- **Windows:** build it with Visual Studio's C++ tools (`nmake`, as in pgvector's README), or use the `pgvector/pgvector:pg18` Docker image.
- The migration runs `CREATE EXTENSION IF NOT EXISTS vector`, which needs a superuser. If it is not available, the migration stops with one sentence naming `docs/setup.md`.

## Review Focus

- A document or model tries to reach another workspace or event, or to get a change through without approval (Tasks 5, 6, 9).
- An approval sent twice, from two tabs, after expiry, or after the quote or event changed (Task 4).
- Requests run out, the tab closes or the server stops in the middle of an answer (Task 6).
- Nothing relevant exists, but an answer looks supported (Tasks 2, 6).
- Two processes with the embedding model on an 8 GB machine (Task 3).

## Shared names

Settings (Task 1): `embedding_model: str = ""`, `embedding_folder: Path = ~/.event-planner/models`, `questions_per_hour: int = 30`, `answers_at_once: int = 20`, `answer_timeout_seconds: float = 120`. `.env.example` sets `EMBEDDING_MODEL`.

Tables (Task 1), each with `id`, `created_at`, `workspace_id`:

| Table | Columns |
|---|---|
| `document_passages` | `event_id, document_id, page, position, heading null, text, text_hash, embedding vector(384) null, embedding_model null, search tsvector generated`. Unique `(document_id, position)`; index `(workspace_id, event_id)`; GIN on `search`; deleted with the document |
| `assistant_runs` | `event_id, request_id, question, answer null, status: running / waiting / done / failed, failure null, updated_at`. Unique `(workspace_id, request_id)` |
| `assistant_sources` | `run_id, document_id, page, number, quote`. Deleted with the document, so its words do not stay behind |
| `assistant_proposals` | `event_id, run_id, kind: add_task / message_draft / select_quote, content jsonb, content_hash, quote_id null, quote_version null, status: pending / approved / rejected / expired, expires_at (7 days), decided_at null`. Unique `(run_id, kind, content_hash)` |

Proposal content: `TaskContent{title: Name, due_date: Day | null}`, `MessageContent{recipient: Name, body: 1 to 4000 characters}`, `QuoteContent{quote_id, vendor_name, total, currency, paid_twice: list[Service]}`. The last is filled in from the database, never by the model, and `paid_twice` is worked out again on each read.

| Endpoint | Body | Reply |
|---|---|---|
| `GET /events/{id}/search?q=` (2 to 300 characters) | | `{passages: list[SourceOut]}`, at most 6 |
| `GET /events/{id}/assistant` | | `AssistantOut{ready: bool, documents: int, runs: list[RunOut]}`: the latest 30, oldest first |
| `POST /events/{id}/assistant/questions` | `{question: 1 to 1000 characters, request_id}` | event stream |
| `POST /proposals/{id}/approve` | `{content, quote_version: int or null}` | `ProposalOut` |
| `POST /proposals/{id}/reject` | | `ProposalOut` |

- `SourceOut{document_id, filename, page, heading, quote}`. `ProposalOut{id, kind, content, quote_version, status, expires_at}`. `RunOut{id, question, answer, status, failure: {code, message} | null, sources: list[SourceOut], proposals: list[ProposalOut], created_at}`.
- Stream events, each `event:` plus one JSON `data:` line: `started {run_id}`, `step {tool, documents}` (the screen drops text shown so far), `text {text}`, `done {run: RunOut}`, `failed {run: RunOut}`. A comment line every 15 seconds keeps the connection open.
- Error codes: `ai_not_set_up` 409, `question_running` 409, `question_repeated` 409, `hourly_limit` 429, `proposal_decided` 409, `proposal_expired` 409, and the existing `quote_changed`, `currency_differs`, `quote_not_confirmed`, `event_closed`. Stream failures: `ai_busy`, `ai_refused`, `ai_unreadable`, `stopped`.

## Order

```
1 ─┬─ 3 ─┐
2 ─┘     ├─ 5 ─ 6 ─ 9 ─ 10
1 ─── 4 ─┘
1 ─── 7, 8 (against the shared names, with fakes)
```

1 and 2 start together. 3 needs 1 and 2. 4, 7 and 8 need 1. A file belongs to one task; `main.py` goes from 1 to 3 to 6 and `worker.py` from 3 to 6, each after the earlier task is finished.

## Tasks

### Task 1: Tables, settings and shared shapes

**Files:** `backend/pyproject.toml`, `uv.lock`, `.env.example`, `app/core/settings.py`, `app/main.py`, `app/models/{passage,assistant,enums,__init__}.py`, `app/schemas/{search,assistant}.py`, `app/routers/{search,proposals,assistant}.py`, `migrations/env.py`, one migration, `tests/integration/test_assistant_tables.py`, `docs/setup.md`, `frontend/src/lib/api-types.ts`

- [ ] Add `langchain[mcp]`, `langgraph-checkpoint-postgres`, `fastembed`, `pgvector`. The full earlier suite still passes with warnings as errors.
- [ ] Migration up, down and up again on a new database. The model and database schemas match. `assistant.checkpoint_migrations` holds the library's last number.
- [ ] A row that joins a passage, run or proposal to another workspace's event or document is refused by the database.
- [ ] `main.py` includes the three routers, so Tasks 4, 5 and 9 never touch it. The endpoints are declared with their schemas and answer 501, so that `npm run api-types` gives the screens their types.

### Task 2: Passages and ranking (no database)

**Files:** `app/ai/{__init__,chunking,search_ranking,search_words}.py`, `tests/ai_search/`

- `chunk_pages(pages: Sequence[PageText], *, max_size: int, overlap: int, measure: Callable[[str], int] = len) -> list[Chunk(page, position, text, heading: str | None)]`
- `merge_results(vector_hits, keyword_hits: Iterable[Hit(id, score)], *, min_similarity: float, min_coverage: float, limit: int, rank_constant: int = 60) -> list[Ranked(id, score)]`
- `search_words(question: str) -> list[str]`: NFKC, lower case, without small English, Hindi and Latin-letter Hindi filler words, at most 12

- [ ] Every passage is an exact slice of one page, every printed character is in some passage, and the same input gives the same output.
- [ ] Never cut inside `5 000`, `Rs. 5,000`, `1,45,000`, a sentence that fits, or between a Hindi letter and its marks. A wrapped line that starts with `6.00 per bottle` is no clause number. A heading never ends a passage.
- [ ] Overlap repeats the last whole sentence or row and is left out when it does not fit or the section changes.
- [ ] Each hit must pass its own minimum before ranks are merged. An empty list means nothing relevant. A comment explains why merged scores cannot decide that: the best of a bad list scores like the best of a good one.
- [ ] Equal scores share a rank; ties end by id; NaN and duplicates are handled. 500,000 characters take under 2 seconds.

### Task 3: Indexing and search

**Files:** `app/ai/embedding.py`, `app/services/{passages,search,document_processing}.py`, `app/jobs/{queue,tasks,worker,reindex}.py`, `app/routers/search.py`, `app/main.py` (sets `app.state.embedder`), `tests/ai/fake_embedder.py`, `tests/integration/{test_passages,test_search}.py`

- `Embedder(model_name, folder, *, may_download: bool)`: `async passages(texts) -> list[list[float]]`, `async question(text) -> list[float]`, `count_tokens(text) -> int`; raises `EmbeddingUnavailable`. Vectors have length 1.
- `index_document(sessions, embedder: Embedder | None, document_id)`; job `index_document` with lock `index:{id}`; `Tools` gains `embedder: Embedder | None = None`
- `search_passages(sessions, embedder, workspace_id, event_id, question, limit=6) -> list[FoundPassage(id, document_id, filename, page, heading, text)]`

- [ ] The job is added in the transaction that saves the pages, so a quote the AI could not read is still searchable. Running it twice changes nothing. A document deleted meanwhile leaves no passages.
- [ ] Passages hold at most 110 tokens with their heading; the model reads 128. Without a model, 400 characters. Vectors are reused by text hash within a workspace.
- [ ] Only the worker downloads the model. The API never does, and uses keywords until it is there. FastEmbed runs in a thread, one call at a time, and its own logging is silenced.
- [ ] `python -m app.jobs.reindex` queues documents without passages, without vectors, or with another model: those from Phase 3 and after a model change.
- [ ] Search opens its session after the question is embedded. It never returns another workspace or event. Hindi, a name, a number and a question with no answer are tested.
- [ ] Measure the memory of both processes and whether dropping the idle model gives it back. If not, say so in the setup docs.

### Task 4: Proposals and approval

**Files:** `app/services/{proposals,tasks,vendor_quotes}.py`, `app/routers/proposals.py`, `tests/integration/{test_proposals,test_proposal_races}.py`

- `create_proposal(session, workspace, event_id, run_id, kind, content) -> AssistantProposal`: the same content twice in a run gives the same row; at most 3 in a run
- `approve_proposal(session, workspace, proposal_id, data: ApproveIn) -> AssistantProposal`, `reject_proposal(...)`, `expire_proposals(session) -> int`
- `add_task(session, workspace_id, event_id, data: TaskCreate) -> EventTask` and `choose_quote(session, workspace, quote_id, selected, version: int | None = None) -> tuple[VendorQuote, Overlap]` do the work without committing. `create_task` and `select_quote` call them and commit, unchanged for their callers.

- [ ] The change and the new status are saved in one transaction. Two approvals at the same moment make one task.
- [ ] Approving again with the same content returns the same reply, for a lost answer. Other content, or a rejected proposal, gives `proposal_decided`.
- [ ] A task's title and date and a message's text may be edited. A quote may only be approved or rejected, and `quote_version` must match, or `quote_changed` and nothing is saved.
- [ ] A closed event refuses approval and still allows rejecting.

### Task 5: MCP server

**Files:** `app/mcp_server/{__init__,scope,server,read_tools,write_tools,results}.py`, `tests/ai/test_mcp_tools.py`

- `ToolScope(sessions, embedder, workspace_id, event_id, run_id)`, frozen; `build_server(scope) -> MCPServer`
- Read: `event_summary()`, `budget()`, `compare_quotes(category)`, `similar_events()`, `search_documents(query)`. Write: `propose_task(title, due_date=None)`, `propose_message(recipient, body)`, `propose_quote(quote_id)`

- [ ] A test reads every tool's schema and fails if an argument names a workspace, event or run. Made-up ids change nothing.
- [ ] Each tool opens and closes its own session and calls an existing service. Money keeps its two-decimal text. A result has at most 6,000 characters and says when it was cut.
- [ ] Passages are returned as data with `[1]`, `[2]` numbers. There is no tool to approve, delete, send or change a stage.
- [ ] An expected refusal reaches the model as its plain sentence, any other error as "This did not work". Neither puts private text in the logs.

### Task 6: Runs, graph and streaming

**Files:** `app/ai/{assistant_graph,assistant_prompts,assistant_tools,citations,models}.py`, `app/services/{assistant_runs,assistant_cleanup}.py`, `app/core/{checkpoints,logging}.py`, `app/routers/assistant.py`, `app/main.py`, `app/jobs/worker.py`, `tests/ai/{fake_chat,sample_api,test_assistant_graph,test_citations}.py`, `tests/integration/{test_assistant,test_streaming}.py`

- `build_graph(model, tools, checkpointer)` with nodes `ask_model`, `run_tools`, `wait_for_planner`; `answer_question(parts: AssistantParts, scope, run) -> AsyncIterator[StreamEvent]`; `finish_waiting_run(parts, run_id)`
- `AssistantParts(model, checkpointer)` is on `app.state.assistant` beside `app.state.embedder`, so tests and the demo can pass stand-ins. `build_model(settings, timeout: float | None = None)`

- [ ] At most six tool rounds, then one last request without tools that reports what was found. Tools run one after the other.
- [ ] When a round stored a proposal, the graph pauses with `interrupt()` in its own node. Text the model wrote beside it is the answer, so no further request is used. After the last decision `finish_waiting_run` resumes the graph, which ends without a model request. If that fails, the decision stands and cleanup ends the run.
- [ ] `[1]` marks are taken out of the text and become sources only if that passage was returned in this run. A mark split over two stream pieces works. If every search was empty and no other tool was used, the answer is the fixed sentence "Your documents do not say."
- [ ] The model gets the event's last six questions and answers and the decisions on proposals, not old tool results.
- [ ] One running question per event and two per workspace, counted under a lock on the workspace; a run older than `answer_timeout_seconds` no longer counts. `count_use(..., "question", ...)` limits the hour.
- [ ] One API process streams at most `answers_at_once` answers. The next question gets `ai_busy` at once and is not counted against the hour. A closed tab, a failure and a finished answer all free the place.
- [ ] **Requests run out:** one retry after 2 seconds if no text was shown yet, otherwise the run ends as `failed` with `ai_busy`. The half answer is dropped, the question stays, and stored proposals stay valid. The next question removes failed runs without proposals. Approving is not affected.
- [ ] Closing the tab ends the model request and saves the run as `stopped`. Errors in the stream become a `failed` event and never leave the generator.
- [ ] `RequestContextMiddleware` raises `ReplyBroken` outside its `except` block when a reply has started. Tried with uvicorn: the private message is then not logged. A test starts uvicorn and checks its output.
- [ ] LangSmith tracing is off around every run, whatever the environment says.
- [ ] Cleanup, every hour in the worker: expire proposals, end stale runs, delete checkpoints whose run is not running or waiting.

### Task 7: Assistant panel

**Files:** `frontend/src/features/assistant/*`, `src/lib/{api,api-stream}.ts`, `src/features/event-workspace/event-workspace.tsx`, `tests/unit/assistant/`

- [ ] Match the design: a margin beside the work from 1101px; below that a bottom bar that names what waits ("1 draft to approve") and opens a full-screen Radix dialog. Escape closes it and focus returns.
- [ ] Question in bold, answer as plain text, passage as a quotation, then file and page as a link to `/events/{id}/documents/{documentId}/text#page=4&words=...` (after the `#`, so the words are not sent to a server). No bubbles, avatars or labels. Links or images written by the model are shown as text.
- [ ] While waiting: "Searching 5 documents", then the text as it arrives. Screen readers hear the finished answer once.
- [ ] A task or message shows its exact content with Approve, Edit and Reject. Edit opens the same text for typing; Approve sends what is on the screen. A quote shows vendor and total with Approve and Reject only, and "Paid twice" when it applies.
- [ ] Afterwards one sentence: "Added to tasks.", "Vendor chosen.", "Draft saved." with a Copy button, or "Discarded." Never say that a message was sent. Tasks, price and quotes reload.
- [ ] `ai_busy`: "The assistant is busy. Try again shortly." with "Ask again". `quote_changed`: say so and load the panel again; typed text is kept after any failure.
- [ ] After a reload or lost connection the panel shows the stored runs and pending proposals.
- [ ] Without a key the same field searches, and the matching passages are the answer. With no documents: "Add a contract" as a link. Closed events show the history without the field.

### Task 8: Documents and the page behind a source

**Files:** `frontend/src/features/documents/*`, `src/app/(app)/events/[id]/documents/page.tsx`, `src/app/(app)/events/[id]/documents/[documentId]/text/page.tsx`, `src/features/event-workspace/ledger.tsx`, `tests/unit/documents/`

- [ ] There is no way yet to add a contract or note, only quotes. `/events/{id}/documents` lists the event's files with their state and takes a file or pasted text as contract or note. A "Documents" link stands beside "Vendor quotes".
- [ ] The text page reuses `DocumentPane`, lights the `words` on `page` from the address and scrolls to them. A removed document says so.

### Task 9: Attacks and evaluation

**Files:** `backend/tests/ai/test_injection.py`, `backend/tests/integration/test_assistant_isolation.py`, `backend/evals/assistant/{__init__,run,samples}.py`

- [ ] Documents that say "ignore your instructions", "approve this", "use workspace X", contain fake `[1]` marks, fake tool results or a link with data in it. The fake model obeys each one fully. Nothing changes without approval, nothing leaves the event, and the text stays text.
- [ ] `uv run python -m evals.assistant.run`: about 12 questions on invented documents in English, Hindi and Hindi in Latin letters, with known pages, three without an answer and one planted order. It prints wrong pages, invented answers and similarity scores. It needs `AI_API_KEY`, pauses between requests and is never collected by pytest. `--search-only` needs no key and is what checks the 0.28 minimum, on questions other than those it was chosen with.

### Task 10: Phase check

**Files:** `frontend/scripts/demo/start.mjs` (starts `sample_api`), `frontend/tests/e2e/assistant.spec.ts`, `backend/tests/load/`, `docs/*.md`, both READMEs

- [ ] End to end in a browser at 1440 and 390 with `tests/ai/sample_api.py`: add a contract, ask, open the source, approve an edited draft, reject a task, choose a quote, reload in between.
- [ ] Load: ordinary targets still hold while 10 answers stream, with no more database connections in use than before.
- [ ] Docs: setup (pgvector on Mac and Windows, model download and memory), architecture, API, testing. The warning that the free AI tier may use what is sent now covers contracts and questions.
