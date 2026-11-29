import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Exercise the real mod entry points with two machines, without starting a PTY.
const local = { id: "sp1", machine: null, active: true };
const remote = { id: "box/sp1", machine: "box", active: false };
const codex = { key: "codex", installed: true, run: ["my-codex", "--profile", "dev"] };
let listed, overlay, runs, probes;
const input = { text: "", value() { return this.text; }, focus() {}, on() {} };
globalThis.launcherTestHost = {
  View: class {}, InputState: { new: () => input }, ScrollHandle: { new: () => ({}) },
  spaces: () => listed,
  openOverlay: spec => { overlay = spec.props; },
  closeOverlay: () => {}, props: () => overlay,
  knownAgents: async ({ on }) => { probes.push(on); return [codex, { key: "missing", installed: false }]; },
  run: (command, args) => runs.push({ command, args }),
};
const packages = {
  herdr: "closeOverlay,knownAgents,props,run,spaces,theme,notify,openOverlay",
  "gpui-kit": "View,div,image,svg",
  "gpui-base": "h_flex,v_flex,Input,InputState,ScrollHandle",
};
const hooks = registerHooks({ resolve(name, context, next) {
  if (!Object.hasOwn(packages, name)) return next(name, context);
  const source = "export const {" + packages[name] + "} = globalThis.launcherTestHost";
  return { url: "data:text/javascript," + encodeURIComponent(source), shortCircuit: true };
} });
const { openLauncher } = await import("../mods/worktree-sidebar/actions.js");
const { default: Launcher } = await import("../mods/worktree-launcher/main.js");
hooks.deregister();

async function open(id) {
  listed = [local, remote];
  runs = [];
  probes = [];
  input.text = "";
  openLauncher(id);
  const view = new Launcher();
  let probe;
  const cx = { focus_handle() {}, notify() {}, spawn(f) { probe = f(this); } };
  view.init({}, cx);
  await probe;
  return view;
}

test("launch in the clicked Space using that machine's installed argv, even while another Space is active", async () => {
  const view = await open(remote.id);
  assert.deepEqual(probes, ["box"]);
  assert.deepEqual(view.choices.map(c => c.key), ["shell", "codex"]);
  input.text = "  审查  ";
  view.launch(codex);
  view.launch(codex);
  assert.deepEqual(runs, [{ command: "tab.new", args: { space: remote.id, name: "审查", argv: codex.run } }]);
});

test("closing the destination cannot redirect a launch into the active Space", async () => {
  const view = await open(remote.id);
  listed = [local];
  view.launch(codex);
  assert.deepEqual(runs, []);
});

test("an unnamed shell uses the selected Space and Herdr's configured shell", async () => {
  const view = await open();
  view.launch(view.choices[0]);
  assert.deepEqual(probes, [null]);
  assert.deepEqual(runs, [{ command: "tab.new", args: { space: local.id } }]);
});
