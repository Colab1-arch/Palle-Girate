#!/usr/bin/env bash
# Ripristino manuale del database da un dump di backup.sh. SOVRASCRIVE i dati attuali.
# Uso, dalla radice del repository (Git Bash su Windows, shell del server su Linux):
#   bash scripts/restore.sh backups/palle_girate_<data>.dump
# Variabili: RESTORE_DB = database da ripristinare (default POSTGRES_DB del .env);
#            RESTORE_SKIP_MIGRATE=1 salta le migrazioni finali (solo per il test automatico).
# Compose usa i file di COMPOSE_FILE se impostata (es. COMPOSE_FILE="compose.yaml:compose.dev.yaml").
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Il percorso del dump è relativo alla cartella da cui si lancia lo script: lo si risolve prima del cd.
file="${1:-}"
if [ -z "$file" ]; then
  echo "Uso: restore.sh <file.dump>" >&2
  exit 1
fi
if [ ! -f "$file" ]; then
  echo "Errore: il file \"$file\" non esiste." >&2
  exit 1
fi
file="$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"

cd "$ROOT_DIR"
# shellcheck source=scripts/lib-env.sh
source "$ROOT_DIR/scripts/lib-env.sh"
require_env_file

owner="$(env_value POSTGRES_OWNER_USER palle_owner)"
db="${RESTORE_DB:-$(env_value POSTGRES_DB palle_girate)}"

echo "ATTENZIONE: il database \"$db\" verrà sovrascritto con il contenuto di:"
echo "  $file"
printf 'Per continuare scrivi esattamente RIPRISTINA: '
answer=""
read -r answer || true
answer="${answer%$'\r'}"
if [ "$answer" != "RIPRISTINA" ]; then
  echo "Ripristino annullato: nessuna modifica." >&2
  exit 1
fi

docker compose stop backend
# Il backend va riavviato anche se il ripristino fallisce.
trap 'docker compose start backend || true' EXIT

# Una sola transazione: se qualcosa va storto, il database resta com'era.
if ! docker compose exec -T db pg_restore --clean --if-exists --no-owner --single-transaction --exit-on-error -U "$owner" -d "$db" < "$file"; then
  echo "Errore: il ripristino non è riuscito. Il database \"$db\" è rimasto com'era (transazione annullata): nulla del dump è stato applicato." >&2
  exit 1
fi

if [ "${RESTORE_SKIP_MIGRATE:-0}" != "1" ]; then
  # --no-deps: il db è già attivo; così Compose non lo ricrea (e non perde la porta di sviluppo).
  docker compose run --rm --no-deps migrate
fi

echo "Ripristino completato."
