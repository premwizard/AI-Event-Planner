"""Why a document could not be read, in words for the planner."""

from app.services.document_text import MESSAGES as TEXT_MESSAGES

AI_BUSY = "ai_busy"
AI_NOT_SET_UP = "ai_not_set_up"
AI_REFUSED = "ai_refused"
AI_UNREADABLE = "ai_unreadable"
AI_TOO_LONG = "ai_too_long"
# Only for the assistant, which has its own sentences.
AI_CUT_OFF = "ai_cut_off"
EVENT_CLOSED = "event_closed"
FILE_MISSING = "file_missing"
INTERRUPTED = "interrupted"

MESSAGES = TEXT_MESSAGES | {
    AI_BUSY: "The AI service is busy or out of free requests. Try again later, or type it in.",
    AI_NOT_SET_UP: "Reading quotes needs an AI key, and none is set up. Type the quote in instead.",
    AI_REFUSED: "The AI service did not accept the key or the model name. Check both settings.",
    AI_UNREADABLE: "The AI could not make sense of this quote. Try again, or type it in.",
    AI_TOO_LONG: "This is too long to read as one quote. Upload only the pages with the prices.",
    EVENT_CLOSED: "The event was closed before this was read.",
    FILE_MISSING: "The stored file is missing. Upload it again.",
    INTERRUPTED: "Reading this stopped several times. Try again, or type it in.",
}

# Shown while the document is still waiting for another try.
RETRYING = "The AI service is busy. This will be tried again by itself in a few minutes."


def explain(code: str | None, *, waiting: bool = False) -> str | None:
    if code is None:
        return None
    return RETRYING if waiting else MESSAGES[code]
