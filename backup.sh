#!/bin/sh
# สำรองและกู้คืนฐานข้อมูล รันใน container "backup" (ดู docker-compose.prod.yml)
#   daily           สำรองทุกวันตอน 04:00 น. เวลาไทย
#   now             สำรองทันที
#   list            ดูไฟล์สำรองทั้งหมด
#   restore <file>  กู้คืนทับข้อมูลปัจจุบัน
# สำรองเฉพาะฐานข้อมูล ไฟล์งานและสลิปของลูกค้าอยู่ใน volume "uploads"
set -eu
umask 077

DIR=/backups
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
# 04:00 น. เวลาไทย
RUN_AT_UTC_HOUR=21
DAY=86400

log() { echo "$(date -u +%FT%TZ) $*"; }

backup() {
  local file tmp
  file="$DIR/$PGDATABASE-$(date -u +%Y%m%d-%H%M%S)${1:-}.dump"
  tmp="$file.partial"
  # ไฟล์ที่สำรองไม่จบต้องไม่ถูกนับเป็นไฟล์สำรอง
  if ! pg_dump --format=custom --file="$tmp" || ! pg_restore --list "$tmp" >/dev/null; then
    rm -f "$tmp"
    log "สำรองไม่สำเร็จ" >&2
    return 1
  fi
  mv "$tmp" "$file"
  log "สำรองแล้ว ${file##*/} ($(du -h "$file" | cut -f1))"
  # ลบไฟล์เก่าหลังสำรองสำเร็จเท่านั้น จึงมีไฟล์ล่าสุดเหลือเสมอ
  find "$DIR" -name "$PGDATABASE-*.dump" -mtime "+$KEEP_DAYS" -delete
  find "$DIR" -name '*.partial' -mtime +1 -delete
}

has_recent() { [ -n "$(find "$DIR" -name "$PGDATABASE-*.dump" -mmin "-$1" | head -n 1)" ]; }

daily() {
  trap 'exit 0' TERM INT
  while :; do
    now=$(date +%s)
    wait=$(((RUN_AT_UTC_HOUR * 3600 - now % DAY + DAY) % DAY))
    # เพิ่งติดตั้ง หรือเครื่องดับข้ามรอบไป ให้สำรองเลยไม่ต้องรอถึงเวลา
    if has_recent 1440; then
      [ "$wait" -gt 0 ] || wait=$DAY
      sleep "$wait" &
      wait $!
    fi
    until backup; do
      sleep 600 &
      wait $!
    done
  done
}

restore() {
  local file new
  file="$DIR/${1##*/}"
  [ -f "$file" ] || { log "ไม่พบไฟล์ ${1##*/}" >&2; exit 1; }
  pg_restore --list "$file" >/dev/null
  # กู้ผิดไฟล์ยังย้อนกลับมาที่ข้อมูลตอนนี้ได้
  backup -before-restore

  # กู้ลงฐานข้อมูลใหม่ให้ครบก่อนแล้วค่อยสลับ ถ้าพลาดกลางทางข้อมูลปัจจุบันไม่เสีย
  new="${PGDATABASE}_restore"
  psql -qd postgres -c "drop database if exists \"$new\"" -c "create database \"$new\""
  pg_restore --exit-on-error --single-transaction --no-owner --dbname="$new" "$file"
  psql -qd postgres -v ON_ERROR_STOP=1 \
    -c "drop database \"$PGDATABASE\" with (force)" \
    -c "alter database \"$new\" rename to \"$PGDATABASE\""
  log "กู้คืนจาก ${file##*/} แล้ว"
}

case "${1:-}" in
  daily) daily ;;
  now) backup ;;
  list) ls -lh "$DIR" ;;
  restore) restore "${2:?ระบุชื่อไฟล์สำรอง}" ;;
  # เกิน 26 ชั่วโมงแปลว่ารอบล่าสุดพลาด docker compose ps จะขึ้น unhealthy
  healthy) has_recent 1560 ;;
  *) sed -n '2,7p' "$0"; exit 1 ;;
esac
