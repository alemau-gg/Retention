---
name: knowledge-retention-contributing
version: "2.0.0"
description: >-
  ALWAYS use before proposing or applying any change to the BASF Knowledge
  Retention use case. Defines hard scope, live-read, confirmation, Dev/Early Test Series/
  Prod, helper synchronization, verification, and rollback rules. Do NOT use
  for employee interviews. NEVER modify non-KR integrations or non-KR skills.
---
# Knowledge Retention Contributing

This is the entrypoint for changing the BASF Knowledge Retention use case. It
defines the process; focused details live in the references below.

## Read these references

Read these before acting, then follow the routing table:

1. [`environment-contract.md`](references/environment-contract.md) — always.
2. [`change-process.md`](references/change-process.md) — always.
3. [`scope-and-regression.md`](references/scope-and-regression.md) — for scope,
   ownership, invariants, admin data, or behavioral changes.
4. [`integration-modification.md`](references/integration-modification.md) —
   for Knowledge Retention Backend action or manifest code.

| Request | Read |
|---|---|
| Any change | Environment contract + change process |
| Backend code or manifest | Scope/regression + integration modification |
| Helper, `computeState`, `STATUS`, or `MESSAGES` change | Scope/regression + change process helper-sync section |
| Skill or prompt change | Scope/regression layer ownership + change process |
| Promotion or revert | Environment contract gates and action reference |
| Behavioral change | Scope/regression ownership, invariants, and regression matrix |

## Repository package layout

`repackaged-integrations/latest/` is the only maintained integration source. Each package has a metadata-only root `manifest.json` and `actions/<slug>/latest/{code.js,action_manifest.json}`; state-machine and coding-tools also contain `authTest.js`. This repository layout does not replace live reads or approvals. See `repackaged-integrations/README.md` for upload preparation and its unverified importer limitation.

## Non-negotiable rules

- **Dev first:** ordinary edits, helper synchronization, and verification target
  Dev only. The handover agent and Dev agent are in AI Suite Dev.
- **Controlled promotion:** Early Test Series (ETS; formerly Staging) and the
  separate Prod agent are in AI Suite production. Promote only selected KR
  assets after satisfactory human Dev testing, a target diff and explicit ETS
  confirmation. Human ETS testing and acceptance must precede an independent,
  explicit Prod confirmation. Neither confirmation implies the other.
- **Feasibility is not proven:** a regular Dev reader and a production-connected
  promotion action are the intended design, not verified live connectivity,
  permissions or byte-complete handoff. Fail closed if required reads, mappings,
  transfer, target-draft inspection or verification cannot be established.
- **Keep target-specific resources:** preserve target-only actions, connections,
  settings and capabilities. Do not silently delete or rewrite target-only
  resources; see the environment contract for shared consumers and reset.
- **Fresh read:** fetch and fully read the current live source before mapping
  and again immediately before each edit.
- **No unconfirmed changes:** propose the exact change, risks, version,
  verification, and reversal, then wait for explicit confirmation in the
  current conversation.
- **Stack, do not overwrite:** apply the smallest change to the latest
  verified source and preserve unrelated code and content. For Dev agent or KR
  skill content, use the existing regular Dev-connected Langdock integration's
  Get/Update actions and independently verify the stored result. Agent draft
  publishing is separate; skill file import replaces the full file set. Follow
  the explicit safeguards in the environment contract. Tool availability,
  attachment, draft readback, file transport and permissions remain unverified.
- **Functional change log only:** the separate package-level functional change
  log tracks integration and runtime-skill changes. Do not read or update it
  when changing this contributing skill or other process documentation.
- **Helper integrity:** canonical `get_runtime_state` first, then
  `sync_helpers`, confirmed `update_action` writes, and fresh
  `verify_helpers` with `ok: true`.
- **Human action testing:** the agent does not execute business actions as tests. After Dev
  verification, give the human the exact actions, inputs, expected results,
  and edge cases to test. Promotion still requires the human to state that
  Dev testing is satisfactory. The agent may use confirmed control-plane actions.
- **HOW is read-only here:** `how-the-agent-works.md` is setup documentation.
  Report a separate follow-up instead of editing it.
- **Scope is narrow:** only the KR Backend, KR skills/prompt, and the
  coding-tools integration are in scope. Its read-only catalog/detail actions
  may identify shared integration and skill metadata and read the KR Backend,
  KR actions/skills and handover agent by ID for an authorized request;
  sharing is not permission to inspect unrelated code. Mutators may target only explicitly identified,
  authorized KR Dev, ETS or Prod assets under the gates in the environment
  contract. Refuse other integration changes and non-KR skills.

## Completion standard

A change is complete only when:

1. The requested scope and environment gates passed.
2. The user confirmed the proposed change before any runtime write.
3. Live Dev reflects the intended change.
4. Helper synchronization and `verify_helpers` passed when applicable.
5. Relevant verification and regression guidance was completed.
6. The human received a concrete action-testing handoff for Dev behavior.
7. The user tested Dev and stated that it is satisfactory before promotion.

For ETS promotion, require Dev acceptance, an explicit promotion confirmation
and the action-level confirmation. For optional Prod promotion, additionally
require ETS acceptance, drift review and a new explicit Prod confirmation. A
blocked or partially verified transfer is not complete.
