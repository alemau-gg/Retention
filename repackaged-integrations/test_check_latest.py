#!/usr/bin/env python3
"""Synthetic regression checks for upload-package parity and latest-only layout."""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent


class LatestBundleCheck(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        for path in ("repackaged-integrations", "main-agent/integrations", "handover-agent/integrations"):
            shutil.copytree(ROOT / path, self.root / path, dirs_exist_ok=True,
                            ignore=shutil.ignore_patterns("__pycache__"))
        self.bundle = self.root / "repackaged-integrations/latest/coding-tools"

    def run_check(self):
        return subprocess.run(
            ["python3", str(self.root / "repackaged-integrations/check_latest.py")],
            capture_output=True, text=True, check=False,
        )

    def test_exact_parity_succeeds(self):
        result = self.run_check()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Latest bundles match central source", result.stdout)

    def test_conventional_python_bytecode_cache_is_allowed(self):
        cache = self.root / "repackaged-integrations/__pycache__"
        cache.mkdir()
        (cache / "test_check_latest.cpython-311.pyc").write_bytes(b"synthetic bytecode")
        result = self.run_check()
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_unexpected_content_in_bytecode_cache_is_rejected(self):
        cache = self.root / "repackaged-integrations/__pycache__"
        cache.mkdir()
        (cache / "old-bundle.zip").write_bytes(b"synthetic archive")
        result = self.run_check()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Unexpected contents in Python bytecode cache", result.stderr)

    def test_historical_root_directory_is_rejected(self):
        (self.root / "repackaged-integrations/v1").mkdir()
        result = self.run_check()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Unexpected package-root directories", result.stderr)

    def test_unknown_latest_package_is_rejected(self):
        (self.root / "repackaged-integrations/latest/old-package").mkdir()
        result = self.run_check()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Package inventory mismatch", result.stderr)

    def test_extra_action_version_is_rejected(self):
        (self.bundle / "actions/get_action/v1").mkdir()
        result = self.run_check()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("unexpected version directories", result.stderr)

    def test_manifest_field_drift_is_rejected(self):
        path = self.bundle / "actions/get_action/latest/action_manifest.json"
        manifest = json.loads(path.read_text())
        manifest["inputFields"][0]["required"] = not manifest["inputFields"][0]["required"]
        path.write_text(json.dumps(manifest))
        result = self.run_check()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("action manifest differs from source", result.stderr)

    def test_code_drift_is_rejected(self):
        path = self.bundle / "actions/get_action/latest/code.js"
        path.write_text(path.read_text() + "\n// synthetic drift\n")
        result = self.run_check()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("code differs from source", result.stderr)

    def test_extra_latest_file_is_rejected(self):
        (self.bundle / "actions/get_action/latest/old.js").write_text("// historical")
        result = self.run_check()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("unexpected or missing latest files", result.stderr)


if __name__ == "__main__":
    unittest.main()
