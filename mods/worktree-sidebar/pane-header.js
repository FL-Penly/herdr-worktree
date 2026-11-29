import { treeTheme, workingIndicator } from "./tree-icons.js";
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, checking, focused, home, layout, nextCommand, panes, run, terminals, theme } from "herdr";

function visibleFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  const children = node.children ?? [];
  if (node.type === "stack") {
    return visibleFrame(children.find(c => !c.hidden && c.id === node.active) ?? children.find(c => !c.hidden));
  }
  for (const child of children) {
    const frame = visibleFrame(child);
    if (frame) return frame;
  }
  return null;
}

function shortFolder(cwd, address) {
  if (!cwd || address?.includes("/")) return cwd || "";
  const base = home();
  if (cwd === base) return "~";
  return cwd.startsWith(base + "/") || cwd.startsWith(base + "\\") ? "~" + cwd.slice(base.length) : cwd;
}

function button(t, pane, icon, label, command, args = {}) {
  return h_flex().id(`pane-${icon}-${pane}`).size(21).flex_none().items_center().justify_center()
    .rounded(4).text_color(t.muted).cursor_pointer().tooltip(label)
    .hover(s => s.bg(t.hover).text_color(t.foreground))
    .on_click((_e, cx) => { cx.stop_propagation(); run(command, { ...args, pane }); })
    .child(svg(`mods/pane/${icon}.svg`).size(14));
}

export class PaneHeader {
  init(pr, cx) {
    this.paneId = pr.pane;
    this.hovered = false;
    // Commands are broadcast to all visible copies, including each pane header.
    if (!checking()) cx.spawn(async () => { for (;;) await nextCommand(); });
  }

  render() {
    const p = panes().find(p => p.pane === this.paneId);
    if (!p) return div();
    const t = theme();
    const focus = focused();
    const swapped = focus?.pane === p.pane && focus.shown && focus.shown !== p.terminal;
    const address = swapped ? focus.shown : p.terminal;
    const shown = swapped ? terminals().find(row => row.address === address) : null;
    const cwd = shortFolder(swapped ? shown?.cwd : p.cwd, address);
    const branch = swapped ? shown?.branch : p.branch;
    // Only Herdr's pane-backed agent status distinguishes unseen completion.
    const agent = swapped ? agents().find(row => row.address === address) : null;
    const status = swapped ? (agent?.status || ({ error: "blocked", blocked: "blocked", working: "working" })[shown?.status]) : p.status;
    const title = p.name || (address ? "终端" : (p.mod || "面板"));
    const path = [cwd, branch].filter(Boolean).join(" · ");
    const bottom = visibleFrame(layout())?.header?.position === "bottom";
    return h_flex().id(`pane-head-${p.pane}`).size_full().min_w(0).px(9).gap(5).items_center()
      .bg(t.background).border_color(t.border).when(bottom, el => el.border_t(1)).when(!bottom, el => el.border_b(1))
      .on_hover((on, cx) => { this.hovered = on; cx.notify(); })
      .on_click(() => run("pane.focus", { pane: p.pane }))
      .child(h_flex().flex_1().min_w(0).items_center().gap(7).overflow_hidden()
        .tooltip([title, address ?? p.pane, path].filter(Boolean).join(" · "))
        .child(svg(`mods/workspace-chrome/${address ? "terminal" : "square"}.svg`).size(15).flex_none().text_color(t.muted))
        .child(div().min_w(0).max_w(120).truncate().font_semibold().text_size(13).text_color(t.foreground).child(title))
        .child(div().min_w(0).max_w(160).truncate().text_size(11.5).text_color(t.muted).child(address ?? p.pane))
        .when(Boolean(path), el => el.child(div().min_w(0).flex_1().truncate().text_size(11.5).text_color(t.dim).child("·  " + path))))
      .when(status === "working", el => el.child(workingIndicator(p.pane, treeTheme(), 12)))
      .when(status === "blocked", el => el.child(h_flex().h(17).px(4).flex_none().rounded(4).items_center()
        .bg(t.blocked + "26").text_color(t.blocked).text_size(10.5).font_semibold().tooltip("等你处理")
        .child(this.hovered ? "!" : "等你处理")))
      .when(status === "done", el => el.child(div().size(7).flex_none().rounded_full().bg(t.done).tooltip("新回复")))
      .when(this.hovered, el => el.child(h_flex().flex_none().gap(1).items_center()
        .child(button(t, p.pane, "split-right", "向右分屏", "pane.split", { direction: "right" }))
        .child(button(t, p.pane, "split-down", "向下分屏", "pane.split", { direction: "down" }))
        .child(button(t, p.pane, p.zoomed ? "unzoom" : "zoom", p.zoomed ? "还原面板" : "放大面板", "pane.zoom"))
        .child(button(t, p.pane, "close", "关闭面板", "pane.close"))));
  }
}
