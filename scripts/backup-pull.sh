#!/usr/bin/env bash
# Pull the server's database backups to this machine — the offsite copy — after taking a fresh one.
#
#   scripts/backup-pull.sh [--no-fresh] [--dest DIR]
#
# Settings come from deploy.env like scripts/deploy.sh (DEPLOY_HOST, DEPLOY_SSH_PORT, DEPLOY_SSH_KEY,
# DEPLOY_APP_DIR) plus two optional ones:
#   DEPLOY_BACKUP_DIR   backup directory on the server; default $DEPLOY_APP_DIR/backups when it exists
#                       (hardened layout, owned by the service user), else ~/backups of the SSH user (simple layout)
#   BACKUP_LOCAL_DIR    where the copies land here; default ~/votetext-backups (outside every git repository —
#                       the files hold members' names and emails)
# Nothing on the server is deleted; local copies are kept for as long as you like.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [ -f "$ROOT/deploy.env" ]; then
    while IFS='=' read -r key value; do
        case "$key" in ''|'#'*) continue ;; esac
        value="${value%\"}"; value="${value#\"}"
        [ -z "${!key:-}" ] && export "$key=$value"
    done < "$ROOT/deploy.env"
fi
HOST="${DEPLOY_HOST:-}"
SSH_PORT="${DEPLOY_SSH_PORT:-22}"
SSH_KEY="${DEPLOY_SSH_KEY:-}"
APP="${DEPLOY_APP_DIR:-/opt/votetext}"
DEST="${BACKUP_LOCAL_DIR:-$HOME/votetext-backups}"
FRESH=1
while [ $# -gt 0 ]; do
    case "$1" in
        --no-fresh) FRESH=0 ;;
        --dest) DEST="$2"; shift ;;
        -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
        *) echo "unknown argument: $1" >&2; exit 2 ;;
    esac
    shift
done
[ -n "$HOST" ] || { echo "DEPLOY_HOST is not set (deploy.env)" >&2; exit 2; }

SSH_OPTS=(-p "$SSH_PORT" -o ConnectTimeout=10)
[ -n "$SSH_KEY" ] && [ -f "$SSH_KEY" ] && SSH_OPTS+=(-i "$SSH_KEY")
# One SSH connection per run: the first call opens a master (the key passphrase is asked once), every later
# ssh/rsync call rides on it; the master is closed when the script ends.
SSH_CTL="${TMPDIR:-/tmp}/votetext-ssh-$$"
SSH_OPTS+=(-o ControlMaster=auto -o ControlPath="$SSH_CTL" -o ControlPersist=300)
trap 'ssh "${SSH_OPTS[@]}" -O exit "$HOST" 2>/dev/null || true' EXIT
remote() { ssh "${SSH_OPTS[@]}" "$HOST" "$@"; }

# Layout: the hardened server keeps backups under the app, owned by the service user
AS_SVC=""
if [ -n "${DEPLOY_BACKUP_DIR:-}" ]; then
    BK_DIR="$DEPLOY_BACKUP_DIR"
elif remote "test -d '$APP/backups'"; then
    BK_DIR="$APP/backups"
else
    BK_DIR="$(remote 'echo "$HOME"')/backups"
fi
if remote "id -u votetext >/dev/null 2>&1 && [ \"\$(id -un)\" != votetext ] && [ \"\$(stat -c %U '$BK_DIR' 2>/dev/null)\" = votetext ]"; then
    AS_SVC="sudo -n -u votetext"
fi
echo "server  $HOST  backups in $BK_DIR${AS_SVC:+ (as the service user)}"

if [ "$FRESH" = 1 ]; then
    STAMP="$(date +%F-%H%M)"
    remote "$AS_SVC sqlite3 '$APP/data/votetext.db' \"VACUUM INTO '$BK_DIR/votetext-manual-$STAMP.db'\""
    echo "fresh   votetext-manual-$STAMP.db written on the server"
fi

mkdir -p "$DEST"
if command -v rsync >/dev/null && remote "command -v rsync >/dev/null"; then
    rsync -az --info=stats1,name1 -e "ssh ${SSH_OPTS[*]}" ${AS_SVC:+--rsync-path="$AS_SVC rsync"} "$HOST:$BK_DIR/" "$DEST/"
else
    scp -q -P "$SSH_PORT" ${SSH_KEY:+-i "$SSH_KEY"} "$HOST:$BK_DIR/*.db" "$DEST/"
fi

NEWEST="$(ls -t "$DEST"/*.db 2>/dev/null | head -1 || true)"
[ -n "$NEWEST" ] || { echo "no .db files arrived in $DEST" >&2; exit 1; }
CHECK="$(cd "$ROOT" && node -e "const D=require('better-sqlite3');const db=new D(process.argv[1],{readonly:true});console.log(db.prepare('PRAGMA integrity_check').get().integrity_check);db.close()" "$NEWEST")"
[ "$CHECK" = ok ] || { echo "integrity check of $NEWEST: $CHECK" >&2; exit 1; }
COUNT="$(ls "$DEST"/*.db | wc -l | tr -d ' ')"
SIZE="$(du -sh "$DEST" | cut -f1)"
echo "local   $COUNT backups, $SIZE, in $DEST"
echo "newest  $(basename "$NEWEST") — integrity ok"
