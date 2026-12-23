#!/usr/bin/env bash
# Validate an operator-supplied known_hosts file locally. No network discovery.
set -Eeuo pipefail
export LC_ALL=C
die() { printf '%s\n' "$1" >&2; exit 2; }
[[ "${VM_HOST:-}" =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$ ]] || die 'Invalid VM host.'
[[ "${VM_PORT:-}" =~ ^[1-9][0-9]{0,4}$ ]] && (( VM_PORT <= 65535 )) || die 'Invalid VM port.'
[[ "${VM_USER:-}" =~ ^[a-zA-Z_][a-zA-Z0-9_-]{0,31}$ ]] || die 'Invalid VM user.'
pin_host="$VM_HOST"
if [[ "$VM_PORT" != 22 ]]; then pin_host="[$VM_HOST]:$VM_PORT"; fi
pins="$HOME/.ssh/known_hosts"
[[ -s "$pins" ]] || die 'Verified VM pin required.'
# Reject wildcard host records and require a parseable matching host key.
if ! ssh-keygen -F "$pin_host" -f "$pins" 2>/dev/null |
  awk '!/^#/ && $1 !~ /[*?]/ && $1 !~ /^@/ {print}' |
  ssh-keygen -lf - >/dev/null 2>&1; then
  die 'No verified key for the configured VM host and port.'
fi
if grep -Eq '^[[:space:]]*[^#[:space:]]*[*?]|^[[:space:]]*@cert-authority' "$pins"; then
  die 'Exact host pins required.'
fi
