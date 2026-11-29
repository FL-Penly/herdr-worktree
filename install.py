#!/usr/bin/env python3
"""Install the Worktree personal layout and its two mods."""

import argparse
import json
import os
import shutil
import sys
import tempfile
from datetime import datetime
from pathlib import Path


PACKAGE = Path(__file__).resolve().parent
MODS = ("worktree-launcher", "worktree-sidebar")
LAYOUT = Path("layouts/herdr-worktree.json")


def default_home():
    config = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    return Path(os.environ.get("HERDR_APP_HOME") or config / "herdr-app")


def package_files(package):
    files = []
    for name in MODS:
        directory = Path("mods") / name
        if name == "worktree-sidebar":
            files.append(directory / "session_probe.py")
            icons = directory / "icons"
            files.extend(sorted(p.relative_to(package) for p in (package / icons).glob("*.svg")))
            files.extend(icons / f"working-{theme}.webp" for theme in ("light", "dark"))
            files.append(icons / "LICENSES.txt")
        files.extend(sorted(p.relative_to(package) for p in (package / directory).glob("*.js") if p.name != "main.js"))
        files.extend([directory / "mod.json", directory / "main.js"])
    preview = LAYOUT.with_suffix(".png")
    if (package / preview).is_file():
        files.append(preview)
    files.append(LAYOUT)
    # Validate the whole package before altering the destination.
    for rel in files:
        if not (package / rel).is_file():
            raise ValueError(f"missing package file: {rel}")
        if rel.suffix == ".json":
            json.loads((package / rel).read_text(encoding="utf-8"))
    return files


def install(package, home, replace_layout):
    files = package_files(package)
    # Refuse to write through aliases for individual mods or files into somebody else's mod.
    for rel in files:
        dest = home / rel
        if dest.is_symlink() or (rel.parts[0] == "mods" and any(
                (home / parent).is_symlink() for parent in rel.parents if parent != Path("."))):
            raise ValueError(f"destination is a symlink: {dest}")
        if dest.exists() and not dest.is_file():
            raise ValueError(f"destination is not a regular file: {dest}")
    backup = None
    updated = 0
    for name in MODS + ("layouts",):
        folder = Path("layouts") if name == "layouts" else Path("mods") / name
        dest_dir = home / folder
        members = [p for p in files if p.is_relative_to(folder)]
        changes = []
        for rel in members:
            dest = home / rel
            if dest.exists():
                if dest.read_bytes() == (package / rel).read_bytes():
                    continue
                if name == "layouts" and not replace_layout:
                    print(f"Kept personal file {dest}. Use --replace-layout to back up and replace it.")
                    continue
                if backup is None:
                    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
                    backup = Path(tempfile.mkdtemp(prefix=f".herdr-worktree-backup-{stamp}-", dir=home))
                    print(f"Backup: {backup}")
                (backup / rel).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(dest, backup / rel)
            changes.append(rel)
        if not changes:
            continue
        fresh_mod = name != "layouts" and not dest_dir.exists()
        stage_parent = dest_dir.parent if fresh_mod else dest_dir
        stage_parent.mkdir(parents=True, exist_ok=True)
        # Stay on the target filesystem; Herdr ignores hidden staging directories.
        with tempfile.TemporaryDirectory(prefix=".worktree-install-", dir=stage_parent) as temp:
            stage = Path(temp) / "ready"
            stage.mkdir()
            for rel in changes:
                staged = stage / rel.relative_to(folder)
                staged.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(package / rel, staged)
            if fresh_mod:
                stage.rename(dest_dir)
            else:
                for rel in changes:
                    (home / rel).parent.mkdir(parents=True, exist_ok=True)
                    (stage / rel.relative_to(folder)).replace(home / rel)
        updated += len(changes)
    print(f"{home}: {updated} file(s) installed or updated.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--home", type=Path, default=default_home(), help="Herdr app configuration directory")
    parser.add_argument("--replace-layout", action="store_true", help="back up and replace a different installed layout or preview")
    args = parser.parse_args()
    try:
        install(PACKAGE, args.home.expanduser().resolve(), args.replace_layout)
    except (OSError, ValueError) as error:
        print(f"Install failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
