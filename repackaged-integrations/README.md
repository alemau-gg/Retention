# Integration package layouts

These folders contain per-action custom-integration bundles. The centralized source remains in `main-agent/integrations/` and `handover-agent/integrations/coding-tools/`; see those sources for behavior and limitations.

| Folder | Action layout | Status |
| --- | --- | --- |
| `latest/` | `actions/<slug>/latest/` | Current repository source packaged for an importer that accepts `latest`. Validate it as described below before use. |
| `v1/` | `actions/<slug>/v1/` | **Historical snapshot, not this release. Do not import for the new version.** It contains older action code and manifests, including destructive legacy coding-tools promotion/reset behavior. |

The folders are **not equivalent**. In particular, all 19 historical `v1/state-machine` actions differ from central source. The old `v1` layout was intended for instances whose importer only accepts `vN` folders, but compatibility is not a reason to import the old behavior. For such an instance, prepare and review a new versioned bundle from the current centralized sources; do not relabel or use the historical snapshot as current. Importer compatibility and all API behavior remain unverified in a live workspace.

`latest` contains:

- `state-machine` — Knowledge Retention Backend, used by the employee interview.
- `admin` — Knowledge Retention Admin (schema, query, bulk writeback); not the promotion tool.
- `coding-tools` — Langdock coding tools for development, inspection and promotion, with safeguards and limitations described in `handover-agent/knowledge/contributing-and-release.md`.

From the repository root, run `python3 repackaged-integrations/check_latest.py` to compare each latest action's code and complete manifest, action inventory, integration metadata and authentication test against central source. Re-run after any source change; a passing check proves only repository parity, not live API compatibility, permissions, environment bindings or release success. Explicit human approvals and environment-specific configuration remain necessary. To prepare an upload, zip the **contents of the chosen integration folder** (for example `latest/coding-tools/`) so `manifest.json` sits at the zip root; do not import merely because a bundle exists.

Integration `manifest.json` is metadata-only: top-level `actions` and `triggers` arrays are excluded because the importer rejects them. Each action has its own `code.js` and `action_manifest.json`. No `_shared.js` is included.
