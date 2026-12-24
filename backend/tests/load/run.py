"""The whole speed check in one command.

Run in backend/:  uv run python tests/load/run.py

Seeds the load database, starts a key server and the API on 127.0.0.1, warms up, runs
the load test and stops everything it started. Exits with an error if a target is missed.
"""

import json
import os
import signal
import socket
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from tests.load import config  # noqa: E402
from tests.load.login import make_token  # noqa: E402

HERE = Path(__file__).resolve().parent
WARM_UP_REQUESTS = 300


class PublicKeys(BaseHTTPRequestHandler):
    """Serves the public key and nothing else, so the private one next to it stays private."""

    def do_GET(self):
        body = config.PUBLIC_KEYS.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def port_from(variable: str) -> int:
    """The port asked for, or any free one. Fails early if the port asked for is taken."""
    with socket.socket() as probe:
        # Allows reusing a port that a run which just ended is still releasing.
        probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            probe.bind((config.HOST, int(os.environ.get(variable, "0"))))
        except OSError as error:
            raise SystemExit(f"The port in {variable} is not free: {error}") from error
        return probe.getsockname()[1]


def start_api(port: int, keys_url: str, log) -> subprocess.Popen:
    environment = os.environ | {
        "DATABASE_URL": config.DATABASE_URL,
        "CORS_ORIGINS": "http://web.test",
        "AUTH_ISSUER": config.ISSUER,
        "AUTH_AUDIENCE": config.AUDIENCE,
        "AUTH_JWKS_URL": keys_url,
    }
    command = [sys.executable, "-m", "uvicorn", "app.main:create_app", "--factory"]
    command += ["--host", config.HOST, "--port", str(port), "--workers", str(config.API_WORKERS)]
    # Its own process group, so its workers can be stopped with it.
    return subprocess.Popen(
        command,
        cwd=config.BACKEND,
        env=environment,
        stdout=log,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )


def wait_until_ready(api: subprocess.Popen, url: str) -> None:
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline and api.poll() is None:
        try:
            if httpx.get(f"{url}/ready", timeout=2).status_code == 200:
                return
        except httpx.HTTPError:
            pass
        time.sleep(0.2)
    raise SystemExit(f"The API did not become ready. See {config.API_LOG}")


def warm_up(url: str) -> None:
    """Lets both workers open connections and fetch the key before anything is timed."""
    seeded = json.loads(config.SEED_FILE.read_text())
    headers = {"Authorization": f"Bearer {make_token(seeded['user_id'])}"}
    event_id = seeded["active_event_ids"][0]
    paths = ["/events", f"/events/{event_id}", f"/events/{event_id}/price"]
    with httpx.Client(base_url=url, headers=headers, timeout=30) as client:
        with ThreadPoolExecutor(max_workers=10) as pool:
            replies = pool.map(lambda n: client.get(paths[n % 3]), range(WARM_UP_REQUESTS))
            for reply in replies:
                # A broken login would otherwise only show as thousands of failures later.
                reply.raise_for_status()


def run_load_test(url: str) -> int:
    # The run time includes starting the users; statistics are reset once all have started.
    seconds = config.SECONDS + config.USERS // config.SPAWN_RATE
    command = [sys.executable, "-m", "locust", "-f", str(HERE / "locustfile.py"), "--headless"]
    command += ["--users", str(config.USERS), "--spawn-rate", str(config.SPAWN_RATE)]
    command += ["--run-time", f"{seconds}s", "--reset-stats", "--only-summary", "--host", url]
    # run() kills the child if this script is interrupted while waiting.
    return subprocess.run(command, cwd=config.BACKEND).returncode


def end_group(pid: int) -> None:
    """Ends a process and everything it started."""
    if sys.platform == "win32":
        subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)
    else:
        os.killpg(pid, signal.SIGKILL)


def stop(api: subprocess.Popen) -> None:
    """Stops only the API started here, including its workers."""
    if api.poll() is None:
        # Windows would end only the first process and leave its workers running.
        end_group(api.pid) if sys.platform == "win32" else api.terminate()
    try:
        api.wait(timeout=10)
    except subprocess.TimeoutExpired:
        end_group(api.pid)
        api.wait()


def main() -> int:
    # Makes "kill" run the clean-up below, as Ctrl-C already does.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
    subprocess.run([sys.executable, str(HERE / "seed.py")], check=True)

    keys = ThreadingHTTPServer(
        (config.HOST, int(os.environ.get("LOAD_KEYS_PORT", "0"))), PublicKeys
    )
    threading.Thread(target=keys.serve_forever, daemon=True).start()
    api = None
    try:
        port = port_from("LOAD_API_PORT")
        url = f"http://{config.HOST}:{port}"
        keys_url = f"http://{config.HOST}:{keys.server_port}/jwks.json"
        with config.API_LOG.open("w") as log:
            api = start_api(port, keys_url, log)
        wait_until_ready(api, url)
        warm_up(url)
        print(f"Running for {config.SECONDS} seconds with {config.USERS} users...", flush=True)
        return run_load_test(url)
    finally:
        if api:
            stop(api)
        keys.shutdown()
        keys.server_close()


if __name__ == "__main__":
    sys.exit(main())
