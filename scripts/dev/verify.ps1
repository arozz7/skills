<#
  Local verification for the tz-skills plugin (no hosted CI). Stops at the first failure.
  Steps: JSON manifests parse, file-size limits, staged-diff privacy scan, CodeBlue tests.
  Usage:  powershell -ExecutionPolicy Bypass -File scripts/dev/verify.ps1
#>
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root

function Step($name) { Write-Host "==> $name" -ForegroundColor Cyan }
function Fail($msg) { Write-Host "FAIL: $msg" -ForegroundColor Red; exit 1 }

Step 'Manifests are valid JSON'
foreach ($f in '.claude-plugin/plugin.json', '.claude-plugin/marketplace.json') {
  if (Test-Path $f) { try { Get-Content $f -Raw | ConvertFrom-Json | Out-Null } catch { Fail "$f is not valid JSON: $($_.Exception.Message)" } }
}

Step 'File sizes (soft 300 lines = warning, hard 600 = failure)'
$code = git ls-files '*.js' '*.mjs' '*.ps1' '*.css' '*.html' | Where-Object { Test-Path $_ }
$soft = @(); $hard = @()
foreach ($f in $code) {
  $n = (Get-Content $f | Measure-Object -Line).Lines
  if ($n -gt 600) { $hard += "$f ($n)" } elseif ($n -gt 300) { $soft += "$f ($n)" }
}
if ($soft) { Write-Host "warning: over the 300-line soft limit:`n  $($soft -join "`n  ")" -ForegroundColor Yellow }
if ($hard) { Fail "over the 600-line hard limit:`n  $($hard -join "`n  ")" }

Step 'Staged diff has nothing private or secret'
$staged = git diff --cached
if ($staged) {
  $patterns = '[A-Za-z]:\\Users\\', '[A-Za-z]:\\[Pp]rojects\\', '\bAKIA[0-9A-Z]{16}\b', '\bghp_[A-Za-z0-9]{20,}', '-----BEGIN [A-Z ]*PRIVATE KEY-----', '(?i)(api[_-]?key|secret|password|token)\s*[:=]\s*[''"][^''"]{8,}'
  $hits = $staged | Select-String -Pattern $patterns | Where-Object { $_.Line -match '^\+' -and $_.Line -notmatch '^\+\+\+' }
  if ($hits) { Fail "possible private data in the staged diff:`n  $(($hits | Select-Object -First 10 | ForEach-Object { $_.Line.Substring(0, [Math]::Min(120, $_.Line.Length)) }) -join "`n  ")" }
} else { Write-Host '  (nothing staged)' }

Step 'CodeBlue tests'
Push-Location 'skills/codeblue'
try { node --test tests/; if ($LASTEXITCODE -ne 0) { Fail 'CodeBlue tests failed' } } finally { Pop-Location }

Write-Host 'OK: all checks passed' -ForegroundColor Green
