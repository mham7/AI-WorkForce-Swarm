import argparse
import os
import subprocess
import sys
import tempfile
import threading
import webbrowser

from .server import make_server
from .state import worker_running


def main():
    ap = argparse.ArgumentParser(description="Open the AI Workforce office game")
    ap.add_argument("--db", default=os.environ.get("WORKFORCE_DB", "./data/workforce.db"))
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--demo", action="store_true", help="simulate activity in a separate demo DB")
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--no-worker", action="store_true", help="do not start the worker")
    a = ap.parse_args()
    db = a.db
    if a.demo:
        from . import demo
        db = os.path.join(tempfile.gettempdir(), "workforce-demo.db")
        threading.Thread(target=demo.run, args=(db,), daemon=True).start()
    srv = make_server(db, a.port)
    url = f"http://127.0.0.1:{srv.server_address[1]}/"
    print(f"AI Workforce HQ running at {url}  (db: {db})  Ctrl+C to quit")
    worker = None
    if not (a.demo or a.no_worker or worker_running()):
        worker = subprocess.Popen([sys.executable, "-m", "workforce.cli", "--db", db, "serve"])
        print("worker started (tasks run while this window is open)")
    if not a.no_browser:
        webbrowser.open(url)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        if worker:
            worker.terminate()


main()
