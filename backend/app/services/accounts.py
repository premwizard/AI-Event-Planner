"""Accounts and logins, kept in our own database."""

import hashlib
import secrets
import uuid
from datetime import timedelta

from sqlalchemy import case, delete, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import LoginRequired
from app.core.errors import AppError
from app.core.passwords import hash_password, password_matches
from app.models.base import utc_now
from app.models.user import LoginSession, User
from app.schemas.account import LoginOut, SignIn, SignUp

LOGIN_LASTS = timedelta(days=30)
# This many wrong passwords in a row, then a wait.
MAX_TRIES = 10
WAIT = timedelta(minutes=1)


def hash_token(token: str) -> str:
    # A fast hash is enough: unlike a password, a random token cannot be guessed.
    return hashlib.sha256(token.encode()).hexdigest()


async def sign_up(session: AsyncSession, data: SignUp) -> LoginOut:
    user = User(email=data.email, password_hash=await hash_password(data.password))
    session.add(user)
    try:
        # The unique constraint decides. Checking first would still race a second request.
        await session.flush()
    except IntegrityError as error:
        if error.orig.diag.constraint_name != "uq_users_email":
            raise
        raise AppError(409, "email_taken", "This email already has an account") from error
    return await start_login(session, user)


async def sign_in(session: AsyncSession, data: SignIn) -> LoginOut:
    user = await session.scalar(select(User).where(User.email == data.email))
    if user is None:
        # As slow as a real check, so the time taken does not tell who has an account.
        await session.commit()
        await hash_password(data.password)
        raise _wrong_credentials()
    await _count_try(session, user)
    if not await password_matches(data.password, user.password_hash):
        raise _wrong_credentials()
    user.failed_tries = 0
    return await start_login(session, user)


async def find_user_id(session: AsyncSession, token: str) -> uuid.UUID:
    query = select(LoginSession.user_id).where(
        LoginSession.token_hash == hash_token(token), LoginSession.expires_at > utc_now()
    )
    user_id = await session.scalar(query)
    if user_id is None:
        raise LoginRequired
    return user_id


async def sign_out(session: AsyncSession, token: str) -> None:
    """Ends this login only. The planner's other devices stay signed in."""
    await session.execute(delete(LoginSession).where(LoginSession.token_hash == hash_token(token)))
    await session.commit()


async def set_password(session: AsyncSession, email: str, password: str) -> bool:
    """Also signs the account out everywhere. False when there is no such account."""
    user = await session.scalar(select(User).where(User.email == email))
    if user is None:
        return False
    user.password_hash = await hash_password(password)
    user.failed_tries = 0
    await session.execute(delete(LoginSession).where(LoginSession.user_id == user.id))
    await session.commit()
    return True


def _wrong_credentials() -> AppError:
    return AppError(400, "wrong_credentials", "That email and password do not match")


async def _count_try(session: AsyncSession, user: User) -> None:
    """Counted before the check and in one statement, so tries sent together all count.

    The commit also gives the connection back while the password is being checked.
    """
    now = utc_now()
    waited = or_(User.last_try_at.is_(None), User.last_try_at < now - WAIT)
    counted = await session.scalar(
        update(User)
        .where(User.id == user.id, or_(waited, User.failed_tries < MAX_TRIES))
        .values(failed_tries=case((waited, 1), else_=User.failed_tries + 1), last_try_at=now)
        .returning(User.id)
        .execution_options(synchronize_session=False)
    )
    await session.commit()
    if counted is None:
        raise AppError(429, "too_many_tries", "Too many tries. Wait a minute, then try again")
    # The statement above changed the row behind this object's back.
    await session.refresh(user)
    await session.commit()


async def start_login(session: AsyncSession, user: User) -> LoginOut:
    now = utc_now()
    old = delete(LoginSession).where(
        LoginSession.user_id == user.id, LoginSession.expires_at <= now
    )
    await session.execute(old)
    token = secrets.token_urlsafe(32)
    login = LoginSession(
        token_hash=hash_token(token), user_id=user.id, expires_at=now + LOGIN_LASTS
    )
    session.add(login)
    await session.commit()
    return LoginOut(token=token, expires_at=login.expires_at, user_id=user.id, email=user.email)
