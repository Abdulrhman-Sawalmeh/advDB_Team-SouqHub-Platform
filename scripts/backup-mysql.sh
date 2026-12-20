#!/usr/bin/env bash
# Schedule on a controlled database host. Read-only logical backup; never restores or deletes.
# Use MYSQL_PWD from a protected environment or a protected MySQL option file.
set -euo pipefail
umask 077
: "${DB_HOST:?Set DB_HOST}" "${DB_USER:?Set DB_USER}" "${DB_NAME:?Set DB_NAME}" "${BACKUP_DIR:?Set BACKUP_DIR}"
: "${DB_PORT:=3306}" "${MYSQLDUMP_BIN:=mysqldump}"
[[ "$DB_NAME" =~ ^[A-Za-z0-9_]+$ ]] || { echo "Invalid database name"; exit 1; }
mkdir -p -- "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
tmp="$(mktemp "$BACKUP_DIR/.souqhub-backup.XXXXXXXX")"
trap 'rm -f -- "$tmp"' EXIT
path="$BACKUP_DIR/$DB_NAME-$stamp.sql.gz"
[[ ! -e "$path" ]] || { echo "Backup already exists"; exit 1; }
"$MYSQLDUMP_BIN" --protocol=TCP --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" \
  --single-transaction --source-data=2 --set-gtid-purged=OFF --no-tablespaces \
  --routines --triggers --events --databases "$DB_NAME" | gzip -c > "$tmp"
test -s "$tmp"
gzip -t "$tmp"
ln -- "$tmp" "$path"
rm -f -- "$tmp"
sha256sum "$path" > "$path.sha256"
printf 'Backup completed: %s\n' "$path"
