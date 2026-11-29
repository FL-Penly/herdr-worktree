import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

let listed, live, popup, clipboard, toast, commands;
const local = { pane: "p1", tab: "local-tab", terminal: "t1", focused: true };
const shell = { pane: "devbox/p1", tab: "devbox/tab1", terminal: "devbox/t1" };
const agent = { pane: "devbox/p2", tab: shell.tab, terminal: "devbox/t2" };
const cx = { focus_handle: () => ({ focus() {} }), write_to_clipboard: s => { clipboard = s; } };
globalThis.menuHost = {
  panes: () => listed, terminals: () => live, agents: () => [],
  spaces: () => [{ id: "remote", tabs: [{ id: shell.tab }] }, { id: "local", tabs: [{ id: local.tab }] }],
  openOverlay(spec) { popup = spec; }, closeOverlay() {},
  notify(note) { toast = note.title; }, run(...args) { commands.push(args); },
};
const packages = { herdr: "panes,terminals,agents,spaces,openOverlay,closeOverlay,notify,run,theme",
  "gpui-kit": "div", "gpui-base": "v_flex,h_flex" };
const hook = registerHooks({ resolve(name, context, next) {
  if (!(name in packages)) return next(name, context);
  return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(
    "export const {" + packages[name] + "} = globalThis.menuHost") };
} });
const { TargetMenu, openTargetMenu } = await import("../mods/worktree-sidebar/target-menu.js");
hook.deregister();

function open(options) {
  clipboard = toast = null; commands = [];
  listed = [local, shell, { ...agent, focused: !options }];
  live = [{ address: shell.terminal, state: "live", program: { shell: true } },
    { address: agent.terminal, state: "live", program: { agent: true } }];
  openTargetMenu(shell.tab, "remote", options);
  const menu = new TargetMenu();
  menu.init(popup.props, cx);
  return menu;
}

test("copy and dispatch use the same host-local ID for the originally targeted terminal", () => {
  const menu = open();
  assert.ok(menu.items.some(it => it[1] === "dispatch"));
  listed = [local, { ...shell, focused: true }, agent];
  menu.choose("terminal-id", cx);
  assert.equal(clipboard, "t2");
  menu.choose("dispatch", cx);
  for (const prefix of ["get --", "send --if idle --wait --timeout 600 --", "read --lines 80 --"]) {
    assert.ok(clipboard.includes("hc " + prefix + " 't2'"));
  }
  assert.deepEqual(commands, []);
});

test("right-clicked split and native menu target stay pinned even on an inactive tab", () => {
  const menu = open({ pane: shell.pane, paneMenu: true });
  assert.ok(!menu.items.some(it => it[1] === "dispatch"));
  menu.choose("terminal-id", cx);
  assert.equal(clipboard, "t1");
  menu.choose("pane-menu", cx);
  assert.deepEqual(popup.props.target, { pane: shell.pane, terminal: shell.terminal });
});

test("replaced agent or closed pane cannot redirect a clipboard action", () => {
  const menu = open({ pane: agent.pane });
  listed = [local, shell, { ...agent, terminal: "devbox/t3" }];
  menu.choose("dispatch", cx);
  assert.equal(clipboard, null);
  assert.ok(toast);
  listed = [local];
  menu.choose("terminal-id", cx);
  assert.equal(clipboard, null);
  assert.deepEqual(commands, []);
});

test("a background child exposes its own terminal ID", () => {
  const menu = open({ child: agent.terminal });
  assert.deepEqual(menu.items[0], ["复制终端 ID", "terminal-id"]);
  menu.choose("terminal-id", cx);
  assert.equal(clipboard, "t2");
  menu.choose("dispatch", cx);
  assert.ok(clipboard.includes("'t2'"));
  menu.choose("tab.rename", cx);
  assert.deepEqual(commands, [["tab.rename", { id: shell.tab }]]);
});

test("local terminals keep their ID; a same-ID terminal on another machine cannot validate a stale target", () => {
  const remote = open({ pane: shell.pane });
  live = [{ address: local.terminal, state: "live", program: { agent: true } }];
  remote.choose("terminal-id", cx);
  assert.equal(clipboard, null);
  openTargetMenu(local.tab, "local");
  const menu = new TargetMenu();
  menu.init(popup.props, cx);
  menu.choose("terminal-id", cx);
  assert.equal(clipboard, "t1");
});

test("a mod pane without a terminal has no clipboard actions", () => {
  open();
  listed = [{ ...shell, terminal: null }];
  openTargetMenu(shell.tab, "remote");
  const menu = new TargetMenu();
  menu.init(popup.props, cx);
  assert.deepEqual(menu.items.map(i => i[1]), ["tab.rename", "tab.new", "tab.close"]);
});
