"""Accounts and logins, kept in our own database."""

import hashlib
import secrets
import uuid
from datetime import timedelta

from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Caller, LoginRequired
from app.core.errors import AppError
from app.core.passwords import hash_password, password_matches
from app.core.rate_limit import (
    TryLater,
    account_key,
    client_key,
    count_sign_in,
    forget_account,
    forget_mistakes,
    give_back,
    remember_client,
)
from app.models.base import utc_now
from app.models.user import LoginSession, User
from app.schemas.account import LoginOut, SignIn, SignUp

LOGIN_LASTS = timedelta(days=30)


def hash_token(token: str) -> str:
    # A fast hash is enough: unlike a password, a random token cannot be guessed.
    return hashlib.sha256(token.encode()).hexdigest()


async def sign_up(session: AsyncSession, data: SignUp, caller: Caller) -> LoginOut:
    user = User(email=data.email, password_hash=await hash_password(data.password, caller))
    session.add(user)
    try:
        # The unique constraint decides. Checking first would still race a second request.
        await session.flush()
    except IntegrityError as error:
        if error.orig.diag.constraint_name != "uq_users_email":
            raise
        raise AppError(409, "email_taken", "This email already has an account") from error
    await remember_client(session, account_key(user.email), client_key(caller.address))
    return await start_login(session, user)


async def sign_in(session: AsyncSession, data: SignIn, caller: Caller) -> LoginOut:
    """Does the same work for an unknown address, so neither reply nor time tells who is known."""
    account, client = account_key(data.email), client_key(caller.address)
    await count_sign_in(session, account, client)
    user = await session.scalar(select(User).where(User.email == data.email))
    # Gives the connection back while the password is being checked.
    await session.commit()
    checked = user.password_hash if user else None
    try:
        if checked is None:
            await hash_password(data.password, caller)
            raise _wrong_credentials()
        if not await password_matches(data.password, checked, caller):
            raise _wrong_credentials()
    except TryLater:
        # The queue was full. No password was tried.
        await give_back(session, account, client)
        await session.commit()
        raise
    # The password may have changed meanwhile. From here on, a change waits for this login and
    # then deletes it.
    if await _lock(session, user) != checked:
        raise _wrong_credentials()
    await forget_mistakes(session, account, client)
    await remember_client(session, account, client)
    return await start_login(session, user)


async def _lock(session: AsyncSession, user: User) -> str | None:
    """Keeps the password from changing until the commit, and returns its hash of this moment."""
    query = select(User.password_hash).where(User.id == user.id).with_for_update()
    return await session.scalar(query)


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
    await session.commit()
    new_hash = await hash_password(password)
    # First the password, which locks the account. A sign-in under way has then either saved its
    # login, which the next statement deletes, or will find that the password has changed.
    await session.execute(update(User).where(User.id == user.id).values(password_hash=new_hash))
    await session.execute(delete(LoginSession).where(LoginSession.user_id == user.id))
    await forget_account(session, account_key(user.email))
    await session.commit()
    return True


def _wrong_credentials() -> AppError:
    return AppError(400, "wrong_credentials", "That email and password do not match")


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
