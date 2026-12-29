#!/bin/sh
# Loads the credential and the workflows into the n8n container. Safe to run again.
# Usage: AUTOMATION_SECRET=... CONVEX_SITE_URL=https://<name>.convex.site ./n8n/setup.sh
set -eu
: "${AUTOMATION_SECRET:?Set AUTOMATION_SECRET (same value as in Convex)}"
: "${CONVEX_SITE_URL:?Set CONVEX_SITE_URL (the .convex.site address)}"
C="${N8N_CONTAINER:-lendloop-n8n}"
cd "$(dirname "$0")"
# The secret goes through stdin, never through a file in the repo or the process list.
printf '[{"id":"lendloopHmac0001","name":"LendLoop HMAC","type":"crypto","data":{"hmacSecret":"%s"}}]' "$AUTOMATION_SECRET" |
  docker exec -i "$C" sh -c 'umask 077; cat > /tmp/c.json; n8n import:credentials --input=/tmp/c.json; r=$?; rm /tmp/c.json; exit $r'
for f in automation-errors request-notification overdue-reminders; do
  sed "s|http://127.0.0.1:3211|$CONVEX_SITE_URL|" "workflows/$f.json" | docker exec -i "$C" sh -c 'cat > /tmp/w.json; n8n import:workflow --input=/tmp/w.json; rm /tmp/w.json'
done
for id in lendloopErrors01 lendloopEvents01 lendloopOverdue1; do docker exec "$C" n8n publish:workflow --id="$id"; done
docker restart "$C" >/dev/null
echo "Ready."
