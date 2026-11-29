"""Private Linux FUSE transport for the Host's managed Session filesystem."""

import array
import base64
import ctypes
import errno
import fcntl
import json
import os
import pty
import select
import signal
import socket
import stat
import struct
import subprocess
import sys
import tempfile
import termios
from pathlib import Path
from threading import Event, Thread

# Linux FUSE 7.31, with direct I/O and no cached authority.
LOOKUP, FORGET, GETATTR, SETATTR = 1, 2, 3, 4
MKDIR, UNLINK, RMDIR, RENAME, OPEN, READ, WRITE = 9, 10, 11, 12, 14, 15, 16
STATFS, RELEASE, FSYNC, FLUSH, INIT, OPENDIR, READDIR = 17, 18, 20, 25, 26, 27, 28
RELEASEDIR, FSYNCDIR, ACCESS, CREATE, INTERRUPT, DESTROY, BATCH_FORGET, RENAME2 = 29, 30, 34, 35, 36, 38, 42, 45
FUSE_ATOMIC_O_TRUNC = 1 << 3
FOPEN_DIRECT_IO = 1
FATTR_MODE, FATTR_SIZE, FATTR_FH, FATTR_LOCKOWNER, FATTR_KILL_SUIDGID = 1, 8, 64, 512, 2048
MAX_FILE = 32 * 1024 * 1024
MAX_FRAME = 45 * 1024 * 1024
MAX_NAMES = 65_536
MAX_HANDLES = 256
PR_SET_CHILD_SUBREAPER = 36
BROKER_ERRORS = {
    "absent": errno.ENOENT, "stale": errno.ESTALE, "exists": errno.EEXIST,
    "denied": errno.EACCES, "size": errno.EFBIG, "kind": errno.ENOTDIR, "io": errno.EIO,
}


def error(code):
    return OSError(code, os.strerror(code))


class Broker:
    def __init__(self, fd):
        self.connection = socket.socket(fileno=fd)
        self.replies = self.connection.makefile("rb")

    def call(self, action, **args):
        self.connection.sendall(json.dumps({"action": action, **args}, ensure_ascii=True).encode() + b"\n")
        wire = self.replies.readline(MAX_FRAME)
        if not wire.endswith(b"\n"):
            raise error(errno.EIO)
        reply = json.loads(wire)
        if "error" in reply:
            raise error(BROKER_ERRORS.get(reply["error"], errno.EIO))
        return reply["value"]

    def close(self):
        self.connection.shutdown(socket.SHUT_RDWR)
        self.replies.close()
        self.connection.close()


def mount_fuse(mount, readonly):
    host, helper = socket.socketpair()
    with host, helper:
        subprocess.run(
            ["/usr/bin/fusermount3", "-o",
             ("ro" if readonly else "rw") + ",nosuid,nodev,default_permissions,fsname=alakai-managed", "--", str(mount)],
            env={"PATH": "/usr/bin:/bin", "_FUSE_COMMFD": str(helper.fileno())},
            pass_fds=(helper.fileno(),), check=True, timeout=5, stdout=subprocess.DEVNULL,
        )
        host.settimeout(5)
        try:
            integers = array.array("i")
            message, control, flags, _ = host.recvmsg(1, socket.CMSG_SPACE(integers.itemsize), socket.MSG_CMSG_CLOEXEC)
            for level, kind, payload in control:
                if (level, kind) == (socket.SOL_SOCKET, socket.SCM_RIGHTS):
                    integers.frombytes(payload[:len(payload) - len(payload) % integers.itemsize])
            if not message or flags & socket.MSG_CTRUNC or len(integers) != 1:
                for descriptor in integers:
                    os.close(descriptor)
                raise RuntimeError("fuse descriptor was unavailable")
            return integers[0]
        except BaseException:
            unmount(mount)
            raise


def unmount(mount):
    subprocess.run(["/usr/bin/fusermount3", "-u", "-z", "--", str(mount)], check=True, timeout=5)


def entry_name(data):
    name = data.split(b"\0", 1)[0].decode("utf8", "strict")
    if not name or name in (".", "..") or "/" in name or len(data.split(b"\0", 1)[0]) > 255:
        raise error(errno.EINVAL)
    return name


