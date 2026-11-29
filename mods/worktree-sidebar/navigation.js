// Selecting a collapsed Space lets Herdr restore that Space's last active tab.
import { focused, hc, notify } from "herdr";
import { invokeTarget } from "./actions.js";
import { sessionRows } from "./model.js";

export function step(rows, direction) {
  if (!rows.length) return null;
  const index = rows.findIndex(row => row.active);
  if (rows.length === 1 && index === 0) return null;
  if (index < 0) return rows[direction > 0 ? 0 : rows.length - 1];
  return rows[(index + rows.length + direction) % rows.length];
}

const spaceStop = space => ({
  space, active: space.active, target: { command: "space.select", args: { id: space.id } },
});

export function handleSidebarCommand(command, tree, sidebar, cx) {
  if (command !== "row-up" && command !== "row-down") return;
  const direction = command === "row-down" ? 1 : -1;
  if (sidebar.waitOnly) {
    invokeTarget(step(tree.waiting, direction)?.target);
    return;
  }
  const rows = [];
  const regular = tree.spaces.filter(s => !s.terminalOnly);
  const shells = sidebar.shellsOpen ? tree.spaces.filter(s => s.terminalOnly) : [];
  for (const space of regular) {
    if (!space.tabs.length) continue;
    if (sidebar.isOpen(space)) {
      rows.push(...space.tabs.flatMap(sessionRows).map(row => ({ ...row, space })));
    } else rows.push(spaceStop(space));
  }
  for (const space of shells) {
    const entries = space.active ? space.tabs.flatMap(sessionRows) : [];
    if (entries.length > 1) rows.push(...entries.map(row => ({ ...row, space })));
    else rows.push(spaceStop(space));
  }
  const next = step(rows, direction);
  if (!next) {
    const active = tree.spaces.find(s => s.active);
    if (active && (active.terminalOnly ? !sidebar.shellsOpen : !sidebar.isOpen(active))) {
      sidebar.reveal(active, cx);
    }
    return;
  }
  sidebar.reveal(next.space, cx);
  invokeTarget(next.target);
}

export async function handleToolbarCommand(command, tree, hidden, rail) {
  if (command === "next-wait") {
    invokeTarget((step(tree.waiting, 1) ?? tree.waiting[0])?.target);
    return;
  }
  if (command === "row-down" || command === "row-up") {
    // A hidden tree has no drawn rows. The narrow rail has one stop per Space.
    if (hidden || rail) invokeTarget(step(tree.spaces.map(spaceStop), command === "row-down" ? 1 : -1)?.target);
    return;
  }
  if (!["tab-left", "tab-right", "terminal-left", "terminal-right"].includes(command)) return;
  const space = tree.spaces.find(s => s.active);
  if (!space) return;
  const direction = command.endsWith("right") ? 1 : -1;
  if (space.tabs.length > 1) {
    invokeTarget(step(space.tabs, direction)?.target);
  } else if (command.startsWith("terminal-")) {
    const focus = focused();
    const address = focus?.shown || focus?.terminal;
    if (!address || focus.space !== space.id) return;
    try {
      const res = await hc(["keys", address, direction < 0 ? "ctrl+a" : "ctrl+e"]);
      if (res.code !== 0) notify({ title: "终端光标移动失败", body: res.stderr, level: "error" });
    } catch (error) {
      notify({ title: "终端光标移动失败", body: String(error), level: "error" });
    }
  }
}
