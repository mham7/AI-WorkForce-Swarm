# Workforce on Cloudflare

Telegram in, three jobs out: find clients, find jobs, research and build small apps. No local model, no PC needed.

## Just use the web page

Add one secret to the Worker, `DASHBOARD_PASSWORD` (at least 12 characters), then open the Worker address and log in.
No Telegram or email is needed.

The page shows what each worker is doing now, what is queued and when it starts, every place it looked (with links and
counts), which AI answered each step, and what was found. The step log is kept 7 days; its table is created by itself.

**Research and build** reads Hacker News launches, the newest Y Combinator batch and TrustMRR, picks one product and
starts building it (needs the builder set up). Publishing it still needs your approval. The **Usage** section shows what
is left of each daily limit, which model did the most work and every AI call.

Jobs and projects up to 14 days old come from remote job boards, Freelancer.com and Hacker News. For whole-web search,
get a free key at tavily.com (1,000 searches a month, no card) and add it to the Worker as the secret `TAVILY_API_KEY`.

## Set up (once)

1. Make a free account at dash.cloudflare.com and verify the email.
2. In Telegram, send `/newbot` to @BotFather and keep the token.
3. In PowerShell, in this `cloud` folder (needs Node.js):

       powershell -ExecutionPolicy Bypass -File .\setup.ps1

It logs you in to Cloudflare, creates the database, deploys, connects your bot and asks for any keys (Enter skips).
Run it again to change them. If the first deploy asks you to pick a `workers.dev` name, choose any.
Your profile is read from `cloud/profile.md`, which is kept out of git.

Optional extras it asks for:

| Key | Gives you | Get it at |
|---|---|---|
| `PAGESPEED_KEY` | Website speed in lead research | developers.google.com/speed/docs/insights/v5/get-started |
| `RESEND_API_KEY` | A copy of results by email, to your own Resend account address | resend.com/api-keys |

## Email instead of Telegram

A small script in your own Gmail forwards only mail you send yourself that starts with `hey workforce`, and emails
you the replies. No Gmail password leaves Google, and no domain is needed.

1. In the Worker, add the secrets `EMAIL_SECRET` (long random text) and `PUBLIC_URL`, and run `schema.sql` again.
2. Open script.google.com → New project, and replace the code with `gmail/Code.gs`.
3. Project Settings → Script properties: add `WORKFORCE_URL` (the Worker address) and `EMAIL_SECRET` (same value).
4. In the editor choose `install`, press Run, and allow access. It asks for Gmail access because it is your script
   reading and sending your mail.
5. Email yourself with the text `hey workforce help`. The reply comes within a few minutes.
6. For the web page, email yourself `hey workforce dashboard` and open the link. It has a command box and shows
   tasks, clients, jobs and usage. Run the script in the Gmail account you want the mail in.

## Free AI keys

Add any you have. It works with none (Workers AI only), and each one adds room. One account per provider.

| Secret | Get it at |
|---|---|
| `GROQ_API_KEY` | console.groq.com/keys |
| `GEMINI_API_KEY` | aistudio.google.com/apikey |
| `OPENROUTER_API_KEY` | openrouter.ai/keys |
| `CEREBRAS_API_KEY` (may be trial credit only) | cloud.cerebras.ai |
| `SAMBANOVA_API_KEY` | cloud.sambanova.ai |
| `NVIDIA_API_KEY` | build.nvidia.com |
| `MISTRAL_API_KEY` | console.mistral.ai |
| `COHERE_API_KEY` (small trial limit) | dashboard.cohere.com/api-keys |

Then send `check` to the bot: it says which keys work. Free terms and model names change; override a model with a
`<NAME>_MODEL` variable and our daily token cap with `<NAME>_BUDGET`. Do not enable billing if you want it free.
Some free tiers may keep or train on what you send, including your profile and the businesses you look up.

## App builder

**The quick way:** the page writes a small app and puts it in a new private repository of yours. The code is not
run or tested, and it is not published. Create a fine-grained GitHub token for **all repositories** with
Administration and Contents: read and write, then:

    npx wrangler secret put APPS_TOKEN

Say `continue <app name> <change>` to carry on with an app, and `apps` to list them.

**With tests and publishing** (used instead of the quick way once these are set):

1. Create a **private** GitHub repo, and put the contents of `builder/` in it (branch `main`).
2. In its Settings → Secrets → Actions add: `CALLBACK_SECRET` (same as above), `WORKFORCE_URL`,
   `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `CLOUDFLARE_API_TOKEN` ("Edit Cloudflare Workers"
   template) and `CLOUDFLARE_ACCOUNT_ID`.
3. Create a fine-grained GitHub token limited to that repo, with Actions: read and write. Then:

       npx wrangler secret put GITHUB_TOKEN
       npx wrangler secret put BUILDER_REPO     # yourname/yourrepo

4. So that each app gets its own private repo (`app-<task number>`), add the secret `APPS_TOKEN` to the builder
   repo: a fine-grained token for **all repositories** with Administration and Contents: read and write. It is only
   given to the job that copies files, never to the one running generated code. Without it, apps stay in
   `apps/<task number>/` in the builder repo.

The coding agent can see the model keys while it runs code it wrote, so use free keys with no billing attached.

## Guardrails

- Only your chat is obeyed. Builds and deploys each wait for your `yes`. Outreach is never sent for you.
- Scraped text cannot pose as instructions; emails, phone numbers and keys are removed before text reaches a model.
- Links and addresses a model adds to a message are removed unless your profile contains them. Drafts with
  claims such as percentages or "guarantee" are flagged. These are pattern checks: read drafts before sending.
- `pause` stops all work. `MAX_AI_CALLS_PER_DAY` and `MAX_BUILDS_PER_DAY` cap use.

## Observability

- `health`: calls, failures, speed and recent errors per provider. `status`, `tokens`, and the dashboard.
- Each AI call is logged (never its text) in the database for 14 days and in Cloudflare → Workers → Logs.
  Live: `npx wrangler tail`.

## Evals and tests

- `node --test`: offline, also run by GitHub on every push.
- `node evals/run.js`: real models, using keys set in your shell. Run it before and after changing a prompt.
  It exits with an error if a case that passed before now fails.

## Restoring the database

Cloudflare keeps point-in-time history (7 days on the free plan):

    npx wrangler d1 time-travel restore workforce --timestamp=2026-12-30T12:00:00Z

After changing `schema.sql`, run `setup.ps1` again; it only adds what is missing.

## Limits

- Outreach is drafted, never sent. After you send one, tell the bot `contacted <number>`.
- Job boards: Remotive, Jobicy, Himalayas, Remote OK and We Work Remotely. LinkedIn, Indeed, Upwork, Wellfound,
  Arc, Dice, Bayt, Workable and Reddit are not searched: they need a login or do not allow automated reading.
- Jobs must be posted in the last 7 days and open worldwide, to Asia, or not say where. Everything else is dropped.
- HOT leads are companies saying in Hacker News "Who is hiring?" that they take contractors. WARM leads have at
  least two things seen on their home page. No page speed, funding, hiring or decision maker research.
- Results come to Telegram only. One task runs per minute, plus one right after you send a message.
- Daily searches run after `DAILY_HOUR_UTC`. `DAILY_LEADS` is `auto`, empty, or e.g. `dentists in Dubai`.
