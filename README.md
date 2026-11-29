# Herdr Worktree

[简体中文](README.zh-CN.md)

A community layout for the Herdr 2 desktop app. See the spaces and tabs running across your machines, jump to an agent waiting for input, or start a shell in the space you choose. The interface labels are in Chinese.

<img src="layouts/herdr-worktree.png" width="320" alt="Example sidebar with local and remote spaces, an agent awaiting input, and a collapsed shell-only section">

*Sidebar illustration with fictional sessions and resource readings.*

## Install

Open Herdr on macOS. You need Git and Python 3.9+ for the installer. The development build used for testing reported version 0.1.18 at [upstream revision 4eec498](https://github.com/herdrdev/herdr-app/commit/4eec49896b060f60114db94123c07bf97434688f).

```sh
git clone https://github.com/FL-Penly/herdr-worktree.git
cd herdr-worktree
python3 install.py
herdr-app do layout.switch --name herdr-worktree
```

The installer copies two mods and one layout with its preview into your Herdr app configuration. Herdr continues to own your spaces, tabs, and terminal sessions.

## Find or start a session

| In the worktree | What it does |
| --- | --- |
| Click the bell beside **会话** | Show agents waiting for input. Click an entry to focus its pane, including in split tabs. |
| Expand **只有终端** | Show spaces containing only shells. |
| Click the device card at the bottom | Choose all machines, the local machine, or one remote. The tree, attention count and keyboard navigation follow that choice. |
| Hover a space and click **+** | Launch a shell or an installed agent on that space’s machine. |
| Drag a tab in the top bar | Reorder tabs within the current space. |
| Right-click a tab or pane | Copy its terminal ID or an agent handoff note. An ID such as `t18` is for `hc` **on the machine that owns the terminal**. |

**⌘↑ / ⌘↓** move through visible rows. **⌘← / ⌘→** switch tabs in the current space. With a single tab, they move to the beginning or end of the terminal line. **⌘R** renames a tab and **⌘⇧R** renames its space.

## What the indicators read

`GOAL` and `PAUSED` describe an agent’s goal. A number such as `500K` describes a configured threshold or context window. Hover over it to see the source. The layers icon counts running background tasks. Unavailable values are hidden.

The mod runs a bundled read-only Python probe on the terminal’s host through Herdr. It consults the matching Claude session events or the Codex control socket and local state. Only badge values and incremental bookkeeping return to the desktop. The probe needs Python 3 on each sampled host. Resource meters sample CPU, memory and disk on macOS or Linux. The mod uses your existing Herdr machine connections.

## Update or remove

Run `git pull --ff-only` and `python3 install.py` to update. The installer backs up modified mod files and preserves an edited layout. Pass `--replace-layout` to back up and replace the layout and preview too.

To uninstall, switch back with `herdr-app do layout.switch --name main`, then remove these entries from the Herdr app configuration directory (normally `~/.config/herdr-app`).

```text
mods/worktree-launcher/
mods/worktree-sidebar/
layouts/herdr-worktree.json
layouts/herdr-worktree.png
```

## License

Apache-2.0 for the project. Bundled icons carry their own licenses. [License](LICENSE) · [Attribution](NOTICE) · [Icon notices](mods/worktree-sidebar/icons/LICENSES.txt)

Development setup and the native keyboard test are documented in [Contributing](CONTRIBUTING.md).