def file_bytes(data):
    return base64.b64decode(data, validate=True)


class Projection:
    def __init__(self, broker, readonly):
        self.broker = broker
        self.readonly = readonly
        self.paths = {1: "."}
        self.by_path = {".": 1}
        self.counts = {1: 1}
        self.handles = {}
        self.next_id = 2

    def key(self):
        number = self.next_id
        self.next_id += 1
        return number

    def allocate(self, path):
        if path in self.by_path:
            return self.by_path[path]
        if len(self.paths) >= MAX_NAMES:
            raise error(errno.ENFILE)
        number = self.key()
        self.paths[number] = path
        self.by_path[path] = number
        self.counts[number] = 0
        return number

    def forget(self, number, count):
        if number == 1 or number not in self.paths:
            return
        self.counts[number] -= count
        if self.counts[number] <= 0:
            path = self.paths.pop(number)
            if self.by_path.get(path) == number:
                del self.by_path[path]
            del self.counts[number]

    def revoke_name(self, path):
        for name, inode in list(self.by_path.items()):
            if name == path or name.startswith(path + "/"):
                # Existing handles retain their version guard. Old cached inodes cannot look up a replacement.
                del self.by_path[name]
                del self.paths[inode]
                del self.counts[inode]

    def handle(self, path, metadata, flags):
        if len(self.handles) >= MAX_HANDLES:
            raise error(errno.EMFILE)
        number = self.key()
        self.handles[number] = (path, metadata, flags)
        return struct.pack("<QIi", number, FOPEN_DIRECT_IO if metadata["type"] == "file" else 0, 0)

    def metadata(self, path, required=True):
        value = self.broker.call("stat", path=path)
        if value is None and required:
            raise error(errno.ENOENT)
        return value

    def attributes(self, node, data):
        size = data.get("size", 0)
        directory = data["type"] == "directory"
        mode = (stat.S_IFDIR if directory else stat.S_IFREG) | (data["mode"] & (0o555 if self.readonly else 0o755))
        return struct.pack("<6Q10I", node, size, (size + 511) // 512, 0, 0, 0, 0, 0, 0,
                           mode, 2 if directory else 1, os.getuid(), os.getgid(), 0, 4096, 0)

    def entry(self, path, metadata):
        node = self.allocate(path)
        self.counts[node] += 1
        return struct.pack("<4Q2I", node, 1, 0, 0, 0, 0) + self.attributes(node, metadata)

    def child(self, parent, name):
        if parent not in self.paths:
            raise error(errno.ESTALE)
        path = self.paths[parent]
        return name if path == "." else path + "/" + name

    def guard(self, path, observed, flags):
        current = self.metadata(path)
        if current["version"] != observed["version"]:
            raise error(errno.ESTALE)
        if flags & os.O_ACCMODE == os.O_RDONLY:
            raise error(errno.EBADF)
        return current

    def publish(self, path, data, mode, observed):
        if self.readonly:
            raise error(errno.EROFS)
        value = self.broker.call("write", path=path, data=base64.b64encode(data).decode("ascii"),
                                 version=observed["version"] if observed else None, mode=mode & 0o755)
        return {"type": "file", "size": len(data), "mode": mode & 0o755, "version": value}

    def read(self, path, data, offset=0, length=None):
        return file_bytes(self.broker.call("read", path=path, version=data["version"], offset=offset,
                                          length=data["size"] if length is None else length))

    def directory(self, node, path, offset, cap):
        entries = [(".", "directory"), ("..", "directory")] + self.broker.call("list", path=path)
        reply = bytearray()
        for index, entry in enumerate(entries[offset:], start=offset + 1):
            name, kind = entry
            encoded = name.encode()
            row = struct.pack("<QQII", node, index, len(encoded), 4 if kind == "directory" else 8) + encoded
            padded = row + bytes((-len(row)) % 8)
            if len(reply) + len(padded) > cap:
                break
            reply.extend(padded)
        return reply

    def operation(self, op, node, body):
        if op == INIT:
            major, minor, _, flags = struct.unpack_from("<IIII", body)
            if major != 7 or minor < 31:
                raise error(errno.ENOTSUP)
            return struct.pack("<4I2H2I2H8I", 7, 31, 0, flags & FUSE_ATOMIC_O_TRUNC,
                               8, 4, 65536, 1, 0, 0, *([0] * 8))
        if op == FORGET:
            self.forget(node, struct.unpack_from("<Q", body)[0])
            return None
        if op == BATCH_FORGET:
            count, = struct.unpack_from("<I", body)
            for entry in range(count):
                self.forget(*struct.unpack_from("<QQ", body, 8 + entry * 16))
            return None
        if op in (RELEASE, RELEASEDIR):
            self.handles.pop(struct.unpack_from("<Q", body)[0], None)
            return b""
        if op in (FLUSH, FSYNC, FSYNCDIR, DESTROY):
            return b""
        if op == INTERRUPT:
            raise error(errno.EAGAIN)
        if op in (READ, WRITE, READDIR):
            handle, offset, size = struct.unpack_from("<QQI", body)
            if handle not in self.handles:
                raise error(errno.EBADF)
            path, observed, flags = self.handles[handle]
            if op == READDIR:
                return self.directory(node, path, offset, size)
            if op == READ:
                if flags & os.O_ACCMODE == os.O_WRONLY:
                    raise error(errno.EBADF)
                return self.read(path, observed, offset, min(size, 65536))
            current = self.guard(path, observed, flags)
            if flags & os.O_APPEND:
                offset = current["size"]
            if len(body) != 40 + size or size > 65536 or offset + size > MAX_FILE:
                raise error(errno.EFBIG)
            data = bytearray(self.read(path, current))
            data.extend(bytes(max(0, offset + size - len(data))))
            data[offset:offset + size] = body[40:]
            self.handles[handle] = (path, self.publish(path, data, current["mode"], current), flags)
            return struct.pack("<II", size, 0)
        if node not in self.paths:
            raise error(errno.ESTALE)
        path = self.paths[node]
        if op == LOOKUP:
            path = self.child(node, entry_name(body))
            return self.entry(path, self.metadata(path))
        if op in (GETATTR, ACCESS, OPEN, OPENDIR, SETATTR):
            metadata = self.metadata(path)
            if op == GETATTR:
                return struct.pack("<QII", 0, 0, 0) + self.attributes(node, metadata)
            if op == ACCESS:
                if self.readonly and struct.unpack_from("<I", body)[0] & os.W_OK:
                    raise error(errno.EROFS)
                return b""
            if op == SETATTR:
                valid, _, handle, size = struct.unpack_from("<IIQQ", body)
                if metadata["type"] != "file" or valid & ~(FATTR_MODE | FATTR_SIZE | FATTR_FH | FATTR_LOCKOWNER | FATTR_KILL_SUIDGID):
                    raise error(errno.EOPNOTSUPP)
                if size > MAX_FILE:
                    raise error(errno.EFBIG)
                if valid & FATTR_FH:
                    if handle not in self.handles:
                        raise error(errno.EBADF)
                    opened, observed, flags = self.handles[handle]
                    if opened != path or observed["version"] != metadata["version"]:
                        raise error(errno.ESTALE)
                    if valid & FATTR_SIZE:
                        self.guard(path, observed, flags)
                mode = struct.unpack_from("<I", body, 68)[0] if valid & FATTR_MODE else metadata["mode"]
                data = self.read(path, metadata)
                if valid & FATTR_SIZE:
                    data = data[:size].ljust(size, b"\0")
                updated = self.publish(path, data, mode, metadata)
                if valid & FATTR_FH:
                    self.handles[handle] = (path, updated, flags)
                return struct.pack("<QII", 0, 0, 0) + self.attributes(node, updated)
            flags, = struct.unpack_from("<I", body)
            if op == OPEN and metadata["type"] != "file":
                raise error(errno.EISDIR)
            if op == OPENDIR and metadata["type"] != "directory":
                raise error(errno.ENOTDIR)
            if op == OPEN and flags & os.O_ACCMODE != os.O_RDONLY and self.readonly:
                raise error(errno.EROFS)
            if op == OPEN and flags & os.O_TRUNC:
                metadata = self.publish(path, b"", metadata["mode"], metadata)
            return self.handle(path, metadata, flags)
        if op == STATFS:
            return struct.pack("<5Q10I", 0, 0, 0, MAX_NAMES, MAX_NAMES - len(self.paths), 4096, 255, 4096, *([0] * 7))
        if op in (CREATE, MKDIR, UNLINK, RMDIR, RENAME, RENAME2):
            if self.readonly:
                raise error(errno.EROFS)
            if op == CREATE:
                if len(self.handles) >= MAX_HANDLES or len(self.paths) >= MAX_NAMES:
                    raise error(errno.ENFILE)
                flags, mode, mask = struct.unpack_from("<III", body)
                path = self.child(node, entry_name(body[16:]))
                metadata = self.publish(path, b"", mode & ~mask, None)
                return self.entry(path, metadata) + self.handle(path, metadata, flags)
            if op == MKDIR:
                path = self.child(node, entry_name(body[8:]))
                self.broker.call("mkdir", path=path)
                return self.entry(path, self.metadata(path))
            if op in (UNLINK, RMDIR):
                path = self.child(node, entry_name(body))
                metadata = self.metadata(path)
                self.broker.call("remove", path=path, version=metadata["version"], directory=op == RMDIR)
                self.revoke_name(path)
                return b""
            dest_dir, = struct.unpack_from("<Q", body)
            flags = struct.unpack_from("<I", body, 8)[0] if op == RENAME2 else 0
            if flags & ~1:
                raise error(errno.EINVAL)
            names = body[16 if op == RENAME2 else 8:].split(b"\0")
            old = self.child(node, entry_name(names[0]))
            new = self.child(dest_dir, entry_name(names[1]))
            previous, destination = self.metadata(old), self.metadata(new, False)
            if flags & 1 and destination is not None:
                raise error(errno.EEXIST)
            self.broker.call("rename", path=old, destination=new, version=previous["version"],
                             destinationVersion=destination["version"] if destination else None)
            self.revoke_name(old)
            self.revoke_name(new)
            return b""
        raise error(errno.ENOSYS)

    def serve(self, fd):
        while True:
            try:
                packet = os.read(fd, 262144)
            except OSError as problem:
                if problem.errno in (errno.ENODEV, errno.EBADF):
                    return
                raise
            if not packet:
                return
            length, op, unique, node = struct.unpack_from("<IIQQ", packet)
            if length != len(packet) or length < 40:
                raise RuntimeError("invalid kernel FUSE request")
            status = 0
            try:
                body = self.operation(op, node, packet[40:])
            except UnicodeError:
                body, status = b"", -errno.EINVAL
            except OSError as problem:
                body, status = b"", -(problem.errno or errno.EIO)
            if body is None:
                continue
            try:
                os.write(fd, struct.pack("<IiQ", 16 + len(body), status, unique) + body)
            except OSError as problem:
                if problem.errno in (errno.ENODEV, errno.EBADF):
                    return
                if problem.errno != errno.ENOENT:
                    raise


