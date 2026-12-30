# Connects the app builder. First create an EMPTY PRIVATE repository at https://github.com/new (no README).
#   powershell -ExecutionPolicy Bypass -File .\setup-builder.ps1
# Safe to run again: it updates the workflows and replaces the shared callback secret.
Set-Location $PSScriptRoot
$wrangler = "wrangler@4"

function Stop-Here($why) { Write-Host "Stopped: $why" -ForegroundColor Red; exit 1 }
function Ask($prompt) {
    $secure = Read-Host $prompt -AsSecureString
    ([System.Net.NetworkCredential]::new("", $secure).Password).Trim()
}
function Put($name, $value) {
    $value | npx -y $wrangler secret put $name
    if ($LASTEXITCODE -ne 0) { Stop-Here "could not save $name on the Worker." }
}

$repo = (Read-Host "`nYour new private repository, as yourname/reponame").Trim()
if ($repo -notmatch "^[\w.-]+/[\w.-]+$") { Stop-Here "that is not in the form yourname/reponame." }
$url = (Read-Host "Your workforce address (https://....workers.dev)").Trim().TrimEnd("/")
if ($url -notmatch "^https://") { Stop-Here "the address must start with https://" }

Write-Host "`n1/4 Putting the build and deploy workflows in $repo" -ForegroundColor Cyan
$work = Join-Path $env:TEMP "workforce-builder-$(Get-Random)"
git clone --quiet "https://github.com/$repo.git" $work
if ($LASTEXITCODE -ne 0) { Stop-Here "could not open $repo. Is the name right and the repository created?" }
Copy-Item -Recurse -Force "$PSScriptRoot\builder\.github" $work
git -C $work add .github
git -C $work diff --cached --quiet
if ($LASTEXITCODE -ne 0) {
    git -C $work commit --quiet -m "Add the workforce builder"
    git -C $work branch -M main
    git -C $work push --quiet origin main
    if ($LASTEXITCODE -ne 0) { Stop-Here "the push to $repo failed." }
}

Write-Host "`n2/4 Log in to Cloudflare (a browser opens; click Allow)" -ForegroundColor Cyan
npx -y $wrangler login
if ($LASTEXITCODE -ne 0) { Stop-Here "Cloudflare login failed." }

Write-Host "`n3/4 GitHub token" -ForegroundColor Cyan
Write-Host "At https://github.com/settings/personal-access-tokens/new choose 'Only select repositories' -> $repo,"
Write-Host "then Repository permissions -> Actions -> Read and write. Generate it and copy it."
$token = Ask "Paste the token (it stays hidden)"
if (-not $token) { Stop-Here "no token given." }

$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$callback = -join ($bytes | ForEach-Object { $_.ToString("x2") })
Put "GITHUB_TOKEN" $token
Put "BUILDER_REPO" $repo
Put "CALLBACK_SECRET" $callback

Write-Host "`n4/4 Secrets for the new repository" -ForegroundColor Cyan
Write-Host "Open https://github.com/$repo/settings/secrets/actions and press 'New repository secret' for each:"
Set-Clipboard $callback
Read-Host "  CALLBACK_SECRET  (copied to your clipboard: paste it), then press Enter"
Set-Clipboard $url
Read-Host "  WORKFORCE_URL    (copied to your clipboard: paste it), then press Enter"
Set-Clipboard " "
Write-Host "  APPS_TOKEN             so each app gets its own private repo. A second token from the same page:"
Write-Host "                         'All repositories', with Administration and Contents -> Read and write"
Write-Host "  GEMINI_API_KEY, OPENROUTER_API_KEY, GROQ_API_KEY   your model keys (at least one)"
Write-Host "  CLOUDFLARE_API_TOKEN    dash.cloudflare.com/profile/api-tokens, template 'Edit Cloudflare Workers'"
Write-Host "  CLOUDFLARE_ACCOUNT_ID   shown on the Workers & Pages page of your Cloudflare dashboard"
Read-Host "Add them, then press Enter"

Write-Host "`nDone. On your page press 'Research and build', or type: build <your idea>" -ForegroundColor Green
