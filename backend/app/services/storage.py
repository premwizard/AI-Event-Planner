"""Keeps uploaded files in a folder. Another kind of storage needs only these three methods."""

import asyncio
import os
import re
import uuid
from pathlib import Path

KEY = re.compile(r"[0-9a-f-]{36}/[0-9a-f]{32}")


def new_key(workspace_id: uuid.UUID) -> str:
    """Made up here and never from the file's name, which a stranger chose."""
    return f"{workspace_id}/{uuid.uuid4().hex}"


def _private(path: str, flags: int) -> int:
    return os.open(path, flags, 0o600)


class FolderStorage:
    def __init__(self, folder: Path):
        self.folder = folder

    def _path(self, key: str) -> Path:
        if not KEY.fullmatch(key):
            raise ValueError("not a storage key")
        return self.folder / key

    async def save(self, key: str, data: bytes) -> None:
        await asyncio.to_thread(self._write, self._path(key), data)

    def _write(self, path: Path, data: bytes) -> None:
        # Only the account that runs the app may look at private files.
        self.folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        path.parent.mkdir(mode=0o700, exist_ok=True)
        # Renamed when complete, so a crash cannot leave half a file under the real name.
        partial = path.with_suffix(".part")
        try:
            with open(partial, "wb", opener=_private) as file:
                file.write(data)
            partial.replace(path)
        except BaseException:
            partial.unlink(missing_ok=True)
            raise

    async def open(self, key: str) -> bytes:
        """Raises FileNotFoundError when the file is gone."""
        return await asyncio.to_thread(self._path(key).read_bytes)

    async def delete(self, key: str) -> None:
        """Deleting twice is fine, because a job may run twice."""
        await asyncio.to_thread(self._path(key).unlink, missing_ok=True)
