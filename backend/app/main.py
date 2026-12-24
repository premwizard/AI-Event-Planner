from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.auth import LoginRequired, handle_login_required
from app.core.body_limit import MULTIPART_OVERHEAD, BodyLimitMiddleware
from app.core.database import create_engine, create_session_factory
from app.core.errors import register_error_handlers
from app.core.logging import RequestContextMiddleware, configure_logging
from app.core.settings import Settings, get_settings
from app.routers import (
    accounts,
    documents,
    events,
    health,
    overview,
    past_events,
    pricing,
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
    yield
    await app.state.engine.dispose()


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging()

    app = FastAPI(title="Event Planner API", lifespan=lifespan)
    app.state.settings = settings
    app.state.engine = create_engine(settings)
    app.state.sessions = create_session_factory(app.state.engine, settings)

    app.state.storage = FolderStorage(settings.storage_folder)

    register_error_handlers(app)
    app.add_exception_handler(LoginRequired, handle_login_required)
    # Added first so it is innermost: its refusals still get a request id and CORS headers.
    app.add_middleware(BodyLimitMiddleware, path_limits=BODY_LIMITS)
    app.add_middleware(RequestContextMiddleware)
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
    return app
