import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]


class InstallTests(unittest.TestCase):
    def test_fresh_install_and_update_preserve_personal_layout(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp) / "herdr"
            command = [sys.executable, str(ROOT / "install.py"), "--home", str(home)]
            subprocess.run(command, check=True, capture_output=True)
            layout = Path("layouts/herdr-worktree.json")
            self.assertEqual((home / layout).read_bytes(), (ROOT / layout).read_bytes())
            preview = json.loads((home / layout).read_text())["preview"]
            self.assertTrue((home / preview).is_file())
            for source in (ROOT / "mods").rglob("*"):
                if source.is_file() and "__pycache__" not in source.parts:
                    self.assertEqual((home / source.relative_to(ROOT)).read_bytes(), source.read_bytes())

            (home / layout).write_text('{"personal": true}')
            subprocess.run(command, check=True, capture_output=True)
            self.assertEqual(json.loads((home / layout).read_text()), {"personal": True})
            subprocess.run(command + ["--replace-layout"], check=True, capture_output=True)
            self.assertEqual((home / layout).read_bytes(), (ROOT / layout).read_bytes())
            backup, = home.glob(".herdr-worktree-backup-*")
            self.assertEqual(json.loads((backup / layout).read_text()), {"personal": True})
