param(
  [string]$BackupRoot = ".\backups",
  [string]$PgUser = "neira"
)

$ErrorActionPreference = "Stop"
$Stamp = Get-Date -Format "yyyyMMdd_HHmmss"
$OutDir = Join-Path $BackupRoot "neira_$Stamp"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

Write-Host "=== Neira Backup Started ($Stamp) -> $OutDir ===" -ForegroundColor Cyan

# 1. PostgreSQL custom-format logical dumps (neira_social + neira_admin)
foreach ($db in @("neira_social", "neira_admin")) {
  $dumpPath = Join-Path $OutDir "$db.dump"
  Write-Host "[1/4] Dumping PostgreSQL database: $db ..."
  docker exec neira-postgres pg_dump -U $PgUser -Fc $db | Set-Content -Encoding Byte -Path $dumpPath
}

# 2. Trigger Redis background snapshot
Write-Host "[2/4] Triggering Redis BGSAVE..."
docker exec neira-redis redis-cli BGSAVE | Out-Null

# 3. Export MinIO private media & asset bucket manifests (neira-media, neira-assets)
Write-Host "[3/4] Snapshotting MinIO private bucket inventory..."
$minioInventory = Join-Path $OutDir "minio_inventory.txt"
docker exec neira-minio sh -c "ls -laR /data/neira-media /data/neira-assets 2>/dev/null || true" | Out-File -Encoding utf8 $minioInventory

# 4. Generate SHA-256 verification checksums
Write-Host "[4/4] Generating SHA-256 manifest..."
$checksumFile = Join-Path $OutDir "SHA256SUMS.txt"
Get-ChildItem -File $OutDir | Where-Object { $_.Name -ne "SHA256SUMS.txt" } | ForEach-Object {
  $hash = (Get-FileHash -Algorithm SHA256 $_.FullName).Hash.ToLower()
  "$hash  $($_.Name)"
} | Out-File -Encoding utf8 $checksumFile

Write-Host "=== Neira Backup Completed: $OutDir ===" -ForegroundColor Green
