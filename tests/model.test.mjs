import test from "node:test";
import assert from "node:assert/strict";
import { buildTree, sessionRows } from "../mods/worktree-sidebar/model.js";

const shell = { key: "shell", name: "zsh", shell: true, agent: false };
const codex = { key: "codex", name: "Codex", shell: false, agent: true };
const vim = { key: "nvim", name: "Neovim", shell: false, agent: false };
const tab = (id, extra) => ({ id, name: "1", active: true, named: false, status: null, ...extra });
const space = (id, tabs, extra) => ({ id, tabs, name: "workspace", active: false, ...extra });
const pane = (id, tab, program, extra) => ({ pane: id, tab, terminal: "term-" + id, program, ...extra });
const child = (address, parent, status, extra) => ({ address, parent, status, state: "live", program: codex, ...extra });

test("the selected tab is global and similarly named local and remote spaces stay separate", () => {
  const tree = buildTree({
    spaces: [space("s", [tab("tab")], { active: true }), space("box/s", [tab("box/tab")], { machine: "box" })],
    panes: [
      pane("p", "tab", shell, { cwd: "/home/dev/scratch" }),
      pane("box/p", "box/tab", codex, { terminal: "box/t", title: "✦ [api] 合并" }),
    ],
    agents: [{ pane: "box/p", address: "box/t", status: "blocked", program: codex }],
  });
  const [local, remote] = tree.spaces;
  assert.deepEqual([local.terminalOnly, remote.terminalOnly], [true, false]);
  assert.deepEqual([local.tabs[0].active, remote.tabs[0].active], [true, false]);
  assert.equal(local.tabs[0].name, "scratch");
  assert.equal(remote.tabs[0].name, "[api] 合并");
  assert.deepEqual(remote.tabs[0].target, { command: "tab.select", args: { id: "box/tab" } });
  assert.equal(tree.waiting.length, 1);
  assert.equal(tree.waiting[0].spaceId, "box/s");
  assert.deepEqual(tree.waiting[0].target, { command: "pane.focus", args: { pane: "box/p" } });
});

test("each blocked split pane is addressable and unread completion does not need input", () => {
  const tree = buildTree({
    spaces: [space("s", [tab("tab", { named: true, name: "发布" })], { active: true })],
    panes: [
      pane("p1", "tab", codex, { title: "检查", status: "done" }),
      pane("p2", "tab", codex, { title: "✋ 请求确认", status: "blocked" }),
      pane("p3", "tab", codex, { name: "QA", status: "blocked" }),
      pane("p4", "tab", shell),
    ],
    focused: { pane: "p3", terminal: "term-p3", agent: "term-p2" },
  });
  const row = tree.spaces[0].tabs[0];
  assert.equal(row.name, "发布");
  assert.equal(row.status, "blocked");
  assert.deepEqual(tree.waiting.map(w => [w.name, w.active, w.target.args.pane]), [
    ["请求确认", false, "p2"], ["QA", true, "p3"],
  ]);
});

test("live nested helpers attach only to their nearest pane, ignoring stale and cyclic records", () => {
  const tree = buildTree({
    spaces: [space("a", [tab("ta")]), space("b", [tab("tb")])],
    panes: [
      pane("p1", "ta", codex, { terminal: "root", status: "working" }),
      pane("p2", "tb", codex, { terminal: "kept", status: "done" }),
    ],
    terminals: [
      child("root", "one", "working"), child("one", "root", "done"),
      child("two", "one", "error", { name: "批准测试" }), child("kept", "root", "blocked"),
      child("three", "kept", "blocked"), child("zombie", "root", "blocked", { state: "dead" }),
      child("orphan", "missing", "blocked"),
    ],
    focused: { pane: "p1", shown: "two", terminal: "root" },
  });
  assert.deepEqual(tree.waiting.map(w => [w.spaceId, w.id, w.active]), [["a", "two", true], ["b", "three", false]]);
  assert.deepEqual(tree.waiting[0].target, { command: "terminal.peek", args: { terminal: "two" } });
  assert.equal(tree.spaces[0].tabs[0].panes[0].active, false);
  assert.equal(tree.spaces[1].tabs[0].panes[0].status, "done");
});

