from contextlib import asynccontextmanager
from dataclasses import replace

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from app.ai.assistant_answer import AssistantParts
from app.ai.embedding import build_embedder
from app.ai.models import build_model
from app.core.answer_stream import RunningAnswers
from app.core.auth import LoginRequired, handle_login_required
from app.core.body_limit import MULTIPART_OVERHEAD, BodyLimitMiddleware
from app.core.checkpoints import open_checkpoints
from app.core.database import create_engine, create_session_factory
from app.core.errors import register_error_handlers
from app.core.logging import RequestContextMiddleware, configure_logging
from app.core.settings import Settings, get_settings
from app.routers import (
    accounts,
    assistant,
    documents,
    events,
    health,
    overview,
    past_events,
    pricing,
    proposals,
    search,
    tasks,
    vendor_quotes,
    workspaces,
)
from app.services.csv_import import MAX_BYTES
from app.services.documents import LIMITS
from app.services.storage import FolderStorage

# Paths that take more than the default. Each key is a pattern for the whole path.
BODY_LIMITS = {
    "/past-events/import": MAX_BYTES + MULTIPART_OVERHEAD,
    "/events/[^/]+/documents": LIMITS.max_bytes + MULTIPART_OVERHEAD,
}


@asynccontextmanager
async def lifespan(app: FastAPI):
    state = app.state
    async with open_checkpoints(state.settings) as checkpointer:
        # A stand-in from a test or the demo may bring its own.
        if state.assistant.checkpointer is None:
            state.assistant = replace(state.assistant, checkpointer=checkpointer)
        yield
        # First, because the answers save their end in the database.
        await state.answers.stop()
    await state.engine.dispose()


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging()

    app = FastAPI(title="Event Planner API", lifespan=lifespan)
    app.state.settings = settings
    app.state.engine = create_engine(settings)
    app.state.sessions = create_session_factory(app.state.engine, settings)

    app.state.storage = FolderStorage(settings.storage_folder)
    # The worker downloads the model. Until then search uses keywords.
    app.state.embedder = build_embedder(settings, may_download=False)
    app.state.assistant = AssistantParts(
        build_model(settings, settings.answer_timeout_seconds),
        timeout_seconds=settings.answer_timeout_seconds,
    )
    app.state.answers = RunningAnswers(settings.answers_at_once)

    register_error_handlers(app)
    app.add_exception_handler(LoginRequired, handle_login_required)
    # Added first so it is innermost: its refusals still get a request id and CORS headers.
    app.add_middleware(BodyLimitMiddleware, path_limits=BODY_LIMITS)
    app.add_middleware(RequestContextMiddleware)
    # A price with its evidence shrinks to a tenth. Streamed answers are left as they are.
    app.add_middleware(GZipMiddleware, minimum_size=2000, compresslevel=5)
    # Added last so it is outermost and error replies also carry CORS headers.
    # Login uses a bearer token, not cookies, so credentials stay off.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
        expose_headers=["x-request-id"],
    )
    app.include_router(health.router)
    app.include_router(accounts.router)
    app.include_router(workspaces.router)
    # Before the events router, which would read "overview" as an event id.
    app.include_router(overview.router)
    app.include_router(events.router)
    app.include_router(tasks.router)
    app.include_router(past_events.router)
    app.include_router(pricing.router)
    app.include_router(documents.router)
    app.include_router(vendor_quotes.router)
    app.include_router(search.router)
    app.include_router(assistant.router)
    app.include_router(proposals.router)
    return app
