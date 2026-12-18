# Running the workforce

## Settings in `.env`
    WORKFORCE_MAIL=workforce-account@gmail.com
    WORKFORCE_MAIL_APP_PASSWORD=sixteen-letter-app-password
    WORKFORCE_AUTHORIZED_SENDERS=your-personal@gmail.com
    WORKFORCE_OFFER=websites and small business software

Plus at least one coding key (see CODING.md). Check with `python -m workforce.cli doctor`.

## Gmail
1. Create a **separate** Gmail account for the workforce.
2. Turn on 2-Step Verification, then create an app password at
   https://myaccount.google.com/apppasswords
3. From your personal address, email that account with a command in the subject:
   `jobs: python backend`, `leads: dentist in Lahore`, `build: a todo CLI`, `status`.

Only authorized senders whose mail Gmail marks DMARC-pass are obeyed. Mailing an account
from itself does not get that mark, which is another reason to use a separate account.
The app password gives full access to that mailbox, and code run by the coding agent could
read `.env`, so never use your personal account here.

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
