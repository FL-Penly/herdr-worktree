import { notify, openOverlay, run, spaces } from "herdr";

export function invokeTarget(target) {
  if (target) run(target.command, target.args);
}

export function openLauncher(spaceId) {
  const all = spaces();
  const space = spaceId == null ? all.find(s => s.active) : all.find(s => s.id === spaceId);
  if (!space) {
    notify({ title: spaceId == null ? "请先创建 Space" : "目标 Space 已关闭" });
    return;
  }
  openOverlay({
    mod: "worktree-launcher", kind: "dialog", width: 440, height: 340,
    props: { space: space.id },
  });
}
