import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { buildTree } from "../mods/worktree-sidebar/model.js";

let calls = [];
globalThis.captureWorktreeNavigation = (command, args) => calls.push([command, args]);
const hooks = registerHooks({ resolve(name, context, next) {
  if (name !== "herdr") return next(name, context);
  return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(
    "export const run = globalThis.captureWorktreeNavigation; export let focused, hc, notify, openOverlay, spaces;"
  ) };
} });
const { handleSidebarCommand, handleToolbarCommand } = await import("../mods/worktree-sidebar/navigation.js");
hooks.deregister();

const shell = { key: "shell", name: "Shell", shell: true };
const agent = { key: "codex", name: "Codex", agent: true };
function snapshot(selected) {
  const groups = [
    ["agent", [["split", agent, shell], ["other", agent]]],
    ["folded", [["busy", agent]]],
    ["single", [["single-tab", shell]]],
    ["multi", [["shell-split", shell, shell]]],
  ];
  const panes = [], spaces = [];
  for (const [id, tabs] of groups) {
    const entries = tabs.map(([tabId, ...programs]) => {
      const inside = programs.map((program, i) => ({
        pane: tabId + "-" + i, terminal: "t-" + tabId + "-" + i, tab: tabId,
        program, status: program.agent ? "blocked" : null,
      }));
      panes.push(...inside);
      return { id: tabId, active: inside.some(p => p.pane === selected) };
    });
    spaces.push({ id, name: id, active: entries.some(t => t.active), tabs: entries });
  }
  return buildTree({ spaces, panes, focused: { pane: selected } });
}

function pick(selected, direction, options = {}) {
  calls = [];
  handleSidebarCommand(direction, snapshot(selected), {
    waitOnly: false, shellsOpen: true,
    isOpen: s => s.id === "agent",
    reveal() {}, ...options,
  }, {});
  return calls;
}

test("visible row navigation steps through splits, collapsed spaces and shell-only entries", () => {
  assert.deepEqual(pick("split-0", "row-down"), [["pane.focus", { pane: "split-1" }]]);
  assert.deepEqual(pick("split-1", "row-down"), [["tab.select", { id: "other" }]]);
  assert.deepEqual(pick("other-0", "row-down"), [["space.select", { id: "folded" }]]);
  assert.deepEqual(pick("busy-0", "row-down"), [["space.select", { id: "single" }]]);
  assert.deepEqual(pick("single-tab-0", "row-down"), [["space.select", { id: "multi" }]]);
  // The active multi-pane shell Space has its children visible regardless of disclosure.
  assert.deepEqual(pick("shell-split-0", "row-down"), [["pane.focus", { pane: "shell-split-1" }]]);
  assert.deepEqual(pick("shell-split-1", "row-down"), [["pane.focus", { pane: "split-0" }]]);
  assert.deepEqual(pick("busy-0", "row-down", { shellsOpen: false }), [["pane.focus", { pane: "split-0" }]]);
});

test("waiting rows ignore space folding and horizontal navigation stays tab-based", async () => {
  assert.deepEqual(pick("split-0", "row-up", { waitOnly: true, isOpen: () => false }),
    [["pane.focus", { pane: "busy-0" }]]);
  assert.deepEqual(pick("busy-0", "row-down", { waitOnly: true, isOpen: () => false }),
    [["pane.focus", { pane: "split-0" }]]);
  calls = [];
  await handleToolbarCommand("tab-right", snapshot("split-0"), false, false);
  assert.deepEqual(calls, [["tab.select", { id: "other" }]]);
});
