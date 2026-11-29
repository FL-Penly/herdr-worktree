import { machines, run, setShared, shared, spaces } from "herdr";

const key = "worktree-sidebar.device";
// The host calls the local machine null. An absent filter includes every host.
export const deviceFilter = () => shared(key)?.machine;
export const deviceName = host => host === undefined ? "全部设备" : host ?? "Local";
const recentKey = host => "recent-space:" + JSON.stringify(host);

export function rememberSpace(space) {
  if (space) localStorage.setItem(recentKey(space.machine), space.id);
}

export function filteredTree(tree, host = deviceFilter()) {
  if (host === undefined) return tree;
  const visible = tree.spaces.filter(s => s.machine === host);
  const ids = new Set(visible.map(s => s.id));
  return { spaces: visible, waiting: tree.waiting.filter(w => ids.has(w.spaceId)) };
}

export function selectDevice(host) {
  const machine = machines().find(m => m.name === host);
  if (host !== undefined && !machine) return;
  setShared(key, host === undefined ? null : { machine: host });
  if (machine?.layout !== "ready") return;
  const visible = spaces().filter(s => s.machine === host);
  if (visible.some(s => s.active)) return;
  const recent = localStorage.getItem(recentKey(host));
  const next = visible.find(s => s.id === recent) ?? visible[0];
  if (next) run("space.select", { id: next.id });
}
