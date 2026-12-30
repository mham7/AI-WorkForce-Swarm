# Deploys the workforce to Cloudflare and connects Telegram. Safe to run again.
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1
# Secrets you type are sent straight to Cloudflare and are not saved on this PC.
Set-Location $PSScriptRoot
$wrangler = "wrangler@4"
$OutputEncoding = New-Object System.Text.UTF8Encoding $false

function Run {
    npx -y $wrangler @args
    if ($LASTEXITCODE -ne 0) { Write-Host "Stopped: wrangler $args failed." -ForegroundColor Red; exit 1 }
}
function Ask($prompt) {
    $secure = Read-Host $prompt -AsSecureString
    ([System.Net.NetworkCredential]::new("", $secure).Password).Trim()
}
function RandomSecret {
    $bytes = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    -join ($bytes | ForEach-Object { $_.ToString("x2") })
}

Write-Host "`n1/5 Log in to Cloudflare (a browser opens; click Allow)" -ForegroundColor Cyan
Run login

Write-Host "`n2/5 Database" -ForegroundColor Cyan
$config = Get-Content wrangler.jsonc -Raw
if ($config -match "PASTE-ID") {
    $list = npx -y $wrangler d1 list --json | Out-String | ConvertFrom-Json
    if (-not ($list | Where-Object name -eq "workforce")) {
        Run d1 create workforce
        $list = npx -y $wrangler d1 list --json | Out-String | ConvertFrom-Json
    }
    $id = ($list | Where-Object name -eq "workforce").uuid
    if (-not $id) { Write-Host "Could not read the database id; paste it into wrangler.jsonc." -ForegroundColor Red; exit 1 }
    [IO.File]::WriteAllText("$PSScriptRoot\wrangler.jsonc", ($config -replace "PASTE-ID-FROM-wrangler-d1-create", $id))
}
Run d1 execute workforce --remote --file schema.sql --yes

Write-Host "`n3/5 Deploy" -ForegroundColor Cyan
$lines = npx -y $wrangler deploy | ForEach-Object { Write-Host $_; $_ }
if ($LASTEXITCODE -ne 0) { Write-Host "Deploy failed." -ForegroundColor Red; exit 1 }
$url = ($lines | Select-String -Pattern "https://\S+\.workers\.dev" | Select-Object -First 1).Matches.Value
if (-not $url) { $url = Read-Host "Paste the https://...workers.dev address printed above" }

Write-Host "`n4/5 Telegram" -ForegroundColor Cyan
$token = Ask "Bot token from @BotFather"
$api = "https://api.telegram.org/bot$token"
Invoke-RestMethod "$api/deleteWebhook" | Out-Null
Read-Host "Open your bot in Telegram, send it any message, then press Enter here"
$chat = (Invoke-RestMethod "$api/getUpdates").result | Where-Object { $_.message.chat.type -eq "private" } | Select-Object -Last 1
if (-not $chat) { Write-Host "No message found. Send your bot a message and run this again." -ForegroundColor Red; exit 1 }
$chatId = "$($chat.message.chat.id)"
Write-Host "Your chat: $($chat.message.chat.first_name) ($chatId)"
if ((Read-Host "Is that you? (y/n)") -ne "y") { exit 1 }

$hook = RandomSecret
$secrets = @{
    TELEGRAM_BOT_TOKEN = $token; TELEGRAM_CHAT_ID = $chatId; TELEGRAM_WEBHOOK_SECRET = $hook
    CALLBACK_SECRET = RandomSecret; PUBLIC_URL = $url
}

Write-Host "`n5/5 Optional keys. Press Enter to skip any." -ForegroundColor Cyan
foreach ($name in "GROQ_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "CEREBRAS_API_KEY", "SAMBANOVA_API_KEY",
    "NVIDIA_API_KEY", "MISTRAL_API_KEY", "COHERE_API_KEY", "PAGESPEED_KEY", "RESEND_API_KEY") {
    $value = Ask $name
    if ($value) { $secrets[$name] = $value }
}
if ($secrets.RESEND_API_KEY) { $secrets.REPORT_EMAIL = (Read-Host "Your Resend account email").Trim() }
if (Test-Path profile.md) { $secrets.PROFILE = [IO.File]::ReadAllText("$PSScriptRoot\profile.md") }

$secrets | ConvertTo-Json -Compress | npx -y $wrangler secret bulk
if ($LASTEXITCODE -ne 0) { Write-Host "Saving secrets failed." -ForegroundColor Red; exit 1 }
Invoke-RestMethod "$api/setWebhook" -Method Post -Body @{ url = "$url/telegram"; secret_token = $hook } | Out-Null

Write-Host "`nDone. Send your bot: check" -ForegroundColor Green
