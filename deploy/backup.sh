#!/usr/bin/env bash
# 每日备份：把 data/ 打成 tar.gz，按天数保留；可选 rclone 同步到对象存储
#
# 安装（每天 04:10）：
#   crontab -e
#   10 4 * * * /www/wwwroot/scenario/deploy/backup.sh
#
# 可选环境变量：
#   SCENARIO_BACKUP_DIR        备份目录，默认 项目同级 scenario-backups/
#   SCENARIO_BACKUP_KEEP_DAYS  保留天数，默认 14
#   SCENARIO_RCLONE_REMOTE     rclone 远端，例如 oss:milimoe-backup/scenario
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${SCENARIO_BACKUP_DIR:-$(dirname "$ROOT")/scenario-backups}"
KEEP_DAYS="${SCENARIO_BACKUP_KEEP_DAYS:-14}"
STAMP="$(date '+%Y%m%d-%H%M%S')"
ARCHIVE="$DEST/scenario-$STAMP.tar.gz"
LOG="$DEST/backup.log"

mkdir -p "$DEST"

if tar -czf "$ARCHIVE" -C "$ROOT" data 2>>"$LOG"; then
  SIZE="$(du -h "$ARCHIVE" | cut -f1)"
  echo "$(date '+%F %T') 备份完成 $(basename "$ARCHIVE") ($SIZE)" >> "$LOG"
else
  echo "$(date '+%F %T') 备份失败（tar 返回非 0）" >> "$LOG"
  rm -f "$ARCHIVE"
  exit 1
fi

# 清理过期备份
find "$DEST" -maxdepth 1 -name 'scenario-*.tar.gz' -type f -mtime "+$KEEP_DAYS" -delete 2>>"$LOG"

# 可选：同步到远端（失败不影响本地备份）
if [ -n "${SCENARIO_RCLONE_REMOTE:-}" ]; then
  if rclone copy "$ARCHIVE" "$SCENARIO_RCLONE_REMOTE" >>"$LOG" 2>&1; then
    echo "$(date '+%F %T') 已同步到 $SCENARIO_RCLONE_REMOTE" >> "$LOG"
  else
    echo "$(date '+%F %T') rclone 同步失败" >> "$LOG"
  fi
fi

# 日志只留最近 2000 行
if [ -f "$LOG" ]; then
  LINES="$(wc -l < "$LOG")"
  if [ "$LINES" -gt 2000 ]; then
    tail -n 2000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
  fi
fi
