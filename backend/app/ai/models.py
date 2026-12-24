"""The one place that knows which AI service is used. Its name and key come from settings."""

import logging

from langchain.chat_models import init_chat_model
from langchain_core.exceptions import (
    ModelAuthenticationError,
    ModelError,
    ModelNotFoundError,
    ModelPermissionDeniedError,
)
from langchain_core.language_models import BaseChatModel

from app.core.settings import Settings
from app.services.document_failures import AI_BUSY, AI_REFUSED, AI_UNREADABLE

logger = logging.getLogger("app")


class AIError(Exception):
    """The model gave no usable answer. The code is one from document_failures.py."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def build_model(settings: Settings, timeout: float | None = None) -> BaseChatModel | None:
    """None when no key is set. The rest of the app works without one."""
    key = settings.ai_api_key.get_secret_value().strip()
    if not key or not settings.ai_model.strip():
        return None
    return init_chat_model(
        settings.ai_model.strip(),
        api_key=key,
        # The same document should give the same answer.
        temperature=0,
        timeout=timeout or settings.ai_timeout_seconds,
        # The job queue and the assistant try again themselves, each after its own wait.
        max_retries=1,
    )


def explain_failure(error: Exception) -> AIError:
    """Sorts a provider's error into: try later, fix the settings, or give up."""
    # Its message can quote the document or the key, so only the kind is logged.
    logger.warning("ai_failed", extra={"error": type(error).__name__})
    refused = (ModelAuthenticationError, ModelPermissionDeniedError, ModelNotFoundError)
    # Google answers a wrong or expired key with "bad request" instead of "not signed in".
    refusals = ("API key not valid", "API_KEY_INVALID")
    if isinstance(error, refused) or any(words in str(error) for words in refusals):
        return AIError(AI_REFUSED)
    if isinstance(error, ModelError):
        return AIError(AI_BUSY if error.is_retryable else AI_UNREADABLE)
    # The connection broke below the library's own errors.
    if isinstance(error, (OSError, TimeoutError)) or "httpx" in type(error).__module__:
        return AIError(AI_BUSY)
    return AIError(AI_UNREADABLE)
