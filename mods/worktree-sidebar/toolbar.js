import { BadgeSampler, badgeTerminals } from "./session-badges.js";
import { div, image, svg } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { agents, appHome, checking, focused, keys, layout, machines, nextCommand, panes, run, spaces, watchFolder, window } from "herdr";
import { deviceFilter, filteredTree } from "./device-filter.js";
import { openTargetMenu } from "./target-menu.js";
import { openLauncher } from "./actions.js";
import { buildTree, sessionRows } from "./model.js";
import { handleToolbarCommand } from "./navigation.js";
import { worktreeBindings } from "./shortcuts.js";
import { badgeMarks, labels, signal, treeTheme } from "./tree-icons.js";

const glyph = (name, size = 15) => svg("mods/workspace-chrome/" + name + ".svg").size(size).flex_none();
const TAB_WIDTH = 150;
const TAB_GAP = 2;
function tabMarks(tab) {
  return tab.panes.find(p => p.active) ?? tab.panes[0] ?? tab;
}

function tabWidth(tab) {
  const m = tabMarks(tab);
  return TAB_WIDTH + (m.goal ? 48 : 0) + (m.context ? 14 + m.context.length * 6 : 0) + (m.bg > 0 ? 28 : 0);
}

const pickerKey = () => keys().find(b => b.section === "global" && b.action === "mod.open:picker")?.keys;
const currentTree = () => buildTree({ spaces: spaces(), panes: panes(), agents: agents(), terminals: badgeTerminals(), focused: focused() });

function button(id, tip, icon, action, t, label, color) {
  return h_flex().id(id).flex_none().h(27).px(label ? 8 : 5).gap(5).items_center().justify_center()
    .rounded(5).cursor_pointer().text_size(11.5).text_color(color || t.muted)
    .hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action)
    .child(icon).when(Boolean(label), s => s.child(label));
}

function sidebar() {
  return layout()?.children?.find(n => n.id === "sidebar");
}

function togglePanel(name) {
  const work = layout()?.children?.find(n => n.id === "work");
  const body = work?.children?.find(n => n.id === "work-body");
  const panel = body?.children?.find(n => n.id === "panel");
  if (!panel?.hidden && panel?.children?.[0]?.active === name) {
    run("layout.hide", { id: "panel" });
  } else {
    run("layout.select", { stack: "panel-body", child: name });
    run("layout.show", { id: "panel" });
  }
}

function toggleTree() {
  run("layout.toggle", { id: "sidebar" });
}

