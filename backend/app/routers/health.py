from fastapi import APIRouter
from sqlalchemy import text

from app.routers.dependencies import Session

router = APIRouter(tags=["health"])


@router.get("/health")
async def health() -> dict[str, str]:
    # Liveness only: restarting the API would not repair a database outage.
    return {"status": "ok"}


@router.get("/ready")
async def ready(session: Session) -> dict[str, str]:
    # The shared error handlers turn a failure into the 503 that says why.
    await session.execute(text("SELECT 1"))
    return {"status": "ok"}
