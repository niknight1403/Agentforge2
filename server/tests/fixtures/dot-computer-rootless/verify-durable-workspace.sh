#!/usr/bin/env bash
# Only a disposable GitHub runner is allowed to create these two test mounts.
set -euo pipefail
[[ "$GITHUB_ACTIONS" = true && "$(id -u)" != 0 ]]
image="$1"
[[ "$image" =~ ^[a-f0-9]{64}$ ]]
root="$(mktemp -d "$RUNNER_TEMP/dot-quota.XXXXXX")"
a="$root/workspace-a"
b="$root/workspace-b"
name="vf-dot-disk-ci-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
cleanup() {
  local problem=0 status=0
  timeout 10 podman container exists "$name" || status=$?
  case "$status" in
    0) timeout 15 podman rm --force "$name" >/dev/null || problem=1 ;;
    1) ;;
    *) problem=1 ;;
  esac
  for mount in "$a" "$b"; do
    if mountpoint -q "$mount"; then
      sudo timeout 10 umount -- "$mount" || problem=1
    fi
  done
  if [[ "$problem" = 0 ]]; then rm -rf -- "$root"; fi
  return "$problem"
}
trap 'rc=$?; cleanup || rc=$?; exit "$rc"' EXIT
for workspace in "$a" "$b"; do
  mkdir -m 700 -- "$workspace"
  disk="$workspace.ext4"
  truncate -s 32M -- "$disk"
  mkfs.ext4 -q -F "$disk"
  sudo timeout 10 mount -o loop,nodev,nosuid,noexec -- "$disk" "$workspace"
  sudo chown "$(id -u):$(id -g)" "$workspace"
done

run_fixture() {
  local workspace="$1" mode="$2"
  timeout 25 podman run --name "$name" --rm --pull=never --network=none --cgroupns=private \
    --read-only --read-only-tmpfs=false --userns=keep-id --user "$(id -u):$(id -g)" \
    --cap-drop=ALL --security-opt=no-new-privileges --pids-limit=64 --memory=128m --cpus=1 \
    --mount "type=bind,source=$workspace,target=/workspace" "$image" "$mode"
}

run_fixture "$a" disk-write
run_fixture "$b" disk-empty
run_fixture "$a" disk-read
cleanup
trap - EXIT
printf '%s\n' 'CI_WORKSPACE_MOUNTS_CLEANED_UP'
