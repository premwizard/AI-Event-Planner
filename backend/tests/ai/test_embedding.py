"""The wrapper around the embedding package, with a stand-in for the package itself."""

import asyncio
import logging
import threading
import time

import pytest

from app.ai import embedding
from app.ai.embedding import Embedder, EmbeddingUnavailable, build_embedder
from tests.conftest import make_settings


class Package:
    """What the package gives, and how it was used."""

    def __init__(self):
        self.opened, self.running, self.most = [], 0, 0

    def open(self, name, folder, may_download):
        self.opened.append((name, folder, may_download))
        return self

    def embed(self, texts, batch_size):
        self.thread = threading.current_thread()
        self.running += 1
        self.most = max(self.most, self.running)
        time.sleep(0.02)
        self.running -= 1
        return [[3.0, 4.0] for _ in texts]

    def token_count(self, text):
        return len(text.split())


@pytest.fixture
def package(monkeypatch):
    package = Package()
    monkeypatch.setattr(embedding, "_open_model", package.open)
    return package


async def test_vectors_have_length_one_and_calls_take_turns(package, tmp_path):
    embedder = Embedder("some/model", tmp_path, may_download=False)
    assert package.opened == []
    answers = await asyncio.gather(*(embedder.question("deposit") for _ in range(4)))
    assert answers[0] == pytest.approx([0.6, 0.8])
    assert await embedder.passages([]) == []
    assert embedder.count_tokens("three short words") == 3
    assert (package.most, package.opened) == (1, [("some/model", tmp_path, False)])
    assert package.thread is not threading.main_thread()


async def test_an_idle_model_is_dropped_and_loaded_again(package, tmp_path, monkeypatch):
    embedder = Embedder("some/model", tmp_path, may_download=False)
    await embedder.question("deposit")
    embedder._drop_if_idle()
    assert embedder._model is package, "it was used a moment ago"
    monkeypatch.setattr(embedding, "IDLE_SECONDS", 0)
    embedder._drop_if_idle()
    assert embedder._model is None
    await embedder.question("deposit")
    assert len(package.opened) == 2


async def test_a_failure_is_logged_once_without_its_message(tmp_path, monkeypatch, caplog):
    def fails(*_):
        raise ValueError("a private path")

    monkeypatch.setattr(embedding, "_open_model", fails)
    embedder = Embedder("some/model", tmp_path, may_download=False)
    with caplog.at_level(logging.WARNING, logger="app"):
        for _ in range(2):
            with pytest.raises(EmbeddingUnavailable) as caught:
                await embedder.question("deposit")
    assert caught.value.__context__ is None
    assert [record.getMessage() for record in caplog.records] == ["embedding_unavailable"]
    assert "private" not in caplog.text


async def test_the_real_package_without_the_model_stays_offline_and_quiet(
    tmp_path, database_url, capfd
):
    name = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
    settings = make_settings(database_url)
    assert build_embedder(settings, may_download=False) is None
    settings = settings.model_copy(update={"embedding_model": name, "embedding_folder": tmp_path})
    embedder = build_embedder(settings, may_download=False)
    with pytest.raises(EmbeddingUnavailable):
        await embedder.question("deposit")
    output = capfd.readouterr()
    assert (output.err, str(tmp_path) in output.out) == ("", False)
