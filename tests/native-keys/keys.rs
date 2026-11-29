// Dispatch to an in-memory GPUI TestPlatform. No Herdr window, core or OS input.
use gpui::{
    Context, FocusHandle, InteractiveElement, IntoElement, KeyBinding, ParentElement, Render,
    Styled, TestAppContext, Window, div,
};
use std::process::Command;

// This is the native action type emitted by cx.bind_keys.
#[path = "../../.upstream/herdr-app/crates/herdr-shell/src/action.rs"]
mod shell;
use shell::ShellAction;

struct FocusPath {
    contexts: Vec<&'static str>,
    focus: FocusHandle,
    received: Vec<String>,
}

impl Render for FocusPath {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let mut content = div().size_full().track_focus(&self.focus);
        for context in self.contexts.iter().rev() {
            content = div().size_full().key_context(*context).child(content);
        }
        div()
            .size_full()
            .on_action(cx.listener(|this, action: &ShellAction, _, _| {
                this.received
                    .push(shell::script_id(action).unwrap().to_owned());
            }))
            .child(content)
    }
}

fn install(cx: &mut TestAppContext) {
    let module = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../mods/worktree-sidebar/shortcuts.js");
    let exported = Command::new("node")
        .args(["--input-type=module", "-e",
            "import {pathToFileURL} from 'node:url'; const {worktreeBindings} = await import(pathToFileURL(process.argv[1])); console.log(JSON.stringify(worktreeBindings()));"])
        .arg(module).output().unwrap();
    assert!(
        exported.status.success(),
        "{}",
        String::from_utf8_lossy(&exported.stderr)
    );
    let bindings: Vec<serde_json::Value> = serde_json::from_slice(&exported.stdout).unwrap();
    cx.update(|app| {
        for key in ["cmd-left", "cmd-right", "cmd-up", "cmd-down"] {
            app.bind_keys([KeyBinding::new(
                key,
                ShellAction::new("input"),
                Some("Input"),
            )]);
        }
        for key in ["cmd-left", "cmd-right"] {
            app.bind_keys([KeyBinding::new(
                key,
                ShellAction::new("terminal-edit"),
                Some("Terminal"),
            )]);
        }
        for entry in bindings {
            app.bind_keys([KeyBinding::new(
                entry["keystroke"].as_str().unwrap(),
                ShellAction::new(entry["action"].as_str().unwrap().to_owned()),
                entry["context"].as_str(),
            )]);
        }
    });
}

#[gpui::test]
fn actual_shortcuts_follow_focus_on_the_test_platform(cx: &mut TestAppContext) {
    install(cx);
    let (root, cx) = cx.add_window_view(|_, cx| FocusPath {
        contexts: vec![],
        focus: cx.focus_handle(),
        received: vec![],
    });
    let worktree = "Herdr layout=herdr-worktree";
    let main = "Herdr layout=main";
    let row = [
        "worktree-sidebar.row-up", "worktree-sidebar.row-down",
        "worktree-sidebar.tab-left", "worktree-sidebar.tab-right",
        "tab.rename", "space.rename",
    ];
    let term = [
        "worktree-sidebar.row-up", "worktree-sidebar.row-down",
        "worktree-sidebar.terminal-left", "worktree-sidebar.terminal-right",
        "tab.rename", "space.rename",
    ];
    let input = ["input"; 4];
    let cases: &[(&[&str], &[&str])] = &[
        (&[worktree], &row),
        (&[worktree, "Mod mod=worktree-sidebar"], &row),
        (&[worktree, "Terminal"], &term),
        (&[worktree, "Terminal", "Input"], &input),
        (
            &[worktree, "Overlay", "Mod mod=worktree-launcher", "Input"],
            &input,
        ),
        (&[worktree, "Overlay"], &[]),
        (&[worktree, "Overlay", "Mod mod=worktree-launcher"], &[]),
        (&[worktree, "Mod mod=files"], &["tab.rename", "space.rename"]),
        (&[worktree, "Mod mod=files", "Input"], &input),
        (&[main], &[]),
        (&[main, "Terminal"], &["terminal-edit", "terminal-edit"]),
        (&[main, "Mod mod=worktree-sidebar"], &[]),
    ];
    for &(contexts, expected) in cases {
        cx.update(|window, app| {
            root.update(app, |view, cx| {
                view.contexts = contexts.to_vec();
                view.received.clear();
                view.focus.focus(window, cx);
                cx.notify();
            })
        });
        cx.run_until_parked();
        cx.simulate_keystrokes("cmd-up cmd-down cmd-left cmd-right cmd-r cmd-shift-r");
        let got = root.read_with(cx, |view, _| view.received.clone());
        assert_eq!(got, expected, "focus stack {contexts:?}");
    }
}
