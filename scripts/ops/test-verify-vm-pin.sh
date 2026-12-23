#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd "$(dirname "$0")" && pwd)
export HOME
HOME=$(mktemp -d)
trap 'rm -rf -- "$HOME"' EXIT
mkdir -m 700 "$HOME/.ssh"
ssh-keygen -q -t ed25519 -N '' -f "$HOME/synthetic"
pub=$(cat "$HOME/synthetic.pub")
export VM_HOST=vm.example.invalid VM_PORT=22 VM_USER=ubuntu
check() {
  printf '%s\n' "$2" > "$HOME/.ssh/known_hosts"
  result=0
  bash "$here/verify-vm-pin.sh" 2>/dev/null || result=$?
  [[ "$result" = "$1" ]] || { echo "unexpected pin status $result" >&2; exit 1; }
}
check 0 "$VM_HOST $pub"
check 2 "other.example.invalid $pub"
check 2 "* $pub"
check 2 "$VM_HOST malformed"
check 2 ''
check 2 "[$VM_HOST]:2222 $pub"
VM_PORT=2222
check 0 "[$VM_HOST]:2222 $pub"
check 2 "$VM_HOST $pub"
for VM_PORT in 0 65536 -1 2x; do check 2 "$VM_HOST $pub"; done
echo '12 local pin checks passed'
