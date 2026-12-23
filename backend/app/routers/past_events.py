import uuid

from fastapi import APIRouter, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute

from app.core.errors import AppError
from app.core.pagination import DEFAULT_LIMIT, Page
from app.routers.dependencies import CurrentWorkspace, Limit, Session
from app.schemas.past_event import ImportResult, PastEventIn, PastEventOut
from app.services import past_events
from app.services.csv_import import MAX_BYTES, describe_error, parse_past_events


class PlainWordingRoute(APIRoute):
    """Explains a refused body in the same words as the CSV import does."""

    def get_route_handler(self):
        handle = super().get_route_handler()

        async def handle_in_plain_words(request: Request):
            try:
                return await handle(request)
            except RequestValidationError as invalid:
                details = [_plain_detail(error) for error in invalid.errors()]
                raise AppError(422, "validation_error", "Some values are not valid", details) from (
                    None
                )

        return handle_in_plain_words


def _plain_detail(error: dict) -> dict:
    location = error["loc"]
    field = ".".join(str(part) for part in location)
    # Query and path mistakes come from the client's code, not from anything a planner typed.
    if location[0] != "body":
        message = error["msg"]
    elif error["type"] == "extra_forbidden":
        message = describe_error(error | {"loc": location[1:]})[1]
    elif location[1:] == ("file",):
        message = "Attach the CSV file in a field named file."
    elif len(location) == 1 or error["type"] == "json_invalid":
        message = "Send the event as a JSON object."
    elif location[-1] == "[key]":
        message = "Cost category must be venue, catering, photography, decor, music or other."
    else:
        message = describe_error(error | {"loc": location[1:]})[1]
    return {"field": field, "message": message}


router = APIRouter(prefix="/past-events", tags=["past events"], route_class=PlainWordingRoute)


@router.get("", response_model=Page[PastEventOut])
async def read_list(
    workspace: CurrentWorkspace,
    session: Session,
    cursor: str | None = None,
    limit: Limit = DEFAULT_LIMIT,
):
    items, next_cursor = await past_events.list_past_events(session, workspace.id, cursor, limit)
    return {"items": items, "next_cursor": next_cursor}


@router.post("", status_code=201, response_model=PastEventOut)
async def create(data: PastEventIn, workspace: CurrentWorkspace, session: Session):
    return await past_events.create_past_event(session, workspace, data)


@router.put("/{event_id}", response_model=PastEventOut)
async def replace(
    event_id: uuid.UUID, data: PastEventIn, workspace: CurrentWorkspace, session: Session
):
    return await past_events.replace_past_event(session, workspace.id, event_id, data)


@router.delete("/{event_id}", status_code=204)
async def delete(event_id: uuid.UUID, workspace: CurrentWorkspace, session: Session):
    await past_events.delete_past_event(session, workspace.id, event_id)


@router.post("/import", status_code=201, response_model=ImportResult)
async def import_file(
    request: Request, file: UploadFile, workspace: CurrentWorkspace, session: Session
):
    # Only one part would be read, so the planner would think the others were imported too.
    if len((await request.form()).getlist("file")) > 1:
        details = [{"field": "body.file", "message": "Attach only one CSV file."}]
        raise AppError(422, "validation_error", "Some values are not valid", details)
    # One byte past the limit is enough for the parser to see that the file is too large.
    data = await file.read(MAX_BYTES + 1)
    # Finding the workspace opened a transaction; do not hold a connection while parsing.
    await session.commit()
    # Parsing is CPU work, so it runs in a thread and other requests keep being served.
    rows = await run_in_threadpool(parse_past_events, data)
    events, skipped = await past_events.import_past_events(session, workspace, rows)
    return {"imported": len(events), "skipped": skipped, "events": events}
