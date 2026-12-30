# Running the workforce

## Settings in `.env`
    WORKFORCE_MAIL=workforce-account@gmail.com
    WORKFORCE_MAIL_APP_PASSWORD=sixteen-letter-app-password
    WORKFORCE_AUTHORIZED_SENDERS=your-personal@gmail.com
    WORKFORCE_OFFER=websites and small business software

Plus at least one coding key (see CODING.md). Check with `python -m workforce.cli doctor`.

## Gmail
Turn on 2-Step Verification and create an app password at
https://myaccount.google.com/apppasswords . Then either:
- **Mail yourself:** `WORKFORCE_MAIL` and `WORKFORCE_AUTHORIZED_SENDERS` are both your address.
- **Separate account (safer):** `WORKFORCE_MAIL` is a new account, the sender is your address.

Start the subject with the keyword `team` (change with `WORKFORCE_KEYWORD`) or an agent's name:
`team: find python jobs`, `team: find dentists in Lahore`, `dex: build a todo app`, `team: status`.
Other mail is ignored, and the mailbox is only read.

They answer by email, including results of tasks added in the office. If something is missing
they ask; reply with just the answer. When they ask permission, reply `YES` or `NO`.
Gmail may not notify your phone about mail you send to yourself.

**Risk:** an app password opens the whole mailbox and it sits in `.env`, which code run by the
coding agent can read. With your own account that means your personal mail. Anyone who can send
from that account can approve actions.

## Your profile and custom prompts
`profile.md` (skills, jobs, clients, offer) and `prompts/` stay on this PC and are not in git, so
copy them to another laptop yourself. The bots read them with the local model. Click a character to
give standing instructions, or say `scout remember: only senior roles`.
Anything that is not a fixed command goes to the local model, which answers or starts a task.
Developer instructions are sent to the cloud with coding tasks.

## Start, stop, approve
    python -m workforce.cli serve        # mail + tasks + daily backup
    .\autostart.ps1                      # start at login (-Off to undo)
    python -m workforce.cli approvals    # then approve <id> / reject <id>
    python -m workforce.gui              # office screen
Run one worker only. The laptop must be on and awake.

## Sending outreach
Save `send.json`, add it, then approve it. Nothing is sent without the approval.

    {"to": "owner@business.example", "subject": "Your website", "body": "..."}

    python -m workforce.cli add outreach.send send --payload '@send.json'

## Backups
`data/backups/` keeps the last 7 days. To restore, stop the worker and copy one over
`data/workforce.db` (delete the `-wal` and `-shm` files).

## Telegram

1. In Telegram, open @BotFather, send `/newbot` and follow the steps. It gives you a bot token.
2. Add `TELEGRAM_BOT_TOKEN=...` to `.env` and start the app.
3. Send your new bot any message. It replies with your chat id.
4. Add `TELEGRAM_CHAT_ID=...` to `.env` and restart.

Only that chat is obeyed. Reply YES or NO to an approval request. Messages and results pass
through Telegram's servers, and replies wait while a long task is running.
