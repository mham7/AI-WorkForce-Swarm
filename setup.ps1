# One-time setup for a second Windows laptop. Run from this folder (put it on D:).
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1
param([string]$DataRoot = "D:\workforce-data")
Set-Location $PSScriptRoot

function Need($cmd, $hint) {
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
        Write-Host "Missing: $cmd. $hint Then open a new PowerShell and run this again." -ForegroundColor Red
        exit 1
    }
}
Need python "Install Python 3.10+ from python.org (Customize, install to D:, Add to PATH)."
Need node   "Install Node.js LTS from nodejs.org (install to D:)."
Need npm    "It comes with Node.js."
Need ollama "Install Ollama from ollama.com."
Need git    "Install Git from git-scm.com (install to D:)."

# Keep downloads, caches and OpenCode's data off C:
$vars = @{
    XDG_DATA_HOME    = "$DataRoot\share"
    XDG_CACHE_HOME   = "$DataRoot\cache"
    XDG_STATE_HOME   = "$DataRoot\state"
    XDG_CONFIG_HOME  = "$DataRoot\config"
    npm_config_cache = "$DataRoot\npm-cache"
    PIP_CACHE_DIR    = "$DataRoot\pip-cache"
}
foreach ($k in $vars.Keys) {
    New-Item -ItemType Directory -Force $vars[$k] | Out-Null
    [Environment]::SetEnvironmentVariable($k, $vars[$k], "User")
    Set-Item "env:$k" $vars[$k]
}

$prefix = "$DataRoot\npm"
New-Item -ItemType Directory -Force $prefix | Out-Null
npm install -g --prefix $prefix opencode-ai
if ($LASTEXITCODE -ne 0) { Write-Host "OpenCode install failed." -ForegroundColor Red; exit 1 }
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($userPath -notlike "*$prefix*") {
    [Environment]::SetEnvironmentVariable("Path", "$userPath;$prefix", "User")
}
$env:Path += ";$prefix"

$models = ollama list | Out-String
if ($models -notmatch "qwen2\.5:3b") {
    if ($models.Trim().Split("`n").Count -le 1) {
        # no models yet, so it is safe to move the model folder to D:
        [Environment]::SetEnvironmentVariable("OLLAMA_MODELS", "$DataRoot\ollama-models", "User")
        Write-Host "Quit Ollama from the tray, start it again, then run: ollama pull qwen2.5:3b"
    } else {
        Write-Host "Run: ollama pull qwen2.5:3b"
    }
}

if (-not (Test-Path .env)) {
    Set-Content .env -Encoding ascii -Value @(
        "# Free keys for coding tasks. Fill in any you have; empty ones are skipped.",
        "GEMINI_API_KEY=",
        "OPENROUTER_API_KEY=",
        "GROQ_API_KEY=",
        "# Local model for private work",
        "WORKFORCE_MODEL_FAST=qwen2.5:3b",
        "WORKFORCE_MODEL_MAIN=qwen2.5:3b",
        "WORKFORCE_MODEL_CODE=qwen2.5:3b"
    )
    Write-Host "Created .env"
}

python -m unittest discover -s tests
Write-Host "Done. Add your keys to .env, then open a new PowerShell." -ForegroundColor Green
