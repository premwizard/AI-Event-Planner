# Search and Assistant Implementation Plan (Phase 4)

> **DRAFT, UNFINISHED.** Decisions are settled unless marked OPEN. Tasks are an outline: exact interfaces still need writing.

**Goal:** Contract answers with file and page, and an assistant whose changes always wait for the planner's approval.

**Architecture:** The worker splits document pages into passages and embeds them. Search merges vector and keyword matches. A LangGraph run calls tools on an in-process MCP server that uses the normal services. Write tools only store a proposal; plain code applies it after approval.

**Spec:** `docs/superpowers/specs/2026-12-24-event-planner-design.md`. **Visual source of truth:** `design/event-workspace.html`, `design/direction.md`.

## Decisions

- **Identity.** The MCP server is built per run, in process, around a fixed `ToolScope(workspace_id, event_id, run_id)`. No tool has a workspace or event argument, so the adapter has nothing for the model to fill in. OPEN: check that extra arguments are refused or ignored.
- **MCP packages.** Use `langchain.mcp.MCPAdapter` (extra `langchain[mcp]`, which brings `fastmcp`), not `langchain-mcp-adapters`: LangChain's migration guide replaces that package, and 0.3.2 requires `mcp<2` while the SDK is at 2.4.1. The adapter's source accepts the official SDK's `MCPServer` directly. It is in beta and warns on import; pytest turns warnings into errors, so that one warning needs a filter.
- **Approvals.** A `assistant_proposals` row holds the exact content, a version, a fingerprint of the data it relied on, an expiry and a status. Approve sends the version seen. One transaction locks the row, checks pending, not expired, version and fingerprint, applies the change and marks it applied. A second approve changes nothing; changed data gives 409. An edit makes a new version. The graph's resume value is only a signal and is never trusted.
- **Services.** `create_task` commits by itself today. It needs a variant without the commit so that the change and the proposal status are saved together.
- **Interrupt.** `interrupt()` sits in its own node after the tools node, because LangGraph reruns the interrupted node from its first line. Proposals are unique per run and content.
- **Document text.** Passages reach the model marked as quoted data, and no tool can approve. Worst case if a model obeys a document: a wrong answer or a misleading proposal, which the planner sees exactly before anything changes. Answers are shown as plain text, with no model-made links or images.
- **Checkpoints.** One thread per run; its id is the id of an `assistant_runs` row, always looked up by workspace and event first. Messages live in our own table, so a checkpoint is deleted when its run ends or its proposal is decided or expires. A daily job removes leftovers.
- **Streaming.** `POST` returning `text/event-stream`, read with fetch because EventSource cannot send the login header. Request sessions already close before the reply (`scope="function"`); each tool opens its own short session.
- **Crash after a reply starts.** `RequestContextMiddleware` re-raises, and uvicorn then logs the message. Catch errors inside the stream, log only the type and code path, send an `error` event and end normally. The middleware must also raise a clean replacement without the original error. Keep LangSmith tracing off, as it sends private text out.
- **Transaction pooler.** Give `AsyncPostgresSaver` its own small `AsyncConnectionPool` with `autocommit=True`, `prepare_threshold=None`, `row_factory=dict_row`. Do not use `from_conn_string`: it sets `prepare_threshold=0`. Run `setup()` once as a command over a direct or session connection, because it uses `CREATE INDEX CONCURRENTLY`. OPEN: test its pipeline mode through Supavisor.
- **Supabase tables.** OPEN: if the Data API is on, checkpoint tables in `public` need row level security.
- **Local database.** Homebrew's pgvector 1.0.0 supports only postgresql@18 and @19, and pgvector 1.0.0 itself needs Postgres 15 or later. Recommended: `brew install pgvector`, then a new project-only cluster made with the postgresql@18 programs in its own folder on another port, such as 5433. Leave Postgres 14 and the existing postgresql@18 data folder alone: the latter holds other databases and fails to start only because 5432 is taken.
- **Embedding model.** `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2` through FastEmbed 0.10.0: Apache-2.0, 0.22 GB listed, 384 numbers per vector, about 50 languages. The list has Hindi, Marathi, Gujarati and Urdu, not Tamil, Telugu, Bengali, Kannada, Malayalam or Punjabi. It reads only 128 tokens, so passages must be short. Hindi in Latin letters is not listed and names are likely weak, so keyword search must carry them. Memory use and Hindi quality are NOT MEASURED.
- **Vector index.** Start with exact search filtered by workspace and event; pgvector's guide suggests this when a filter matches few rows. The spec asks for a vector index, so confirm by measuring.

## Review Focus

- A model or document tries to reach another workspace or event.
- An approval is sent twice, late, or after the data changed.
- A crash or disconnect halfway through a reply.
- Nothing relevant is found: the assistant says so and cites nothing.
- Names and mixed Hindi and English are missed by vector search.

## Tasks (OUTLINE, interfaces missing)

- [ ] 1. Project-only Postgres 18 with pgvector, dependencies, embedding wrapper; measure memory and Hindi results.
- [ ] 2. `app/ai/chunking.py`, `app/ai/search_ranking.py`, `tests/ai_search/` (design in the phase 4 core-a report).
- [ ] 3. Passage table, embedding job, search service and endpoint.
- [ ] 4. MCP server: event summary, budget, compare quotes, similar events, search documents; proposals for task, message draft, quote selection.
- [ ] 5. Runs, messages and proposals tables; graph with at most six tool rounds; approve, edit, reject.
- [ ] 6. Streaming endpoint, limits, cleanup job, log fix.
- [ ] 7. Assistant panel matching the design.
- [ ] 8. Phase check and docs.
