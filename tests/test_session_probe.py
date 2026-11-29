import json
from pathlib import Path
import os
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mods/worktree-sidebar"))
import session_probe as probe


class SessionProbeTests(unittest.TestCase):
    def test_claude_goal_and_lifecycle(self):
        def feed(row):
            probe.claude_line(json.dumps(row).encode(), state)
        def attachment(done):
            return {"type": "attachment", "attachment": {"type": "goal_status", "met": done, "condition": "x"}}
        state = {}
        feed(attachment(False))
        self.assertEqual(state["goal"], "active")
        feed({"type": "system", "content": "Goal paused · limit"})
        self.assertEqual(state["goal"], "paused")
        feed({"type": "assistant", "message": {"content": []}})
        self.assertEqual(state["goal"], "active")
        feed(attachment(True))
        self.assertIsNone(state["goal"])
        feed(attachment(False))
        feed({"type": "user", "message": {"content": "<local-command-stdout>Goal cleared</local-command-stdout>"}})
        self.assertIsNone(state["goal"])

    def test_async_agent_and_command_finish_independently(self):
        state = {}
        def blocks(typ, items, result=None):
            probe.claude_line(json.dumps(dict(type=typ, message=dict(content=items), toolUseResult=result)).encode(), state)
        blocks("assistant", [dict(type="tool_use", name="Agent", id="call1")])
        blocks("user", [dict(type="tool_result", tool_use_id="call1")], dict(status="async_launched", agentId="agent1"))
        blocks("user", [dict(type="tool_result", tool_use_id="call2")], dict(backgroundTaskId="bash1"))
        self.assertEqual(set(state["jobs"].values()), {"agent1", "bash1"})
        notice = "<task-notification><task-id>agent1</task-id><status>completed</status></task-notification>"
        probe.claude_line(json.dumps(dict(type="attachment", attachment=dict(commandMode="task-notification", prompt=notice))).encode(), state)
        self.assertEqual(list(state["jobs"]), ["bash1"])
        blocks("assistant", [dict(type="tool_use", name="TaskStop", id="stop", input=dict(task_id="bash1"))])
        blocks("user", [dict(type="tool_result", tool_use_id="stop")], {})
        self.assertFalse(state["jobs"])

    def test_transcript_cursor_preserves_partial_lines_and_resets_replacement(self):
        with TemporaryDirectory() as d:
            file = Path(d) / "session.jsonl"
            file.write_bytes(b"1\n2")
            lines = []
            def take(b, _s): lines.append(b)
            state = {}
            self.assertFalse(probe.recent_rows(file, state, take))
            with file.open("ab") as f: f.write(b"\n")
            self.assertTrue(probe.recent_rows(file, state, take))
            next_file = file.with_suffix(".new")
            next_file.write_bytes(b"3\n")
            next_file.replace(file)
            probe.recent_rows(file, state, take)
            self.assertEqual(lines, [b"1\n", b"2\n", b"3\n"])

    def test_codex_reads_qualified_facts_and_rejects_incomplete_counts(self):
        with TemporaryDirectory() as directory:
            home = Path(directory)
            cfg = home / "config.toml"
            cfg.touch()
            thread = "12345678-1234-1234-1234-123456789abc"
            row = dict(session=thread, pid=os.getpid(), cwd=directory, created=cfg.stat().st_mtime * 1000 + 10)
            rpc = Mock()
            rpc.call.side_effect = lambda m, p: ({"goal": {"status": "budgetLimited"}} if m == "thread/goal/get" else
                {"config": {"model_auto_compact_token_limit": 500000},
                 "origins": {"model_auto_compact_token_limit": {"name": {"file": str(cfg)}}}})
            children = [dict(parentThreadId=thread, id="child", status={"type": "active"})]
            rpc.pages.side_effect = lambda m, p: ([{"processId": "p"}, {"processId": "p"}] if m.endswith("Terminals/list") else children)
            def read():
                return probe.codex(row, {"CODEX_HOME": directory}, {home / "app-server-control/app-server-control.sock": rpc})
            self.assertEqual(read(), dict(goal="paused", tokens=500000, source="configured", bg=2))
            row["created"] = 1
            children[0]["parentThreadId"] = "unrelated"
            self.assertEqual(read(), {"goal": "paused"})
            row["limit"] = "250000"
            self.assertEqual(read()["tokens"], 250000)

    def test_claude_uses_the_process_registration_and_explicit_window(self):
        with TemporaryDirectory() as directory:
            home = Path(directory)
            sid = "12345678-1234-1234-1234-123456789abc"
            (home / "sessions").mkdir()
            (home / "sessions/123.json").write_text(json.dumps(dict(pid=123, sessionId=sid)))
            project = home / "projects/a"
            project.mkdir(parents=True)
            path = project / (sid + ".jsonl")
            path.write_text('{"type":"attachment","attachment":{"type":"goal_status","condition":"x"}}\n')
            env = dict(CLAUDE_CONFIG_DIR=directory, CLAUDE_CODE_AUTO_COMPACT_WINDOW="500K")
            row = dict(pid=123, session="unrelated")
            self.assertEqual(probe.claude(row, env, {})[0], dict(goal="active", bg=0, tokens=500000, source="compact"))
            other = home / "projects/b"
            other.mkdir()
            (other / path.name).write_text("")
            self.assertEqual(probe.claude(row, env, {})[0], dict(tokens=500000, source="compact"))


if __name__ == "__main__":
    unittest.main()
