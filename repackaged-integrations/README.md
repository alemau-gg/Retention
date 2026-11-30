# Integration packages

This folder contains only the current `latest/` per-action custom-integration packages. The centralized source remains in `main-agent/integrations/` and `handover-agent/integrations/coding-tools/`; see those sources for behavior and limitations. Previous bundle snapshots remain available in Git history, not as upload choices in the working tree.

`latest` contains:

- `state-machine` — Knowledge Retention Backend, used by the employee interview.
- `admin` — Knowledge Retention Admin (schema, query, bulk writeback); not the promotion tool.
- `coding-tools` — Langdock coding tools for development, inspection and promotion, with safeguards and limitations described in `handover-agent/knowledge/contributing-and-release.md`.

From the repository root, run `python3 repackaged-integrations/check_latest.py` to verify the latest-only layout and compare each package's action inventory, code, complete action manifest, integration metadata and authentication test against central source. Re-run after any source change; a passing check proves only repository parity, not live API compatibility, permissions, environment bindings or release success. Explicit human approvals and environment-specific configuration remain necessary. The current packages use `actions/<slug>/latest/`; importer compatibility is unverified. If an importer does not support this layout, do not import an older snapshot as a substitute.

To prepare an upload, zip the **contents of the chosen integration folder** (for example `latest/coding-tools/`) so `manifest.json` sits at the zip root; do not import merely because a bundle exists. Integration `manifest.json` is metadata-only: top-level `actions` and `triggers` arrays are excluded because the importer rejects them. Each action has its own `code.js` and `action_manifest.json`. No `_shared.js` is included.
