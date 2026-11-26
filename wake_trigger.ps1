# wake_trigger.ps1
# Called by Task Scheduler on every wake event.
# Rate-limited to once per 10 minutes to prevent multiple Windows wake
# events (network reconnect, display on, USB, etc.) from spamming the webhook.

$lockFile = "$env:TEMP\n8n_wake_lock.txt"
$cooldownMinutes = 10

# Check if we ran recently
if (Test-Path $lockFile) {
    $lastRun = Get-Content $lockFile -ErrorAction SilentlyContinue | Get-Date -ErrorAction SilentlyContinue
    if ($lastRun -and ((Get-Date) - $lastRun).TotalMinutes -lt $cooldownMinutes) {
        # Ran within cooldown window — skip silently
        exit 0
    }
}

# Write the lock timestamp BEFORE calling the webhook — REMOVED
# Instead, hit the webhook first, write lock only on success
$success = $false
try {
    Invoke-RestMethod -Uri 'http://localhost:5678/webhook/contest-check' -Method Post -TimeoutSec 10
    $success = $true
} catch {
    # Webhook failed (Docker not running etc.) — no lock written, next wake can retry
}

if ($success) {
    (Get-Date).ToString("o") | Set-Content $lockFile
}