def reap_children():
    while True:
        try:
            if os.waitpid(-1, os.WNOHANG)[0] == 0:
                return
        except ChildProcessError:
            return


def resize_terminal(master, cols, rows):
    if not 2 <= cols <= 65535 or not 1 <= rows <= 65535:
        raise RuntimeError("invalid private terminal dimensions")
    fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))


def run_workload(command, runtime, target, cwd, readonly, dimensions, control, worker_failed):
    interactive = dimensions is not None
    options = [
        "/usr/bin/bwrap", "--unshare-all", "--unshare-user", "--disable-userns", "--cap-drop", "ALL",
        "--die-with-parent", "--as-pid-1", "--clearenv", "--ro-bind", runtime, "/",
        "--size", "67108864", "--tmpfs", "/tmp", "--proc", "/proc", "--dev", "/dev",
        "--ro-bind" if readonly else "--bind", str(target), "/workspace",
        "--chdir", cwd, "--setenv", "HOME", "/tmp", "--setenv", "TMPDIR", "/tmp",
        "--setenv", "PATH", "/bin:/usr/bin", "--setenv", "LANG", "C.UTF-8",
        "--setenv", "TERM", "xterm-256color",
    ]
    if interactive:
        options = ["/usr/bin/setsid", "--ctty", "--wait", "--", *options]
    else:
        options.append("--new-session")
    master, slave = pty.openpty() if interactive else (None, None)
    if master is not None:
        resize_terminal(master, *dimensions)
        os.set_blocking(master, False)
    info, info_write = os.pipe()
    try:
        native = subprocess.Popen([*options, "--info-fd", str(info_write), "--", *command],
                                  pass_fds=(info_write,), stdin=slave, stdout=slave, stderr=slave)
    except BaseException:
        os.close(info)
        if master is not None:
            os.close(master)
        raise
    finally:
        os.close(info_write)
        if slave is not None:
            os.close(slave)
    leader = None
    try:
        with os.fdopen(info, "rb") as startup:
            # Only this private pipe can stop the native owner. The workload never inherits it.
            ready = select.select([startup, control], [], [], 10)[0]
            if control in ready:
                return None
            if startup not in ready:
                raise RuntimeError("namespace startup timed out")
            leader = os.pidfd_open(json.load(startup)["child-pid"])
            control.sendall(b"started\n")
            pending = b""
            resize_frames = bytearray()
            while native.poll() is None:
                if worker_failed.is_set():
                    raise RuntimeError("managed filesystem worker failed")
                inputs = [control, leader] if master is None else [control, leader, master]
                if master is not None and not pending:
                    inputs.append(0)
                ready, writable, _ = select.select(inputs, [master] if pending else [], [], 1)
                if control in ready:
                    frame = control.recv(4096)
                    if not frame:
                        return None
                    if master is None:
                        raise RuntimeError("native pipe received a terminal command")
                    resize_frames.extend(frame)
                    while len(resize_frames) >= 4:
                        cols, rows = struct.unpack_from("<HH", resize_frames)
                        del resize_frames[:4]
                        resize_terminal(master, cols, rows)
                if master is not None and master in ready:
                    try:
                        data = os.read(master, 65536)
                    except OSError as problem:
                        if problem.errno != errno.EIO:
                            raise
                        break
                    if not data:
                        break
                    sys.stdout.buffer.write(data)
                    sys.stdout.buffer.flush()
                if master is not None and 0 in ready:
                    pending = os.read(0, 65536)
                    if not pending:
                        return None
                if master is not None and master in writable:
                    pending = pending[os.write(master, pending):]
                if leader in ready and master is None:
                    break
            return native.wait(timeout=5)
    finally:
        if leader is not None:
            try:
                signal.pidfd_send_signal(leader, signal.SIGKILL)
            except ProcessLookupError:
                pass
        if native.poll() is None:
            native.kill()
        native.wait(timeout=5)
        if leader is not None:
            if not select.select([leader], [], [], 5)[0]:
                raise RuntimeError("namespace leader survived cancellation")
            os.close(leader)
        if master is not None:
            os.close(master)
        reap_children()


