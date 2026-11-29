// All associations use the app's already machine-qualified IDs.
const priority = { idle: 0, working: 1, done: 2, blocked: 3 };

function statusOf(word) {
  if (word === "error") return "blocked";
  return Object.hasOwn(priority, word) ? word : "idle";
}

function highest(status, rows) {
  for (const row of rows) {
    if (priority[row.status] > priority[status]) status = row.status;
  }
  return status;
}

function groupBy(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row[key])) groups.set(row[key], []);
    groups.get(row[key]).push(row);
  }
  return groups;
}

function agentTitle(title, address, program) {
  // Like the shipped Agents list, preserve opening brackets and emoji in task names.
  const clean = (title || "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}~/\\])+/u, "").trim();
  if (!clean || clean === address || /^[~/\\]|^[A-Za-z]:[\\/]/.test(clean) || /^\S+@\S+$/.test(clean)) return null;
  return [program?.name, program?.key].some(name => name?.toLowerCase() === clean.toLowerCase()) ? null : clean;
}

function badges(terminal) {
  const live = terminal?.worktreeBadges;
  const labels = terminal?.labels;
  const context = String(labels?.lens_ctx ?? "").trim();
  const bg = String(labels?.lens_bg ?? "").trim();
  // Lens values are optional explicit reports. A child terminal is not a measure
  // of, for example, the background jobs running inside a Codex session.
  return {
    goal: live && Object.hasOwn(live, "goal") ? live.goal : (["goal", "paused"].includes(labels?.lens_goal) ? (labels.lens_goal === "goal" ? "active" : "paused") : null),
    source: live?.source ?? "window",
    context: live?.tokens > 0 ? (live.tokens >= 1000 ? Math.round(live.tokens / 1000) + "K" : String(live.tokens)) : /^\d+(\.\d+)?[km]?$/i.test(context) ? context : null,
    bg: Number.isSafeInteger(live?.bg) ? live.bg : /^\d+$/.test(bg) && Number.isSafeInteger(Number(bg)) ? Number(bg) : null,
  };
}

function paneRow(pane, agent, terminal, focused) {
  const address = pane.terminal;
  const program = agent?.program ?? pane.program ?? terminal?.program ?? null;
  const isAgent = Boolean(agent || program?.agent || pane.status);
  const cwdName = program?.shell && pane.cwd?.split(/[\\/]/).filter(Boolean).pop();
  const title = isAgent && agentTitle(pane.title || agent?.title, address, program);
  return {
    id: pane.pane, address, program, isAgent,
    name: pane.name || agent?.pane_name || title || pane.mod || cwdName || program?.name || "终端",
    status: statusOf(agent?.status ?? pane.status),
    active: focused ? (focused.shown ? focused.shown === address : focused.pane === pane.pane || Boolean(address && address === focused.terminal)) : Boolean(pane.focused),
    target: { command: "pane.focus", args: { pane: pane.pane } },
    ...badges(terminal),
  };
}

// Descendants without a pane belong to their nearest ancestor with one. A kept
// child appears under its own tab, even when that tab lives in another space.
function looseDescendants(address, children, visited) {
  const result = [];
  const stack = [...(children.get(address) ?? [])].reverse();
  while (stack.length) {
    const child = stack.pop();
    if (visited.has(child.address)) continue;
    visited.add(child.address);
    result.push(child);
    const next = children.get(child.address) ?? [];
    for (let i = next.length - 1; i >= 0; i--) stack.push(next[i]);
  }
  return result;
}

function childRow(child, focused) {
  const address = child.address;
  const program = child.program ?? null;
  // An unkept child reports completion to its parent. Only the app knows
  // whether a terminal with a pane has an unseen completion.
  const status = child.status === "done" ? "idle" : statusOf(child.status);
  return {
    id: address, address, program, status, isAgent: Boolean(program?.agent || child.status),
    name: child.name || agentTitle(child.title, address, program) || child.template || program?.name || address,
    active: (focused?.shown || focused?.terminal) === address,
    target: { command: "terminal.peek", args: { terminal: address } },
    ...badges(child),
  };
}

/** A single pane keeps native Tab selection. Split rows address their own panes directly. */
export function sessionRows(tab) {
  if (tab.panes.length < 2) return [{ ...tab, tabId: tab.id, under: false }];
  const selected = tab.panes.find(pane => pane.id === tab.focusedPane)
    ?? tab.panes.find(pane => pane.active)
    ?? tab.panes[0];
  return tab.panes.map((pane, index) => ({
    ...pane, tabId: tab.id, under: index > 0,
    name: index === 0 && tab.explicitName ? tab.explicitName : pane.name,
    active: tab.active && pane === selected,
  }));
}

/** Derive the sidebar from one set of native snapshots without changing focus or seen state. */
export function buildTree({ spaces = [], panes = [], agents = [], terminals = [], focused = null }) {
  const byTab = groupBy(panes, "tab");
  const byPane = new Map(agents.map(agent => [agent.pane, agent]));
  const byAddress = new Map(terminals.map(terminal => [terminal.address, terminal]));
  const children = groupBy(terminals.filter(t => t.parent && t.address && t.state === "live"), "parent");
  const visited = new Set(panes.map(pane => pane.terminal).filter(Boolean));
  const waiting = [];

  // Several unnamed home-directory Spaces are all displayed as "~" by Herdr.
  // Use the same one-based indices as the native Space picker to tell them apart.
  const nameCounts = new Map();
  for (const space of spaces) {
    const nameKey = JSON.stringify([space.machine ?? null, space.name]);
    nameCounts.set(nameKey, (nameCounts.get(nameKey) ?? 0) + 1);
  }
  const tree = spaces.map((space, index) => {
    const tabs = space.tabs.map(tab => {
      const rows = (byTab.get(tab.id) ?? []).map(pane =>
        paneRow(pane, byPane.get(pane.pane), byAddress.get(pane.terminal), focused));
      const lead = rows.find(row => row.isAgent) ?? rows.find(row => row.active) ?? rows[0];
      const explicitName = tab.named && tab.name !== lead?.program?.name ? tab.name : null;
      const name = explicitName || lead?.name || tab.name || "终端";
      const target = { command: "tab.select", args: { id: tab.id } };
      const all = [];
      for (const row of rows) {
        all.push(row);
        if (row.address) {
          for (const child of looseDescendants(row.address, children, visited)) all.push(childRow(child, focused));
        }
      }
      const status = highest(statusOf(tab.status), all);
      const blocked = all.filter(row => row.status === "blocked");
      // The aggregate can arrive before the individual pane snapshot.
      if (!blocked.length && status === "blocked") blocked.push({
        id: tab.id, address: null, name, program: lead?.program ?? null, status,
        active: space.active && tab.active, target,
      });
      for (const row of blocked) {
        const label = rows.length === 1 && row === lead ? name : row.name;
        waiting.push({ ...row, name: label, spaceId: space.id, spaceName: space.name, tabId: tab.id });
      }
      return {
        id: tab.id, name, explicitName, focusedPane: focused?.pane, program: lead?.program ?? null, active: space.active && tab.active,
        status, isAgent: Boolean(tab.status || all.some(row => row.isAgent)), panes: rows, target,
        goal: lead?.goal, source: lead?.source, context: lead?.context ?? null, bg: lead?.bg ?? null,
      };
    });
    const terminalOnly = tabs.length > 0 && tabs.every(tab => !tab.isAgent && tab.panes.length > 0 &&
      tab.panes.every(pane => pane.address && pane.program?.shell));
    const nameKey = JSON.stringify([space.machine ?? null, space.name]);
    const displayName = nameCounts.get(nameKey) > 1 ? space.name + " · " + (space.index || index + 1) : space.name;
    return {
      id: space.id, name: space.name, displayName, machine: space.machine ?? null, active: space.active,
      status: highest(statusOf(space.status), tabs), terminalOnly, tabs,
    };
  });
  return { spaces: tree, waiting };
}
