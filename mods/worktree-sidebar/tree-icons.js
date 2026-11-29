import { div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, window } from "herdr";

const icon = name => "mods/worktree-sidebar/icons/" + name + ".svg";
const marks = {
  claude: "claude", "claude-code": "claude", codex: "codex", grok: "grok",
  cursor: "cursor", "cursor-agent": "cursor", opencode: "opencode", openai: "openai", gpt: "openai",
  gemini: "gemini", deepseek: "deepseek", qwen: "qwen", "qwen-code": "qwen", copilot: "copilot",
  "github-copilot": "githubcopilot", kimi: "kimi", pi: "pi",
};
const kinds = Object.keys(marks).sort((a, b) => b.length - a.length);
const fullColor = new Set(["claude", "codex", "deepseek", "qwen", "copilot", "kimi"]);

export function programGlyph(program, t) {
  const key = (program?.key || "").toLowerCase().replace(/_/g, "-");
  const match = kinds.find(kind => key === kind || key.startsWith(kind + "-"));
  const mark = match ? marks[match] : "shell-window";
  const glyph = fullColor.has(mark) ? image(icon(mark)) : svg(icon(mark)).text_color(t.dim);
  return h_flex().size(16).flex_none().items_center().justify_center().child(glyph.size(14));
}

// Keep each remote machine the same color across its Spaces.
const lightTints = ["#7c3aed", "#0d9488", "#be185d", "#4338ca", "#92640c"];
const darkTints = ["#8b5cf6", "#14b8a6", "#ec4899", "#818cf8", "#c9964a"];
function remoteTint(name, surface) {
  let hash = 0;
  for (const c of name) hash = (Math.imul(hash, 33) + c.codePointAt(0)) >>> 0;
  const rgb = parseInt(surface.slice(1, 7), 16);
  const dark = 0.2126 * (rgb >> 16) + 0.7152 * (rgb >> 8 & 255) + 0.0722 * (rgb & 255) < 128;
  return (dark ? darkTints : lightTints)[hash % darkTints.length];
}

export function machineChip(space, t) {
  const name = space.machine || "Local";
  const tint = space.machine ? remoteTint(name, t.chrome) : t.muted;
  const chars = [...name];
  const shortName = chars.length > 12 ? chars.slice(0, 11).join("") + "…" : name;
  // The released API reports the platform of this window. It does not
  // supply an OS for remote machines, which receive the desktop fallback.
  const platform = space.machine ? null : window()?.platform;
  const path = platform === "macos" ? icon("apple") : platform === "linux" ? icon("linux") : "mods/workspace-chrome/monitor.svg";
  return h_flex().flex_none().items_center().gap(3).h(15).px(4).rounded(4)
    .bg(tint.slice(0, 7) + "21").text_color(tint).tooltip(name)
    .child(svg(path).size(8).flex_none().text_color(tint))
    .child(div().font_medium().text_size(9).child(shortName));
}

export const labels = { blocked: "等你回答", done: "已完成，未查看", working: "运行中" };

// Keep the sidebar palette local so terminals retain their own ANSI colors.
export function treeTheme() {
  const t = theme();
  const rgb = Number.parseInt(t.chrome.slice(1, 7), 16);
  const light = ((rgb >> 16) * 299 + ((rgb >> 8) & 255) * 587 + (rgb & 255) * 114) > 150000;
  return { ...t, ...(light ? {
    foreground: "#242424", muted: "#666666", dim: "#858585", hover: "#1414140a", selected: "#14141414",
    titlebar: "#f6f6f6", tabSelected: "#14141414", tabHover: "#1414140a",
    border: "#00000014", gold: "#8c5000", goldWash: "#8c50001a", blocked: "#a82323", done: "#2f6317",
  } : {
    chrome: "#292b37", foreground: "#e2e2e2", muted: "#a3a3a3", dim: "#7d7d7d",
    hover: "#ffffff0c", selected: "#3b3e49", border: "#363843",
    titlebar: "#181818", tabSelected: "#2d2d2d", tabHover: "#222222",
    gold: "#f0a830", goldWash: "#f0a83021", blocked: "#ff7b70", done: "#93c36b",
  }) };
}

export function workingIndicator(id, t, size) {
  const kind = t.foreground === "#242424" ? "light" : "dark";
  return image("mods/worktree-sidebar/icons/working-" + kind + ".webp")
    .id("running-" + id).size(size).flex_none().tooltip(labels.working);
}

export function signal(status, t, id) {
  if (status === "blocked") return h_flex().items_center().justify_center().size(13).rounded_full().bg(t.blocked + "40").tooltip(labels.blocked)
    .child(div().size(7).rounded_full().bg(t.blocked));
  if (status === "done") return div().size(7).rounded_full().bg(t.done).tooltip(labels.done);
  if (status === "working") return workingIndicator(id, t, 11);
  return div();
}

export function badgeMarks(item, t) {
  const mark = (text, tip) => h_flex().h(15).px(4).items_center().rounded(4).bg(t.goldWash)
    .text_color(t.gold).text_size(10).font_medium().tooltip(tip).child(text);
  const tip = { configured: "当前项目配置的自动压缩阈值", compact: "会话配置的自动压缩阈值", window: "模型上下文窗口" };
  return h_flex().flex_none().items_center().gap(4)
    .when(Boolean(item.goal), el => el.child(mark(item.goal === "active" ? "GOAL" : "PAUSED",
      item.goal === "active" ? "目标进行中" : "目标暂停")))
    .when(Boolean(item.context), el => el.child(mark(item.context.toUpperCase(), (tip[item.source] ?? tip.window) + " · " + item.context.toUpperCase())))
    .when(item.bg > 0, el => el.child(h_flex().gap(3).items_center().text_color(t.dim).text_size(11)
      .tooltip("后台任务 · " + item.bg).child(svg("mods/workspace-chrome/layers.svg").size(11).flex_none().text_color(t.dim))
      .child(String(item.bg))));
}
