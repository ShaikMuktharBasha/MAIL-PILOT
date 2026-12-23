import os
import signal
import subprocess
import sys
from pathlib import Path
from threading import Event
from time import monotonic
from urllib.error import URLError
from urllib.request import urlopen


def main():
    root = Path(__file__).resolve().parent
    env = os.environ.copy()
    if env.get("RENDER_EXTERNAL_URL"):
        env.setdefault("FRONTEND_URL", env["RENDER_EXTERNAL_URL"])
    env["HOSTNAME"] = "0.0.0.0"
    stop = Event()

    def shutdown(_signal, _frame):
        stop.set()

    signal.signal(signal.SIGINT, shutdown)
    signal.signal(signal.SIGTERM, shutdown)

    processes = []
    try:
        target = env.pop("MIGRATION_TARGET_DATABASE_URL", "")
        if env.pop("DATABASE_MIGRATION_RUN", "").lower() == "true":
            source = env.get("DATABASE_URL", "")
            if not source or not target:
                raise RuntimeError("The database migration requires both source and destination URLs")
            env["DATABASE_URL"] = target
            migration = subprocess.run(
                [sys.executable, "-m", "app.neon_migration"],
                cwd=root / "backend", env={**env, "MIGRATION_SOURCE_DATABASE_URL": source},
                check=False,
            )
            if migration.returncode or stop.is_set():
                return migration.returncode
        migration = subprocess.Popen([sys.executable, "-m", "alembic", "upgrade", "head"],
                                     cwd=root / "backend", env=env)
        processes.append(migration)
        while migration.poll() is None:
            if stop.wait(0.25):
                return 0
        if migration.returncode or stop.is_set():
            return migration.returncode
        backend = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000",
             "--no-access-log"], cwd=root / "backend", env=env,
        )
        processes.append(backend)
        ready_deadline = monotonic() + 45
        while not stop.is_set():
            status = backend.poll()
            if status is not None:
                return status or 1
            try:
                with urlopen("http://127.0.0.1:8000/api/health", timeout=2) as response:
                    if response.status == 200:
                        break
            except (URLError, TimeoutError):
                pass
            if monotonic() >= ready_deadline:
                print("MailPilot API did not pass its startup health check.", file=sys.stderr)
                return 1
            stop.wait(0.25)
        if stop.is_set():
            return 0
        processes.append(subprocess.Popen(["node", "server.js"], cwd=root / "frontend", env=env))
        while not stop.wait(0.25):
            for process in processes[1:]:
                status = process.poll()
                if status is not None:
                    return status or 1
        return 0
    finally:
        running = [process for process in processes if process.poll() is None]
        for process in running:
            process.terminate()
        deadline = monotonic() + 20
        for process in running:
            try:
                process.wait(timeout=max(0, deadline - monotonic()))
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


if __name__ == "__main__":
    sys.exit(main())
