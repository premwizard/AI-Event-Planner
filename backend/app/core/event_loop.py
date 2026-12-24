"""The event loop the API runs on.

On Windows the default loop does not work with the Postgres driver, so the API and the tests ask
for this one. Start a single process with: --loop app.core.event_loop:new_event_loop
"""

import asyncio
import selectors
import sys


def new_event_loop() -> asyncio.AbstractEventLoop:
    if sys.platform == "win32":
        return asyncio.SelectorEventLoop(selectors.SelectSelector())
    return asyncio.new_event_loop()