test("terminal-only group includes shell spaces and keeps mods, other TUIs, mixed or loading tabs in the tree", () => {
  const labels = ["shell", "mod", "vim", "mixed", "loading"];
  const tree = buildTree({
    spaces: labels.map(s => space(s, [tab(s + "-tab")])),
    panes: [
      pane("sh", "shell-tab", shell), { pane: "p", tab: "mod-tab", terminal: null, mod: "viewer" },
      pane("v", "vim-tab", vim), pane("m", "mixed-tab", shell), pane("a", "mixed-tab", codex),
    ],
  });
  assert.deepEqual(tree.spaces.map(s => s.terminalOnly), [true, false, false, false, false]);
  assert.equal(tree.spaces[1].tabs[0].name, "viewer");
  assert.equal(tree.spaces[2].tabs[0].name, "Neovim");
  assert.equal(tree.spaces[3].tabs[0].program.key, "codex");
  assert.equal(tree.spaces[4].tabs.length, 1);
});

test("agent labels preserve meaningful names and only display real, valid context or job reports", () => {
  const records = [
    ["a", "Codex", "[ ! ] ❤️ 修复", "❤️ 修复"], ["b", "我的任务", "✦ 另一个标题", "我的任务"],
    ["c", "Codex", "✦ ~/local/task", "Codex"], ["d", "Codex", "u@dev:/srv", "Codex"],
    ["e", "Codex", "C:\\src", "Codex"], ["f", "Codex", "term-pf", "Codex"],
  ];
  const tree = buildTree({
    spaces: [space("s", records.map(([id, name]) => tab(id, { name, named: true })))],
    panes: records.map(([id, , title]) => pane("p" + id, id, codex, { title })),
    terminals: [
      { address: "term-pa", labels: { lens_ctx: "828k", lens_bg: "2" } },
      { address: "term-pb", labels: { lens_ctx: "broken", lens_bg: "-3" } },
    ],
  });
  assert.deepEqual(tree.spaces[0].tabs.map(t => t.name), records.map(r => r[3]));
  assert.deepEqual(tree.spaces[0].tabs.map(t => [t.context, t.bg]), [["828k", 2], ...Array(5).fill([null, null])]);
});

test("duplicate Space names on the same machine show native Space indices; identities stay unchanged", () => {
  const sample = [
    space("a", [], { name: "~", index: 2 }),
    space("b", [], { name: "~", index: 4 }),
    space("box/a", [], { name: "~", machine: "box", index: 3 }),
  ];
  const tree = buildTree({ spaces: sample });
  assert.deepEqual(tree.spaces.map(s => [s.id, s.name, s.displayName]), [
    ["a", "~", "~ · 2"], ["b", "~", "~ · 4"], ["box/a", "~", "~"],
  ]);
});

test("split tabs have one focusable row per pane, including the head and mod panes", () => {
  const tree = buildTree({
    spaces: [space("box/s", [tab("box/tab", { named: true, name: "发布日志" })], { active: true })],
    panes: [
      pane("box/p1", "box/tab", shell, { terminal: "box/t1", cwd: "/src" }),
      pane("box/p2", "box/tab", codex, { terminal: "box/t2", name: "构建", status: "working" }),
      { pane: "box/p3", tab: "box/tab", mod: "files", terminal: null },
    ],
    focused: { pane: "box/p3", terminal: null },
    terminals: [{ address: "box/t2", labels: { lens_ctx: "400k" } }],
  });
  assert.deepEqual(sessionRows(tree.spaces[0].tabs[0]).map(row => [
    row.id, row.tabId, row.under, row.name, row.active, row.target, row.context,
  ]), [
    ["box/p1", "box/tab", false, "发布日志", false, { command: "pane.focus", args: { pane: "box/p1" } }, null],
    ["box/p2", "box/tab", true, "构建", false, { command: "pane.focus", args: { pane: "box/p2" } }, "400k"],
    ["box/p3", "box/tab", true, "files", true, { command: "pane.focus", args: { pane: "box/p3" } }, null],
  ]);
});

test("single-pane and loading tabs retain native tab activation and aggregate status", () => {
  const tree = buildTree({
    spaces: [space("s", [tab("one"), tab("pending", { active: false })], { active: true })],
    panes: [pane("p1", "one", codex, { terminal: "t1" })],
    terminals: [child("t2", "t1", "blocked")],
    focused: { pane: "p1", shown: "t2" },
  });
  assert.deepEqual(tree.spaces[0].tabs.flatMap(sessionRows).map(row => [
    row.id, row.active, row.under, row.status, row.target,
  ]), [
    ["one", true, false, "blocked", { command: "tab.select", args: { id: "one" } }],
    ["pending", false, false, "idle", { command: "tab.select", args: { id: "pending" } }],
  ]);
  assert.deepEqual(tree.waiting[0].target, { command: "terminal.peek", args: { terminal: "t2" } });
});
