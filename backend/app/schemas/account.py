"""Request and response shapes for signing up and signing in."""

import re
import unicodedata
import uuid
from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field
from pydantic_core import PydanticCustomError

EMAIL = re.compile(r"[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+")
LONGEST_EMAIL = 254
SHORTEST_PASSWORD = 8
# Hashing takes longer for longer text, so the length needs an end.
LONGEST_PASSWORD = 200


# The first guesses of anyone who tries. Shorter ones are refused for their length.
COMMON_PASSWORDS = frozenset(
    """
    00000000 11111111 11223344 12341234 12344321 123123123 12345678 123456789 1234567890
    1q2w3e4r 1q2w3e4r5t 1qaz2wsx 87654321 88888888 987654321 a1b2c3d4 aa123456 abc12345
    abcd1234 abcdefgh admin123 administrator asdfasdf asdfghjk asdfghjkl baseball changeme
    football iloveyou letmein1 pass1234 passw0rd password password1 password12 password123
    password1234 p@ssw0rd p@ssword princess q1w2e3r4 qwer1234 qwerty12 qwerty123 qwertyui
    qwertyuiop sunshine superman trustno1 welcome1 welcome123 zaq12wsx
    """.split()
)


def tidy_email(value: str) -> str:
    # An accented letter can be written in two ways. Both are the same address.
    return unicodedata.normalize("NFC", value.strip().lower())


def tidy_password(value: str) -> str:
    # Keyboards differ in how they write an accent, and the planner cannot see that.
    return unicodedata.normalize("NFKC", value)


def looks_like_an_email(value: str) -> str:
    # Checked here because lower case can be longer than what was typed.
    if len(value) > LONGEST_EMAIL or not EMAIL.fullmatch(value):
        raise PydanticCustomError("bad_email", "Enter a valid email address.")
    return value


def long_enough(value: str) -> str:
    if len(value) < SHORTEST_PASSWORD:
        message = f"Use at least {SHORTEST_PASSWORD} characters."
        raise PydanticCustomError("short_password", message)
    return value


def not_common(value: str) -> str:
    if value.lower() in COMMON_PASSWORDS:
        message = "This password is too common. Choose another."
        raise PydanticCustomError("common_password", message)
    return value


Email = Annotated[str, AfterValidator(tidy_email), AfterValidator(looks_like_an_email)]
Password = Annotated[str, Field(max_length=LONGEST_PASSWORD), AfterValidator(tidy_password)]
NewPassword = Annotated[Password, AfterValidator(long_enough), AfterValidator(not_common)]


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
