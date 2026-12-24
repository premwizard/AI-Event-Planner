"""Keeps uploaded files in a folder. Another kind of storage needs only these three methods."""

import asyncio
import re
import uuid
from pathlib import Path

KEY = re.compile(r"[0-9a-f-]{36}/[0-9a-f]{32}")


def new_key(workspace_id: uuid.UUID) -> str:
    """Made up here and never from the file's name, which a stranger chose."""
    return f"{workspace_id}/{uuid.uuid4().hex}"


class FolderStorage:
    def __init__(self, folder: Path):
        self.folder = folder

    def _path(self, key: str) -> Path:
        if not KEY.fullmatch(key):
            raise ValueError("not a storage key")
        return self.folder / key

    async def save(self, key: str, data: bytes) -> None:
        await asyncio.to_thread(self._write, self._path(key), data)

    @staticmethod
    def _write(path: Path, data: bytes) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        # Renamed when complete, so a crash cannot leave half a file under the real name.
        partial = path.with_suffix(".part")
        partial.write_bytes(data)
        partial.replace(path)

    async def open(self, key: str) -> bytes:
        """Raises FileNotFoundError when the file is gone."""
        return await asyncio.to_thread(self._path(key).read_bytes)

    async def delete(self, key: str) -> None:
        """Deleting twice is fine, because a job may run twice."""
        await asyncio.to_thread(self._path(key).unlink, missing_ok=True)
