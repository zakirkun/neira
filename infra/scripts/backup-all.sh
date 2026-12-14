#!/usr/bin/env bash
set -euo pipefail

BACKUP_ROOT="${1:-./backups}"
PG_USER="${POSTGRES_USER:-neira}"
STAMP="$(date +%Y%m%d_%H%M%S)"
OUT_DIR="${BACKUP_ROOT}/neira_${STAMP}"
mkdir -p "${OUT_DIR}"

echo "=== Neira Backup Started (${STAMP}) -> ${OUT_DIR} ==="

for db in neira_social neira_admin; do
  echo "[1/4] Dumping PostgreSQL database: ${db}"
  docker exec neira-postgres pg_dump -U "${PG_USER}" -Fc "${db}" > "${OUT_DIR}/${db}.dump"
done

echo "[2/4] Triggering Redis BGSAVE"
docker exec neira-redis redis-cli BGSAVE >/dev/null

echo "[3/4] Snapshotting MinIO private bucket inventory"
docker exec neira-minio sh -c "ls -laR /data/neira-media /data/neira-assets 2>/dev/null || true" > "${OUT_DIR}/minio_inventory.txt"

echo "[4/4] Generating SHA256SUMS.txt"
(cd "${OUT_DIR}" && sha256sum neira_social.dump neira_admin.dump minio_inventory.txt > SHA256SUMS.txt)

echo "=== Neira Backup Completed: ${OUT_DIR} ==="
