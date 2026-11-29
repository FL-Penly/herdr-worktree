"""One read-only, host-local batch. stdout contains only badge values and incremental cursors."""
import base64
import ctypes
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import sqlite3
import struct
import subprocess
import sys
import time
from urllib.parse import quote

UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", re.I)
READ_BUDGET = 16 << 20
ENV_KEYS = ("CODEX_HOME", "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_AUTO_COMPACT_WINDOW")


def process_env(pid):
    """Read only the named settings out of the foreground process environment."""
    if sys.platform == "darwin":
        libc = ctypes.CDLL(None)
        mib = (ctypes.c_int * 3)(1, 49, pid)  # CTL_KERN, KERN_PROCARGS2
        n = ctypes.c_size_t(0)
        if libc.sysctl(mib, 3, None, ctypes.byref(n), None, 0) or not 4 < n.value <= 8 << 20:
            return {}
        buf = ctypes.create_string_buffer(n.value)
        if libc.sysctl(mib, 3, buf, ctypes.byref(n), None, 0):
            return {}
        raw = buf.raw[:n.value]
        argc = struct.unpack_from("i", raw)[0]
        args_env = raw[raw.index(b"\0", 4):].lstrip(b"\0").split(b"\0")
        fields = args_env[argc:]
    else:
        fields = Path("/proc", str(pid), "environ").read_bytes().split(b"\0")
    pairs = (f.partition(b"=") for f in fields)
    wanted = {s.encode() for s in ENV_KEYS}
    return {k.decode(): os.fsdecode(v) for k, _, v in pairs if k in wanted}


def token_count(value):
    m = re.fullmatch(r"(\d+(?:\.\d+)?)([km]?)", str(value or "").strip().lower())
    if m:
        n = round(float(m[1]) * {"": 1, "k": 1000, "m": 1000000}[m[2]])
        if 0 < n < 2**53:
            return n


def read_json(path):
    with path.open("rb") as f:
        return json.load(f)


def scalar(db, query, params):
    try:
        with sqlite3.connect("file:" + quote(str(db)) + "?mode=ro", uri=True, timeout=.15) as con:
            row = con.execute(query, params).fetchone()
            return row[0] if row else None
    except sqlite3.Error:
        return None


def recent_rows(path, state, consume):
    """Resume at a complete line; a replaced or truncated file starts over."""
    stat = path.stat()
    signature = [stat.st_dev, stat.st_ino]
    if state.get("file") != signature or state.get("offset", 0) > stat.st_size:
        state.clear()
        state.update(file=signature, offset=0)
    stop = state["offset"] + READ_BUDGET
    with path.open("rb") as f:
        f.seek(state["offset"])
        while f.tell() < stop:
            line = f.readline()
            if not line.endswith(b"\n"):
                break
            consume(line, state)
            state["offset"] = f.tell()
    return state["offset"] >= stat.st_size


