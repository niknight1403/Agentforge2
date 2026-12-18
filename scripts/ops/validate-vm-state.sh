#!/usr/bin/env bash
# Validate the VM state used by Agentforge2.
# Read-only: this script does not restart services or modify configuration.
#
# Usage:
#   sudo ./scripts/ops/validate-vm-state.sh
#   sudo ./scripts/ops/validate-vm-state.sh --json
#   sudo ./scripts/ops/validate-vm-state.sh --hub-url https://hub.example.com \
#       --hub-local-url http://127.0.0.1:12000 \
#       --ssh-port 22

set -Eeuo pipefail
IFS=$'\n\t'

SCRIPT_NAME=${0##*/}
JSON_MODE=0
HUB_URL=${HUB_URL:-https://hub.cybersarah-ki.com}
HUB_LOCAL_URL=${HUB_LOCAL_URL:-http://127.0.0.1:12000}
SSH_PORT=${SSH_PORT:-22}
SSH_USER=${SSH_USER:-ubuntu}
SSH_HOME=${SSH_HOME:-/home/${SSH_USER}}
CURL_TIMEOUT=${CURL_TIMEOUT:-10}
TCP_TIMEOUT=${TCP_TIMEOUT:-5}
REQUIRE_PUBLIC_HUB=${REQUIRE_PUBLIC_HUB:-1}
CHECK_AUTHORIZED_KEYS=${CHECK_AUTHORIZED_KEYS:-1}

PASS_COUNT=0
WARN_COUNT=0
FAIL_COUNT=0
RESULTS=()

usage() {
  cat <<'USAGE'
Validate Nginx, VillaForge Hub, DNS/HTTPS and SSH state on the current VM.

Options:
  --json                 Emit one JSON report instead of human-readable output.
  --hub-url URL          Public Hub URL (default: https://hub.cybersarah-ki.com).
  --hub-local-url URL    Local Hub URL (default: http://127.0.0.1:12000).
  --ssh-port PORT        SSH port (default: 22).
  --ssh-user USER        SSH service account for key-file checks (default: ubuntu).
  --ssh-home DIR         Home directory for SSH key-file checks.
  --no-public-hub        Do not require the public HTTPS Hub check to pass.
  --no-authorized-keys   Skip authorized_keys ownership and permission checks.
  -h, --help             Show this help.

Environment overrides:
  HUB_URL HUB_LOCAL_URL SSH_PORT SSH_USER SSH_HOME CURL_TIMEOUT TCP_TIMEOUT
  REQUIRE_PUBLIC_HUB=0 CHECK_AUTHORIZED_KEYS=0

Exit status:
  0 = all required checks passed
  1 = one or more checks failed
  2 = invalid invocation or missing required local tooling
USAGE
}

fail_usage() {
  echo "${SCRIPT_NAME}: $*" >&2
  echo "Try '${SCRIPT_NAME} --help'." >&2
  exit 2
}

while (($#)); do
  case "$1" in
    --json) JSON_MODE=1 ;;
    --hub-url)
      (($# >= 2)) || fail_usage "--hub-url needs a value"
      HUB_URL=$2; shift
      ;;
    --hub-local-url)
      (($# >= 2)) || fail_usage "--hub-local-url needs a value"
      HUB_LOCAL_URL=$2; shift
      ;;
    --ssh-port)
      (($# >= 2)) || fail_usage "--ssh-port needs a value"
      SSH_PORT=$2; shift
      ;;
    --ssh-user)
      (($# >= 2)) || fail_usage "--ssh-user needs a value"
      SSH_USER=$2; SSH_HOME=${SSH_HOME:-/home/${SSH_USER}}; shift
      ;;
    --ssh-home)
      (($# >= 2)) || fail_usage "--ssh-home needs a value"
      SSH_HOME=$2; shift
      ;;
    --no-public-hub) REQUIRE_PUBLIC_HUB=0 ;;
    --no-authorized-keys) CHECK_AUTHORIZED_KEYS=0 ;;
    -h|--help) usage; exit 0 ;;
    *) fail_usage "unknown option: $1" ;;
  esac
  shift
done

command_exists() { command -v "$1" >/dev/null 2>&1; }

json_escape() {
  local value=${1-}
  value=${value//\\/\\\\}
  value=${value//\"/\\\"}
  value=${value//$'\n'/\\n}
  value=${value//$'\r'/\\r}
  value=${value//$'\t'/\\t}
  printf '%s' "$value"
}

record() {
  local name=$1 status=$2 detail=${3:-}
  case "$status" in
    PASS) ((PASS_COUNT += 1)) ;;
    WARN) ((WARN_COUNT += 1)) ;;
    FAIL) ((FAIL_COUNT += 1)) ;;
    *) fail_usage "internal invalid status: $status" ;;
  esac
  RESULTS+=("$name|$status|$detail")
  if ((JSON_MODE == 0)); then
    printf '[%s] %-28s %s\n' "$status" "$name" "$detail"
  fi
}

require_tool() {
  local tool=$1
  if command_exists "$tool"; then
    record "tool:$tool" PASS "$(command -v "$tool")"
    return 0
  fi
  record "tool:$tool" FAIL "not installed"
  return 1
}

service_active() {
  local unit=$1
  if ! command_exists systemctl; then
    record "service:$unit" WARN "systemctl unavailable"
    return 0
  fi
  if systemctl is-active --quiet "$unit"; then
    record "service:$unit" PASS "active"
    return 0
  fi
  record "service:$unit" FAIL "inactive or failed"
  return 1
}

listener_check() {
  local name=$1 port=$2
  if ! command_exists ss; then
    record "listener:$name" WARN "ss unavailable"
    return 0
  fi
  if ss -H -ltn "sport = :$port" 2>/dev/null | grep -q .; then
    record "listener:$name" PASS "TCP port $port is listening"
    return 0
  fi
  record "listener:$name" FAIL "TCP port $port is not listening"
  return 1
}

http_check() {
  local name=$1 url=$2 expected=${3:-200}
  local response status body
  response=$(curl --silent --show-error --location --max-time "$CURL_TIMEOUT" \
    --connect-timeout "$TCP_TIMEOUT" --output /tmp/agentforge2-health-body.$$ \
    --write-out '%{http_code}' "$url" 2>/tmp/agentforge2-health-error.$$) || {
      local rc=$?
      local err
      err=$(tr '\n' ' ' </tmp/agentforge2-health-error.$$ | cut -c1-180)
      record "$name" FAIL "curl exit $rc${err:+: $err}"
      rm -f /tmp/agentforge2-health-body.$$ /tmp/agentforge2-health-error.$$ \
        /tmp/agentforge2-health-headers.$$
      return 1
    }
  status=$response
  body=$(tr '\n' ' ' </tmp/agentforge2-health-body.$$ | cut -c1-240)
  if [[ "$status" == "$expected" ]]; then
    record "$name" PASS "HTTP $status${body:+: $body}"
    rm -f /tmp/agentforge2-health-body.$$ /tmp/agentforge2-health-error.$$
    return 0
  fi
  record "$name" FAIL "expected HTTP $expected, got $status${body:+: $body}"
  rm -f /tmp/agentforge2-health-body.$$ /tmp/agentforge2-health-error.$$
  return 1
}

check_dns() {
  local host
  host=${HUB_URL#http://}
  host=${host#https://}
  host=${host%%/*}
  host=${host%%:*}
  if ! command_exists getent; then
    record 'dns:hub' WARN 'getent unavailable'
    return 0
  fi
  local addresses
  addresses=$(getent ahosts "$host" 2>/dev/null | awk '{print $1}' | sort -u | paste -sd, -)
  if [[ -n "$addresses" ]]; then
    record 'dns:hub' PASS "$host -> $addresses"
    return 0
  fi
  record 'dns:hub' FAIL "$host does not resolve"
  return 1
}

check_nginx_config() {
  if ! command_exists nginx; then
    record 'nginx:config' FAIL 'nginx binary not installed'
    return 1
  fi
  local output
  if output=$(nginx -t 2>&1); then
    record 'nginx:config' PASS "$(printf '%s' "$output" | tail -1)"
    return 0
  fi
  record 'nginx:config' FAIL "$(printf '%s' "$output" | tail -1)"
  return 1
}

check_ssh_config() {
  local sshd_bin
  if command_exists sshd; then
    sshd_bin=$(command -v sshd)
  elif [[ -x /usr/sbin/sshd ]]; then
    sshd_bin=/usr/sbin/sshd
  else
    record 'ssh:config' FAIL 'sshd binary not installed'
    return 1
  fi
  local output
  if output=$($sshd_bin -t 2>&1); then
    record 'ssh:config' PASS 'sshd configuration is valid'
    return 0
  fi
  record 'ssh:config' FAIL "$(printf '%s' "$output" | tail -1)"
  return 1
}

check_authorized_keys() {
  ((CHECK_AUTHORIZED_KEYS == 1)) || return 0
  local key_file="$SSH_HOME/.ssh/authorized_keys"
  if [[ ! -e "$key_file" ]]; then
    record 'ssh:authorized_keys' WARN "$key_file not present"
    return 0
  fi
  local mode owner
  mode=$(stat -c '%a' "$key_file" 2>/dev/null || echo unknown)
  owner=$(stat -c '%U:%G' "$key_file" 2>/dev/null || echo unknown)
  if [[ "$mode" =~ ^([0-6])([0-7])([0-7])$ ]] && ((10#${BASH_REMATCH[1]} == 6)) && ((10#${BASH_REMATCH[2]} <= 0)) && ((10#${BASH_REMATCH[3]} <= 0)); then
    record 'ssh:authorized_keys' PASS "$key_file mode=$mode owner=$owner"
    return 0
  fi
  record 'ssh:authorized_keys' FAIL "$key_file must be mode 600 or stricter; current mode=$mode owner=$owner"
  return 1
}

main() {
  local missing=0
  for tool in curl getent ss systemctl; do
    require_tool "$tool" || missing=1
  done
  ((missing == 0)) || {
    if ((JSON_MODE == 0)); then
      echo "Required local tooling is missing; refusing to claim a valid VM state." >&2
    fi
  }

  service_active nginx || true
  service_active ssh || service_active sshd || true
  service_active villaforge-hub || true

  check_nginx_config || true
  check_ssh_config || true
  listener_check nginx 443 || true
  listener_check ssh "$SSH_PORT" || true
  listener_check hub 12000 || true

  http_check 'hub:local-health' "${HUB_LOCAL_URL%/}/api/health" 200 || true
  check_dns || true
  if ((REQUIRE_PUBLIC_HUB == 1)); then
    http_check 'hub:public-health' "${HUB_URL%/}/api/health" 200 || true
  else
    http_check 'hub:public-health' "${HUB_URL%/}/api/health" 200 || true
  fi
  check_authorized_keys || true

  local overall=PASS
  ((FAIL_COUNT == 0)) || overall=FAIL
  if ((JSON_MODE == 1)); then
    printf '{"overall":"%s","pass":%d,"warn":%d,"fail":%d,"checks":[' \
      "$overall" "$PASS_COUNT" "$WARN_COUNT" "$FAIL_COUNT"
    local first=1 item name status detail
    for item in "${RESULTS[@]}"; do
      IFS='|' read -r name status detail <<< "$item"
      ((first == 1)) || printf ','
      first=0
      printf '{"name":"%s","status":"%s","detail":"%s"}' \
        "$(json_escape "$name")" "$(json_escape "$status")" "$(json_escape "$detail")"
    done
    printf ']}\n'
  else
    printf '\nSummary: %s (pass=%d warn=%d fail=%d)\n' \
      "$overall" "$PASS_COUNT" "$WARN_COUNT" "$FAIL_COUNT"
    if [[ "$overall" == FAIL ]]; then
      echo 'No changes were made. Inspect the failed checks above.' >&2
    fi
  fi

  [[ "$overall" == PASS ]]
}

main "$@"
