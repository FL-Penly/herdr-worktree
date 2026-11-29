# Herdr 工作树

[English](README.md)

`herdr-worktree` 是 Herdr 2 的社区布局，界面使用中文。开发和验证环境为 macOS 上的 Herdr 0.1.18 开发版（上游提交 `4eec498`）。左侧列出 Space 和 Tab，顶部列出当前 Space 的全部 Tab，右侧使用 Herdr 的原生终端与分屏。

<img src="layouts/herdr-worktree.png" width="320" alt="本机和远程 Space 的侧栏示意，使用虚构会话和指标">

## 安装与切换

安装需要 Python 3.9 或更新版本。先打开 Herdr 桌面端，再克隆仓库、安装布局并切换当前窗口。

```sh
git clone https://github.com/FL-Penly/herdr-worktree.git
cd herdr-worktree
python3 install.py
herdr-app do layout.switch --name herdr-worktree
```

切回默认布局可运行 `herdr-app do layout.switch --name main`。安装器支持 `--home PATH` 指定测试目录。重新安装会保留已有的个人布局，也可以通过 `--replace-layout` 备份并更新它。

完整移除时先切回默认布局，然后移走个人配置目录下的 `mods/worktree-sidebar/`、`mods/worktree-launcher/`、`layouts/herdr-worktree.json` 和 `layouts/herdr-worktree.png`。方向键由布局在运行时注册，原有的 `keys.json` 可继续使用。

## 使用

| 操作 | 效果 |
| --- | --- |
| 顶部标签栏 | 点标题切换 Tab，横向拖到另一项可调整顺序，右键可复制终端 ID、复制 Agent 的派活说明、重命名或关闭。工作树里的 Tab 也支持右键。分屏时右键具体窗格行可指定目标；右键顶部 Tab 使用其中的焦点窗格，无焦点时取第一个。复制的终端 ID（如 `t18`）和派活说明均供目标终端所在机器上的 `hc` 使用。 |
| ⌘↑ / ⌘↓ | 按工作树可见行循环。收起的 Space 占一站，选中后展开。分屏时可以逐个聚焦窗格。隐藏侧栏或缩成窄栏时逐个切换 Space。 |
| ⌘← / ⌘→ | 在当前 Space 循环切换 Tab。只有一个 Tab 时，在终端恢复行首或行尾快捷键。 |
| ⌘R | 重命名当前 Tab，按回车保存，按 Esc 取消。 |
| ⌘⇧R | 重命名当前 Space。 |
| 会话标题右侧的铃铛 | 显示或退出「需要你」。有阻塞任务时显示数量，空闲时移到标题上可见。分屏里有多个待处理任务时，可以直接选到对应窗格。 |
| 会话右侧的折叠按钮 | 一次收起或展开普通 Space。也可运行 `herdr-app do worktree-sidebar.expand-all` 直接展开。 |
| 下一个待处理 | 跳到下一个等待输入的任务。 |
| 鼠标移到 Space，点右侧的 ＋ | 在这个 Space 的机器上打开启动器。可选 Shell 或已安装的 Agent，也可以先给 Tab 命名。 |
| ⌘P | 用默认的 Herdr 快速跳转查找 Space 或 Tab。 |
| ⌘B | 显示或隐藏工作树。 |

「只有终端」旁的数字是仅运行 Shell 的 Space 数量。展开后，点 Space 可回到它上次选中的 Tab。未读回复和运行中分别标识。侧栏会话行和顶部 Tab 可显示 `GOAL`（暂停时为 `PAUSED`）、`300K` 这样的窗口数值，以及叠层图标和运行中的后台任务数。悬停可查看数值来源。无目标、零个任务或来源不可靠时，对应位置留空。

徽标由本 mod 随包的 Python 3 只读采集脚本提供。窗口可见时，按设备每约 5 秒通过 Herdr 的 `exec` 批量读取，无需给远程安装服务。Claude 使用前台进程登记的 session ID 或恢复参数，增量读取该会话的目标和任务事件，并读取该进程的显式压缩窗口。Codex 通过本机 Unix 控制套接字查询目标和后台任务（后台终端 + 活跃的直属子 Agent）；目标查询不可用时，可读取对应 Codex home 的目标记录。按明确的会话 ID、进程打开的会话文件，或唯一匹配的 Codex 终端标题和目录定位。Codex 的 K 值来自启动参数，或已加载线程所在项目的压缩配置；来源文件晚于终端启动时隐藏配置值。已有的 `lens_ctx` / `lens_bg` / `lens_goal` 标签仍可展示。

点工作树底部的设备卡，列表从卡片左上方向上展开。可选择「全部设备」、Local 或某台远程设备。Space、待处理数量和 ⌘↑ / ⌘↓ 都跟随筛选。切到单台设备时回到该设备上次选中的 Space；切回全部保留当前终端。选择会保存在本机。齿轮打开设备设置。

卡片第二行显示 CPU、RAM 和 DISK，每 5 秒左右刷新。单台模式显示所选设备的读数，「全部设备」显示当前 Space 所在主机的读数，悬停可看主机名。DISK 取根目录和用户主目录所在文件系统中占用率较高的一个；悬停可查看挂载点、已用和总容量。达到 75% 显示黄色，达到 90% 显示红色。窗口隐藏或侧栏收起时暂停采样。

## 许可证

项目使用 [Apache-2.0](LICENSE)。随包图标的来源和许可证见[图标声明](mods/worktree-sidebar/icons/LICENSES.txt)。
