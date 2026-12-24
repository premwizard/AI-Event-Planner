"""Limits that are counted in Postgres, so that they hold across copies of the API."""

import hashlib
import ipaddress
import math
import uuid
from datetime import timedelta

from sqlalchemy import case, delete, func, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models.base import utc_now
from app.models.usage import KnownClient, SignInTry, UsageCount

# Wrong passwords for one account from one client. Low, and it only stops that client.
PER_PAIR, PAIR_WINDOW = 10, timedelta(minutes=10)
# From one client for all accounts together, against trying one common password everywhere.
PER_CLIENT = 100
# For one account from everywhere, except from clients that have signed in to it before. Otherwise
# strangers on many networks could keep the owner out.
PER_ACCOUNT = 500
WIDE_WINDOW = timedelta(hours=1)
# Longer than a login lasts, so the owner is still known when it is time to sign in again.
KNOWN_LASTS = timedelta(days=90)
# Stands for "all accounts" or "all clients". Real ones are hashes, which are never empty.
ALL = ""


class TryLater(AppError):
    """A refusal that says when to try again."""

    def __init__(self, status: int, code: str, message: str, seconds: int):
        super().__init__(status, code, message)
        self.seconds = seconds


async def count_use(
    session: AsyncSession, workspace_id: uuid.UUID, action: str, limit: int
) -> None:
    """Counts one use, or refuses it. The caller commits, so a use that fails is not counted."""
    hour = utc_now().replace(minute=0, second=0, microsecond=0)
    new = insert(UsageCount).values(
        id=uuid.uuid4(), workspace_id=workspace_id, action=action, hour=hour, count=1
    )
    # One statement, so two requests at the same moment cannot both take the last place.
    query = new.on_conflict_do_update(
        index_elements=["workspace_id", "action"],
        set_={
            "count": case((UsageCount.hour == hour, UsageCount.count + 1), else_=1),
            "hour": hour,
        },
    ).returning(UsageCount.count)
    if await session.scalar(query) > limit:
        message = f"You can do this {limit} times an hour. Please try again later"
        raise AppError(429, "hourly_limit", message)


def account_key(email: str) -> str:
    return _hash("account", email)


def client_key(address: str) -> str:
    """One key per client. An IPv6 client owns a whole /64 network and can use any part of it."""
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        # A Unix socket has no address, and test clients have a name.
        return _hash("client", address)
    if ip.version == 6:
        ip = ip.ipv4_mapped or ipaddress.ip_network((int(ip) >> 64 << 64, 64))
    return _hash("client", str(ip))


def _hash(kind: str, value: str) -> str:
    return hashlib.sha256(f"{kind}:{value}".encode()).hexdigest()


async def count_sign_in(session: AsyncSession, account: str, client: str) -> None:
    """Counts a try before the password is checked, so that tries sent together all count.

    It does not look at whether the account exists. A refused try is not counted, so one client
    cannot use up the limit of an account. Commits.
    """
    now = utc_now()
    known = await session.scalar(
        select(KnownClient.id).where(
            KnownClient.account == account, KnownClient.client == client, KnownClient.ends_at > now
        )
    )
    limits = {(account, client): PER_PAIR, (ALL, client): PER_CLIENT, (account, ALL): PER_ACCOUNT}
    # Always in this order, so that two requests never wait for each other.
    new = insert(SignInTry).values(
        [
            {
                "id": uuid.uuid4(),
                "account": of_account,
                "client": of_client,
                "count": 1,
                "ends_at": now + (WIDE_WINDOW if ALL in (of_account, of_client) else PAIR_WINDOW),
            }
            for of_account, of_client in limits
        ]
    )
    over = SignInTry.ends_at <= now
    query = new.on_conflict_do_update(
        index_elements=["account", "client"],
        set_={
            "count": case((over, 1), else_=SignInTry.count + 1),
            "ends_at": case((over, new.excluded.ends_at), else_=SignInTry.ends_at),
        },
    ).returning(SignInTry.account, SignInTry.client, SignInTry.count, SignInTry.ends_at)
    counted = (await session.execute(query)).all()
    if known:
        # Only now, so that a known client takes the same steps as any other.
        limits[account, ALL] = math.inf
    waits = [row.ends_at - now for row in counted if row.count > limits[row.account, row.client]]
    if waits:
        await session.rollback()
        raise _too_many_tries(max(waits))
    await session.commit()
    await _delete_old_counts(session)


def _too_many_tries(wait: timedelta) -> TryLater:
    seconds = max(1, math.ceil(wait.total_seconds()))
    minutes = math.ceil(seconds / 60)
    time = "a minute" if minutes == 1 else f"{minutes} minutes"
    message = f"Too many tries. Wait {time}, then try again"
    return TryLater(429, "too_many_tries", message, seconds)


async def _delete_old_counts(session: AsyncSession) -> None:
    """A few at a time. Every try adds fewer than it may delete, so the tables stay small."""
    for table in (SignInTry, KnownClient):
        old = (
            select(table.id)
            .where(table.ends_at <= utc_now())
            .limit(20)
            # Rows in use are left for the next time.
            .with_for_update(skip_locked=True)
        )
        await session.execute(delete(table).where(table.id.in_(old.scalar_subquery())))
    await session.commit()


async def give_back(session: AsyncSession, account: str, client: str) -> None:
    """Takes back one try that was no wrong password. The caller commits."""
    # One by one, in the order in which they are counted.
    for key in ((account, client), (ALL, client), (account, ALL)):
        await session.execute(
            update(SignInTry)
            .where(tuple_(SignInTry.account, SignInTry.client) == key)
            .values(count=func.greatest(SignInTry.count - 1, 0))
        )


async def forget_mistakes(session: AsyncSession, account: str, client: str) -> None:
    """The right password from this client clears its earlier mistakes. The caller commits."""
    pair = (SignInTry.account == account, SignInTry.client == client)
    await session.execute(delete(SignInTry).where(*pair))
    # The wider limits get back this try only. Otherwise signing in to an account of your own
    # would clear the guesses at the others.
    await give_back(session, account, client)


async def remember_client(session: AsyncSession, account: str, client: str) -> None:
    """For a client that has just signed in. The caller commits."""
    ends_at = utc_now() + KNOWN_LASTS
    new = insert(KnownClient).values(
        id=uuid.uuid4(), account=account, client=client, ends_at=ends_at
    )
    await session.execute(
        new.on_conflict_do_update(
            index_elements=["account", "client"], set_={"ends_at": new.excluded.ends_at}
        )
    )


async def forget_account(session: AsyncSession, account: str) -> None:
    """For an account with a new password: its counts and known clients. The caller commits."""
    # The shared row goes last, as in the order of counting.
    for shared in (SignInTry.client != ALL, SignInTry.client == ALL):
        await session.execute(delete(SignInTry).where(SignInTry.account == account, shared))
    # Someone who knew the old password must not stay known.
    await session.execute(delete(KnownClient).where(KnownClient.account == account))
