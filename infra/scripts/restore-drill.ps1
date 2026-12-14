param(
  [Parameter(Mandatory = $true)]
  [string]$BackupDir
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $BackupDir)) {
  throw "Backup directory not found: $BackupDir"
}

Write-Host "=== Neira Non-Destructive Restore Drill: $BackupDir ===" -ForegroundColor Cyan

# 1. Verify SHA-256 Checksums
$sumFile = Join-Path $BackupDir "SHA256SUMS.txt"
if (-not (Test-Path $sumFile)) { throw "Missing SHA256SUMS.txt" }

foreach ($line in Get-Content $sumFile) {
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  $parts = $line -split "\s+", 2
  $expected = $parts[0].Trim().ToLower()
  $filePath = Join-Path $BackupDir $parts[1].Trim()
  $actual = (Get-FileHash -Algorithm SHA256 $filePath).Hash.ToLower()
  if ($actual -ne $expected) {
    throw "Checksum mismatch for $($parts[1]): expected $expected, got $actual"
  }
  Write-Host "  [OK] SHA-256 verified: $($parts[1])" -ForegroundColor Green
}

# 2. Validate PostgreSQL dump archives via pg_restore --list (non-destructive)
foreach ($db in @("neira_social", "neira_admin")) {
  $dumpFile = Join-Path $BackupDir "$db.dump"
  Get-Content -Encoding Byte -ReadCount 0 $dumpFile | docker exec -i neira-postgres pg_restore --list | Out-Null
  Write-Host "  [OK] pg_restore archive structure verified: $db.dump" -ForegroundColor Green
}

Write-Host "=== Restore Drill Passed! Safe to restore into target DBs when needed. ===" -ForegroundColor Green
