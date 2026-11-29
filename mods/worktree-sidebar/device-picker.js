import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Popover, ScrollHandle } from "gpui-base";
import { machines, openOverlay, window } from "herdr";
import { deviceFilter, deviceName, selectDevice } from "./device-filter.js";
import { treeTheme } from "./tree-icons.js";

const glyph = (icon, size) => svg("mods/workspace-chrome/" + icon + ".svg").size(size).flex_none();
export function deviceIcon(host, size) {
  if (host === undefined) return glyph("layers", size);
  const platform = host === null && window()?.platform;
  if (platform === "macos" || platform === "linux")
    return svg("mods/worktree-sidebar/icons/" + (platform === "macos" ? "apple" : "linux") + ".svg").size(size).flex_none();
  return glyph(host === null ? "monitor" : "server", size);
}
export function connectionDot(state, t) {
  return div().size(6).flex_none().rounded_full().bg(
    state === "ready" ? t.done : state === "loading" ? t.gold : state === "unavailable" ? t.blocked : t.dim);
}

// Machine snapshots come from an unordered host map. Keep pointer and keyboard
// targets stable as connections change.
const orderedHosts = () => [...machines()].sort((a, b) =>
  a.name === null ? -1 : b.name === null ? 1 : a.name.localeCompare(b.name));

export class DevicePicker {
  constructor(cx) {
    this.open = false;
    this.scroll = ScrollHandle.new();
    this.focus = cx.focus_handle();
  }

  setOpen(open, cx) {
    this.open = open;
    if (open) {
      this.index = Math.max(0, [undefined, ...orderedHosts().map(m => m.name)].indexOf(deviceFilter()));
      this.scroll.scroll_to_item(this.index);
    }
    cx.notify();
  }

  anchor(trigger, width) {
    // bottom_left pins the panel's bottom-left corner to the trigger's top-left.
    return Popover.new("worktree-device-selector").anchor("bottom_left").track_focus(this.focus)
      .open(this.open).on_open_change((open, cx) => this.setOpen(open, cx))
      .trigger(trigger).when(this.open, el => el.content(this.render(width)));
  }

  render(width) {
    const t = treeTheme(), hosts = orderedHosts(), selected = deviceFilter();
    const connected = hosts.filter(m => m.layout === "ready").length;
    const entries = [{ name: undefined, detail: hosts.length + " 台设备 · " + connected + " 台已连接" },
      ...hosts.map(m => ({ ...m, detail: (m.name === null ? "本机" : "远程") + " · " +
        ({ ready: "已连接", loading: "连接中", unavailable: "不可用" }[m.layout]) }))];
    const add = cx => {
      this.setOpen(false, cx);
      openOverlay({ mod: "machine-add", kind: "dialog", width: 560 });
    };
    const choose = (i, cx) => {
      if (i === entries.length) return add(cx);
      const host = entries[i]?.name;
      this.setOpen(false, cx);
      selectDevice(host);
    };
    this.index = Math.min(this.index, entries.length);
    return v_flex().id("device-picker").track_focus(this.focus).w(width).max_h(360).min_h(0)
      .p(5).rounded(10).border_1().border_color(t.border).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        const count = entries.length + 1;
        if (e.key === "down") this.index = (this.index + 1) % count;
        else if (e.key === "up") this.index = (this.index + count - 1) % count;
        else if (e.key === "enter") return choose(this.index, cx);
        else if (e.key === "escape") return this.setOpen(false, cx);
        else return;
        this.scroll.scroll_to_item(Math.min(this.index, entries.length - 1));
        cx.notify();
      })
      .child(h_flex().h(24).flex_none().px(9).items_center().text_size(10.5).text_color(t.dim).child("设备"))
      .child(v_flex().id("device-list").h(Math.min(252, entries.length * 42)).min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .children(entries.map((m, i) => h_flex().id("device-" + i).px(9).h(42).gap(9).flex_none()
          .items_center().rounded(6).cursor_pointer().when(this.index === i, el => el.bg(t.selected)).hover(el => el.bg(t.hover))
          .on_click((_e, cx) => choose(i, cx)).child(deviceIcon(m.name, 15).text_color(t.muted))
          .child(v_flex().flex_1().min_w(0).gap(1)
            .child(h_flex().items_center().gap(6).child(div().min_w(0).truncate().text_size(13).child(deviceName(m.name)))
              .when(Boolean(m.layout), el => el.child(connectionDot(m.layout, t))))
            .child(div().text_size(11).text_color(t.dim).child(m.detail)))
          .when(m.name === selected, el => el.child(glyph("check", 12))))))
      .child(div().mx(6).my(4).h(1).flex_none().bg(t.border))
      .child(h_flex().id("add-device").h(30).flex_none().px(9).items_center().gap(9).rounded(6).cursor_pointer()
        .when(this.index === entries.length, el => el.bg(t.selected)).hover(el => el.bg(t.hover)).on_click((_e, cx) => add(cx))
        .child(glyph("plus", 14)).child(div().text_size(12).child("添加设备…")));
  }
}
