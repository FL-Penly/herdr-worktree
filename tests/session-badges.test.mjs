import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { buildTree } from "../mods/worktree-sidebar/model.js";

const id = "12345678-abcd-1234-abcd-123456789abc";
const t = (address, pid) => ({ address, state: "live", program: { key: "codex", agent: true }, created_ms: 100,
  foreground: { pid, argv: ["codex", "resume", "--remote", "unix:///tmp/app.sock", id], cwd: "/a/demo" } });
let rows = [], calls = [], broadcasts = [];
globalThis.badgesHost = {
  shared: () => null, machines: () => [{ name: null, layout: "ready" }, { name: "box", layout: "ready" }],
  terminals: () => rows, window: () => ({ visible: true }), appHome: () => "/test",
  readTextFile: async () => "probe", run: command => broadcasts.push(command),
  exec: async (command, args, { on }) => {
    const batch = JSON.parse(args[2]);
    calls.push({ on, ids: batch.map(t => t.address) });
    return { code: 0, stdout: JSON.stringify(Object.fromEntries(batch.map(t => [t.address, {
      data: { goal: "active", tokens: 500000, source: "compact", bg: 3 }, cursor: {},
    }]))) };
  },
};
const hook = registerHooks({ resolve(name, context, next) {
  if (name !== "herdr") return next(name, context);
  return { shortCircuit: true, url: "data:text/javascript,export const {shared,setShared,run,spaces,machines,appHome,exec,readTextFile,terminals,window}=globalThis.badgesHost" };
} });
const { BadgeSampler, badgeTerminals, badgeTarget } = await import("../mods/worktree-sidebar/session-badges.js");
hook.deregister();

test("batch once per host; project exact session facts onto the tab, split and waiting models", async () => {
  const sampler = new BadgeSampler(), jobs = [];
  rows = [t("t1", 10), t("box/t1", 10), t("box/t2", 11)];
  sampler.poll({ spawn: f => jobs.push(f({ notify() {} })) });
  await Promise.all(jobs);
  assert.deepEqual(calls, [{ on: null, ids: ["t1"] }, { on: "box", ids: ["box/t1", "box/t2"] }]);
  const tree = buildTree({ terminals: badgeTerminals(), spaces: [{ id: "s", name: "sample", tabs: [{ id: "one" }, { id: "two" }] }],
    panes: rows.map((r, i) => ({ tab: i ? "two" : "one", pane: "p" + i, terminal: r.address, status: "blocked" })) });
  for (const row of [...tree.spaces[0].tabs, ...tree.spaces[0].tabs[1].panes, ...tree.waiting])
    assert.deepEqual([row.goal, row.context, row.bg], ["active", "500K", 3]);
  rows[0].foreground.pid++;
  assert.equal(badgeTerminals()[0].worktreeBadges, undefined);
  sampler.close();
  assert.ok(badgeTerminals().every(t => !t.worktreeBadges));
});

test("bind only resume arguments, and keep shell sessions out", () => {
  const term = t("t1", 1);
  assert.equal(badgeTarget(term).session, id);
  term.foreground.argv = ["codex", "explain", id];
  assert.equal(badgeTarget(term).session, undefined);
  term.program.key = "shell";
  assert.equal(badgeTarget(term), null);
});
