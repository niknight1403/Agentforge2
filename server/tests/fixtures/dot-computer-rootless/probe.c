/* CI-only, static, audited fixture. No network client or shell. */
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/statvfs.h>
#include <unistd.h>

static void check(int ok, const char* code) {
  if (!ok) { fprintf(stderr, "%s\n", code); exit(1); }
}
static void check_limit(const char* path, unsigned long long expected, const char* code) {
  FILE* f = fopen(path, "r");
  check(f != NULL, code);
  unsigned long long value = 0;
  check(fscanf(f, "%llu", &value) == 1 && value == expected, code);
  fclose(f);
}
int main(int argc, char** argv) {
  if (argc == 2 && !strcmp(argv[1], "wait")) { sleep(60); return 0; }
  if (argc == 3 && !strcmp(argv[1], "serve")) {
    char* end = NULL;
    unsigned long seconds = strtoul(argv[2], &end, 10);
    check(end && *end == '\0' && seconds > 0 && seconds <= 3600, "FIXTURE_LIFETIME_INVALID");
    sleep((unsigned int)seconds);
    return 0;
  }
  int worker = argc == 2 && !strcmp(argv[1], "worker-check");
  check(getuid() != 0 && geteuid() != 0, "CONTAINER_UID_NOT_UNPRIVILEGED");
  check_limit("/sys/fs/cgroup/memory.max", (worker ? 1024ULL : 128ULL) * 1024 * 1024, "MEMORY_CAP_NOT_ENFORCED");
  check_limit("/sys/fs/cgroup/pids.max", worker ? 128 : 64, "PID_CAP_NOT_ENFORCED");
  FILE* cpu = fopen("/sys/fs/cgroup/cpu.max", "r");
  unsigned long long quota = 0, period = 0;
  check(cpu && fscanf(cpu, "%llu %llu", &quota, &period) == 2 &&
        period > 0 && quota == period, "CPU_CAP_NOT_ENFORCED");
  fclose(cpu);
  DIR* network = opendir("/sys/class/net");
  check(network != NULL, "NETWORK_NAMESPACE_UNAVAILABLE");
  struct dirent* item;
  while ((item = readdir(network)) != NULL) {
    check(!strcmp(item->d_name, ".") || !strcmp(item->d_name, "..") ||
          !strcmp(item->d_name, "lo"), "NON_LOOPBACK_NETWORK_INTERFACE");
  }
  closedir(network);
  errno = 0;
  int root = open("/root-write-check", O_WRONLY | O_CREAT | O_EXCL, 0600);
  check(root == -1 && errno == EROFS, "ROOT_FILESYSTEM_NOT_READ_ONLY");
  const char* mode = argc == 2 ? argv[1] : "";
  int disk = !strcmp(mode, "disk-write") || !strcmp(mode, "disk-read") || !strcmp(mode, "disk-empty");
  const unsigned long long bytes = (worker ? 512ULL : disk ? 32ULL : 16ULL) * 1024 * 1024;
  struct statvfs volume;
  check(statvfs("/workspace", &volume) == 0 && volume.f_frsize > 0 &&
        volume.f_blocks > 0 && volume.f_blocks <= bytes / volume.f_frsize,
        "WORKSPACE_LIMIT_NOT_ENFORCED");
  if (worker) {
    check(!(volume.f_flag & ST_RDONLY) && access("/workspace", W_OK) == 0, "WORKSPACE_NOT_WRITABLE");
    puts("DOT_COMPUTER_WORKER_LIMITS_OK");
    return 0;
  }
  if (!strcmp(mode, "disk-write")) {
    int fd = open("/workspace/sentinel", O_CREAT | O_WRONLY | O_EXCL | O_NOFOLLOW, 0600);
    check(fd >= 0 && write(fd, "ok", 2) == 2 && fsync(fd) == 0 && close(fd) == 0, "DISK_WRITE_FAILED");
    puts("PERSISTENT_WORKSPACE_WRITTEN");
    return 0;
  }
  if (!strcmp(mode, "disk-read")) {
    char payload[2];
    int fd = open("/workspace/sentinel", O_RDONLY | O_NOFOLLOW);
    check(fd >= 0 && read(fd, payload, sizeof payload) == sizeof payload &&
          !memcmp(payload, "ok", 2) && close(fd) == 0, "DISK_READ_FAILED");
    puts("WORKSPACE_SURVIVED_CONTAINER_REPLACEMENT");
    return 0;
  }
  if (!strcmp(mode, "disk-empty")) {
    errno = 0;
    int fd = open("/workspace/sentinel", O_RDONLY | O_NOFOLLOW);
    check(fd == -1 && errno == ENOENT, "WORKSPACES_NOT_ISOLATED");
    puts("INDEPENDENT_WORKSPACE_CONFIRMED");
    return 0;
  }
  int fd = open("/workspace/sentinel", O_CREAT | O_WRONLY | O_EXCL, 0600);
  check(fd >= 0, "WORKSPACE_NOT_WRITABLE");
  check(write(fd, "ok", 2) == 2 && close(fd) == 0 && unlink("/workspace/sentinel") == 0,
        "WORKSPACE_IO_FAILED");
  puts("ROOTLESS_CONTAINER_LIMITS_OK");
  return 0;
}
