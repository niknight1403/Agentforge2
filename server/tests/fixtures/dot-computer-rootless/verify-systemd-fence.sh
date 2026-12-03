#!/usr/bin/env bash
# Runs only on a disposable standard GitHub VM, never on a service host.
set -euo pipefail
[[ "$GITHUB_ACTIONS" = true && "$(id -u)" != 0 ]]
template="/etc/systemd/user/vf-dot-worker@.service"
if [[ -e "$template" || -L "$template" ]]; then
  printf '%s\n' 'FIXTURE_UNIT_ALREADY_EXISTS'
  exit 1
fi

uid="$(id -u)"
session="e9f5edf0-90dc-4afb-b357-6a405d007ec8"
target="vf-dot-worker@$session-23.service"
sibling="vf-dot-worker@$session-24.service"
export XDG_RUNTIME_DIR="/run/user/$uid"
export DBUS_SESSION_BUS_ADDRESS="unix:path=$XDG_RUNTIME_DIR/bus"
if [[ ! -S "$XDG_RUNTIME_DIR/bus" ]]; then
  sudo timeout 10 loginctl enable-linger "$(id -un)"
  sudo timeout 15 systemctl start "user@$uid.service"
fi
systemctl --user show-environment >/dev/null
fixture="$RUNNER_TEMP/vf-dot-worker-ci.service"
cat > "$fixture" <<'UNIT'
[Unit]
Description=Dot worker fencing CI fixture %i
[Service]
Type=exec
ExecStart=/bin/sh -c "/usr/bin/sleep 120 & wait"
Restart=no
KillMode=control-group
Delegate=no
TimeoutStopSec=3
UNIT

cleanup() {
  local problem=0
  timeout 12 systemctl --user stop "$target" "$sibling" || problem=1
  timeout 12 systemctl --user unmask --runtime "$target" || problem=1
  sudo timeout 10 rm -f -- "$template" || problem=1
  timeout 12 systemctl --user daemon-reload || problem=1
  return "$problem"
}
sudo install -m 0644 "$fixture" "$template"
trap 'rc=$?; cleanup || rc=$?; exit "$rc"' EXIT
timeout 12 systemctl --user daemon-reload
timeout 12 systemctl --user start "$target" "$sibling"
invocation="$(systemctl --user show --property=InvocationID --value "$target")"
[[ "$invocation" =~ ^[a-f0-9]{32}$ ]]
group="$(systemctl --user show --property=ControlGroup --value "$target")"
[[ "$group" == "/user.slice/user-$uid.slice/user@$uid.service/"*"/$target" ]]
grep -qx 'populated 1' "/sys/fs/cgroup$group/cgroup.events"
timeout 35 node server/tests/fixtures/dot-computer-rootless/run-systemd-fence.mjs "$invocation" "$session" 23
test "$(systemctl --user show --property=ActiveState --value "$target")" = inactive
test "$(systemctl --user show --property=ActiveState --value "$sibling")" = active
if [[ -e "/sys/fs/cgroup$group/cgroup.events" ]]; then
  grep -qx 'populated 0' "/sys/fs/cgroup$group/cgroup.events"
fi
printf '%s\n' 'SYSTEMD_SIBLING_REMAINED_ACTIVE'
