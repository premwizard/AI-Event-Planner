import uuid
from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Form, Request, Response, UploadFile

from app.core.errors import AppError
from app.core.pagination import DEFAULT_LIMIT, Page
from app.models.enums import DocumentKind
from app.routers.dependencies import CurrentWorkspace, Limit, Session
from app.schemas.document import DocumentOut, DocumentPageOut
from app.services import documents
from app.services.document_failures import FILE_MISSING, MESSAGES

router = APIRouter(tags=["documents"])


@router.post("/events/{event_id}/documents", status_code=202, response_model=DocumentOut)
async def upload(
    event_id: uuid.UUID,
    request: Request,
    file: UploadFile,
    workspace: CurrentWorkspace,
    session: Session,
    kind: Annotated[DocumentKind, Form()] = DocumentKind.QUOTE,
):
    """Takes a PDF or a text file. Pasted text is sent as a text file."""
    if len((await request.form()).getlist("file")) > 1:
        raise AppError(422, "one_file_only", "Send one file at a time")
    # One byte past the limit is enough to see that the file is too large.
    data = await file.read(documents.LIMITS.max_bytes + 1)
    state = request.app.state
    document = await documents.add_document(
        session,
        state.storage,
        state.settings,
        workspace.id,
        event_id,
        kind,
        file.filename,
        data,
    )
    # Read again, because the same file may have been there with its quote.
    return DocumentOut.build(*await documents.get_document(session, workspace.id, document.id))


@router.get("/events/{event_id}/documents", response_model=Page[DocumentOut])
async def read_list(
    event_id: uuid.UUID,
    workspace: CurrentWorkspace,
    session: Session,
    cursor: str | None = None,
    limit: Limit = DEFAULT_LIMIT,
):
    rows, next_cursor = await documents.list_documents(
        session, workspace.id, event_id, cursor, limit
    )
    return {"items": [DocumentOut.build(*row) for row in rows], "next_cursor": next_cursor}


@router.get("/documents/{document_id}", response_model=DocumentOut)
async def read_one(document_id: uuid.UUID, workspace: CurrentWorkspace, session: Session):
    return DocumentOut.build(*await documents.get_document(session, workspace.id, document_id))


@router.get("/documents/{document_id}/pages", response_model=list[DocumentPageOut])
async def read_pages(document_id: uuid.UUID, workspace: CurrentWorkspace, session: Session):
    return await documents.read_pages(session, workspace.id, document_id)


@router.get("/documents/{document_id}/file", response_class=Response)
async def download(
    document_id: uuid.UUID, request: Request, workspace: CurrentWorkspace, session: Session
):
    document, _ = await documents.get_document(session, workspace.id, document_id)
    # The file may be large, so the connection goes back before it is read.
    await session.commit()
    try:
        data = await request.app.state.storage.open(document.storage_key)
    except FileNotFoundError as error:
        raise AppError(404, FILE_MISSING, MESSAGES[FILE_MISSING]) from error
    return Response(
        data,
        media_type=document.content_type,
        headers={
            # A stranger's file is saved, never opened as a page of ours.
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(document.filename)}",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox",
        },
    )


@router.post("/documents/{document_id}/retry", status_code=202, response_model=DocumentOut)
async def retry(
    document_id: uuid.UUID, request: Request, workspace: CurrentWorkspace, session: Session
):
    settings = request.app.state.settings
    await documents.retry_document(session, settings, workspace.id, document_id)
    return DocumentOut.build(*await documents.get_document(session, workspace.id, document_id))


@router.delete("/documents/{document_id}", status_code=204)
async def delete(document_id: uuid.UUID, workspace: CurrentWorkspace, session: Session):
    await documents.delete_document(session, workspace.id, document_id)
