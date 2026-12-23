from fastapi import APIRouter

from app.routers.dependencies import CurrentWorkspace, Session, UserId
from app.schemas.workspace import WorkspaceCreate, WorkspaceOut, WorkspaceUpdate
from app.services import workspaces

router = APIRouter(prefix="/workspaces", tags=["workspaces"])


@router.post("", status_code=201, response_model=WorkspaceOut)
async def create(data: WorkspaceCreate, user_id: UserId, session: Session):
    return await workspaces.create_workspace(session, user_id, data)


@router.get("/me", response_model=WorkspaceOut)
async def read_mine(workspace: CurrentWorkspace):
    return workspace


@router.patch("/me", response_model=WorkspaceOut)
async def update_mine(changes: WorkspaceUpdate, workspace: CurrentWorkspace, session: Session):
    return await workspaces.update_workspace(session, workspace, changes)