export class WorktreeToolbar {
  init(pr, cx) {
    this.brand = pr.role === "brand";
    this.width = 880;
    if (!this.brand) this.scroll = ScrollHandle.new();
    if (checking()) return;
    if (this.brand) {
      cx.spawn(async () => { for (;;) await nextCommand(); });
      return;
    }
    this.sampler = new BadgeSampler();
    cx.timer.every(1000, cx => this.sampler.poll(cx));
    const mac = window()?.platform === "macos";
    if (mac) {
      const bindings = worktreeBindings();
      cx.bind_keys(bindings);
      // The host clears script bindings when it reloads keys.json. Watch its
      // containing folder so atomic file replacement is seen as well as edits.
      cx.spawn(async cx => {
        const home = appHome();
        // FSEvents resolves the standard /tmp and /var aliases on macOS.
        const path = p => p.replace(/^\/private(?=\/(?:tmp|var)\/)/, "");
        const root = path(home);
        let rebind;
        for (;;) {
          const paths = await watchFolder(home);
          if (paths.some(p => path(p) === root || path(p) === root + "/keys.json")) {
            rebind?.cancel();
            rebind = cx.timer.after(650, cx => {
              cx.bind_keys(bindings);
              this.pickerKey = pickerKey();
              cx.notify();
            });
          }
        }
      });
    }
    this.pickerKey = pickerKey();
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        if (command === "badges-changed") { cx.notify(); continue; }
        if (command === "focus") continue;
        const side = sidebar();
        const tree = currentTree();
        const vertical = ["row-up", "row-down", "next-wait"].includes(command);
        await handleToolbarCommand(command, vertical ? filteredTree(tree) : tree, Boolean(side?.hidden), (side?.size?.px ?? 290) < 160);
      }
    });
  }

  tabStrip(space, t) {
    const tabs = space?.tabs || [];
    const active = tabs.findIndex(tab => tab.active);
    const selected = tabs[active]?.id;
    if (this.selected !== selected || this.activeIndex !== active) {
      this.selected = selected;
      this.activeIndex = active;
      this.pressedTab = null;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const strip = h_flex().id("worktree-tabs").h_full().w_full().min_w(0)
      .max_w(Math.max(0, tabs.reduce((sum, tab) => sum + tabWidth(tab) + TAB_GAP, 0) - TAB_GAP)).gap(TAB_GAP).items_center()
      .overflow_x_scroll().track_scroll(this.scroll).font_family(".SystemUIFont")
      .on_size_change((_size, cx) => {
        if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); }
      })
      .on_mouse_down_out(() => { this.pressedTab = null; })
      .on_mouse_down("left", () => { this.pressedTab = null; });
    for (const tab of tabs) {
      const title = sessionRows(tab)[0].name;
      const marks = tabMarks(tab);
      strip.child(h_flex().id("worktree-tab-" + tab.id).w(tabWidth(tab)).h(22).px(10).gap(6).flex_none().items_center()
        .rounded(6).text_size(12.5).cursor_pointer().tooltip(title)
        .text_color(tab.active ? t.foreground : t.muted)
        .when(tab.active, el => el.bg(t.tabSelected).font_semibold())
        .when(!tab.active, el => el.hover(h => h.bg(t.tabHover)))
        .on_mouse_down("left", (_e, cx) => {
          cx.stop_propagation();
          this.pressedTab = tab.id;
        })
        .on_click(() => run("tab.select", { id: tab.id }))
        .on_mouse_up("left", () => {
          const from = this.pressedTab;
          this.pressedTab = null;
          if (!from || from === tab.id) return;
          // Resolve both ends again: a Tab may have closed during the drag.
          const live = spaces().find(s => s.active && s.id === space.id)?.tabs || [];
          const index = live.findIndex(item => item.id === tab.id);
          if (index >= 0 && live.some(item => item.id === from)) run("tab.move", { id: from, index: index + 1 });
        })
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openTargetMenu(tab.id, space.id);
        })
        .when(Boolean(labels[tab.status]), el => el.child(h_flex().w(11).flex_none().items_center().justify_center().child(signal(tab.status, t, tab.id))))
        .child(div().min_w(0).flex_1().truncate().child(title))
        .when(Boolean(marks.goal || marks.context || marks.bg > 0), el => el.child(badgeMarks(marks, t)))
        .when(tab.panes.length > 1, el => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(String(tab.panes.length)))));
    }
    return h_flex().flex_1().min_w(0).h_full().items_center().child(strip);
  }

  render(cx) {
    const t = treeTheme(), win = window(), side = sidebar();
    const narrowRail = (side?.size?.px ?? 290) < 160;
    const lights = win?.platform === "macos" && !win.fullscreen;
    if (this.brand) {
      return h_flex().size_full().bg(t.titlebar).pl(lights ? 78 : 14).pr(12).gap(8).items_center().border_b(1).border_color(t.border)
        .when(!narrowRail, s => s.child(image("frame/welcome/herdr.png").size(22).rounded(5))
          .child(div().flex_1().font_semibold().text_color(t.foreground).child("Herdr"))
          .child(button("hide-tree", "收起工作树", glyph("sidebar"), toggleTree, t)));
    }
    const tree = currentTree();
    const space = tree.spaces.find(s => s.active);
    const visible = filteredTree(tree);
    const waiting = visible.waiting.length;
    const compact = this.width < 780 || this.width < (space?.tabs ?? []).reduce((sum, tab) => sum + tabWidth(tab) + TAB_GAP, 0) + 240;
    const small = this.width < 520;
    const next = () => run("worktree-sidebar.next-wait");
    const pickerLabel = this.pickerKey === "cmd-p" ? "快速跳转  ⌘P" : "快速跳转";
    return h_flex().id("worktree-toolbar").size_full().min_w(0).pl(side?.hidden && lights ? 81 : 14).pr(12)
      .gap(4).items_center().bg(t.titlebar).border_b(1).border_color(t.border).text_size(12.5)
      .on_size_change((bounds, cx) => {
        if (this.width !== bounds.width) { this.width = bounds.width; cx.notify(); }
      })
      .when(Boolean(side?.hidden), s => s.child(button("show-tree", "展开工作树", glyph("sidebar"), toggleTree, t)))
      .child(this.tabStrip(space, t))
      .when(waiting > 0, s => s.child(button("next-wait", "下一个待处理 · " + waiting, glyph("chevron-right"), next, t,
        compact ? String(waiting) : "下一个待处理 " + waiting, t.blocked)))
      .child(button("quick-jump", pickerLabel, glyph("search"), () => run("mod.open", { name: "picker" }), t, compact ? null : pickerLabel))
      .child(button("new-tab", "在当前 Space 新建 Tab", glyph("plus", 17), () => {
        const target = visible.spaces.find(s => s.active) ?? visible.spaces[0];
        if (target) openLauncher(target.id);
        else {
          const host = deviceFilter();
          if (host === undefined || machines().some(m => m.name === host && m.layout === "ready"))
            run("space.new", { machine: host ?? null });
        }
      }, t))
      .when(!small, s => s.child(button("files", "文件", glyph("files"), () => togglePanel("files"), t))
        .child(button("changes", "变更", glyph("git-compare"), () => togglePanel("changes"), t)))
      .when(!side?.hidden, s => s.child(button("focus-terminal", "专注终端 · 收起工作树", glyph("panel-left"), toggleTree, t)))
      .when(Boolean(win?.buttons), s => s
        .child(button("min-window", "最小化", glyph("minus"), () => run("window.minimize"), t))
        .child(button("max-window", "最大化", glyph("square"), () => run("window.maximize"), t))
        .child(button("close-window", "关闭窗口", glyph("x"), () => run("window.close"), t)));
  }
}
