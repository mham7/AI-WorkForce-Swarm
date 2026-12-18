"""Local-only game server. Binds 127.0.0.1; actions need a per-run token and a localhost Host header."""
import hmac
import json
import secrets
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .. import effects, tasks
from ..db import connect
from .state import build_state

HTML = (Path(__file__).parent / "index.html").read_text(encoding="utf-8")
ACTIONS = {"pause": tasks.pause, "resume": tasks.resume, "cancel": tasks.cancel}


def make_server(db_path, port=8765):
    token = secrets.token_urlsafe(24)
    local = threading.local()

    def conn():
        if not hasattr(local, "c"):
            local.c = connect(db_path)
        return local.c

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _send(self, code, body, ctype="application/json"):
            data = body if isinstance(body, bytes) else body.encode()
            self.send_response(code)
            self.send_header("Content-Type", ctype + "; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", "default-src 'self' 'unsafe-inline'; connect-src 'self'")
            self.end_headers()
            self.wfile.write(data)

        def _host_ok(self):
            return self.headers.get("Host", "").rsplit(":", 1)[0] in ("127.0.0.1", "localhost")

        def do_GET(self):
            if not self._host_ok():
                return self._send(403, '{"error":"bad host"}')
            if self.path in ("/", "/index.html"):
                return self._send(200, HTML.replace("__TOKEN__", token), "text/html")
            if self.path.startswith("/api/state"):
                return self._send(200, json.dumps(build_state(conn())))
            self._send(404, '{"error":"not found"}')

        def do_POST(self):
            if not self._host_ok() or self.path != "/api/action":
                return self._send(403, '{"error":"forbidden"}')
            if not hmac.compare_digest(self.headers.get("X-Token", ""), token):
                return self._send(403, '{"error":"bad token"}')
            try:
                n = int(self.headers.get("Content-Length", "0"))
                if n > 4096:
                    raise ValueError
                req = json.loads(self.rfile.read(n) or b"{}")
                act, ident = req["action"], req["id"]
                if act in ACTIONS:
                    ok = ACTIONS[act](conn(), str(ident))
                elif act in ("approve", "reject"):
                    ok = effects.decide(conn(), int(ident), act == "approve")
                else:
                    raise ValueError
            except (ValueError, KeyError, TypeError):
                return self._send(400, '{"error":"bad request"}')
            self._send(200, json.dumps({"ok": bool(ok)}))

    srv = ThreadingHTTPServer(("127.0.0.1", port), H)
    srv.token = token
    return srv
