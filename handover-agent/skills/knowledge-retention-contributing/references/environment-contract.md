# Environment contract and custom development actions

Read before every change. Distinguish the user's environment model and desired
flow from what the connected tools and permissions actually support.

## Environments and access

| Environment | Purpose | Boundary |
|---|---|---|
| **Dev** (AI Suite Dev) | Handover agent, Dev agent and active development | Ordinary edits, `sync_helpers` and `verify_helpers` are Dev-only. |
| **Early Test Series (ETS)** (AI Suite production; formerly Staging) | Separate stable test target and possible source for a Dev reset | Controlled promotion only, after human Dev acceptance and explicit ETS confirmation. |
| **Prod** (AI Suite production) | Separate production agent and assets | Optional promotion only after human ETS acceptance, drift review and a **new explicit Prod confirmation**. Never treat ETS approval as Prod approval. |

A proposed arrangement uses a regular Langdock integration to read Dev and a
production-connected custom action to receive source content and write ETS or
Prod. Workspace connection, API grants, payload limits, complete source bytes,
target draft reads and publication behavior are **not verified**. A key may reach
more than one ID. The revised `update_action` requires valid, pairwise distinct administrator-configured
Dev, ETS and Prod integration IDs, and requires the target to match
`devIntegrationId`; an administrator must verify the bindings. `sync_helpers` and `verify_helpers`
remain Dev-only by process and do not enforce an environment ID allowlist.
Confirm the workspace, source and target identity, connection, permissions and
selected KR assets with the administrator. Do not infer identity from labels,
reuse Dev IDs for another workspace or assume one-to-one mappings. Stop on
ambiguous, missing, unsupported or unauthorized access. The Dataverse reporting
integration is separate and is not the promotion mechanism.

## Mandatory gates

1. **Map and read:** Confirm KR scope. Read complete, current source and target
   assets and affected dependencies via appropriate permitted tools. Specify
   which version was tested; a default agent read may be published content or
   the draft only when never published, and is not proof of publication. Read
   target-only assets and identify shared integration/skill consumers before
   changing ETS, since the same assets may affect Prod. If complete permitted
   comparison is unavailable, stop for human comparison rather than guessing. Some
   coding-tool reads bound or project fields, clip text, or default missing
   arrays to empty without a complete truncation signal. In the revised
   `get_skill` and `get_agent`, a missing or non-array collection is `null`,
   with its `Available` flag `false` and `Truncated` flag `null` (`fileCount`
   is also `null`); an explicit empty array reports `[]`, `Available: true`
   and `Truncated: false`. This distinction is not proof the API returned a
   complete projection. Independently prove source and target completeness;
   if that is impossible, stop.
2. **Propose and confirm an edit:** Present exact assets, planned diff, version,
   dependency/blast radius, testing, verification and reversal. Wait for explicit
   confirmation in the current conversation. Silence, investigation requests or
   earlier approval do not authorize a new write. Structural, status,
   schema-semantic, helper-sync or hard-to-reverse changes also need explicit
   administrator approval. Re-read the live Dev artifact immediately before each
   edit and patch that exact source, preserving unrelated behavior.
3. **Dev integrity and human testing:** After a backend change, fetch the full
   relevant Dev action set and manifest; use Dev-only `verify_helpers` and
   require `ok: true`. For helper edits, change canonical `get_runtime_state`,
   call `sync_helpers`, review every update and blocker, obtain confirmation and
   write the approved updates via `update_action`, then verify on a fresh Dev
   fetch. Stop on any blocker or partial write even if proposals were returned;
   `sync_helpers` and `verify_helpers` do not enforce environment identity. Read back complete fields:
   the revised `update_action` compares action identity, scalars and supported input-field semantics (including provided field/option IDs), but cannot establish upstream API completeness. Independently re-read intended fields. If it returns `success: false` or an uncertain outcome, stop and inspect before retrying; the returned rollback payload is not an automatic rollback. Verify
   action inventory independently; helper verification compares existing helpers
   within that backend and is not proof that actions are present or a release
   succeeded. Do not use these Dev-only checks against ETS or Prod. Give the
   human exact actions, inputs, expected results and edge cases to test; the
   agent does not execute business actions as a test substitute. Wait until the
   human states Dev testing is satisfactory.
4. **ETS proposal and confirmation:** Select only intended changed assets;
   identify source version, mapped target IDs/connections, complete source and
   target contents, target-only resources, shared consumers, diff, reversible
   copy and test/verification plan. Keep target-only actions unless separately
   authorized for deletion; never silently delete or rewrite them. If a
   target-only non-admin action has an old shared helper, retain it and stop for
   a decision: neither rewrite nor delete it silently. Explicitly confirm ETS
   promotion, in addition to the action's confirmation. An action-level card is
   not a substitute for the preceding human Dev acceptance or reviewed diff.
