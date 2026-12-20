#!/usr/bin/env bash
# Runs a real daily UTC schedule on a controlled host. Use a protected environment
# for DB credentials. For production prefer a supervised service/OS timer.
set -euo pipefail
cd "$(dirname "$0")"
: "${BACKUP_AT_UTC:=02:00:00}"
[[ "$BACKUP_AT_UTC" =~ ^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$ ]] || { echo "Invalid BACKUP_AT_UTC"; exit 1; }
mode="${1:---loop}"
[[ "$mode" == --loop || "$mode" == --once-next ]] || exit 1
while true; do
  now="$(date -u +%s)"
  target="$(date -u -d "$(date -u +%F) $BACKUP_AT_UTC UTC" +%s)"
  if ((target<=now)); then target=$((target+86400)); fi
  printf 'SCHEDULE next UTC %s\n' "$(date -u -d "@$target" +%FT%TZ)"
  # Recheck wall-clock after sleeps (time adjustment or suspended host).
  while (( $(date -u +%s) < target )); do
    remaining=$((target-$(date -u +%s)))
    ((remaining>0)) && sleep "$((remaining>30 ? 30 : remaining))"
  done
  printf 'SCHEDULE fired UTC %s\n' "$(date -u +%FT%TZ)"
  if bash backup-mysql.sh; then
    printf 'SCHEDULE success UTC %s\n' "$(date -u +%FT%TZ)"
  else
    printf 'SCHEDULE failure UTC %s\n' "$(date -u +%FT%TZ)" >&2
    exit 1
  fi
  [[ "$mode" == --once-next ]] && exit 0
done
