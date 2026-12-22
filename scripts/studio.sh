#!/usr/bin/env bash
# The voice studio: a hidden page on the live site where a voice actor records the tutorial narration beat by
# beat (src/studio/, routes/studio.js). It exists only while the STUDIO file in the data directory holds a
# token; the page is /studio/<token>/ and nothing hints at it while the file is absent. Takes are stored on the
# server under data/studio/<scenario>/<lang>/ and pulled into the recorder's audio folder with "pull".
#
#   scripts/studio.sh on [token]          create the token file (a random token when none is given), print the URL
#   scripts/studio.sh off                 remove the token file — the page is gone at once
#   scripts/studio.sh status              token file, URL and the takes on the server
#   scripts/studio.sh pull [scenario] [lang]   copy the takes into tutorial/out[/<scenario>]/audio/<lang>/ (default oslo no)
#
# Settings come from deploy.env like scripts/deploy.sh (DEPLOY_HOST, DEPLOY_SSH_PORT, DEPLOY_SSH_KEY,
# DEPLOY_APP_DIR, DEPLOY_PUBLIC_URL). Switch the studio off when the session is over.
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
PUBLIC_URL="${DEPLOY_PUBLIC_URL:-}"
TOKEN_FILE="$APP/data/STUDIO"
TAKES="$APP/data/studio"
ACTION="${1:-status}"
case "$ACTION" in -h|--help) sed -n '2,13p' "$0"; exit 0 ;; esac
[ -n "$HOST" ] || { echo "DEPLOY_HOST is not set (deploy.env)" >&2; exit 2; }

SSH_OPTS=(-p "$SSH_PORT" -o ConnectTimeout=10)
[ -n "$SSH_KEY" ] && [ -f "$SSH_KEY" ] && SSH_OPTS+=(-i "$SSH_KEY")
# One SSH connection per run: the first call opens a master (the key passphrase is asked once), every later
# ssh/rsync call rides on it; the master is closed when the script ends.
SSH_CTL="${TMPDIR:-/tmp}/votetext-ssh-$$"
SSH_OPTS+=(-o ControlMaster=auto -o ControlPath="$SSH_CTL" -o ControlPersist=300)
trap 'ssh "${SSH_OPTS[@]}" -O exit "$HOST" 2>/dev/null || true' EXIT
remote() { ssh "${SSH_OPTS[@]}" "$HOST" "$@"; }

AS_SVC=""
if remote "id -u votetext >/dev/null 2>&1 && [ \"\$(id -un)\" != votetext ] && [ \"\$(stat -c %U '$APP/data' 2>/dev/null)\" = votetext ]"; then
    AS_SVC="sudo -n -u votetext"
fi

url_for() { echo "${PUBLIC_URL%/}/studio/$1/?scenario=oslo&lang=no"; }

list_takes() {
    remote "$AS_SVC sh -c \"cd '$TAKES' 2>/dev/null || exit 0; find . -name 'ch*.wav' -printf '%P\\n'\"" | sort \
        | awk -F/ '{ c[$1"/"$2]++ } END { for (k in c) printf "takes   %s: %d file(s)\n", k, c[k]; if (!length(c)) print "takes   none yet" }' | sort
}

case "$ACTION" in
    on)
        TOKEN="${2:-$(openssl rand -hex 16)}"
        case "$TOKEN" in *[!A-Za-z0-9_-]*|'') echo "the token may only contain letters, digits, - and _" >&2; exit 2 ;; esac
        [ "${#TOKEN}" -ge 16 ] || { echo "the token must be at least 16 characters (it is the only protection)" >&2; exit 2; }
        printf '%s\n' "$TOKEN" | remote "umask 077 && $AS_SVC tee '$TOKEN_FILE' > /dev/null"
        echo "studio  on at $HOST"
        echo "url     $(url_for "$TOKEN")"
        ;;
    off)
        remote "$AS_SVC rm -f '$TOKEN_FILE'"
        echo "studio  off — the page is a 404 again; the takes under $TAKES stay until pulled"
        ;;
    status)
        if remote "test -f '$TOKEN_FILE'"; then
            TOKEN="$(remote "$AS_SVC cat '$TOKEN_FILE'" | tr -d '\r\n')"
            echo "studio  on since $(remote "stat -c %y '$TOKEN_FILE'" | cut -d. -f1)"
            if [ -n "$TOKEN" ]; then echo "url     $(url_for "$TOKEN")"; else echo "url     (the token file is unreadable or empty — the page is off until it holds a token)"; fi
        else
            echo "studio  off (no token file on $HOST)"
        fi
        list_takes
        ;;
    pull)
        SCENARIO="${2:-oslo}"; LANG_CODE="${3:-no}"
        case "$SCENARIO" in garden) DEST="$ROOT/tutorial/out/audio/$LANG_CODE" ;; *) DEST="$ROOT/tutorial/out/$SCENARIO/audio/$LANG_CODE" ;; esac
        if remote "$AS_SVC test -d '$TAKES/$SCENARIO/$LANG_CODE'"; then
            mkdir -p "$DEST"
            if command -v rsync >/dev/null 2>&1; then
                rsync -a --include='ch*.wav' --exclude='*' -e "ssh ${SSH_OPTS[*]}" ${AS_SVC:+--rsync-path="$AS_SVC rsync"} "$HOST:$TAKES/$SCENARIO/$LANG_CODE/" "$DEST/"
            else
                scp -P "$SSH_PORT" ${SSH_KEY:+-i "$SSH_KEY"} -o ControlPath="$SSH_CTL" "$HOST:$TAKES/$SCENARIO/$LANG_CODE/ch*.wav" "$DEST/"
            fi
            echo "pulled  $(ls "$DEST"/ch*.wav 2>/dev/null | wc -l | tr -d ' ') take(s) into ${DEST#$ROOT/}"
            echo "next    npm run tutorial -- all --scenario $SCENARIO --lang $LANG_CODE --list-beats   (shows what is still missing)"
        else
            echo "no takes for $SCENARIO/$LANG_CODE on $HOST"
        fi
        ;;
    *) echo "usage: $0 on [token] | off | status | pull [scenario] [lang]" >&2; exit 2 ;;
esac
