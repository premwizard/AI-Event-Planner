from fastapi import APIRouter
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError

from app.core.errors import AppError
from app.routers.dependencies import Session

router = APIRouter(tags=["health"])


@router.get("/health")
async def health() -> dict[str, str]:
    # Liveness only: restarting the API would not repair a database outage.
    return {"status": "ok"}


@router.get("/ready")
async def ready(session: Session) -> dict[str, str]:
    try:
        await session.execute(text("SELECT 1"))
    except PoolTimeoutError:
        # A full pool is not a database outage; the shared handler reports it as busy.
        raise
    except (SQLAlchemyError, OSError) as error:
        raise AppError(503, "database_unavailable", "The database is not reachable") from error
    return {"status": "ok"}