def claude_line(line, s):
    if not any(word in line for word in (b'goal_status', b'Goal paused', b'Goal cleared', b'toolUseResult',
                                         b'<task-notification>', b'"TaskStop"', b'"Agent"', b'"Task"')) and s.get("goal") != "paused" and not s.get("jobs") and not s.get("stops"):
        return
    try:
        row = json.loads(line)
    except ValueError:
        return
    if row.get("isSidechain") or (row.get("sessionId") and s.get("session") and row["sessionId"] != s["session"]):
        return
    typ = row.get("type")
    attachment = row.get("attachment") or {}
    message = (row.get("message") or {}).get("content")
    if typ == "attachment" and attachment.get("type") == "goal_status":
        s["goal"] = None if attachment.get("met") else "active" if attachment.get("condition") else s.get("goal")
    elif typ == "user" and isinstance(message, str) and message.startswith("<local-command-stdout>Goal cleared"):
        s["goal"] = None
    elif typ == "system" and str(row.get("content", "")).startswith("Goal paused") and s.get("goal"):
        s["goal"] = "paused"
    elif typ == "assistant" and s.get("goal") == "paused":
        s["goal"] = "active"

    # A resumed Claude session retains its goal. Jobs belonged to the old process.
    stamp = row.get("timestamp")
    if stamp and stamp < s.get("started", ""):
        return
    tasks = s.setdefault("jobs", {})
    stops = s.setdefault("stops", {})
    blocks = [b for b in message if isinstance(b, dict)] if isinstance(message, list) else []
    result = row.get("toolUseResult")
    result = result if isinstance(result, dict) else {}
    notices = []
    if typ == "assistant":
        for b in blocks:
            if b.get("type") != "tool_use":
                continue
            if b.get("name") in ("Agent", "Task") and b.get("id"):
                tasks[b["id"]] = b["id"]
            if b.get("name") == "TaskStop" and b.get("id"):
                stops[b["id"]] = (b.get("input") or {}).get("task_id")
    if typ == "user":
        for b in blocks:
            if b.get("type") == "tool_result":
                call = b.get("tool_use_id")
                stopped = stops.pop(call, None)
                if call in tasks:
                    content = b.get("content")
                    ack = isinstance(content, str) and content.startswith("Async agent launched")
                    if isinstance(content, list):
                        ack = any(isinstance(part, dict) and str(part.get("text", "")).startswith("Async agent launched") for part in content)
                    if not b.get("is_error") and (result.get("status") == "async_launched" or ack):
                        tasks[call] = result.get("agentId") or call
                    else:
                        tasks.pop(call)
                if not b.get("is_error"):
                    if result.get("backgroundTaskId"):
                        key = result["backgroundTaskId"]
                        tasks[key] = key
                    for key in [stopped, result.get("shell_id"), result.get("task_id") if result.get("task_type") else None]:
                        if key:
                            for k in [k for k, v in tasks.items() if k == key or v == key]:
                                del tasks[k]
            elif b.get("type") == "text":
                notices.append(b.get("text"))
        if isinstance(message, str):
            notices.append(message)
    elif typ == "queue-operation" and row.get("operation") == "enqueue":
        notices.append(row.get("content"))
    elif typ == "attachment" and attachment.get("commandMode") == "task-notification":
        notices.append(attachment.get("prompt"))
    elif typ == "attachment" and attachment.get("type") == "task-notification":
        notices.append(attachment.get("message") or attachment.get("content"))
    for text in notices:
        if not isinstance(text, str) or not text.strip().startswith("<task-notification>"):
            continue
        for notice in re.findall(r"<task-notification>(.*?)</task-notification>", text, re.S):
            if re.search(r"<status>(completed|failed|killed|stopped)</status>", notice):
                ids = re.findall(r"<(?:task-id|tool-use-id)>([^<]+)</", notice)
                for k in [k for k, v in tasks.items() if k in ids or v in ids]:
                    del tasks[k]


