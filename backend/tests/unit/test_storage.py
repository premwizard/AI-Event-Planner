import uuid

import pytest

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
