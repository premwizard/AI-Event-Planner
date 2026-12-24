"""Request and response shapes for signing up and signing in."""

import re
import uuid
from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints
from pydantic_core import PydanticCustomError

EMAIL = re.compile(r"[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+")
SHORTEST_PASSWORD = 8
# Hashing takes longer for longer text, so the length needs an end.
LONGEST_PASSWORD = 200


def looks_like_an_email(value: str) -> str:
    if not EMAIL.fullmatch(value):
        raise PydanticCustomError("bad_email", "Enter a valid email address.")
    return value


def long_enough(value: str) -> str:
    if len(value) < SHORTEST_PASSWORD:
        message = f"Use at least {SHORTEST_PASSWORD} characters."
        raise PydanticCustomError("short_password", message)
    return value


Email = Annotated[
    str,
    StringConstraints(strip_whitespace=True, to_lower=True, max_length=254),
    AfterValidator(looks_like_an_email),
]
Password = Annotated[str, Field(max_length=LONGEST_PASSWORD)]
NewPassword = Annotated[Password, AfterValidator(long_enough)]


class SignIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: Email
    password: Password


class SignUp(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: Email
    password: NewPassword


class LoginOut(BaseModel):
    """The token is sent once, here. It cannot be read back later."""

    token: str
    expires_at: datetime
    user_id: uuid.UUID
    email: str
