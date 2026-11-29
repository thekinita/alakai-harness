"""Test fixture for Session revocation with a private FUSE tree and PID namespace."""
import array
import ctypes
import errno
import json
import os
import select
import signal
import socket
import stat
import struct
import subprocess
import sys
import tempfile
from pathlib import Path
from threading import Thread

WORKLOAD = r"""
#include <errno.h>
#include <fcntl.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
static void check(bool ok, const char *step) {
  if (!ok) { perror(step); exit(2); }
}
static void read_expected(const char *path, const char *expected) {
  char bytes[64] = {0};
  int fd = open(path, O_RDONLY);
  check(fd >= 0, "open projected file");
  check(read(fd, bytes, sizeof(bytes) - 1) == (ssize_t) strlen(expected), "read projected file");
  check(strcmp(bytes, expected) == 0, "compare projected file");
  check(close(fd) == 0, "close projected file");
}
int main(void) {
  read_expected("inside.txt", "synthetic project data");
  check(open("hard-link-alias", O_RDONLY) < 0 && errno == ENOENT, "outside alias must be invisible");
  check(open("../sibling.txt", O_RDONLY) < 0 && errno == ENOENT, "sibling must be invisible");
  int fd = open("staged.txt", O_WRONLY);
  check(fd >= 0, "open projected staging file");
  check(write(fd, "projected update", 16) == 16, "write projected staging file");
  check(close(fd) == 0, "close projected staging file");
  read_expected("staged.txt", "projected update");
  pid_t child = fork();
  check(child >= 0, "fork");
  if (child == 0) {
    check(setsid() >= 0, "detach");
    read_expected("inside.txt", "synthetic project data");
    printf("descendant-ready %d\n", getpid());
    fflush(stdout);
  }
  pause();
  return 0;
}
"""

LOOKUP, FORGET, GETATTR, OPEN, READ, WRITE = 1, 2, 3, 14, 15, 16
RELEASE, FLUSH, INIT, ACCESS, DESTROY, BATCH_FORGET = 18, 25, 26, 34, 38, 42
FOPEN_DIRECT_IO = 1
PR_SET_CHILD_SUBREAPER = 36

def reap_namespace_children():
    # Bubblewrap's killed supervisor can orphan its namespace leader to this fixture.
    while True:
        try:
            if os.waitpid(-1, os.WNOHANG)[0] == 0:
                return
        except ChildProcessError:
            return

def mount_fuse(mount):
    host, helper = socket.socketpair()
    with host, helper:
        result = subprocess.run(['fusermount3', '-o', 'rw,fsname=alakai-synthetic', '--', str(mount)],
                                env={**os.environ, '_FUSE_COMMFD': str(helper.fileno())},
                                pass_fds=(helper.fileno(),), capture_output=True, text=True, timeout=5)
        if result.returncode != 0:
            raise RuntimeError(result.stderr.strip())
        try:
            host.settimeout(3)
            received = array.array('i')
            message, control, *_ = host.recvmsg(1, socket.CMSG_SPACE(received.itemsize))
            for level, kind, blob in control:
                if (level, kind) == (socket.SOL_SOCKET, socket.SCM_RIGHTS):
                    received.frombytes(blob[:len(blob) - len(blob) % received.itemsize])
            assert message and len(received) == 1
            return received[0]
        except BaseException:
            unmount(mount)
            raise

def unmount(mount):
    subprocess.run(['fusermount3', '-u', '-z', '--', str(mount)], check=True, timeout=5)

