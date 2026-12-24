"""Give an account a new password and sign it out everywhere, for someone who forgot theirs.

Run in backend/:  uv run python -m scripts.set_password planner@example.com
"""

import asyncio
import sys
from getpass import getpass

from pydantic import ValidationError

from app.core.database import create_engine, create_session_factory
from app.core.event_loop import new_event_loop
from app.core.settings import get_settings
from app.schemas.account import SignUp
from app.services.accounts import set_password


async def change(account: SignUp) -> bool:
    settings = get_settings()
    engine = create_engine(settings)
    try:
        async with create_session_factory(engine, settings)() as session:
            return await set_password(session, account.email, account.password)
    finally:
        await engine.dispose()


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("Give the email address of the account")
    password = getpass("New password: ")
    if password != getpass("Again: "):
        raise SystemExit("The two passwords differ")
    try:
        account = SignUp.model_validate({"email": sys.argv[1], "password": password})
    except ValidationError as error:
        # Only the reasons: the full error would print the password.
        raise SystemExit(" ".join(item["msg"] for item in error.errors())) from None
    if not asyncio.run(change(account), loop_factory=new_event_loop):
        raise SystemExit("No account has this email address")
    print("Password changed. Every device has been signed out.")


if __name__ == "__main__":
    main()
