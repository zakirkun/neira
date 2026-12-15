#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${1:?Usage: restore-drill.sh <backup_dir>}"
PG_USER="${POSTGRES_USER:-neira}"
STAMP="$(date +%Y%m%d%H%M%S)"

echo "=== Neira Non-Destructive Restore Drill: ${BACKUP_DIR} ==="
(cd "${BACKUP_DIR}" && sha256sum -c SHA256SUMS.txt)

for db in neira_social neira_admin; do
  TMP_DUMP="/tmp/neira_drill_${db}_${STAMP}.dump"
  DRILL_DB="${db}_drill_${STAMP}"

  cleanup() {
    docker exec neira-postgres dropdb --if-exists -U "${PG_USER}" "${DRILL_DB}" >/dev/null 2>&1 || true
    docker exec neira-postgres rm -f "${TMP_DUMP}" >/dev/null 2>&1 || true
  }
  trap cleanup EXIT

  docker cp "${BACKUP_DIR}/${db}.dump" "neira-postgres:${TMP_DUMP}"
  docker exec neira-postgres pg_restore --list "${TMP_DUMP}" >/dev/null
  echo "  [OK] pg_restore TOC verified: ${db}.dump"

  docker exec neira-postgres createdb -U "${PG_USER}" "${DRILL_DB}"
  if [ "${db}" = "neira_social" ]; then
    docker exec neira-postgres psql -U "${PG_USER}" -d "${DRILL_DB}" -c "CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS pg_trgm;" >/dev/null
  fi

  docker exec neira-postgres pg_restore -U "${PG_USER}" -d "${DRILL_DB}" --no-owner --no-privileges "${TMP_DUMP}"
  TABLE_COUNT="$(docker exec neira-postgres psql -U "${PG_USER}" -d "${DRILL_DB}" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';" | tr -d '[:space:]')"
  echo "  [OK] Live restore drill succeeded into ${DRILL_DB} (${TABLE_COUNT} tables)"

  cleanup
  trap - EXIT
done

echo "=== Restore Drill Passed! ==="
