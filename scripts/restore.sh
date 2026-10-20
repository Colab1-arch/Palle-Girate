#!/usr/bin/env bash
# Ripristino manuale del database da un dump di backup.sh. SOSTITUISCE i dati attuali.
# Uso, dalla radice del repository (Git Bash su Windows, shell del server su Linux):
#   bash scripts/restore.sh backups/palle_girate_<data>.dump
# Il dump si ripristina in un database nuovo (<db>_ripristino), poi si scambiano i nomi: il database attuale resta
# conservato come <db>_prima_<data> finché non lo si elimina a mano.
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
staging="${db}_ripristino"
previous="${db}_prima_$(date +%Y%m%d-%H%M%S)"

# PostgreSQL accorcia in silenzio i nomi oltre 63 byte: meglio fermarsi subito.
if [ "${#previous}" -gt 63 ]; then
  echo "Errore: il nome del database \"$db\" è troppo lungo per il ripristino (massimo 41 caratteri)." >&2
  exit 1
fi

# psql nel container sul database di servizio "postgres"; i nomi passano come variabili psql (:'nome', :"nome").
psql_admin() {
  docker compose exec -T db psql -X -q -tA -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -U "$owner" -d postgres "$@"
}

if ! exists="$(psql_admin -v name="$db" <<'SQL'
SELECT count(*) FROM pg_database WHERE datname = :'name';
SQL
)"; then
  echo "Errore: impossibile collegarsi al database (il servizio db è attivo?)." >&2
  exit 1
fi
if [ "$exists" != "1" ]; then
  echo "Errore: il database \"$db\" non esiste." >&2
  exit 1
fi

echo "ATTENZIONE: il database \"$db\" verrà sostituito con il contenuto di:"
echo "  $file"
echo "Il database attuale resterà conservato come \"$previous\"."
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

drop_staging() {
  # client_min_messages=warning: niente avviso «does not exist, skipping» se il database di appoggio non c'è.
  docker compose exec -T -e "PGOPTIONS=-c client_min_messages=warning" db dropdb -U "$owner" --if-exists --force "$staging"
}

# Database di appoggio vuoto (da template0, senza oggetti aggiunti a template1); un avanzo di un tentativo fallito si elimina.
if ! drop_staging || ! docker compose exec -T db createdb -U "$owner" -T template0 "$staging"; then
  echo "Errore: impossibile preparare il database di appoggio \"$staging\". Il database \"$db\" è rimasto com'era." >&2
  exit 1
fi

# Una sola transazione nel database di appoggio: il database attuale non viene toccato.
if ! docker compose exec -T db pg_restore --no-owner --single-transaction --exit-on-error -U "$owner" -d "$staging" < "$file"; then
  drop_staging || true
  echo "Errore: il ripristino non è riuscito. Il database \"$db\" è rimasto com'era (transazione annullata): nulla del dump è stato applicato." >&2
  exit 1
fi

# Scambio dei nomi in una transazione. Il backend è fermo: le connessioni rimaste aperte ai due database
# (psql, client grafici, npm run dev) si chiudono, altrimenti PostgreSQL non permette di rinominarli.
if ! swap="$(psql_admin -v db="$db" -v staging="$staging" -v previous="$previous" 2>&1 <<'SQL'
BEGIN;
SELECT 'chiuse=' || count(*) FILTER (WHERE pg_terminate_backend(pid, 5000))
  FROM pg_stat_activity WHERE datname IN (:'db', :'staging') AND pid <> pg_backend_pid();
ALTER DATABASE :"db" RENAME TO :"previous";
ALTER DATABASE :"staging" RENAME TO :"db";
COMMIT;
SQL
)"; then
  drop_staging || true
  echo "$swap" >&2
  if printf '%s' "$swap" | grep -q '55006'; then
    echo "Errore: non è stato possibile sostituire il database \"$db\": qualcuno vi si è collegato di nuovo durante il ripristino." >&2
    echo "Chiudi i programmi collegati al database (psql, client grafici come DBeaver o pgAdmin, npm run dev) e rilancia lo script." >&2
  else
    echo "Errore: non è stato possibile sostituire il database \"$db\" (vedi il messaggio sopra)." >&2
  fi
  echo "Il database \"$db\" è rimasto com'era: nulla del dump è stato applicato." >&2
  exit 1
fi
closed="$(printf '%s\n' "$swap" | sed -n 's/^chiuse=//p' | tr -d '\r')"
if [ "${closed:-0}" != "0" ]; then
  echo "Connessioni rimaste aperte al database \"$db\" chiuse dallo script: $closed (il backend era già fermo)."
fi

# Comando per eliminare il database precedente: legge l'utente dal container, nessuna password da scrivere.
drop_previous="docker compose exec db sh -c 'dropdb -U \"\$POSTGRES_USER\" $previous'"

if [ "${RESTORE_SKIP_MIGRATE:-0}" != "1" ]; then
  # --no-deps: il db è già attivo; così Compose non lo ricrea (e non perde la porta di sviluppo).
  if ! docker compose run --rm --no-deps migrate; then
    echo "Errore: il ripristino è avvenuto, ma l'aggiornamento dello schema (migrate) non è riuscito: l'app potrebbe non funzionare." >&2
    echo "Leggi l'errore sopra, correggi la causa e rilancia: docker compose run --rm --no-deps migrate" >&2
    echo "Il database di prima del ripristino è conservato come \"$previous\": non eliminarlo finché l'app non funziona." >&2
    exit 1
  fi
fi

echo "Ripristino completato."
echo "Il database di prima del ripristino è conservato come \"$previous\"."
echo "Quando hai verificato che tutto funziona, eliminalo con:"
echo "  $drop_previous"