def serve(fuse, state):
    def attrs(node):
        size = len(state[node]) if node in state else 0
        mode = (stat.S_IFDIR | 0o755) if node == 1 else (stat.S_IFREG | (0o644 if node == 3 else 0o444))
        return struct.pack('<6Q10I', node, size, (size + 511) // 512, 0, 0, 0,
                           0, 0, 0, mode, 2 if node == 1 else 1, os.getuid(), os.getgid(), 0, 4096, 0)

    while True:
        try:
            packet = os.read(fuse, 131072)
        except OSError as error:
            if error.errno in (errno.ENODEV, errno.EBADF):
                return
            raise
        if len(packet) < 40:
            return
        _, opcode, unique, node, _, _, _, _, _ = struct.unpack_from('<IIQQIIIHH', packet)
        body = packet[40:]
        response, error = b'', 0
        if opcode == INIT:
            _, minor = struct.unpack_from('<II', body)
            response = struct.pack('<4I2H2I2H8I', 7, min(minor, 31), 0, 0, 8, 4, 65536, 1, 0, 0, *([0] * 8))
        elif opcode == LOOKUP:
            child = {b'inside.txt': 2, b'staged.txt': 3}.get(body.split(b'\0', 1)[0]) if node == 1 else None
            if child is None:
                error = errno.ENOENT
            else:
                response = struct.pack('<4Q2I', child, 1, 0, 0, 0, 0) + attrs(child)
        elif opcode == GETATTR and node in (1, 2, 3):
            response = struct.pack('<QII', 0, 0, 0) + attrs(node)
        elif opcode == OPEN and node in state:
            flags, = struct.unpack_from('<I', body)
            if node == 2 and flags & os.O_ACCMODE != os.O_RDONLY:
                error = errno.EROFS
            else:
                response = struct.pack('<QIi', node, FOPEN_DIRECT_IO, 0)
        elif opcode == READ and node in state:
            _, offset, size = struct.unpack_from('<QQI', body)
            response = state[node][offset:offset + size]
        elif opcode == WRITE and node == 3:
            _, offset, size = struct.unpack_from('<QQI', body)
            if offset != 0 or size > 4096 or len(body) < 40 + size:
                error = errno.EINVAL
            else:
                state[node] = body[40:40 + size]
                response = struct.pack('<II', size, 0)
        elif opcode in (RELEASE, FLUSH, ACCESS, DESTROY):
            pass
        elif opcode in (FORGET, BATCH_FORGET):
            continue
        else:
            error = errno.ENOSYS
        reply = struct.pack('<IiQ', 16 + len(response), -error, unique) + response
        try:
            os.write(fuse, reply)
        except OSError as cause:
            if cause.errno == errno.ENODEV:
                return
            raise

def pid_exited(fd):
    assert select.select([fd], [], [], 5)[0], 'a sandbox process survived owner cancellation'

with tempfile.TemporaryDirectory(prefix='alakai-fuse-projection-') as raw:
    libc = ctypes.CDLL(None, use_errno=True)
    assert libc.prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) == 0, ctypes.get_errno()
    scratch = Path(raw)
    target = scratch / 'projection'
    target.mkdir()
    c_file, binary = scratch / 'fixture.c', scratch / 'fixture'
    c_file.write_text(WORKLOAD)
    subprocess.run(['cc', '-static', '-O2', '-Wall', '-Werror', '-o', str(binary), str(c_file)], check=True)
    state = {2: sys.argv[1].encode(), 3: b''}
    fuse = mount_fuse(target)
    worker = Thread(target=serve, args=(fuse, state), daemon=True)
    worker.start()
    try:
        read_fd, write_fd = os.pipe()
        with os.fdopen(read_fd) as info:
            args = ['bwrap', '--unshare-all', '--unshare-user', '--disable-userns', '--cap-drop', 'ALL',
                    '--new-session', '--die-with-parent', '--as-pid-1', '--clearenv', '--tmpfs', '/',
                    '--ro-bind', str(binary), '/fixture', '--bind', str(target), '/work', '--chdir', '/work',
                    '--info-fd', str(write_fd), '--', '/fixture']
            try:
                workload = subprocess.Popen(args, pass_fds=(write_fd,), stdout=subprocess.PIPE, text=True)
            finally:
                os.close(write_fd)
            leader_fd = None
            try:
                assert select.select([info], [], [], 5)[0], 'missing namespace setup report'
                leader = int(json.load(info)['child-pid'])
                leader_fd = os.pidfd_open(leader)
                assert workload.stdout and select.select([workload.stdout], [], [], 5)[0], 'missing detached child readiness'
                line = workload.stdout.readline().split()
                assert len(line) == 2 and line[0] == 'descendant-ready', line
                children = subprocess.check_output(['ps', '-o', 'pid=', '--ppid', str(leader)], text=True).split()
                assert len(children) == 1, children
                child = int(children[0])
                with open(f'/proc/{child}/status') as child_info:
                    assert next(s for s in child_info if s.startswith('NSpid:')).split()[-1] == line[1]
                assert state[3] == b'projected update', state[3]
                print('ready ' + state[3].decode(), flush=True)
                assert select.select([sys.stdin.buffer], [], [], 15)[0], 'Session did not revoke the running projection'
                assert sys.stdin.buffer.read(1) == b'', 'expected the owner to close its control pipe'
                descendant_fd = os.pidfd_open(child)
                try:
                    workload.kill()
                    workload.wait(timeout=5)
                    pid_exited(leader_fd)
                    pid_exited(descendant_fd)
                finally:
                    os.close(descendant_fd)
                print('terminated', flush=True)
            finally:
                if workload.poll() is None:
                    workload.kill()
                if leader_fd is not None:
                    try:
                        signal.pidfd_send_signal(leader_fd, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    finally:
                        os.close(leader_fd)
                workload.wait(timeout=5)
                reap_namespace_children()
    finally:
        unmount(target)
        os.close(fuse)
        worker.join(timeout=5)
        assert not worker.is_alive(), 'projection worker survived cleanup'
