#!/usr/bin/env bash
# Only a disposable GitHub runner is allowed to create these two test mounts.
set -euo pipefail
[[ "$GITHUB_ACTIONS" = true && "$(id -u)" != 0 ]]
image="$1"
[[ "$image" =~ ^[a-f0-9]{64}$ ]]
root="$(mktemp -d "$RUNNER_TEMP/dot-quota.XXXXXX")"
a="$root/e9f5edf0-90dc-4afb-b357-6a405d007ec8"
b="$root/workspace-b"
name="vf-dot-disk-ci-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
worker_name="vf-dot-$(basename "$a")"
cleanup() {
  local problem=0 status=0
  for name_to_clean in "$name" "$worker_name"; do
    status=0
    timeout 10 podman container exists "$name_to_clean" || status=$?
    case "$status" in
      0) timeout 15 podman rm --force "$name_to_clean" >/dev/null || problem=1 ;;
      1) ;;
      *) problem=1 ;;
    esac
  done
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
  chmod 700 -- "$workspace"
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
node server/tests/fixtures/dot-computer-rootless/run-worker-lifecycle.mjs "$root" "$(basename "$a")" "$image"
cleanup
trap - EXIT
printf '%s\n' 'CI_WORKSPACE_MOUNTS_CLEANED_UP'
