#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

static int event(const char *name) {
    struct timespec now;
    if (clock_gettime(CLOCK_MONOTONIC, &now) < 0) return -1;
    return dprintf(STDERR_FILENO, "%s %lld\n", name,
                   (long long)now.tv_sec * 1000000000LL + now.tv_nsec);
}

/* PID 1 owns the control stream. User stderr goes to a bounded pipe, and
 * PR_SET_DUMPABLE keeps the child from reopening the supervisor's descriptors. */
int main(int argc, char **argv) {
    int diagnostics[2];
    int exec_status[2];
    if (argc < 2 || getpid() != 1 || prctl(PR_SET_DUMPABLE, 0) < 0
            || pipe2(diagnostics, O_CLOEXEC) < 0 || pipe2(exec_status, O_CLOEXEC) < 0) return 125;
    int input = open("/source/input", O_RDONLY | O_CLOEXEC);
    if (input < 0 || event("START") < 0) return 125;

    pid_t child = fork();
    if (child < 0) return 125;
    if (child == 0) {
        close(diagnostics[0]);
        close(exec_status[0]);
        if (dup2(diagnostics[1], STDERR_FILENO) >= 0 && dup2(input, STDIN_FILENO) >= 0) {
            execvp(argv[1], &argv[1]);
        }
        /* A successful exec closes the pipe. A user exit with code 125 is still a user exit. */
        if (write(exec_status[1], "!", 1) != 1) _exit(126);
        _exit(125);
    }
    close(input);
    close(diagnostics[1]);
    close(exec_status[1]);
    int pidfd = (int)syscall(SYS_pidfd_open, child, 0);
    if (pidfd < 0) return 125;

    size_t size = 0;
    struct pollfd handles[] = {{pidfd, POLLIN, 0}, {diagnostics[0], POLLIN, 0}};
    while (1) {
        if (poll(handles, 2, -1) < 0) {
            if (errno == EINTR) continue;
            return 125;
        }
        if (handles[0].revents & POLLIN) {
            int status;
            char exec_failure;
            if (waitpid(child, &status, 0) != child || read(exec_status[0], &exec_failure, 1) != 0
                    || event("EXIT") < 0) return 125;
            close(exec_status[0]);
            /* Bytes already written by the program still count after it exits. */
            if (handles[1].fd >= 0) {
                if (fcntl(diagnostics[0], F_SETFL, O_NONBLOCK) < 0) return 125;
                char bytes[8192];
                ssize_t count;
                while ((count = read(diagnostics[0], bytes, sizeof(bytes))) > 0) {
                    size += (size_t)count;
                    if (size > 65536) {
                        return event("STDERR_LIMIT") < 0 ? 125 : 0;
                    }
                }
            }
            return WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
        }
        if (handles[1].revents & (POLLIN | POLLHUP)) {
            char bytes[8192];
            ssize_t count = read(diagnostics[0], bytes, sizeof(bytes));
            if (count < 0) return 125;
            if (count == 0) handles[1].fd = -1;
            size += (size_t)count;
            if (size > 65536) return event("STDERR_LIMIT") < 0 ? 125 : 0;
        }
    }
}
