# Integration packages

`latest/` is the sole maintained repository source for the three per-action custom integrations. Edit each integration's uploadable files here; there is no separate action source tree or generated duplicate. Previous snapshots remain in Git history, not as upload choices.

- `state-machine` — Knowledge Retention Backend, used by the employee interview.
- `admin` — Knowledge Retention Admin (schema, query, bulk writeback); not the promotion tool.
- `coding-tools` — Langdock coding tools for development, inspection and promotion, with safeguards and limitations described in `handover-agent/knowledge/contributing-and-release.md`.

Each integration has a metadata-only root `manifest.json`; each `actions/<slug>/latest/` contains its own `code.js` and `action_manifest.json`. State-machine and coding-tools include `authTest.js`; the Admin source had none. The root manifest omits `actions` and `triggers` because the importer rejects them. No `_shared.js` is included.

Before upload, review the intended package's complete action inventory, code, per-action manifests, integration metadata and auth test where present. Check shared Backend helpers using the contributing process; the canonical helper is in `latest/state-machine/actions/get_runtime_state/latest/code.js`. A repository check alone does not establish live API compatibility, permissions, target identity or release success. The coding-tools key can operate on everything it is authorized to access, not just an intended environment; independently review targets and shared consumers. Explicit human approvals and appropriate permissions remain necessary.

To prepare an upload, zip the **contents of the chosen integration folder** (for example `latest/coding-tools/`) so `manifest.json` sits at the zip root; do not import merely because a bundle exists. The `actions/<slug>/latest/` importer layout and live upload are unverified. If an importer does not support this layout, stop rather than substituting an older snapshot.
