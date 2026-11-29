import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const spaces = [
  { id: "s1", machine: null, active: true }, { id: "r1", machine: "devbox" }, { id: "r2", machine: "devbox" },
];
const hosts = [
  { name: null, layout: "ready" }, { name: "devbox", layout: "ready" },
  { name: "empty", layout: "ready" }, { name: "away", layout: "unavailable" },
];
const waiting = spaces.map(s => ({ spaceId: s.id }));
const tree = { spaces, waiting };
const data = new Map();
let value, commands;
globalThis.localStorage = { setItem: (k, v) => data.set(k, v), getItem: k => data.get(k) ?? null };
function element() {
  const node = new Proxy({ kids: [], child(v) { this.kids.push(v); return this; },
    children(list) { this.kids.push(...list); return this; }, when(ok, f) { return ok ? f(this) : this; },
    anchor(v) { this.corner = v; return this; }, trigger(v) { this.button = v; return this; },
    on_open_change(f) { this.toggle = f; return this; }, content(v) { return this.child(v); },
    on_key_down(f) { this.press = f; return this; }, w(v) { this.width = v; return this; },
    id(v) { this.key = v; return this; }, on_click(f) { this.click = f; return this; },
  }, { get: (obj, prop) => obj[prop] ?? (() => node) });
  return node;
}
globalThis.filterHost = {
  div: element, svg: element, h_flex: element, v_flex: element,
  Popover: { new: element }, ScrollHandle: { new: () => ({ scroll_to_item() {} }) }, window: () => ({ platform: "macos" }),
  theme: () => ({ chrome: "#292b37" }), closeOverlay() {},
  shared: () => value, setShared: (_key, v) => { value = v; },
  run: (...args) => commands.push(args), machines: () => hosts, spaces: () => spaces,
};
const hooks = registerHooks({ resolve(name, cx, next) {
  const names = { herdr: "shared,setShared,run,machines,spaces,closeOverlay,openOverlay,theme,window",
    "gpui-kit": "div,svg,image", "gpui-base": "v_flex,h_flex,Popover,ScrollHandle" }[name];
  if (!names) return next(name, cx);
  return { shortCircuit: true, url: "data:text/javascript,export const {" + names + "}=globalThis.filterHost" };
} });
const { selectDevice, rememberSpace, filteredTree } = await import("../mods/worktree-sidebar/device-filter.js");
const { DevicePicker } = await import("../mods/worktree-sidebar/device-picker.js");
hooks.deregister();

test("Local and all are distinct; selecting all keeps the active terminal", () => {
  commands = [];
  selectDevice(null);
  assert.deepEqual(filteredTree(tree), { spaces: [spaces[0]], waiting: [waiting[0]] });
  selectDevice(undefined);
  assert.equal(filteredTree(tree), tree);
  assert.deepEqual(commands, []);
});

test("device switch selects its last available space, using only matching waiting rows", () => {
  commands = [];
  rememberSpace(spaces[2]);
  selectDevice("devbox");
  assert.deepEqual(commands, [["space.select", { id: "r2" }]]);
  assert.deepEqual(filteredTree(tree), { spaces: spaces.slice(1), waiting: waiting.slice(1) });
  rememberSpace({ machine: "devbox", id: "deleted" });
  selectDevice("devbox");
  assert.deepEqual(commands.at(-1), ["space.select", { id: "r1" }]);
});

test("offline and empty devices stay selectable without opening or selecting an unrelated space", () => {
  commands = [];
  for (const name of ["empty", "away"]) {
    selectDevice(name);
    assert.equal(value.machine, name);
    assert.deepEqual(filteredTree(tree), { spaces: [], waiting: [] });
  }
  selectDevice("removed");
  assert.equal(value.machine, "away");
  assert.deepEqual(commands, []);
});

test("clicking through the actual device popup scopes the tree and can return to all", () => {
  value = null; commands = [];
  function find(list, match) {
    for (const item of list) {
      if (typeof item !== "object" || !item) continue;
      if (match(item)) return item;
      const child = find(item.kids, match);
      if (child) return child;
    }
  }
  const cx = { focus_handle: () => ({}), notify() {} };
  const menu = new DevicePicker(cx);
  const button = element();
  const anchored = () => menu.anchor(button, 252);
  assert.equal(anchored().button, button);
  assert.equal(anchored().corner, "bottom_left");
  assert.deepEqual(anchored().kids, []);
  const open = () => anchored().toggle(true, cx);
  const rows = () => find(anchored().kids, item => item.key === "device-list").kids;
  rememberSpace(spaces[2]);
  open();
  assert.equal(anchored().kids[0].width, 252);
  rows().find(row => find(row.kids, item => item.kids.includes("devbox"))).click({}, cx);
  assert.equal(menu.open, false);
  assert.deepEqual(commands, [["space.select", { id: "r2" }]]);
  assert.deepEqual(filteredTree(tree).spaces, spaces.slice(1));
  open();
  rows()[0].click({}, cx);
  assert.equal(filteredTree(tree), tree);
  open();
  anchored().kids[0].press({ key: "escape" }, cx);
  assert.deepEqual(anchored().kids, []);
});
