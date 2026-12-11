#!/usr/bin/env bash
# Manual mission entry; scheduled mode observes only. The Hub owns autonomous scheduling.
set -euo pipefail
H=https://hub.cybersarah-ki.com
IDS=${VF_MISSION_IDS:-}
CNAME=${VF_MISSION_NAME:-}
CIDEA=${VF_MISSION_IDEA:-}
CSRC=${VF_MISSION_SOURCE:-}
if [ -n "$IDS" ] && ! [[ "$IDS" =~ ^[1-9][0-9]*(,[1-9][0-9]*)*$ ]]; then echo 'Ungueltige Villa-IDs.'; exit 2; fi
if [ -n "$CNAME" ] && [ -z "$CIDEA" ]; then echo 'Neue Villa braucht eine explizite Idee.'; exit 2; fi
# Capture transport and parser statuses separately. jq -e on empty input
# otherwise hides a curl failure behind exit 4 when pipefail is enabled.
hub_request() {
 local stage=$1 rc code
 shift
 if curl -fsS "$@" 2>/dev/null; then
  return 0
 else
  rc=$?
 fi
 case "$rc" in
  6) code=HUB_DNS_FAILURE ;;
  7) code=HUB_CONNECT_FAILURE ;;
  22) code=HUB_HTTP_FAILURE ;;
  28) code=HUB_TIMEOUT ;;
  35|60) code=HUB_TLS_FAILURE ;;
  *) code=HUB_TRANSPORT_FAILURE ;;
 esac
 printf 'mission stage=%s code=%s curl_exit=%d\n' "$stage" "$code" "$rc" >&2
 return "$rc"
}
BODY=$(jq -n --arg email "${VF_ADMIN_EMAIL:?}" --arg password "${VF_ADMIN_PASSWORD:?}" '{email:$email,password:$password}')
response=$(hub_request login -m 30 -H 'Content-Type: application/json' -d "$BODY" "$H/api/auth/login")
TOK=$(jq -er '.token | select(type=="string" and length>0)' <<< "$response")
AUTH="Authorization: Bearer $TOK"
if [ -n "$CNAME" ]; then
 BODY=$(jq -n --arg name "$CNAME" --arg idea "$CIDEA" --arg source "$CSRC" '{name:$name,idea:$idea} + (if $source!="" then {sourcePath:$source} else {} end)')
 response=$(hub_request create -m 90 -H "$AUTH" -H 'Content-Type: application/json' -d "$BODY" "$H/api/villas")
 NID=$(jq -er '.villaId | select(type=="number" and .>0)' <<< "$response")
 IDS="$NID"
fi
if [ -n "$IDS" ]; then
 IFS=',' read -ra selected <<< "$IDS"
 for id in "${selected[@]}"; do
  echo "Expliziter Start: Villa $id"
  response=$(hub_request orchestrate -m 60 -X POST -H "$AUTH" -H 'Content-Type: application/json' -d '{"runToCompletion":true}' "$H/api/villas/$id/orchestrate")
  jq -c '{ok,started,queued}' <<< "$response"
 done
else
 echo 'Beobachtungsmodus: keine Start-, Retry- oder Autonomie-Aenderungen. Der Hub-Scheduler steuert vorhandene Laeufe.'
fi
response=$(hub_request scheduler -m 30 -H "$AUTH" "$H/api/scheduler")
jq -c '{slots,active,queued,queue}' <<< "$response"
response=$(hub_request health -m 30 -H "$AUTH" "$H/api/health")
jq -ce 'select(.ok==true) | {ok,version}' <<< "$response"
