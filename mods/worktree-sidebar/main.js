import { badgeTerminals } from "./session-badges.js";
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { agents, checking, exec, focused, layout, machines, nextCommand, openOverlay, panes, props, run, shared, spaces, window } from "herdr";
import { buildTree, sessionRows } from "./model.js";
import { invokeTarget, openLauncher } from "./actions.js";
import { handleSidebarCommand } from "./navigation.js";
import { badgeMarks, labels, machineChip, programGlyph, signal, treeTheme } from "./tree-icons.js";
import { WorktreeToolbar } from "./toolbar.js";
import { parseStats, sampleCommand } from "./machine-stats.js";
import { openTargetMenu, TargetMenu } from "./target-menu.js";
import { deviceFilter, deviceName, filteredTree, rememberSpace, selectDevice } from "./device-filter.js";
import { connectionDot, deviceIcon, DevicePicker } from "./device-picker.js";
import { PaneHeader } from "./pane-header.js";

const art = (name, size) => svg(`mods/worktree-sidebar/icons/${name}.svg`).size(size).flex_none();
const glyph = (name, size) => svg(`mods/workspace-chrome/${name}.svg`).size(size).flex_none();
const centered = () => h_flex().items_center().justify_center();
const currentTree = () => buildTree({ spaces: spaces(), panes: panes(), terminals: badgeTerminals(), agents: agents(), focused: focused() });

function sidebarNode(node) {
  if (node?.id === "sidebar") return node;
  for (const child of node?.children ?? []) {
    const sidebar = sidebarNode(child);
    if (sidebar) return sidebar;
  }
}

function menu(e, cx, type, target) {
  cx.stop_propagation();
  openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: type, target } });
}

