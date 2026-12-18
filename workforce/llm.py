"""Minimal Ollama client: retries, JSON-validated output with repair, role->model routing."""
import json
import os
import time
import urllib.error
import urllib.request


class LLMError(Exception):
    pass


def model_for(role):
    return {
        "fast": os.environ.get("WORKFORCE_MODEL_FAST", "qwen2.5:3b"),
        "main": os.environ.get("WORKFORCE_MODEL_MAIN", "qwen2.5:3b"),
        "code": os.environ.get("WORKFORCE_MODEL_CODE", "qwen2.5:3b"),
    }[role]


def chat(messages, model=None, host=None, fmt=None, temperature=0.2, timeout=300,
         retries=3, num_ctx=4096, backoff=2.0):
    host = host or os.environ.get("OLLAMA_HOST", "http://127.0.0.1:11434")
    body = {"model": model or model_for("main"), "messages": messages, "stream": False,
            "options": {"temperature": temperature, "num_ctx": num_ctx}}
    if fmt:
        body["format"] = fmt
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(host + "/api/chat", json.dumps(body).encode(),
                                         {"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read())["message"]["content"]
        except (urllib.error.URLError, TimeoutError, ConnectionError, KeyError, ValueError) as e:
            last = e
            time.sleep(backoff * (2 ** i))
    raise LLMError(f"model call failed after {retries} attempts: {last}")


def json_chat(messages, validate, max_repairs=2, **kw):
    """Ask for JSON, validate it, and feed validation errors back for self-repair."""
    msgs = list(messages)
    err = None
    for _ in range(max_repairs + 1):
        text = chat(msgs, fmt="json", **kw)
        try:
            obj = json.loads(text)
            validate(obj)
            return obj
        except (ValueError, KeyError, TypeError, AssertionError) as e:
            err = e
            msgs += [{"role": "assistant", "content": text},
                     {"role": "user", "content": f"That was invalid ({e}). Return corrected JSON only."}]
    raise LLMError(f"no valid JSON after repairs: {err}")
