#!/usr/bin/env python3
"""Check latest upload bundles against their centralized source; no service calls."""
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
PACKAGES = {
    "state-machine": ROOT / "main-agent/integrations/state-machine",
    "admin": ROOT / "main-agent/integrations/admin",
    "coding-tools": ROOT / "handover-agent/integrations/coding-tools",
}
errors = []

def check(condition, message):
    if not condition:
        errors.append(message)

def read_json(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        errors.append(f"Cannot read {path.relative_to(ROOT)}: {exc}")
        return None

package_root = ROOT / "repackaged-integrations"
latest = package_root / "latest"
# Standard unittest/module imports create bytecode here. It is not an upload
# bundle; allow only ordinary cache files, never other version directories.
root_dirs = {p.name for p in package_root.iterdir() if p.is_dir()}
check(root_dirs - {"__pycache__"} == {"latest"}, f"Unexpected package-root directories: {sorted(root_dirs)}")
cache = package_root / "__pycache__"
if cache.exists():
    check(not cache.is_symlink() and cache.is_dir() and all(
        p.is_file() and not p.is_symlink() and p.suffix == ".pyc" for p in cache.iterdir()
    ), "Unexpected contents in Python bytecode cache")
latest_dirs = {p.name for p in latest.iterdir() if p.is_dir()} if latest.is_dir() else set()
check(latest_dirs == set(PACKAGES), f"Package inventory mismatch: expected {sorted(PACKAGES)}, got {sorted(latest_dirs)}")

for name, source in PACKAGES.items():
    bundle = ROOT / "repackaged-integrations/latest" / name
    expected_entries = {"actions", "manifest.json"}
    if (source / "authTest.js").exists():
        expected_entries.add("authTest.js")
    actual_entries = {p.name for p in bundle.iterdir()} if bundle.is_dir() else set()
    check(actual_entries == expected_entries, f"{name}: unexpected or missing package entries: {sorted(actual_entries ^ expected_entries)}")
    manifest = read_json(source / "manifest.json")
    packaged = read_json(bundle / "manifest.json")
    if not isinstance(manifest, dict):
        continue
    metadata = {k: v for k, v in manifest.items() if k not in ("actions", "triggers")}
    check(packaged == metadata, f"{name}: metadata mismatch")
    actions = manifest.get("actions")
    if not isinstance(actions, list):
        errors.append(f"{name}: source actions missing or invalid")
        continue
    slugs = [a.get("slug") for a in actions if isinstance(a, dict)]
    check(len(slugs) == len(actions) and len(set(slugs)) == len(slugs)
          and all(isinstance(s, str) and s and Path(s).name == s for s in slugs),
          f"{name}: invalid or duplicate source action slugs")
    expected = set(slugs)
    actual = {p.name for p in (bundle / "actions").iterdir() if p.is_dir()} if (bundle / "actions").is_dir() else set()
    check(expected == actual, f"{name}: action inventory mismatch: expected {sorted(expected)}, got {sorted(actual)}")
    for action in actions:
        if not isinstance(action, dict) or not isinstance(action.get("slug"), str):
            continue
        slug = action["slug"]
        location = bundle / "actions" / slug / "latest"
        check(read_json(location / "action_manifest.json") == action,
              f"{name}/{slug}: action manifest differs from source")
        version_entries = {p.name for p in location.iterdir()} if location.is_dir() else set()
        check(version_entries == {"code.js", "action_manifest.json"}, f"{name}/{slug}: unexpected or missing latest files: {sorted(version_entries)}")
        src_code, dst_code = source / "actions" / (slug + ".js"), location / "code.js"
        try:
            check(src_code.read_bytes() == dst_code.read_bytes(), f"{name}/{slug}: code differs from source")
        except OSError as exc:
            errors.append(f"{name}/{slug}: cannot read code: {exc}")
        action_dir = bundle / "actions" / slug
        versions = {p.name for p in action_dir.iterdir() if p.is_dir()} if action_dir.is_dir() else set()
        check(versions == {"latest"}, f"{name}/{slug}: unexpected version directories: {versions}")
    src_auth, dst_auth = source / "authTest.js", bundle / "authTest.js"
    check(src_auth.exists() == dst_auth.exists(), f"{name}: authTest presence mismatch")
    if src_auth.exists() and dst_auth.exists():
        check(src_auth.read_bytes() == dst_auth.read_bytes(), f"{name}: authTest differs from source")
    print(f"{name}: checked {len(actions)} actions")

if errors:
    print("\n".join(errors), file=sys.stderr)
    sys.exit(1)
print("Latest bundles match central source (repository parity only).")