export default class Worktree extends View {
  init(p, cx) {
    const pr = props() ?? p ?? {};
    if (pr.role === "target-menu") {
      this.role = new TargetMenu();
      this.role.init(pr, cx);
      return;
    }
    if (pr.role === "toolbar" || pr.role === "brand" || pr.role === "pane") {
      this.role = pr.role === "pane" ? new PaneHeader() : new WorktreeToolbar();
      this.role.init(pr, cx);
      return;
    }
    this.scroll = ScrollHandle.new();
    this.devicePicker = new DevicePicker(cx);
    try {
      this.disclosures = new Map(JSON.parse(localStorage.getItem("space-disclosures") ?? "[]"));
    } catch {
      this.disclosures = new Map();
    }
    this.shellsOpen = localStorage.getItem("shells-open") === "true";
    this.waitOnly = false;
    this.hoveredSpace = null;
    this.hoveredHeader = false;
    if (checking()) return;
    cx.timer.every(5000, cx => {
      if (this.statsHost !== undefined && window()?.visible) cx.notify();
    });
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        if (command === "badges-changed") { cx.notify(); continue; }
        if (command === "expand-all") {
          this.setSpacesOpen(filteredTree(currentTree()).spaces, true, cx);
          continue;
        }
        if (command !== "row-up" && command !== "row-down") continue;
        const sidebar = sidebarNode(layout());
        if (sidebar?.hidden || (sidebar?.size?.px ?? 290) < 160) continue;
        handleSidebarCommand(command, filteredTree(currentTree()), this, cx);
      }
    });
  }

  close() { this.role?.sampler?.close(); }

  reveal(space, cx) {
    if (this.disclosures.get(space.id) !== true) {
      this.disclosures.set(space.id, true);
      localStorage.setItem("space-disclosures", JSON.stringify([...this.disclosures]));
    }
    if (space.terminalOnly && !this.shellsOpen) {
      this.shellsOpen = true;
      localStorage.setItem("shells-open", "true");
    }
    cx.notify();
  }

  isOpen(space) {
    return this.disclosures.get(space.id) ?? true;
  }

  saveDisclosures(cx) {
    localStorage.setItem("space-disclosures", JSON.stringify([...this.disclosures]));
    cx.notify();
  }

  toggleSpace(space, cx) {
    this.disclosures.set(space.id, !this.isOpen(space));
    this.saveDisclosures(cx);
  }

  setFilter(waitOnly, waiting, cx) {
    this.waitOnly = waitOnly;
    if (waitOnly && waiting.length && !waiting.some(w => w.active)) invokeTarget(waiting[0].target);
    cx.notify();
  }

  setSpacesOpen(spaces, open, cx) {
    for (const space of spaces) {
      if (!space.terminalOnly) this.disclosures.set(space.id, open);
    }
    this.saveDisclosures(cx);
  }

  header(tree, t) {
    const regular = tree.spaces.filter(s => !s.terminalOnly);
    const anyOpen = regular.some(s => this.isOpen(s));
    const count = tree.waiting.length;
    const filterLabel = this.waitOnly ? "返回全部会话" : "只看需要你的会话";
    return h_flex().id("sessions-header").h(36).pl(16).pr(8).pt(10).pb(2).gap(4).items_center().flex_none()
      .on_hover((over, cx) => {
        if (this.hoveredHeader !== over) { this.hoveredHeader = over; cx.notify(); }
      })
      .child(div().flex_1().min_w(0).text_size(11.5).font_medium().text_color(t.dim)
        .child(this.waitOnly ? "需要你" : "会话"))
      .child(h_flex().id("filter-wait").h(24).min_w(24).gap(3).items_center().justify_center().rounded(5)
        .opacity(count || this.waitOnly || this.hoveredHeader ? 1 : 0)
        .text_color(count || this.waitOnly ? t.gold : t.dim).cursor_pointer().tooltip(filterLabel)
        .hover(s => s.bg(t.hover)).on_click((_e, cx) => this.setFilter(!this.waitOnly, tree.waiting, cx))
        .child(art("bell-badge", 13)).when(count > 0, s => s.child(div().text_size(10.5).child(String(count)))))
      .when(!this.waitOnly && regular.length > 0, s => s.child(centered().id("fold-spaces").size(24).flex_none()
        .tooltip(anyOpen ? "全部折叠" : "全部展开").cursor_pointer().text_color(t.dim).hover(h => h.text_color(t.foreground))
        .on_click((_e, cx) => this.setSpacesOpen(regular, !anyOpen, cx)).child(art(anyOpen ? "fold-all" : "unfold-all", 14))));
  }

  spaceRow(space, t, showMachine) {
    const shell = space.terminalOnly;
    const open = this.isOpen(space);
    const current = space.active && (shell || !open);
    const machine = space.machine || "Local";
    const hot = !shell && !open && labels[space.status];
    return h_flex().id(`head-${space.id}`).h(32).flex_none().items_center().rounded(8)
      .when(current, s => s.bg(t.selected)).when(!current, s => s.hover(h => h.bg(t.hover)))
      .on_hover((over, cx) => {
        const hovered = over ? space.id : this.hoveredSpace === space.id ? null : this.hoveredSpace;
        if (hovered !== this.hoveredSpace) { this.hoveredSpace = hovered; cx.notify(); }
      })
      .child(h_flex().id(`space-${space.id}`).flex_1().min_w(0).h_full().pl(shell ? 22 : 8).gap(8).items_center()
        .cursor_pointer().tooltip(`${space.displayName} · ${machine}`)
        .on_click((_e, cx) => shell ? run("space.select", { id: space.id }) : this.toggleSpace(space, cx))
        .on_mouse_down("right", (e, cx) => menu(e, cx, "space", { id: space.id }))
        .child(shell ? programGlyph(null, t) : centered().w(14).flex_none().child(glyph(open ? "chevron-down" : "chevron-right", 11).text_color(t.dim)))
        .when(Boolean(hot), s => s.child(signal(space.status, t, space.id)))
        .child(div().min_w(0).truncate().text_size(13).text_color(current ? t.foreground : t.muted)
          .when(current, s => s.font_semibold()).child(space.displayName))
        .when(showMachine, s => s.child(machineChip(space, t))))
      .child(centered().id(`new-${space.id}`).size(24).mr(4).flex_none().cursor_pointer()
        .text_color(t.dim).hover(h => h.text_color(t.foreground)).opacity(this.hoveredSpace === space.id ? 1 : 0)
        .tooltip(`在 ${space.displayName} 新建 Tab`).on_click(() => openLauncher(space.id)).child(glyph("plus", 12)));
  }

  tabRow(item, space, t, under = false, waiting = false) {
    const status = labels[item.status];
    const title = v_flex().flex_1().min_w(0).gap(1)
      .child(div().min_w(0).truncate().text_size(13).text_color(t.foreground)
        .when(item.active, s => s.font_medium()).child(item.name))
      .when(waiting, s => s.child(div().truncate().text_size(11).text_color(t.dim).child(space.displayName + " · 等你回答")));
    return h_flex().id(`work-${space.id}-${item.id}`).h(waiting ? 44 : 30).ml(under ? 20 : 0).flex_none().pl(12).pr(8)
      .gap(9).rounded(8).items_center().cursor_pointer().tooltip([item.name, item.program?.name, status].filter(Boolean).join(" · "))
      .when(item.active, s => s.bg(t.selected)).when(!item.active, s => s.hover(h => h.bg(t.hover)))
      .on_click(() => invokeTarget(item.target))
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        openTargetMenu(item.tabId || item.id, space.id, {
          pane: item.target.command === "pane.focus" ? item.target.args.pane : null,
          child: item.target.command === "terminal.peek" ? item.address : null,
          paneMenu: item.under && item.target.command === "pane.focus",
        });
      })
      .child(centered().w(12).flex_none().child(signal(item.status, t, item.id)))
      .child(programGlyph(item.program, t))
      .child(title)
      .when(Boolean(item.goal || item.context || item.bg > 0), el => el.child(badgeMarks(item, t)));
  }

  shellSection(count, t) {
    const toggle = h_flex().id("shells-toggle").h(32).pl(8).gap(8).items_center().rounded(8)
      .cursor_pointer().tooltip(`${this.shellsOpen ? "收起" : "展开"}只有终端 · ${count} 个 Space`)
      .hover(s => s.bg(t.hover)).on_click((_e, cx) => {
        this.shellsOpen = !this.shellsOpen;
        localStorage.setItem("shells-open", String(this.shellsOpen));
        cx.notify();
      })
      .child(centered().w(14).flex_none().child(glyph(this.shellsOpen ? "chevron-down" : "chevron-right", 11).text_color(t.dim)))
      .child(div().text_size(13).text_color(t.muted).child("只有终端"))
      .child(div().text_size(11.5).text_color(t.dim).child(String(count)));
    return v_flex().w_full().flex_none().gap(1)
      .child(div().id("shells-divider").w_full().h(1).my(4).flex_none().bg(t.border))
      .child(toggle);
  }

  refreshStats(host, cx) {
    if (this.statsHost !== host) {
      this.statsHost = host;
      this.stats = null;
      this.statsDue = 0;
    }
    if (host === undefined || this.sampling || Date.now() < this.statsDue) return;
    this.statsDue = Date.now() + 5000;
    this.sampling = true;
    cx.spawn(async cx => {
      let stats = null;
      try {
        const result = await exec("sh", ["-c", sampleCommand], { on: host, timeout: 4000 });
        if (result.code === 0) stats = parseStats(result.stdout);
      } catch {
        // A disconnected host can become available again on the next tick.
      } finally {
        if (this.statsHost === host) this.stats = stats;
        this.sampling = false;
        cx.notify();
      }
    });
  }

  statsFooter(filter, host, state, t, width) {
    const narrow = width < 225;
    const name = deviceName(host);
    const figures = h_flex().flex_none().items_center().gap(narrow ? 5 : 9);
    for (const label of ["CPU", "RAM", "DISK"]) {
      const stat = this.stats?.[label.toLowerCase()];
      const percent = stat?.percent;
      const tint = percent >= 90 ? t.blocked : percent >= 75 ? t.gold : t.muted;
      const capacity = bytes => (bytes / 2 ** 30).toFixed(1) + " GiB";
      const detail = stat?.total ? [stat.mount, capacity(stat.used) + " / " + capacity(stat.total)].filter(Boolean).join(" · ") : "整机 CPU";
      figures.child(h_flex().items_center().gap(2).tooltip(name + " · " + (stat ? detail : label + " 暂无读数"))
        .child(div().text_size(9).font_medium().text_color(t.dim).child(label))
        .child(div().text_size(10.5).text_color(tint).child(stat ? Math.round(percent) + "%" : "—")));
    }
    const card = h_flex().id("switch-device").min_w(0).h(40).px(narrow ? 5 : 9).gap(narrow ? 4 : 8)
      .items_center().rounded(8).bg(this.devicePicker.open ? t.selected : t.hover).hover(el => el.bg(t.selected)).cursor_pointer()
      .tooltip(host === undefined ? "切换设备" : "切换设备 · 资源来自 " + name)
      .when(width >= 205, el => el.child(deviceIcon(filter, 16).text_color(t.muted)))
      .child(v_flex().min_w(0).gap(2)
        .child(h_flex().gap(5).items_center()
          .child(div().min_w(0).truncate().text_size(12.5).font_medium().text_color(t.foreground).child(deviceName(filter)))
          .child(connectionDot(state, t)))
        .child(figures))
      .when(!narrow, el => el.child((this.devicePicker.open ? glyph("chevron-down", 10) : art("chevron-up", 10)).text_color(t.dim)));
    return h_flex().flex_none().h(52).px(narrow ? 5 : 10).gap(5).items_center().border_t(1).border_color(t.border)
      .child(this.devicePicker.anchor(card, width - 2 * (narrow ? 5 : 10))).child(div().flex_1())
      .when(width >= 225, el => el.child(centered().id("device-settings").size(26).rounded(6)
        .text_color(t.dim).hover(h => h.bg(t.hover)).cursor_pointer().tooltip("设备设置")
        .on_click(() => run("app.settings", { section: "machines" })).child(glyph("settings", 14))));
  }

  rail(tree, t) {
    return v_flex().size_full().bg(t.chrome).items_center().pt(6).gap(6)
      .child(centered().id("expand-sidebar").h(27).w(32).rounded(6).text_color(t.muted).cursor_pointer()
        .hover(s => s.bg(t.hover)).tooltip("展开工作树")
        .on_click(() => run("layout.resize", { id: "sidebar", px: Math.max(245, shared("sidebar.width") || 290) }))
        .child(glyph("sidebar", 15)))
      .child(v_flex().id("rail-spaces").flex_1().min_h(0).w_full().items_center().overflow_y_scrollbar()
        .children(tree.spaces.map(s => centered().id(`rail-${s.id}`).h(29).w(34).gap(2).rounded(5).flex_none()
          .cursor_pointer().text_size(12).text_color(t.muted).tooltip(`${s.displayName} · ${s.machine || "Local"}`)
          .when(s.active, el => el.bg(t.selected).text_color(t.foreground)).hover(el => el.bg(t.hover))
          .on_click(() => run("space.select", { id: s.id }))
          .child(Array.from(s.name)[0] || "·")
          .when(s.status && s.status !== "idle", el => el.child(signal(s.status, t, s.id))))))
      .child(this.devicePicker.anchor(centered().id("rail-device").size(30).mb(5).rounded(6).cursor_pointer().text_color(t.muted)
        .tooltip("切换设备 · " + deviceName(deviceFilter())).hover(el => el.bg(t.hover))
        .child(deviceIcon(deviceFilter(), 16)), 216));
  }

  render(cx) {
    if (this.role) return this.role.render(cx);
    const t = treeTheme();
    const sidebar = sidebarNode(layout());
    const width = sidebar?.size?.px ?? 290;
    const all = currentTree();
    const active = all.spaces.find(s => s.active);
    let filter = deviceFilter();
    // A global picker or external command can explicitly reveal a different host.
    if (active && this.lastActive !== active.id) {
      if (this.lastActive && filter !== undefined && active.machine !== filter &&
          all.spaces.some(s => s.machine === filter)) {
        selectDevice(undefined);
        filter = undefined;
      }
      this.lastActive = active.id;
      rememberSpace(active);
    }
    const tree = filteredTree(all, filter);
    const space = tree.spaces.find(s => s.active);
    const selected = space?.tabs.find(tab => tab.active)?.id;
    // A keyboard or picker jump reveals the new location once. Rendering more
    // terminal output must not reopen a group that the user just collapsed.
    if (space && selected !== this.selected) {
      if (this.selected || !this.disclosures.has(space.id)) this.disclosures.set(space.id, true);
      if (space.terminalOnly && (this.selected || localStorage.getItem("shells-open") === null)) this.shellsOpen = true;
      if (this.waitOnly && !tree.waiting.some(w => w.tabId === selected)) this.waitOnly = false;
    }
    this.selected = selected;
    const host = filter === undefined ? active?.machine : filter;
    const state = machines().find(m => m.name === host)?.layout;
    const visible = width >= 160 && !sidebar?.hidden && window()?.visible;
    this.refreshStats(visible && state === "ready" ? host : undefined, cx);
    if (width < 160) return this.rail(tree, t);
    const rows = [];
    let selectedIndex = -1;
    const appendTab = (item, s, under, waiting) => {
      if (item.active) selectedIndex = rows.length;
      rows.push(this.tabRow(item, s, t, under, waiting));
    };
    const appendSpace = s => {
      if (s.active) selectedIndex = rows.length;
      rows.push(this.spaceRow(s, t, filter === undefined && width >= 205));
      if (s.terminalOnly ? !s.active : !this.isOpen(s)) return;
      const entries = s.tabs.flatMap(sessionRows);
      if (s.terminalOnly && entries.length <= 1) return;
      for (const item of entries) appendTab(item, s, s.terminalOnly || item.under, false);
    };
    if (this.waitOnly) {
      const byId = new Map(tree.spaces.map(s => [s.id, s]));
      for (const item of tree.waiting) appendTab(item, byId.get(item.spaceId), false, true);
    } else {
      for (const s of tree.spaces) if (!s.terminalOnly) appendSpace(s);
      const shells = tree.spaces.filter(s => s.terminalOnly);
      if (shells.length) {
        rows.push(this.shellSection(shells.length, t));
        if (this.shellsOpen) shells.forEach(appendSpace);
      }
    }
    if (selectedIndex >= 0 && (this.scrolledTab !== selected || this.scrolledIndex !== selectedIndex)) {
      this.scroll.scroll_to_item(selectedIndex);
    }
    this.scrolledTab = selected;
    this.scrolledIndex = selectedIndex;
    return v_flex().size_full().min_h(0).bg(t.chrome).font_family(".SystemUIFont")
      .child(this.header(tree, t))
      .child(v_flex().id("worktree-scroll").flex_1().min_h(0).px(8).pb(8).gap(1).overflow_y_scrollbar().track_scroll(this.scroll)
        .children(rows)
        .when(!rows.length, el => el.child(div().px(8).py(12).text_color(t.dim).text_size(12)
          .child(this.waitOnly ? "当前没有等你处理的任务" : state === "unavailable" ? "设备暂不可用" : "还没有 Space")))
        .when(!tree.spaces.length && !this.waitOnly && (filter === undefined || state === "ready"), el => el.child(h_flex().id("new-space").px(8).h(30).rounded(6)
          .items_center().gap(5).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover))
          .on_click(() => run("space.new", { machine: filter ?? null })).child(glyph("plus", 14)).child("新建 Space"))))
      .child(this.statsFooter(filter, host, state, t, width));
  }
}
