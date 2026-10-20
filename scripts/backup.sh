#!/usr/bin/env bash
# Backup manuale del database: pg_dump in formato custom dentro il container "db".
# Uso, dalla radice del repository (Git Bash su Windows, shell del server su Linux): bash scripts/backup.sh
# Variabili: BACKUP_DB = database da salvare (default POSTGRES_DB del .env).
# Compose usa i file di COMPOSE_FILE se impostata (es. COMPOSE_FILE="compose.yaml:compose.dev.yaml").
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
# shellcheck source=scripts/lib-env.sh
source "$ROOT_DIR/scripts/lib-env.sh"
require_env_file

owner="$(env_value POSTGRES_OWNER_USER palle_owner)"
db="${BACKUP_DB:-$(env_value POSTGRES_DB palle_girate)}"

mkdir -p backups
file="backups/palle_girate_$(date +%Y%m%d-%H%M%S).dump"
partial="$file.partial"
trap 'rm -f "$partial"' EXIT

if ! docker compose exec -T db pg_dump -Fc -U "$owner" "$db" > "$partial"; then
  echo "Errore: pg_dump non è riuscito (il servizio db è attivo? il database \"$db\" esiste?)." >&2
  exit 1
fi
if [ ! -s "$partial" ]; then
  echo "Errore: il dump è vuoto." >&2
  exit 1
fi
mv "$partial" "$file"

echo "Backup creato: $file ($(wc -c < "$file" | tr -d ' ') byte)"
echo "Conserva anche la chiave di cifratura (ENCRYPTION_KEYS nel .env) insieme ai backup."