def main():
    runtime, cwd, mode, transport, *command = sys.argv[1:]
    readonly = mode == "ro"
    dimensions = None if transport == "pipe" else tuple(map(int, transport.split("x")))
    if ctypes.CDLL(None, use_errno=True).prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) != 0:
        raise OSError(ctypes.get_errno(), "unable to own native descendants")
    with socket.socket(fileno=4) as control, tempfile.TemporaryDirectory(prefix="alakai-strict-linux-") as temporary:
        target = Path(temporary) / "projection"
        target.mkdir()
        fuse = mount_fuse(target, readonly)
        broker = Broker(3)
        projection = Projection(broker, readonly)
        worker_failed = Event()

        def serve_projection():
            try:
                projection.serve(fuse)
            except Exception as failure:
                print("alakai strict Linux filesystem:", str(failure), file=sys.stderr)
                worker_failed.set()

        worker = Thread(target=serve_projection, daemon=True)
        worker.start()
        try:
            outcome = run_workload(command, runtime, target, cwd, readonly, dimensions, control, worker_failed)
        finally:
            broker.close()
            unmount(target)
            os.close(fuse)
            worker.join(timeout=5)
            if worker.is_alive():
                raise RuntimeError("managed filesystem worker survived cleanup")
        if outcome is None:
            control.sendall(b"stopped\n")
            return 0
        control.sendall(f"exited {outcome}\n".encode())
        return outcome if outcome >= 0 else 128 - outcome


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as failure:
        print("alakai strict Linux worker:", str(failure), file=sys.stderr)
        sys.exit(125)
