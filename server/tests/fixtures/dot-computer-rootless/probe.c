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
  check(getuid() != 0 && geteuid() != 0, "CONTAINER_UID_NOT_UNPRIVILEGED");
  check_limit("/sys/fs/cgroup/memory.max", 128ULL * 1024 * 1024, "MEMORY_CAP_NOT_ENFORCED");
  check_limit("/sys/fs/cgroup/pids.max", 64, "PID_CAP_NOT_ENFORCED");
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
  struct statvfs volume;
  check(statvfs("/workspace", &volume) == 0 && volume.f_frsize > 0 &&
        volume.f_blocks > 0 &&
        volume.f_blocks <= (16ULL * 1024 * 1024) / volume.f_frsize,
        "TEMP_WORKSPACE_LIMIT_NOT_ENFORCED");
  int fd = open("/workspace/sentinel", O_CREAT | O_WRONLY | O_EXCL, 0600);
  check(fd >= 0, "WORKSPACE_NOT_WRITABLE");
  check(write(fd, "ok", 2) == 2 && close(fd) == 0 && unlink("/workspace/sentinel") == 0,
        "WORKSPACE_IO_FAILED");
  puts("ROOTLESS_CONTAINER_LIMITS_OK");
  return 0;
}
