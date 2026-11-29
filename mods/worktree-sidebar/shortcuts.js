// The terminal's shipped cmd-left/right bindings are deeper than a layout
// binding in keys.json. Register at the same terminal depth in this layout.
export function worktreeBindings() {
  const layout = "(layout == herdr-worktree)";
  const guard = "!Input && !Overlay";
  const base = `((${layout} && !Mod && !Terminal) || (${layout} > (mod == worktree-sidebar))) && ${guard}`;
  const terminal = `(${layout} > Terminal) && ${guard}`;
  const navigation = [base, terminal].flatMap((context, i) =>
    Object.entries({
      up: "row-up", down: "row-down",
      left: i ? "terminal-left" : "tab-left",
      right: i ? "terminal-right" : "tab-right",
    }).map(([key, command]) => ({ keystroke: "cmd-" + key, action: "worktree-sidebar." + command, context }))
  );
  const renameContext = `${layout} && ${guard}`;
  return [
    ...navigation,
    { keystroke: "cmd-r", action: "tab.rename", context: renameContext },
    { keystroke: "cmd-shift-r", action: "space.rename", context: renameContext },
  ];
}