def claude(target, env, cache):
    home = Path(env.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude")
    pid = target["pid"]
    try:
        registration = read_json(home / "sessions" / (str(pid) + ".json"))
    except (OSError, ValueError):
        registration = {}
    session = registration.get("sessionId") if registration.get("pid") == pid else None
    session = session or target.get("session")
    out = {}
    n = token_count(env.get("CLAUDE_CODE_AUTO_COMPACT_WINDOW"))
    if n:
        out.update(tokens=n, source="compact")
    if not session or not UUID.fullmatch(session):
        return out, {}
    matches = list((home / "projects").glob("*/" + session + ".jsonl"))
    if len(matches) != 1:
        return out, {}
    start = registration.get("startedAt") or target.get("created") or 0
    since = datetime.datetime.fromtimestamp(start / 1000, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
    def consume(line, s):
        s["started"] = since
        s["session"] = session
        claude_line(line, s)
    if recent_rows(matches[0], cache, consume):
        out.update(goal=cache.get("goal"), bg=len(cache.get("jobs", {})))
    return out, cache


class CodexRPC:
    """RFC 6455 text messages on the existing local app-server control socket."""
    def __init__(self, path):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.settimeout(.8)
        self.seq = 0
        self.file = self.sock.makefile("rb")
        try:
            self.sock.connect(str(path))
            key = base64.b64encode(os.urandom(16)).decode()
            self.sock.sendall(("GET / HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\n"
                               "Connection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: "
                               + key + "\r\n\r\n").encode())
            headers = {}
            if self.file.readline(1024).split()[1:2] != [b"101"]:
                raise ValueError("upgrade refused")
            for _ in range(32):
                line = self.file.readline(4096)
                if line == b"\r\n":
                    break
                k, _, v = line.partition(b":")
                headers[k.lower()] = v.strip()
            accept = base64.b64encode(hashlib.sha1((key+"258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest())
            if headers.get(b"sec-websocket-accept") != accept:
                raise ValueError("invalid upgrade")
            self.call("initialize", {"clientInfo": {"name": "herdr_worktree", "version": "1"},
                                     "capabilities": {"experimentalApi": True}})
            self.send(1, b'{"method":"initialized"}')
        except Exception:
            self.close()
            raise

    def close(self):
        self.file.close()
        self.sock.close()

    def send(self, op, data):
        size = len(data)
        length = bytes([128 + size]) if size < 126 else b"\xfe" + struct.pack(">H", size)
        mask = os.urandom(4)
        self.sock.sendall(bytes([128 + op]) + length + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def read(self, count):
        data = self.file.read(count)
        if len(data) != count:
            raise OSError("disconnected")
        return data

    def call(self, method, params):
        self.seq += 1
        self.send(1, json.dumps(dict(id=self.seq, method=method, params=params)).encode())
        message = bytearray()
        deadline = time.monotonic() + 1.5
        while time.monotonic() < deadline:
            head, length = self.read(2)
            op = head & 15
            if length & 128 or op == 8:
                raise OSError("socket closed or invalid")
            if length == 126:
                length = struct.unpack(">H", self.read(2))[0]
            elif length == 127:
                length = struct.unpack(">Q", self.read(8))[0]
            if len(message) + length > 8 << 20:
                raise ValueError("response too large")
            body = self.read(length)
            if op == 9:
                self.send(10, body)
            elif op in (0, 1):
                message.extend(body)
                if head & 128:
                    msg = json.loads(message)
                    message.clear()
                    if msg.get("id") == self.seq and "method" not in msg:
                        return msg.get("result")
        raise TimeoutError()

    def pages(self, method, params):
        seen = set()
        while len(seen) < 32:
            result = self.call(method, params)
            if not result or not isinstance(result.get("data"), list):
                raise ValueError("list unavailable")
            yield from result["data"]
            cursor = result.get("nextCursor")
            if cursor is None:
                return
            if cursor in seen:
                break
            seen.add(cursor)
            params = dict(params, cursor=cursor)
        raise ValueError("incomplete list")


def codex_session(target, home):
    # A writer lock or open rollout is also available on some fresh local TUIs.
    pid = str(target["pid"])
    if sys.platform == "darwin":
        proc = subprocess.run(["/usr/sbin/lsof", "-nP", "-a", "-p", pid, "-Fn"],
                              capture_output=True, timeout=2)
        paths = [os.fsdecode(s[1:]) for s in proc.stdout.splitlines() if s.startswith(b"n/")]
    else:
        paths = []
        for f in Path("/proc", pid, "fd").glob("*"):
            try:
                paths.append(os.readlink(f))
            except OSError:
                pass
    ids = set()
    for path in paths:
        p = Path(path)
        if (p.parent == home / "thread-writer-locks" or
                (home / "sessions" in p.parents and p.name.startswith("rollout-") and p.suffix == ".jsonl")):
            match = UUID.search(p.stem[-36:])
            if match:
                ids.add(match[0])
    if ids:
        return next(iter(ids)) if len(ids) == 1 else None
    return None


def codex(target, env, sockets):
    home = Path(env.get("CODEX_HOME") or Path.home() / ".codex")
    remote = target.get("remote")
    if remote == "unix://":
        remote = None
    if remote and not remote.startswith("unix:///"):
        return {}
    path = Path(remote[7:]) if remote else home / "app-server-control/app-server-control.sock"
    if path not in sockets:
        try:
            sockets[path] = CodexRPC(path)
        except (OSError, ValueError):
            sockets[path] = None
    rpc = sockets[path]
    session = None
    if rpc and target.get("name"):
        # A newly launched TUI may have no resume argument. Only use its own
        # terminal title when a unique root thread matches both name and cwd.
        try:
            rows = rpc.pages("thread/list", {
                "cwd": target["cwd"], "searchTerm": target["name"], "sourceKinds": ["cli", "vscode"],
                "modelProviders": [], "useStateDbOnly": True,
            })
            matches = {r["id"] for r in rows if r.get("cwd") == target["cwd"] and r.get("name") == target["name"]
                       and r.get("parentThreadId") is None and r.get("status", {}).get("type") in ("active", "idle")}
        except (OSError, ValueError):
            matches = set()
        if len(matches) > 1:
            return {}
        if matches:
            session = matches.pop()
    if not session:
        session = target.get("session") or codex_session(target, home)
    if not session or not UUID.fullmatch(session):
        return {}
    out = {}
    goal = None
    if rpc:
        try:
            g = rpc.call("thread/goal/get", {"threadId": session})
            if g is not None:
                goal = (g.get("goal") or {}).get("status", "complete")
        except (OSError, ValueError):
            pass
    if goal is None and path == home / "app-server-control/app-server-control.sock":
        goal = scalar(home / "goals_1.sqlite", "SELECT status FROM thread_goals WHERE thread_id=?", (session,))
    if goal == "complete":
        out["goal"] = None
    elif goal == "active":
        out["goal"] = "active"
    elif goal in ("paused", "blocked", "usageLimited", "budgetLimited", "usage_limited", "budget_limited"):
        out["goal"] = "paused"
    n = token_count(target.get("limit"))
    if n:
        out.update(tokens=n, source="compact")
    if rpc:
        loaded = False
        try:
            running = {r["processId"] for r in rpc.pages("thread/backgroundTerminals/list", {"threadId": session})}
            loaded = True
            children = set()
            for r in rpc.pages("thread/list", {"parentThreadId": session, "sourceKinds": ["subAgentThreadSpawn","subAgent"],
                                               "useStateDbOnly": True, "modelProviders": []}):
                if r.get("parentThreadId") != session:
                    raise ValueError("parent filter unavailable")
                state = r["status"]["type"]
                if state not in ("active", "idle", "notLoaded", "systemError"):
                    raise ValueError("unknown child state")
                if state == "active":
                    children.add(r["id"])
            out["bg"] = len(running) + len(children)
        except (OSError, ValueError, KeyError, TypeError):
            pass
        if loaded and not n and not target.get("customConfig"):
            try:
                cfg = rpc.call("config/read", {"cwd": target["cwd"], "includeLayers": False})
                n = token_count((cfg or {}).get("config", {}).get("model_auto_compact_token_limit"))
                origin = (cfg or {}).get("origins", {}).get("model_auto_compact_token_limit", {}).get("name", {})
                config_file = origin.get("file")
                # config/read resolves today's project settings. A file edited
                # since launch cannot establish the older session's threshold.
                if n and config_file and os.stat(config_file).st_mtime <= target.get("created", 0) / 1000:
                    out.update(tokens=n, source="configured")
            except (OSError, ValueError):
                pass
    return out


def collect(targets):
    result, sockets = {}, {}
    try:
        for t in targets:
            if not isinstance(t.get("pid"), int) or t["pid"] <= 0:
                continue
            try:
                env = process_env(t["pid"])
                if t["kind"] == "claude":
                    data, cursor = claude(t, env, t.get("cursor") or {})
                else:
                    data, cursor = codex(t, env, sockets), {}
                result[t["address"]] = {"data": data, "cursor": cursor}
            except (OSError, ValueError, KeyError, TypeError, OverflowError, subprocess.TimeoutExpired):
                continue
    finally:
        for rpc in sockets.values():
            if rpc:
                rpc.close()
    return result


if __name__ == "__main__":
    print(json.dumps(collect(json.loads(sys.argv[1])), separators=(",", ":")))
