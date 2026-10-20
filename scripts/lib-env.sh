# Funzioni comuni a backup.sh e restore.sh (da includere con "source"). Non stampa mai i valori del .env.

# Legge una variabile: prima l'ambiente della shell, poi il .env nella radice del repository.
env_value() {
  local name="$1" default="${2:-}" value
  value="${!name:-}"
  if [ -z "$value" ] && [ -f "$ROOT_DIR/.env" ]; then
    value="$(grep -E "^${name}=" "$ROOT_DIR/.env" | tail -n 1 | cut -d= -f2- | tr -d '\r' || true)"
    value="${value%\"}"; value="${value#\"}"; value="${value%\'}"; value="${value#\'}"
  fi
  printf '%s' "${value:-$default}"
}

require_env_file() {
  if [ ! -f "$ROOT_DIR/.env" ]; then
    echo "Errore: manca il file .env nella radice del progetto (copia .env.example in .env e compilalo)." >&2
    exit 1
  fi
}
