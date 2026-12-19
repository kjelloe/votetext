#!/usr/bin/env bash
# Close or reopen the live site. While locked, every page shows the maintenance notice and every
# API call answers 503, for everyone — superadmins included. /healthz keeps answering so the
# service looks alive to monitoring. The lock is a file the app checks on each request, so it
# takes effect at once, needs no restart and survives deploys (it lives in the data directory).
#
#   scripts/lockdown.sh on ["message shown under the headline"]
#   scripts/lockdown.sh off
#   scripts/lockdown.sh status
#
# Settings come from deploy.env like scripts/deploy.sh (DEPLOY_HOST, DEPLOY_SSH_PORT, DEPLOY_SSH_KEY,
# DEPLOY_APP_DIR, DEPLOY_PUBLIC_URL). Lift the lock before a deploy: the deploy's health check reads
# /healthz, which still answers, but the post-deploy page check expects the real site.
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
LOCK="$APP/data/MAINTENANCE"
ACTION="${1:-status}"
MESSAGE="${2:-}"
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

public_status() {
    [ -n "$PUBLIC_URL" ] || return 0
    local code
    code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "$PUBLIC_URL/" 2>/dev/null || echo '---')"
    echo "public  $PUBLIC_URL/ answers $code"
}

case "$ACTION" in
    on)
        printf '%s\n' "$MESSAGE" | remote "$AS_SVC tee '$LOCK' > /dev/null"
        echo "locked  $HOST — every page shows the maintenance notice${MESSAGE:+: \"$MESSAGE\"}"
        sleep 1; public_status
        ;;
    off)
        remote "$AS_SVC rm -f '$LOCK'"
        echo "open    $HOST — the site is back"
        sleep 1; public_status
        ;;
    status)
        if remote "test -f '$LOCK'"; then
            echo "locked  since $(remote "stat -c %y '$LOCK'" | cut -d. -f1)"
            NOTE="$(remote "cat '$LOCK'" | tr -d '\r')"
            [ -n "$NOTE" ] && echo "message \"$NOTE\""
        else
            echo "open    no lock file on $HOST"
        fi
        public_status
        ;;
    -h|--help) sed -n '2,13p' "$0" ;;
    *) echo "usage: $0 on [message] | off | status" >&2; exit 2 ;;
esac
