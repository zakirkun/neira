#!/usr/bin/env bash
set -euo pipefail

BACKUP_ROOT="${1:-./backups}"
PG_USER="${POSTGRES_USER:-neira}"
REDIS_PASSWORD="${REDIS_PASSWORD:-}"
MINIO_ACCESS_KEY="${MINIO_ACCESS_KEY:-neira_minio_access}"
MINIO_SECRET_KEY="${MINIO_SECRET_KEY:-neira_minio_secret_key}"
MC_IMAGE="${MC_IMAGE:-pgsty/mc:RELEASE.2026-12-07T07-00-00Z}"
STAMP="$(date +%Y%m%d_%H%M%S)"
OUT_DIR="$(mkdir -p "${BACKUP_ROOT}/neira_${STAMP}" && cd "${BACKUP_ROOT}/neira_${STAMP}" && pwd)"

echo "=== Neira Backup Started (${STAMP}) -> ${OUT_DIR} ==="

# 1. PostgreSQL custom-format binary dumps via container temp file + docker cp
for db in neira_social neira_admin; do
  echo "[1/5] Dumping PostgreSQL database: ${db}"
  TMP_FILE="/tmp/neira_backup_${db}_${STAMP}.dump"
  docker exec neira-postgres pg_dump -U "${PG_USER}" -Fc -f "${TMP_FILE}" "${db}"
  docker cp "neira-postgres:${TMP_FILE}" "${OUT_DIR}/${db}.dump"
  docker exec neira-postgres rm -f "${TMP_FILE}"
done

# 2. Redis BGSAVE + wait for LASTSAVE to advance + copy dump.rdb
echo "[2/5] Capturing Redis snapshot"
if [ -n "${REDIS_PASSWORD}" ]; then
  REDIS_CLI=(docker exec neira-redis redis-cli -a "${REDIS_PASSWORD}")
else
  REDIS_CLI=(docker exec neira-redis redis-cli)
fi
BEFORE_SAVE="$("${REDIS_CLI[@]}" LASTSAVE | tr -d '\r')"
"${REDIS_CLI[@]}" BGSAVE >/dev/null
for _ in $(seq 1 30); do
  sleep 1
  AFTER_SAVE="$("${REDIS_CLI[@]}" LASTSAVE | tr -d '\r')"
  if [ "${AFTER_SAVE}" != "${BEFORE_SAVE}" ]; then
    break
  fi
done
docker cp "neira-redis:/data/dump.rdb" "${OUT_DIR}/redis_dump.rdb"

# 3. Mirror MinIO private buckets via mc mirror
echo "[3/5] Mirroring MinIO private buckets (neira-media, neira-assets)"
mkdir -p "${OUT_DIR}/minio"
docker run --rm --network neira_neira-net \
  -v "${OUT_DIR}/minio:/backup" \
  --entrypoint /bin/sh "${MC_IMAGE}" -c \
  "mc alias set local http://minio:9000 '${MINIO_ACCESS_KEY}' '${MINIO_SECRET_KEY}' && mc mirror --overwrite local/neira-media /backup/neira-media && mc mirror --overwrite local/neira-assets /backup/neira-assets"

# 4. Archive WhatsApp Baileys session volume if present
echo "[4/5] Archiving WhatsApp Baileys session volume"
if docker volume ls -q -f "name=^neira_neira_wa_sessions$" | grep -q .; then
  docker run --rm -v "neira_neira_wa_sessions:/src:ro" -v "${OUT_DIR}:/dst" alpine:3.20 \
    tar -czf /dst/wa_sessions.tar.gz -C /src .
else
  echo "  (Skipping: Docker volume neira_neira_wa_sessions not created yet)"
fi

# 5. Generate SHA-256 verification checksums
echo "[5/5] Generating SHA256SUMS.txt"
(
  cd "${OUT_DIR}"
  find . -maxdepth 1 -type f ! -name 'SHA256SUMS.txt' -printf '%f\n' | sort | xargs sha256sum > SHA256SUMS.txt
)

echo "=== Neira Backup Completed: ${OUT_DIR} ==="
