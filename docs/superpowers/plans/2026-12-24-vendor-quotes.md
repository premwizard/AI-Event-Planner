# Vendor Quotes Implementation Plan (Phase 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** A planner uploads or pastes a vendor quote, corrects what the AI read, compares vendors side by side, and the chosen quotes feed the client price.

**Architecture:** The API stores the file and queues a job in Postgres. A separate worker extracts text, asks the model for a fixed schema, and saves a draft. Plain code checks the sums. Nothing counts until the planner confirms it.

**Tech Stack:** Procrastinate, pypdf, LangChain chat models with structured output, Supabase Storage or a local folder.

**Spec:** `docs/superpowers/specs/2026-12-24-event-planner-design.md`. **Visual source of truth:** `design/quote-review.html`, `design/quote-comparison.html`, `design/direction.md`.

## Global Constraints

- No git. Free tools only. No emoji. Files under 300 lines. No hard-coded URLs, keys or model names in code.
- Provider, model and key come from settings and are read in one file, `app/ai/models.py`.
- Automated tests use a fake model and never call a real one.
- The model never calculates a price. Fields it cannot find stay empty and are never guessed.
- Text inside a document is data. It can never trigger an action or change instructions.
- Uploads are PDF or text, at most 10 MB, checked by content and not by name.
- Every row and stored file belongs to a workspace. Another workspace gets 404.
- Without an AI key the app still works: the planner can type a quote by hand, and uploads explain what is missing.

## Review Focus

- The free model tier is out of requests: the upload is kept and retried, with a plain message (Task 2).
- A worker stops halfway through a job: it is picked up again without duplicate rows (Task 1).
- A PDF that is encrypted, damaged, image-only or enormous when unpacked: a clear reason, and the worker survives (Task 1).
- Line items that do not add up to the stated total: shown to the planner, never corrected silently (Task 2).
- A chosen quote is edited, removed or chosen again after a client quote was saved: the live price changes and the saved quote does not (Task 3).

## Tasks

### Task 1: Worker, file storage and text extraction

**Files:** `backend/app/jobs/{queue,worker}.py`, `backend/app/services/{storage,documents,document_text}.py`, `backend/app/models/document.py`, `backend/app/schemas/document.py`, `backend/app/routers/documents.py`, `backend/app/core/rate_limit.py`, migrations, tests

**Produces:** `Document(workspace_id, event_id, kind: quote | contract | note, filename, content_type, size, content_hash, storage_key, status: queued | reading | ready | failed, failure: str | null, page_count)`; `DocumentPage(document_id, number, text)`; `Storage` with `save`, `open`, `delete`; `enqueue(job, **ids)`; endpoints `POST /events/{id}/documents` (file or pasted text), `GET /events/{id}/documents`, `GET /documents/{id}`, `GET /documents/{id}/file`, `POST /documents/{id}/retry`, `DELETE /documents/{id}`

- [ ] The document row and its job are committed in one transaction, so neither exists without the other. Jobs are safe to run twice and carry ids only.
- [ ] `STORAGE_BACKEND` is `local` (a folder outside the source tree by default) or `supabase`. Storage keys are generated, never built from the uploaded name.
- [ ] Limits: 10 MB, 100 pages, 500,000 characters of text, a time limit per document, 20 uploads per workspace per hour counted in Postgres.
- [ ] Downloads are sent as attachments with a safe name and a fixed content type.
- [ ] One command starts the worker; it shuts down cleanly and `/ready` does not depend on it.

### Task 2: AI extraction into a checked draft

**Files:** `backend/app/ai/{models,prompts,quote_extraction}.py`, `backend/app/services/{quote_checks,vendor_quotes}.py`, `backend/app/models/vendor_quote.py`, `backend/app/schemas/vendor_quote.py`, `backend/app/routers/vendor_quotes.py`, `backend/tests/ai/`, `backend/evals/quotes/`, migration

**Produces:** `VendorQuote(workspace_id, event_id, document_id | null, vendor_name, status: draft | confirmed, selected: bool, total, tax_included: yes | no | unknown, tax_amount, deposit, expires_on, terms, notes)`; `VendorQuoteItem(quote_id, category | null, description, amount)`; `check_quote(quote) -> list[QuoteProblem]`; endpoints to create by hand, list, read, edit, confirm and delete

- [ ] Each extracted field carries the page and the exact words it came from. If those words are not on that page, the field is marked unverified.
- [ ] Problems found by code: items do not match the total, tax not stated, package price without a split, no category, expired quote, a currency different from the workspace.
- [ ] Confirming needs a vendor name, at least one item, a category on every item, and items that add up to the total.
- [ ] A small evaluation command runs the real model on sample quotes with known answers. It needs a key and never runs with the test suite.

### Task 3: Comparison, selection and price

**Files:** `backend/app/services/{quote_comparison,price_builder}.py`, `backend/app/schemas/quote_comparison.py`, router, tests

- [ ] `GET /events/{id}/quote-comparison?category=`: confirmed quotes side by side with total, amount in the category, per guest, difference from the past-event middle value, deposit, expiry and items missing compared with the others.
- [ ] `PUT /vendor-quotes/{id}/selected`: more than one per category is allowed; the reply warns when the same category is paid twice.
- [ ] `selected_quote_totals` returns the real totals per category, tax included, and the price builder uses them. Each price line names its chosen vendors.

### Task 4: Quote screens

**Files:** `frontend/src/features/{documents,quotes}/` and their pages, tests

- [ ] Match `quote-review.html`: document beside fields, focusing a field lights its source, problems shown where they occur. Match `quote-comparison.html`, including two vendors chosen and the "Paid twice" warning.
- [ ] Upload progress and every failure state from the design. Typing a quote by hand uses the same form.
- [ ] The event workspace ledger links to quotes and shows chosen vendors.

### Task 5: Phase check

- [ ] End to end with the fake model: upload two quotes, correct one, compare, choose, see the price change, save a client quote.
- [ ] Setup, architecture, API and testing docs updated, including how to add a Gemini key and the warning about sample data only.
