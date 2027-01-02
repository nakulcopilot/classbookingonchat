#!/usr/bin/env bash
# Cron every 5 min: alert (exit 1 + log) if site/health/DB down. Wire ALERT_WEBHOOK_URL to email/WhatsApp relay.
set -u
URL="${HEALTH_URL:-https://classbookingonchat.com/api/health}"
BODY=$(curl -fsS --max-time 15 "$URL" 2>/dev/null) || BODY=""
if echo "$BODY" | grep -q '"ok":true' && echo "$BODY" | grep -q '"db":"postgres"'; then
  echo "$(date -Is) health ok";exit 0;fi
echo "$(date -Is) HEALTH FAIL $URL body=$BODY" | tee -a /var/log/classbooking-health.log
[ -n "${ALERT_WEBHOOK_URL:-}" ] && curl -fsS --max-time 10 -X POST -H 'Content-Type: application/json' \
  -d "{\"text\":\"ClassBookingOnChat health FAIL: $BODY\"}" "$ALERT_WEBHOOK_URL" >/dev/null || true
exit 1
