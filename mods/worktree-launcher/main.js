import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, ScrollHandle } from "gpui-base";
import { closeOverlay, knownAgents, props, run, spaces, theme } from "herdr";

const shell = { key: "shell", name: "Shell", icon: "icons/shell.svg", tint: true };

export default class Launcher extends View {
  init(_props, cx) {
    this.spaceId = props()?.space ?? spaces().find(s => s.active)?.id;
    const space = this.target();
    this.choices = [shell];
    this.selected = 0;
    this.input = InputState.new({ placeholder: "Tab 名称（可选）" });
    this.input.on("submit", () => this.launch(this.choices[this.selected]));
    this.input.focus();
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    if (space) {
      this.loading = true;
      cx.spawn(async cx => {
        try {
          const agents = await knownAgents({ on: space.machine });
          this.choices = [shell, ...agents.filter(a => a.installed && a.run?.length)];
        } catch {
          this.failed = true;
        }
        this.loading = false;
        cx.notify();
      });
    }
  }

  target() {
    return spaces().find(s => s.id === this.spaceId);
  }

  launch(choice) {
    if (!choice || this.submitted || !this.target()) return;
    this.submitted = true;
    const args = { space: this.spaceId };
    const name = this.input.value().trim();
    if (name) args.name = name;
    if (choice !== shell) args.argv = choice.run;
    closeOverlay(props().overlay);
    run("tab.new", args);
  }

  key(e, cx) {
    if (e.modifiers.platform || e.modifiers.control || e.modifiers.alt || e.modifiers.shift) return;
    if (e.key !== "up" && e.key !== "down") return;
    const n = this.choices.length;
    this.selected = (this.selected + n + (e.key === "up" ? -1 : 1)) % n;
    this.scroll.scroll_to_item(this.selected);
    cx.stop_propagation();
    cx.notify();
  }

  row(choice, i, t) {
    const selected = i === this.selected;
    return h_flex().id("launch-" + choice.key).h(36).flex_none().items_center().gap(10).px(10)
      .rounded(6).cursor_pointer()
      .when(selected, el => el.bg(t.selected))
      .hover(s => s.bg(t.hover)).on_click(() => this.launch(choice))
      .child(choice.icon && !choice.tint ? image(choice.icon).size(16) :
        svg(choice.icon || "icons/program.svg").size(16).text_color(t.foreground))
      .child(div().flex_1().min_w(0).truncate().child(choice.name))
      .when(selected, el => el.child(div().text_color(t.dim).child("↵")));
  }

  render() {
    const t = theme();
    const all = spaces();
    const target = all.find(space => space.id === this.spaceId);
    const repeated = target && all.some(s => s.id !== target.id && s.name === target.name && s.machine === target.machine);
    const name = repeated ? target.name + " · " + (target.index || all.indexOf(target) + 1) : target?.name;
    return v_flex().id("worktree-launcher").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().min_h(0).p(16).gap(9).bg(t.popover).text_color(t.foreground).text_size(13)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().text_size(16).font_semibold().child("新建 Tab"))
        .child(div().id("launcher-close").px(6).py(2).rounded(4).text_size(11).text_color(t.dim)
          .cursor_pointer().hover(s => s.bg(t.hover)).on_click(() => closeOverlay(props().overlay)).child("Esc")))
      .when(!target, el => el.child(div().text_color(t.dim).child("目标 Space 已关闭")))
      .when(Boolean(target), el => el
        .child(div().truncate().text_color(t.dim).child(name + " · " + (target.machine || "本机")))
        .child(Input.new(this.input).h(34).flex_none().px(9).rounded(6).border_1().border_color(t.input)
          .bg(t.background).text_color(t.foreground))
        .child(v_flex().id("launcher-choices").min_h(0).flex_1().gap(2)
          .overflow_y_scrollbar().track_scroll(this.scroll).children(this.choices.map((c, i) => this.row(c, i, t))))
        .when(this.loading || this.failed, e => e.child(div().text_size(11).text_color(t.dim)
          .child(this.failed ? "无法读取这台机器的 Agent 列表" : "正在读取可用 Agent…"))));
  }
}