5. **Write ETS and verify:** Only use a supported, authorized action whose
   interface can faithfully convey all in-scope source content and preserve
   target-specific resources. Validate the handoff is complete and unchanged.
   Re-read the target after writing and compare all relevant code, input-field
   properties and settings. Report warnings, partial failures and discrepancies;
   stop and re-read on failure or uncertainty, never blindly retry. A snapshot
   returned only after success is not a pre-write recovery guarantee. For skill
   snapshots, a list of paths is not a copy of file contents.
6. **ETS testing and separate Prod decision:** A human tests and explicitly
   accepts ETS. Publishing an agent does not freeze separate actions or skills:
   re-read the tested ETS source and Prod target, detect drift, review the new
   diff and impacts, then obtain a **separate, explicit** Prod confirmation and
   the action-level confirmation before any supported, authorized Prod write.
   Acceptance text supplied to an action is unverified evidence, not proof of
   human acceptance or a substitute for the fresh in-conversation confirmation.
   Perform fresh readback and report discrepancies. If any gate, mapping, read,
   permission or transfer is unavailable, stop; do not claim a release occurred.

## Asset-specific safeguards

- **Actions:** transfer selected names, slugs, descriptions, complete code,
  input fields (including all relevant properties) and confirmation settings;
  preserve target-only actions, connections and settings. Do not treat
  within-backend helper verification as a comparison between environments.
- **Agent (only if in scope):** map every action, skill and connection explicitly;
  preserve target name, knowledge, attachments, settings and capabilities
  unless expressly selected. Stop on unresolved mappings, unreadable full target
  draft, incomplete payload or unsupported publish. Publishing may activate
  unrelated draft changes; a published read alone cannot establish draft safety.
  A code-only update to an already attached stable action ID may not need an
  agent republish if that is confirmed for the target.
- **KR skill (only if in scope):** read description, instructions, complete file
  inventory and every supporting file; map attached integrations. Stop on a
  missing/incomplete list or unreadable/non-text file. Import may replace the
  entire file set. Preserve target-only files only if proven supported; otherwise
  explicitly approve complete replacement after reviewing its loss or stop.
  Do not modify non-KR skills. Check shared consumers before any write.

## Dev reset (reverse direction)

Revert is not a generic undo of an unpromoted experiment: it uses the intended
ETS baseline as source and writes Dev. Map and show all updates, creates and
potential effects, preserve a recoverable Dev copy, and obtain a separate
explicit reset confirmation and the action's confirmation. The old
`revert_to_staging` used one key and deleted Dev-only actions; the revised
repository action preserves them. Explain that this is not an exact mirror and
stop for a decision if retained Dev-only helpers are stale. A production-only
writer cannot write Dev; do not silently remove reset or invent access.

The revised action takes `devIntegrationId`, `stagingIntegrationId` (ETS),
`sourceVerified` set to `true`, `sourceDigests` (slug → independently copied reader
`transferDigest`), a complete reviewed `expectedDevActions` reader array and
`sourceIntegration` as an object or JSON string with `id`, `actionCount`,
`actionsTruncated: false` and all reader `actions`. Each action in the supplied
snapshots must have `transferComplete: true`. Alternatively explicitly set
`allowSameKeySourceRead: true` to read ETS with the Dev connection when access is
verified; source digests are still required. The Dev connection must have valid, pairwise distinct configured
`devIntegrationId`, `etsIntegrationId` and `productionIntegrationId` values;
the supplied Dev and ETS IDs must match their respective bindings. Confirm
workspace identity, permissions,
complete source and target content, field mappings and handoff integrity
independently; IDs, markers, attestation and digests do not authenticate the
source or prove upstream completeness. If an ETS read or Dev write is not
permitted or cannot be verified, stop and agree a supported recovery method.

The action compares the fresh Dev target with the reviewed snapshot, never
deletes Dev-only actions, and reports journal, uncertain writes, readback and a
pre-revert snapshot. Stop and re-read on failure, partial or uncertain result;
never blindly retry. Comparison and writes are not atomic; avoid concurrent
edits during reset because a write can overwrite a later change without the
readback detecting it. Snapshots returned only after a run do not replace a
separately secured pre-write recovery copy. Verify helper consistency and
inventory in Dev after the reset, and hand off testing as usual.

## Coding-tools actions

