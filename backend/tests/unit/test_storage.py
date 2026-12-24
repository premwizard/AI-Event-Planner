import sys
import uuid
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.core.settings import Settings
from app.services.documents import safe_filename
from app.services.storage import FolderStorage, new_key


async def test_files_are_saved_opened_and_deleted(tmp_path):
    storage, key = FolderStorage(tmp_path / "new"), new_key(uuid.uuid4())
    await storage.save(key, b"quote")
    assert await storage.open(key) == b"quote"
    await storage.delete(key)
    await storage.delete(key)
    with pytest.raises(FileNotFoundError):
        await storage.open(key)
    assert [path for path in tmp_path.rglob("*") if path.is_file()] == []


@pytest.mark.skipif(sys.platform == "win32", reason="Windows has no such permissions")
async def test_other_accounts_on_the_machine_cannot_read_them(tmp_path):
    storage, key = FolderStorage(tmp_path / "new"), new_key(uuid.uuid4())
    await storage.save(key, b"quote")
    file = tmp_path / "new" / key
    modes = [path.stat().st_mode & 0o777 for path in (file, file.parent, file.parent.parent)]
    assert modes == [0o600, 0o700, 0o700]


async def test_a_failed_write_leaves_nothing(tmp_path, monkeypatch):
    def full(*_):
        raise OSError("disk full")

    monkeypatch.setattr(Path, "replace", full)
    with pytest.raises(OSError, match="disk full"):
        await FolderStorage(tmp_path).save(new_key(uuid.uuid4()), b"quote")
    assert [path for path in tmp_path.rglob("*") if path.is_file()] == []


@pytest.mark.parametrize("folder", ["", "  ", "files", "./files"])
def test_the_folder_must_be_the_same_wherever_a_program_starts(valid_env, monkeypatch, folder):
    monkeypatch.setenv("STORAGE_FOLDER", folder)
    with pytest.raises(ValidationError, match="storage_folder"):
        Settings(_env_file=None)


def test_the_folder_may_start_at_home(valid_env, monkeypatch):
    monkeypatch.setenv("STORAGE_FOLDER", "~/quotes")
    assert Settings(_env_file=None).storage_folder == Path.home() / "quotes"


@pytest.mark.parametrize("key", ["../secrets", "C:/x", "", f"{uuid.uuid4()}/../../x"])
async def test_only_its_own_keys_are_accepted(tmp_path, key):
    with pytest.raises(ValueError):
        await FolderStorage(tmp_path).open(key)


@pytest.mark.parametrize(
    "name,safe",
    [
        ("quote.pdf", "quote.pdf"),
        ("../../etc/passwd", "passwd"),
        ("C:\\files\\Angebot für uns.pdf", "Angebot für uns.pdf"),
        ('a"b\r\nX: 1.pdf', "abX 1.pdf"),
        ("...", "Document"),
        (None, "Document"),
        ("a" * 300 + ".pdf", "a" * 196 + ".pdf"),
    ],
)
def test_filenames_are_made_safe(name, safe):
    assert safe_filename(name) == safe
