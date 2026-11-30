# Handover agent knowledge: inventory and setup

These files are repository sources for the administrator-facing Knowledge Retention handover agent. They are **not automatically attached or synchronized** to an agent just because they exist in Git. Live attachment, ingestion, connections, permissions and target configuration are not established by this repository.

## Knowledge to supply

An authorized human setting up or updating the handover agent should supply **all** of the following, from the same reviewed repository revision, through a supported knowledge attachment or sync mechanism:

| File | Purpose |
|---|---|
| `README.md` (this file) | Inventory, setup, source and safety boundaries |
| `../how-the-agent-works.md` | Existing structural reference: employee architecture, state, transitions, canonical conflicts and edge cases. Keep this document; the focused files complement it, not replace it. |
| `main-agent.md` | Employee-facing prompt, skills and interview flow |
| `workflows.md` | Scheduled workflows, their interactions and safe testing considerations |
| `integrations-and-data.md` | Integration actions, data and schema-first reporting; reporting is separate from release tooling |
| `contributing-and-release.md` | Change safeguards, proposed version flow and its Mermaid diagram, and limitations |

Paths in this table are relative to `handover-agent/knowledge/`. The sole maintained integration source is `repackaged-integrations/latest/`: its root metadata and per-action `code.js` and `action_manifest.json` files are implementation references, not proof of what is deployed. If a link is not navigable in the agent's knowledge interface, provide the referenced file itself; do not assume relative links grant access to repository contents.

## Separate configuration, not knowledge attachments

- Configure `../system-prompt.md` as the handover agent's instructions using the supported setup process. It is not a substitute for the knowledge files.
- Provide the `knowledge-retention-contributing` and `debug-agent` skills, including their required referenced files, through the supported skill mechanism. Supplying this knowledge index does not install or activate a skill. Consult `../skills/knowledge-retention-contributing/SKILL.md` and `../skills/debug-agent/SKILL.md` for their actual contents and routing.
- Independently verify the permitted live read/edit, Knowledge Retention Admin reporting and promotion connections and action attachments. Never treat a reporting connection as promotion tooling, or repository action code as evidence of live permissions or successful setup. Do not copy secrets into knowledge files.

## Setup and refresh checklist

1. Review the intended revision, target agent and environment. Attach each file above explicitly, or configure a supported sync that includes **every** listed file, including the diagram in `contributing-and-release.md` and the existing structural reference. Remove or replace outdated copies where the platform supports this; avoid leaving contradictory versions.
2. Separately configure the prompt and skills as above. Confirm the full content of each supporting skill reference is accessible through its skill mechanism. Check that the diagram's Mermaid source is present even if the interface does not render it visually.
3. Check ingestion or sync status using the available platform evidence. Then ask the handover agent to identify the knowledge sources and answer a representative question from each file, including the diagram's approval boundaries; compare its answer with the supplied revision. A setup is not verified if a file is missing, stale, inaccessible, or only assumed to have been indexed. Resolve the issue and repeat the check before relying on it.
4. After changes, repeat the review, attachment/sync and retrieval checks for the same complete inventory. Record the reviewed revision and the evidence of successful availability separately; a repository commit alone is not evidence that an agent uses it.

## Source and safety boundaries

These documents describe repository evidence and agreed intent, not live deployment. When current implementation, target mappings or permissions matter, inspect the authorized current sources; label anything unverified. The proposed Dev → Early Test Series → optional production flow, source-content transfer and production-connected promotion action require separate feasibility and configuration verification. Human Dev testing and Early Test acceptance are distinct from a later, explicit production confirmation. Preserve target-specific IDs, connections and settings; do not silently delete target-only assets. On uncertain or partial writes, stop and inspect before retrying. No knowledge attachment authorizes changes to an agent, an integration, records, production or email.
