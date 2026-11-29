// Module state is shared by this mod's views. The toolbar owns polling and
// broadcasts a refresh only when the sidebar has different figures to draw.
import { appHome, exec, machines, readTextFile, run, terminals, window } from "herdr";
import { deviceFilter } from "./device-filter.js";

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const snapshots = new Map();
let source;

export function badgeTarget(t) {
  const f = t.foreground;
  if (t.state !== "live" || !f?.pid) return null;
  const app = t.program?.key === "agent" ? t.report?.app : t.program?.key ?? t.report?.app;
  const kind = app === "claude-code" || app === "claude" ? "claude" : app === "codex" ? "codex" : null;
  if (!kind) return null;
  const args = Array.isArray(f.argv) ? f.argv : [];
  let session, remote, limit, customConfig = false;
  for (let i = 1; i < args.length; i++) {
    const a = args[i];
    if (a === "--") break;
    if (kind === "claude" && /^(--resume|--session-id)=/.test(a) && uuid.test(a.split("=")[1])) session = a.split("=")[1];
    if (kind === "claude" && ["--resume", "-r", "--session-id"].includes(a) && uuid.test(args[i + 1]))
      session = args[i + 1];
    if (kind === "codex" && a === "resume") {
      // Only accept the resume subcommand's positional ID. An arbitrary UUID
      // in a task prompt or an option value is not a thread reference.
      for (let j = i + 1; j < args.length; j++) {
        const option = args[j];
        if (["--remote", "-c", "--config", "-m", "--model", "-p", "--profile", "-C", "--cd"].includes(option)) { j++; continue; }
        if (option === "--") break;
        if (option.startsWith("-")) continue;
        if (uuid.test(option)) session = option;
        break;
      }
    }
    if (["-p", "--profile"].includes(a) || a.startsWith("--profile=")) customConfig = true;
    if (a === "--remote") remote = args[++i];
    else if (a.startsWith("--remote=")) remote = a.slice(9);
    if (a === "-c" || a === "--config") {
      const m = /^model_auto_compact_token_limit\s*=\s*(\d+)$/.exec(args[++i] ?? "");
      if (m) limit = Number(m[1]);
      else customConfig = true;
    }
  }
  const cwd = f.cwd ?? t.cwd;
  const suffix = " | " + cwd?.split("/").filter(Boolean).pop();
  const name = kind === "codex" && t.title?.endsWith(suffix) ? t.title.slice(0, -suffix.length) : undefined;
  return { address: t.address, pid: f.pid, kind, session, name, remote, limit, customConfig, cwd, created: t.created_ms };
}

const identity = t => JSON.stringify([t.pid, t.kind, t.session, t.remote, t.created, t.cwd, t.limit, t.name, t.customConfig]);

export function badgeSnapshot(t) {
  const s = snapshots.get(t.address);
  if (!s) return null;
  const target = badgeTarget(t);
  return target && s.key === identity(target) && Date.now() - s.time < 20000 ? s.data : null;
}

export function badgeTerminals() {
  return terminals().map(t => {
    const data = badgeSnapshot(t);
    return data ? { ...t, worktreeBadges: data } : t;
  });
}

export class BadgeSampler {
  constructor() {
    this.pending = new Set();
    this.due = 0;
  }

  poll(cx) {
    if (!window()?.visible || Date.now() < this.due) return;
    this.due = Date.now() + 5000;
    const filter = deviceFilter();
    const ready = new Set(machines().filter(m => m.layout === "ready").map(m => m.name));
    const targets = new Map(), live = new Set();
    for (const t of terminals()) {
      const host = t.address.includes("/") ? t.address.split("/")[0] : null;
      if (!ready.has(host) || (filter !== undefined && filter !== host)) continue;
      const target = badgeTarget(t);
      if (!target) continue;
      if (!targets.has(host)) targets.set(host, []);
      targets.get(host).push(target);
      live.add(t.address);
    }
    let changed = false;
    for (const addr of snapshots.keys()) {
      if (!live.has(addr)) { snapshots.delete(addr); changed = true; }
    }
    if (changed) run("worktree-sidebar.badges-changed");
    for (const [on, rows] of targets) {
      if (this.pending.has(on)) continue;
      this.pending.add(on);
      cx.spawn(async cx => {
        let values = {};
        try {
          source ??= await readTextFile(appHome() + "/mods/worktree-sidebar/session_probe.py");
          const batch = rows.map(row => {
            const old = snapshots.get(row.address);
            return old?.key === identity(row) ? { ...row, cursor: old.cursor } : row;
          });
          if (source) {
            const res = await exec("python3", ["-c", source, JSON.stringify(batch)], { on, timeout: 12000 });
            if (res.code === 0) values = JSON.parse(res.stdout);
          }
        } catch { /* Cleared below. A later poll retries the host. */ }
        finally { this.pending.delete(on); }
        if (this.closed) return;
        const filterNow = deviceFilter();
        if ((filterNow !== undefined && filterNow !== on) || !machines().some(m => m.name === on && m.layout === "ready")) return;
        let changed = false;
        for (const row of rows) {
          const old = snapshots.get(row.address);
          const key = identity(row), data = values[row.address]?.data ?? {};
          if (old?.key !== key || Date.now() - old.time >= 20000 || JSON.stringify(old.data) !== JSON.stringify(data)) changed = true;
          snapshots.set(row.address, { key, data, time: Date.now(), cursor: values[row.address]?.cursor ?? (old?.key === key ? old.cursor : undefined) });
        }
        if (changed) { run("worktree-sidebar.badges-changed"); cx.notify(); }
      });
    }
  }

  close() {
    this.closed = true;
    snapshots.clear();
  }
}
