#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${1:?Usage: restore-drill.sh <backup_dir>}"

echo "=== Neira Non-Destructive Restore Drill: ${BACKUP_DIR} ==="
(cd "${BACKUP_DIR}" && sha256sum -c SHA256SUMS.txt)

for db in neira_social neira_admin; do
  docker exec -i neira-postgres pg_restore --list < "${BACKUP_DIR}/${db}.dump" >/dev/null
  echo "  [OK] pg_restore archive structure verified: ${db}.dump"
done

echo "=== Restore Drill Passed! ==="
