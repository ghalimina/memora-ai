# Starts the backup AI server on this PC (localhost only). Ctrl+C stops everything it started.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$local = Join-Path $root '.local'
$tokenFile = Join-Path $local 'token.txt'

if (-not (Test-Path $tokenFile)) {
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes); $rng.Dispose()
    [IO.File]::WriteAllText($tokenFile, (($bytes | ForEach-Object { $_.ToString('x2') }) -join ''))
}
$env:LOCAL_AI_TOKEN = [IO.File]::ReadAllText($tokenFile).Trim()
if (-not $env:LOCAL_CHAT_MODEL) { $env:LOCAL_CHAT_MODEL = 'gemma4-text' }

# Models stay on this drive, not on C.
$env:OLLAMA_MODELS = Join-Path $local 'models'
$env:HF_HOME = Join-Path $local 'hf'
$env:OLLAMA_HOST = '127.0.0.1:11434'
$env:OLLAMA_CONTEXT_LENGTH = '8192'
$env:OLLAMA_MAX_LOADED_MODELS = '2'
$env:OLLAMA_NUM_PARALLEL = '1'
$env:OLLAMA_KEEP_ALIVE = '60m'
$env:OLLAMA_NOPRUNE = '1'  # keeps a half-finished model download after a restart

$ollama = Start-Process (Join-Path $local 'ollama\ollama.exe') 'serve' -PassThru -WindowStyle Hidden `
    -RedirectStandardError (Join-Path $local 'ollama.log')
try {
    Write-Host 'Backup AI: http://127.0.0.1:8787  (token is in .local\token.txt)'
    & (Join-Path $local 'venv\Scripts\python.exe') -m uvicorn server:app --app-dir $PSScriptRoot --host 127.0.0.1 --port 8787 --no-access-log
} finally {
    if (-not $ollama.HasExited) { taskkill /PID $ollama.Id /T /F | Out-Null }
}
