param(
  [string]$BackupRoot = ".\backups",
  [string]$PgUser = "neira",
  [string]$RedisPassword = $env:REDIS_PASSWORD,
  [string]$MinioAccessKey = $(if ($env:MINIO_ACCESS_KEY) { $env:MINIO_ACCESS_KEY } else { "neira_minio_access" }),
  [string]$MinioSecretKey = $(if ($env:MINIO_SECRET_KEY) { $env:MINIO_SECRET_KEY } else { "neira_minio_secret_key" }),
  [string]$McImage = $(if ($env:MC_IMAGE) { $env:MC_IMAGE } else { "pgsty/mc:RELEASE.2025-04-16T18-13-26Z" })
)

$ErrorActionPreference = "Stop"
$Stamp = Get-Date -Format "yyyyMMdd_HHmmss"
$OutDir = (New-Item -ItemType Directory -Force -Path (Join-Path $BackupRoot "neira_$Stamp")).FullName

Write-Host "=== Neira Backup Started ($Stamp) -> $OutDir ===" -ForegroundColor Cyan

# 1. PostgreSQL custom-format binary dumps via container temp file + docker cp (no PowerShell text-pipe corruption)
foreach ($db in @("neira_social", "neira_admin")) {
  $tmpFile = "/tmp/neira_backup_${db}_${Stamp}.dump"
  $localPath = Join-Path $OutDir "$db.dump"
  Write-Host "[1/5] Dumping PostgreSQL database: $db ..."
  try {
    docker exec neira-postgres pg_dump -U $PgUser -Fc -f $tmpFile $db
    if ($LASTEXITCODE -ne 0) { throw "pg_dump failed for $db" }
    docker cp "neira-postgres:$tmpFile" $localPath
    if ($LASTEXITCODE -ne 0) { throw "docker cp failed for $db" }
  } finally {
    docker exec neira-postgres rm -f $tmpFile | Out-Null
  }
}

# 2. Redis BGSAVE + wait for LASTSAVE to advance + copy dump.rdb
Write-Host "[2/5] Capturing Redis snapshot..."
$redisArgs = if ($RedisPassword) { @("-a", $RedisPassword) } else { @() }
$beforeSave = (docker exec neira-redis redis-cli @redisArgs LASTSAVE).Trim()
docker exec neira-redis redis-cli @redisArgs BGSAVE | Out-Null
$saved = $false
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 1
  $afterSave = (docker exec neira-redis redis-cli @redisArgs LASTSAVE).Trim()
  if ($afterSave -ne $beforeSave) {
    $saved = $true
    break
  }
}
if (-not $saved) { Write-Warning "Redis BGSAVE did not advance LASTSAVE within 30s; copying latest dump.rdb." }
docker cp "neira-redis:/data/dump.rdb" (Join-Path $OutDir "redis_dump.rdb")

# 3. Mirror MinIO private media & asset buckets via mc mirror + archive
Write-Host "[3/5] Mirroring MinIO private buckets (neira-media, neira-assets)..."
$minioDir = Join-Path $OutDir "minio"
New-Item -ItemType Directory -Force -Path $minioDir | Out-Null
docker run --rm --network neira_neira-net `
  -v "${minioDir}:/backup" `
  --entrypoint /bin/sh $McImage -c `
  "mc alias set local http://minio:9000 '$MinioAccessKey' '$MinioSecretKey' && mc mirror --overwrite local/neira-media /backup/neira-media && mc mirror --overwrite local/neira-assets /backup/neira-assets"
if ($LASTEXITCODE -ne 0) { throw "MinIO mc mirror backup failed" }

# 4. Archive Baileys WhatsApp session volume (neira_neira_wa_sessions) if present
Write-Host "[4/5] Archiving WhatsApp Baileys session volume..."
$waVolExists = docker volume ls -q -f "name=^neira_neira_wa_sessions$"
if ($waVolExists) {
  docker run --rm -v "neira_neira_wa_sessions:/src:ro" -v "${OutDir}:/dst" alpine:3.20 `
    tar -czf /dst/wa_sessions.tar.gz -C /src .
  if ($LASTEXITCODE -ne 0) { throw "Failed to archive neira_neira_wa_sessions" }
} else {
  Write-Host "  (Skipping: Docker volume neira_neira_wa_sessions not created yet)" -ForegroundColor Yellow
}

# 5. Generate SHA-256 verification checksums for top-level archive artifacts
Write-Host "[5/5] Generating SHA-256 manifest..."
$checksumFile = Join-Path $OutDir "SHA256SUMS.txt"
Get-ChildItem -File $OutDir | Where-Object { $_.Name -ne "SHA256SUMS.txt" } | ForEach-Object {
  $hash = (Get-FileHash -Algorithm SHA256 $_.FullName).Hash.ToLower()
  "$hash  $($_.Name)"
} | Out-File -Encoding ascii $checksumFile

Write-Host "=== Neira Backup Completed: $OutDir ===" -ForegroundColor Green
