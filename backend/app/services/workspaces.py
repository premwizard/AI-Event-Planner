import uuid
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models.enums import ChargeKind
from app.models.workspace import Workspace
from app.schemas.workspace import WorkspaceCreate, WorkspaceUpdate

MAX_CHARGE = {
    ChargeKind.MARKUP: Decimal("1000"),
    ChargeKind.PERCENT_FEE: Decimal("100"),
    ChargeKind.FLAT_FEE: Decimal("9999999999.99"),
}


def check_charge(kind: ChargeKind, value: Decimal) -> None:
    """The limit on a charge depends on whether it is a percentage or an amount."""
    if value > MAX_CHARGE[kind]:
        message = f"Must be at most {MAX_CHARGE[kind]} for {kind.value}"
        details = [{"field": "body.charge_value", "message": message}]
        raise AppError(422, "validation_error", "Some values are not valid", details)


async def get_workspace(session: AsyncSession, user_id: uuid.UUID) -> Workspace:
    query = select(Workspace).where(Workspace.owner_user_id == user_id)
    workspace = await session.scalar(query)
    if workspace is None:
        raise AppError(404, "workspace_required", "Create your workspace first")
    return workspace


async def create_workspace(
    session: AsyncSession, user_id: uuid.UUID, data: WorkspaceCreate
) -> Workspace:
    check_charge(data.charge_kind, data.charge_value)
    workspace = Workspace(owner_user_id=user_id, **data.model_dump())
    session.add(workspace)
    try:
        # The unique constraint decides. Checking first would still race a second request.
        await session.commit()
    except IntegrityError as error:
        if error.orig.diag.constraint_name != "uq_workspaces_owner_user_id":
            raise
        raise AppError(409, "workspace_exists", "You already have a workspace") from error
    return workspace


async def update_workspace(
    session: AsyncSession, workspace: Workspace, changes: WorkspaceUpdate
) -> Workspace:
    # Locked and reread, so two edits at once cannot combine into an invalid charge.
    await session.refresh(workspace, with_for_update=True)
    values = changes.model_dump(exclude_unset=True)
    check_charge(
        values.get("charge_kind", workspace.charge_kind),
        values.get("charge_value", workspace.charge_value),
    )
    for name, value in values.items():
        setattr(workspace, name, value)
    await session.commit()
    return workspace
