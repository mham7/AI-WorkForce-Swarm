# Coding tasks

## Set up a second laptop
1. Copy this folder to D: (leave out `data/`, `workspaces/` and `.env`).
2. `powershell -ExecutionPolicy Bypass -File .\setup.ps1`
3. Add at least one free key to `.env`: Google AI Studio, OpenRouter or Groq.

## Use it
Put the task in `task.json` (easier than quoting JSON in PowerShell):

    {"prompt": "Write calc.py with add() and unittest tests", "workspace": "calc",
     "test_cmd": "python -m unittest", "rounds": 4}

    python -m workforce.cli add software.build build --payload '@task.json'
    python -m workforce.cli run --once
    python -m workforce.cli show <task id>

The code lands in `workspaces/<workspace>`. A task runs the agent, then `test_cmd`, and feeds
failures back until it passes or `rounds` is used up. If every model is rate limited, the task
stays queued and retries in 30 minutes (keep `run` without `--once` for that).

## Models
Order and ids: `WORKFORCE_CODE_MODELS` in `.env` (comma separated). List ids with `opencode models`.
Free models change often.

## What leaves your PC
Coding tasks go to the cloud provider: the prompt, files the agent reads and command output.
Free tiers may train on it, so do not put private data or secrets in a workspace.
Other work uses local Ollama only.

## Safety limits
The agent's shell is deny-by-default and its file tools stay in the workspace. This is **not a
sandbox**: allowed commands (python, node, npm, dotnet) and `test_cmd` run as your user and can
touch any file. Scripts they run can also see the one API key in use. Coding tasks created by
anything other than the CLI wait for your approval.

## When the cloud models fail

No key, a bad key, a rate limit or no OpenCode: the local model (`WORKFORCE_MODEL_CODE`, default
`qwen2.5:3b`) writes the files itself. It cannot run commands or install packages, and it is only
reliable for small programs. The task log says which model was used.
