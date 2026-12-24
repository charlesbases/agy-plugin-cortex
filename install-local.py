#!/usr/bin/env python
"""Prepare or sync a local Antigravity plugin installation (Python 3.12+)."""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
from pathlib import Path
from shutil import copyfile
from tempfile import TemporaryDirectory

IGNORED_DIRS = {"__pycache__", "node_modules"}
IGNORED_FILES = {".DS_Store", "Thumbs.db", Path(__file__).name}
PLUGIN_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")


def normalize_path(value: str) -> Path:
    if os.name == "nt" and len(value) >= 3 and value[0] == "/" and value[2] == "/" and value[1].isalpha():
        return Path(f"{value[1].upper()}:{value[2:]}")
    return Path(value)


def default_config_root() -> Path:
    return Path.home() / ".gemini" / "config"


def load_manifest(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise RuntimeError(f"Plugin manifest must be a JSON object: {path}")
    return data


def resolve_plugin_id(manifest: dict, repo_root: Path) -> str:
    manifest_name = manifest.get("name")
    candidate = manifest_name.strip() if isinstance(manifest_name, str) and manifest_name.strip() else repo_root.name.strip()
    if not candidate or candidate in {".", ".."} or not PLUGIN_ID_RE.fullmatch(candidate):
        raise RuntimeError(f"Invalid plugin ID '{candidate}' resolved from manifest/directory: {repo_root}")
    return candidate


def iter_plugin_entries(source: Path) -> list[Path]:
    entries: list[Path] = []
    for entry in sorted(source.iterdir(), key=lambda item: item.name):
        name = entry.name
        if name.startswith("."):
            continue
        if entry.is_dir() and name not in IGNORED_DIRS:
            entries.append(entry)
        elif entry.is_file() and name not in IGNORED_FILES:
            entries.append(entry)
    return entries


def install_plugin_directory(source: Path, destination: Path, plugin_id: str) -> None:
    if os.name != "nt":
        destination.symlink_to(source, target_is_directory=True)
        return

    import _winapi

    # Antigravity discovers the real plugin directory and follows directory junctions inside it.
    with TemporaryDirectory(prefix=f".{plugin_id}-", dir=destination.absolute().parent) as directory:
        staged_plugin = Path(directory) / destination.name
        staged_plugin.mkdir()
        created_junctions: list[Path] = []
        try:
            for entry in iter_plugin_entries(source):
                target = staged_plugin / entry.name
                if entry.is_dir():
                    _winapi.CreateJunction(str(entry), str(target))
                    created_junctions.append(target)
                elif entry.is_file():
                    copyfile(entry, target)
            staged_plugin.rename(destination)
        finally:
            for junction in created_junctions:
                if os.path.lexists(junction):
                    junction.rmdir()


def is_link_or_junction(path: Path) -> bool:
    return path.is_symlink() or (os.name == "nt" and os.path.isjunction(path))


def same_target(a: Path, b: Path) -> bool:
    try:
        return os.path.samefile(a, b)
    except OSError:
        return False


def sync_existing_installation(source: Path, destination: Path) -> str:
    if same_target(source, destination):
        return "already linked" if is_link_or_junction(destination) else "in-place"
    if os.name != "nt":
        raise RuntimeError(f"Existing installation does not link to {source}: {destination}")
    if is_link_or_junction(destination) or not destination.is_dir():
        raise RuntimeError(f"Existing installation conflicts with {source}: {destination}")

    import _winapi

    entries = iter_plugin_entries(source)
    for entry in entries:
        target = destination / entry.name
        if not os.path.lexists(target):
            continue
        if entry.is_dir():
            if not (is_link_or_junction(target) and same_target(entry, target)):
                raise RuntimeError(f"Existing directory entry conflicts with {entry}: {target}")
        elif entry.is_file():
            if target.is_dir() or is_link_or_junction(target):
                raise RuntimeError(f"Existing file entry conflicts with {entry}: {target}")

    for entry in entries:
        target = destination / entry.name
        if entry.is_file():
            copyfile(entry, target)
        elif entry.is_dir() and not os.path.lexists(target):
            _winapi.CreateJunction(str(entry), str(target))

    source_names = {entry.name for entry in entries}
    source_norm = os.path.normcase(str(source.resolve()))
    for existing in destination.iterdir():
        if existing.name in source_names or not os.path.isjunction(existing):
            continue
        raw_target = os.readlink(existing).removeprefix("\\\\?\\")
        target_norm = os.path.normcase(os.path.abspath(raw_target))
        if target_norm.startswith(source_norm + os.sep) and not os.path.exists(raw_target):
            existing.rmdir()
    return "synced"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gemini-config-root")
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parent
    manifest_path = repo_root / "plugin.json"
    if not manifest_path.is_file():
        raise RuntimeError(f"Plugin manifest not found: {manifest_path}")
    manifest = load_manifest(manifest_path)
    plugin_id = resolve_plugin_id(manifest, repo_root)

    raw_config_root = (args.gemini_config_root or os.environ.get("GEMINI_CONFIG_ROOT") or "").strip()
    config_root = normalize_path(raw_config_root) if raw_config_root else default_config_root()
    plugin_dir = config_root / "plugins" / plugin_id

    if not os.path.lexists(plugin_dir):
        plugin_dir.parent.mkdir(parents=True, exist_ok=True)
        install_plugin_directory(repo_root, plugin_dir, plugin_id)
        status = "installed"
    else:
        status = sync_existing_installation(repo_root, plugin_dir)

    display_name = manifest.get("displayName") or manifest.get("name") or plugin_id
    print(f"Plugin ID: {plugin_id}")
    print(f"Plugin path: {plugin_dir} ({status})")
    if (repo_root / "hooks.json").is_file() and shutil.which("node") is None:
        print("Warning: 'node' was not found on PATH; hooks in hooks.json require Node.js 18+.", file=sys.stderr)
    print(
        f"{display_name} is discovered and enabled by default "
        "(manage in Plugins > Installed; refresh or restart AGY if the UI list has not cached a newly added plugin)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
