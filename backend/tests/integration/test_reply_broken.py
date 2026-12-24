"""What a real server prints when a reply breaks off after it has started."""

import asyncio
import subprocess
import sys

BROKEN = """
import asyncio, socket, sys
import httpx, uvicorn
from fastapi.responses import StreamingResponse
from app.core.logging import RequestContextMiddleware, configure_logging
from fastapi import FastAPI

configure_logging()
app = FastAPI()
app.add_middleware(RequestContextMiddleware)

async def pieces():
    yield "first"
    raise RuntimeError("private" + " message")

@app.get("/broken")
async def broken():
    return StreamingResponse(pieces())

async def main():
    listener = socket.create_server(("127.0.0.1", 0))
    server = uvicorn.Server(uvicorn.Config(app))
    running = asyncio.create_task(server.serve(sockets=[listener]))
    while not server.started:
        await asyncio.sleep(0.01)
    url = f"http://127.0.0.1:{listener.getsockname()[1]}/broken"
    async with httpx.AsyncClient(trust_env=False) as client:
        try:
            await client.get(url)
        except httpx.RemoteProtocolError:
            print("connection dropped")
    server.should_exit = True
    await running

asyncio.run(main())
"""


async def test_the_private_message_is_not_printed():
    result = await asyncio.to_thread(
        subprocess.run, [sys.executable, "-c", BROKEN], capture_output=True, text=True, timeout=30
    )
    printed = result.stdout + result.stderr
    assert result.returncode == 0, printed
    assert "connection dropped" in printed
    # Our own log names the type and the place, and the server its replacement.
    assert '"error": "RuntimeError"' in printed and "ReplyBroken" in printed
    assert "private message" not in printed
