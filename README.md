# Retention

Knowledge Retention agent sources, split by agent.

## Layout

- **`main-agent/`** — employee-facing interview agent: `system-prompt.md` and the interviewing, reporting and discovery-prefill skills.
- **`handover-agent/`** — administrator-facing agent: `system-prompt.md`, `how-the-agent-works.md`, `contributing.md`, skills and knowledge.
- **`repackaged-integrations/latest/`** — the sole maintained integration source, in uploadable per-action packages:
  - `state-machine/` — Knowledge Retention Backend, used by the employee interview.
  - `admin/` — Knowledge Retention Admin (schema, query, bulk writeback), not used by the employee interview.
  - `coding-tools/` — inspection, Dev development, promotion and reset tools.
- **`workflows/`** — scheduled Langdock workflows (manager completion notice, employee reminders) built on the Admin integration; see its README.

For package structure, upload preparation and limitations, see `repackaged-integrations/README.md`. Skill folder names and action slugs match Langdock; do not rename them.