The control-plane integration's read actions use fixed documented GET paths;
callers cannot select an HTTP method, path or upstream URL. API key access is
bounded by what is shared with it, but sharing does not authorize inspection of
unrelated code or non-KR skills; follow the scope lock. Do not expose credentials. `get_agent` is by
ID (no workspace-wide list endpoint is assumed); `get_skill_file` validates
relative supported text paths and a 512 KB limit. Read live capabilities and
manifest before use; listed availability in the repo is not proof of live
attachment, permissions or connection reachability.

| Action | Use and boundary |
|---|---|
| `update_action` | Confirmed Dev-only ordinary action edit. The administrator-configured `devIntegrationId`, `etsIntegrationId` and `productionIntegrationId` must all be valid and pairwise distinct; the requested `integrationId` must match `devIntegrationId`. Verify these bindings independently; the guard cannot prove workspace identity. It rejects incomplete or unsupported source/intended definitions before writing; omitted values are retained and `inputFields` replaces the full list. It compares stored identity, scalars and supported input-field semantics after writing, including provided field/option IDs. On write or readback failure or mismatch it returns `success: false`, phase, uncertain outcome and rollback payload; stop and inspect before retrying. Re-read intended fields independently: its checks cannot prove the live API projection is complete. |
| `sync_helpers` | Dev-only read/proposal based on `get_runtime_state`; it may return proposed updates alongside blockers. Stop on blockers and review every patch before confirmed writes. |
| `verify_helpers` | Dev-only fresh within-backend helper consistency check. Exact helper text is compared after replacing the first matched `ACTION_SLUG`; whitespace and line endings are not normalized. It does not check required helper methods or manifest/input/auth contracts, and does not prove inventory completeness or release success; check them independently. |
| `promote_to_staging` | Historical slug for selected-action promotion; see invocation below. Native confirmation and all gates above still apply. Target-only actions are retained; stop and inspect on partial failure or mismatch. |
| `promote_agent_to_staging`, `promote_skill_to_staging` | Historical names. Repository versions are guarded to stop without writes while draft inspection, mapping and file replacement semantics remain unverified. Do not rely on an older installed version; never pass unmapped Dev IDs through to targets. |
| `revert_to_staging` | Historical name for a separately confirmed ETS-to-Dev reset; apply the reset gate above and inspect current behavior before use. |
| `list_integrations`, `get_integration`, `get_action` | Read shared catalog, integration/action definitions and stored code; `get_action` requires exactly one ID or safe slug. |
| `get_agent`, `list_skills`, `get_skill`, `get_skill_file` | Read shared agent by ID, skill catalog/metadata and validated UTF-8 files. A metadata file list is not file contents. |

### Selected-action promotion invocation (repository contract)

After the gates above, the intended production-connected
`promote_to_staging` action accepts `sourceEnvironment` (`Dev` for ETS or
`Early Test Series` for Prod), `sourceIntegrationId`, selected complete
`sourceActions`, `targetEnvironment` (`Early Test Series` or `Production`),
`targetIntegrationId`, a complete fresh reviewed `expectedTargetActions`
snapshot, `sourceVerified` set to `true`, and `sourceDigests` (action slug to the
`transferDigest` copied independently from the fresh source reader). Prod also
requires nonempty `productionAcceptance` text. Although optional in the manifest,
the action requires the connection auth fields `devIntegrationId`,
`etsIntegrationId` and `productionIntegrationId` to contain valid configured
UUIDs even for an ETS run; all three IDs must be pairwise distinct, and the
action binds source and target to their corresponding environment IDs. An administrator must validate those
bindings, the actual workspace and permissions. Its native confirmation is mandatory for
each call. Source attestation and acceptance text are caller-supplied, not proof
of source completeness, human testing or authorization. The digest can catch a
change to the canonical transferred fields, not missing upstream data,
provenance, or transport failure; independently establish complete bytes and
payload fidelity. A `transferComplete` marker means only that the reader did not
detect its known clipping/omission cases; it cannot prove the upstream API is
complete. Stop on unknown input-field properties or unresolved
`contextActionId` mappings. Do not assume the action is attached or that this
repository contract is deployed.

The action fetches and compares the target with the reviewed snapshot before
writing selected slugs; target-only actions are not deleted. It returns a
journal, target identification, and readback results; a failure can still mean
some writes occurred. Comparison and writes are not atomic: avoid concurrent
target edits, which can be overwritten without readback detecting the loss. Re-read and assess before any retry or recovery; even a
successful readback is not proof of helper consistency or complete release.
The target snapshot returned by a successful or partial run is no substitute for
an independently secured pre-write recovery copy. Selection, target identity,
shared-consumer impacts and separate acceptance/confirmations remain human gates.

Do not add `_shared.js`, `require`, `import`, npm packages or actions with
caller-controlled HTTP methods, paths or upstream URLs. All writes remain
subject to the scope, approval, human acceptance and verification gates above.
