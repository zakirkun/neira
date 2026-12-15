param(
  [Parameter(Mandatory = $true)]
  [string]$BackupDir,
  [string]$PgUser = "neira"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $BackupDir)) {
  throw "Backup directory not found: $BackupDir"
}

$ResolvedDir = (Resolve-Path $BackupDir).Path
$Stamp = Get-Date -Format "yyyyMMddHHmmss"

Write-Host "=== Neira Non-Destructive Restore Drill: $ResolvedDir ===" -ForegroundColor Cyan

# 1. Verify SHA-256 Checksums
$sumFile = Join-Path $ResolvedDir "SHA256SUMS.txt"
if (-not (Test-Path $sumFile)) { throw "Missing SHA256SUMS.txt" }

foreach ($line in Get-Content $sumFile) {
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  $parts = $line -split "\s+", 2
  $expected = $parts[0].Trim().ToLower()
  $fileName = $parts[1].Trim()
  $filePath = Join-Path $ResolvedDir $fileName
  $actual = (Get-FileHash -Algorithm SHA256 $filePath).Hash.ToLower()
  if ($actual -ne $expected) {
    throw "Checksum mismatch for $fileName: expected $expected, got $actual"
  }
  Write-Host "  [OK] SHA-256 verified: $fileName" -ForegroundColor Green
}

# 2. Validate & perform live restore into ephemeral drill databases (then drop)
foreach ($db in @("neira_social", "neira_admin")) {
  $dumpFile = Join-Path $ResolvedDir "$db.dump"
  $tmpDump = "/tmp/neira_drill_${db}_${Stamp}.dump"
  $drillDb = "${db}_drill_${Stamp}"

  try {
    docker cp $dumpFile "neira-postgres:$tmpDump"
    if ($LASTEXITCODE -ne 0) { throw "Failed copying $dumpFile into neira-postgres" }

    docker exec neira-postgres pg_restore --list $tmpDump | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "pg_restore --list failed for $db.dump" }
    Write-Host "  [OK] pg_restore TOC verified: $db.dump" -ForegroundColor Green

    docker exec neira-postgres createdb -U $PgUser $drillDb
    if ($LASTEXITCODE -ne 0) { throw "Failed creating ephemeral drill DB $drillDb" }

    if ($db -eq "neira_social") {
      docker exec neira-postgres psql -U $PgUser -d $drillDb -c "CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS pg_trgm;" | Out-Null
    }

    docker exec neira-postgres pg_restore -U $PgUser -d $drillDb --no-owner --no-privileges $tmpDump
    if ($LASTEXITCODE -ne 0) { throw "pg_restore failed into ephemeral DB $drillDb" }

    $tableCount = (docker exec neira-postgres psql -U $PgUser -d $drillDb -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';").Trim()
    Write-Host "  [OK] Live restore drill succeeded into $drillDb ($tableCount tables)" -ForegroundColor Green
  } finally {
    docker exec neira-postgres dropdb --if-exists -U $PgUser $drillDb | Out-Null
    docker exec neira-postgres rm -f $tmpDump | Out-Null
  }
}

Write-Host "=== Restore Drill Passed! Backups verified cleanly end-to-end. ===" -ForegroundColor Green
