import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, closeOverlay, notify, openOverlay, panes, run, spaces, terminals, theme } from "herdr";

// Pin the destination when the menu opens. Focus may move before a click.
export function openTargetMenu(tab, space, { pane, child, paneMenu = false } = {}) {
  const candidates = panes().filter(p => p.tab === tab);
  const picked = child ? null : pane ? candidates.find(p => p.pane === pane)
    : candidates.find(p => p.focused) ?? candidates[0];
  openOverlay({ mod: "worktree-sidebar", kind: "popup", width: 238,
    props: { role: "target-menu", tab, space, pane: picked?.pane ?? null,
      address: child ?? picked?.terminal ?? null, paneMenu } });
}

function liveAgent(address) {
  if (!address) return false;
  const terminal = terminals().find(t => t.address === address);
  return terminal?.state === "live" && !terminal.program?.shell && (terminal.program?.agent || agents().some(a => a.address === address));
}

function terminalId(address) {
  return address.slice(address.lastIndexOf("/") + 1);
}

function dispatchNote(address) {
  const arg = "'" + address.replace(/'/g, "'\\''") + "'";
  return [
    "请在目标终端所在机器执行以下命令，向终端 " + address + " 的 agent 派活。",
    "用 hc get -- " + arg + " 确认目标和状态。空闲时，把下面的任务占位符换成具体要求并执行：",
    "hc send --if idle --wait --timeout 600 -- " + arg + " '在这里填写任务'",
    "用 hc read --lines 80 -- " + arg + " 查看结果。如果等待超时，先查看进展，避免重复派发。",
  ].join("\n");
}

export class TargetMenu {
  init(target, cx) {
    this.target = target;
    this.at = 0;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.items = [];
    if (target.address) this.items.push(["复制终端 ID", "terminal-id"]);
    if (liveAgent(target.address)) this.items.push(["复制派活说明", "dispatch"]);
    if (target.paneMenu) this.items.push(["窗格操作…", "pane-menu"]);
    else this.items.push(["重命名 Tab", "tab.rename"], ["新建 Tab", "tab.new"], ["关闭 Tab", "tab.close"]);
  }

  choose(action, cx) {
    const t = this.target;
    const tab = spaces().find(s => s.id === t.space)?.tabs.find(b => b.id === t.tab);
    const pane = t.pane && panes().find(p => p.tab === t.tab && p.pane === t.pane);
    let message;
    if (!tab) message = "目标 Tab 已关闭";
    else if (action === "pane-menu" && !pane) message = "目标窗格已关闭";
    else if (action === "terminal-id" || action === "dispatch") {
      // Validate the full address first: t1 on two machines names different terminals.
      if (!t.address || (t.pane && pane?.terminal !== t.address) || !terminals().some(row => row.address === t.address && row.state === "live")) {
        message = "目标终端已关闭或更换";
      } else if (action === "dispatch" && !liveAgent(t.address)) {
        message = "目标 Agent 已离开该终端";
      } else {
        const id = terminalId(t.address);
        cx.write_to_clipboard(action === "dispatch" ? dispatchNote(id) : id);
        message = action === "dispatch" ? "已复制派活说明" : "已复制终端 ID";
      }
    }
    closeOverlay(t.overlay);
    if (message) notify({ title: message });
    else if (action === "pane-menu") openOverlay({ mod: "menu", kind: "popup", width: 220,
      props: { tab: "pane", target: { pane: t.pane, terminal: pane.terminal } } });
    else run(action, action === "tab.new" ? { space: t.space } : { id: t.tab });
  }

  render() {
    const t = theme(), items = this.items;
    return v_flex().id("worktree-target-menu").w_full().p(5).bg(t.popover).track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % items.length;
        else if (e.key === "up") this.at = (this.at + items.length - 1) % items.length;
        else if (e.key === "enter") return this.choose(items[this.at][1], cx);
        else if (e.key === "escape") return closeOverlay(this.target.overlay);
        else return;
        cx.notify();
      })
      .when(Boolean(this.target.address), el => el.child(div().px(8).py(4).truncate()
        .text_size(11).text_color(t.muted).child(terminalId(this.target.address))))
      .children(items.map(([label, action], i) => h_flex().id(action).h(30).px(8).items_center()
        .rounded(6).text_size(12.5).text_color(t.foreground).cursor_pointer()
        .when(i === this.at, el => el.bg(t.selected)).hover(el => el.bg(t.hover))
        .on_click((_e, cx) => this.choose(action, cx)).child(label)));
  }
}
