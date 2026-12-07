#!/usr/bin/env bash
# 每分钟记一条健康快照，用于事后定位 CPU 尖峰 / 进程重启
# 安装：crontab -e 里加一行（路径按实际改）
#   * * * * * /www/wwwroot/scenario/deploy/healthcheck.sh
# 查看：tail -50 /www/wwwroot/scenario/data/health.log
set -u
URL="${SCENARIO_URL:-http://127.0.0.1:5175}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${SCENARIO_HEALTH_LOG:-$ROOT/data/health.log}"

mkdir -p "$(dirname "$OUT")"

body="$(curl -s -m 5 "$URL/api/health" || true)"
if [ -z "$body" ]; then
  echo "$(date '+%F %T') 服务无响应（进程可能已退出）" >> "$OUT"
else
  echo "$(date '+%F %T') $body" >> "$OUT"
fi

# 只保留最近 5000 行（约 3 天），避免日志无限增长
if [ -f "$OUT" ]; then
  lines="$(wc -l < "$OUT")"
  if [ "$lines" -gt 5000 ]; then
    tail -n 5000 "$OUT" > "$OUT.tmp" && mv "$OUT.tmp" "$OUT"
  fi
fi
