"""Demo handlers used by the crash-recovery and approval tests (and as templates)."""
import os
from pathlib import Path


def demo_effect(ctx):
    p = ctx.task["payload"]
    out, marker = Path(p["out"]), p.get("marker", "x")
    crash = p.get("crash_at") if ctx.task["attempts"] == 1 else None  # crash only first attempt
    ctx.checkpoint("start", {"n": 1})

    def do():
        if crash == "before_write":
            os._exit(137)
        with open(out, "a") as f:
            f.write(marker + "\n")
        if crash == "after_write":
            os._exit(137)
        return {"written": True}

    def verify():
        if out.exists() and marker in out.read_text().split():
            return {"written": True, "verified": True}
        return None

    ctx.effect("write-marker", "demo.write", do, verify=verify if p.get("verifiable") else None)
    if crash == "after_effect":
        os._exit(137)
    ctx.checkpoint("effect_done", {})
    return {"ok": True}


def demo_approval(ctx):
    out = Path(ctx.task["payload"]["out"])

    def send():
        with open(out, "a") as f:
            f.write("sent\n")
        return {"sent": True}

    ctx.effect("send-outreach", "email.send_external", send, payload={"to": "prospect@example.com"})
    return {"ok": True}
