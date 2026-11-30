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
actual target draft visibility, publication behavior and permissions are **not verified live**. A key may reach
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
   which version was tested. The public Agent GET contract defaults to published
   if present, otherwise draft; `version=draft` selects draft and requires edit
   access. Repository `get_agent` uses the default and bounds/projects fields;
   its result is not a complete draft snapshot or proof of testing. Read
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

## Dev agent and KR skill content: regular Langdock actions

This workflow is performed by the handover agent itself through the existing
**regular Dev-connected Langdock integration**, not by adding a coding-tools
mutator or infrastructure. Confirm the attached actions, connection, Dev
workspace, exact KR asset identity and edit permissions before starting. The
following action names are in the integration catalog, not proof they are
attached or usable in this installation. A production-connected promotion action
is not the Dev editor, and the separate Dataverse Admin integration is not a
release or content-edit tool.

1. **Identify and read.** Use **Get agent** for the selected Dev agent or **Get
   skill** for the selected KR skill; use **Get skill file** with each exact path
   when relevant, and identify all affected references and shared consumers.
   Verify the exact current content, dependencies, target and version. Regular
   Get agent exposes `agentId` and `includeDetails`, but no draft version selector;
   `includeDetails` does not select a draft. The public Agent GET defaults to the
   published version when present, otherwise the draft. Obtain the actual current
   Dev draft through an authorized version-aware read or human builder inspection
   before editing. A default Get agent result, absent field, stale document or
   incomplete read is not proof of the current draft. If a necessary reliable
   draft or skill read is unavailable, stop rather than inventing the base.
2. **Propose and confirm.** Show the precise before/after, affected references,
   dependencies, shared consumers, risk, verification and recovery. Obtain explicit
   approval for this specific Dev edit in the current conversation. Re-read the
   verified current source immediately before writing; stop and remap on drift.
3. **Update agent draft.** Use regular **Update agent** with `agentId` and only
   explicitly approved changed fields, for example `instruction` or `description`.
   The catalog takes strings: only an explicitly approved empty string clears
   either field. Omit unrelated fields and `access`; access updates apply
   immediately. Provided arrays such as actions, conversation starters, skill IDs,
   subagents and workflows replace entire arrays, not merge. Never reconstruct
   an array from a published or incomplete projection: retain all intended entries,
   connections and confirmation settings, disclose omitted/deleted-reference risk,
   and stop if complete preservation cannot be established. If an array replacement
   is necessary, show its entire contents and obtain specific approval.
4. **Verify draft; separately publish only if requested.** Update changes the
   draft, not the active version. Do not equate an update result or default Get
   agent read with a verified draft: use an authorized version-aware read or have
   a human inspect the full resulting draft and report the evidence. If that is
   unavailable, report the draft update as unverified, stop and do not publish.
   Before **Publish agent**, a human must inspect the entire draft, including
   unrelated and API-invisible changes; coordinate a halt to concurrent editing,
   show impact and obtain a fresh explicit Dev publication confirmation. Publishing
   activates the entire draft; it is not ETS or Prod promotion and does not approve
   either. Re-read the published version and compare the intended content when
   supported. If an uncertain result occurs, inspect before retrying; no atomic
   compare-and-swap is established.
5. **Update skill metadata or instructions.** Prefer regular **Update skill**
   with `skillId` and only the approved `instructions`, `description` or other
   intended metadata; omit unrelated fields and `integrationIds` unless the full
   replacement is explicitly intended and approved. This action does not accept a
   supporting-file set. Re-read with **Get skill** and relevant **Get skill file**
   calls to compare changed content and retained files; surface missing evidence.
   Skill updates are not an agent draft publication, and shared consumers may see
   changes: assess their impact and secure approval first.
6. **Update supporting files only with a safe full-set import.** Regular **Import
   skill** accepts a file, `fileType` (`md` or `zip`), `mode` (`upsert` to update
   by slug) and optional `integrationIds`. Upserting replaces the whole stored
   file set, and can create a new skill if no matching editable slug exists.
   Independently verify the exact target ID/slug and workspace; obtain current
   root `SKILL.md`, full inventory, every existing file byte and intended mapping;
   retain all unchanged/target-only supporting files and integrations. The
   regular Get skill catalog promises paths, not necessarily checksums or sizes;
   use only integrity evidence actually returned. Get skill file provides text,
   not a reliable binary copy. Stop if files or metadata are unreadable,
   incomplete, unsupported, binary or cannot be reproduced, if archive transport
   is unavailable, or if target identification/routing is ambiguous. Never
   silently remove files. Show the complete replacement manifest, file/content
   diff and risks; obtain separate explicit full-replacement approval, then use
   **Import skill** only if safe transport and preservation are established.
   Re-read metadata and each file to verify contents and mappings. The public API
   says unsupported archive types can be skipped; a nominal success is not proof
   of preserving every file. Report partial or uncertain outcomes and reconcile
   before retrying.

Public references: [Agent GET](https://docs.langdock.com/en/developer/agents-api/agent-get),
[Agent Update](https://docs.langdock.com/en/developer/agents-api/agent-update),
[Agent Publish](https://docs.langdock.com/en/developer/agents-api/agent-publish),
[Update Skill](https://docs.langdock.com/api-endpoints/skills/update-skill), and
[Import Skill](https://docs.langdock.com/api-endpoints/skills/import-skill).
Public API contracts do not prove the regular action wrapper exposes every API
parameter, or establish live permissions, attachment, file transport or behavior.
After Dev verification, give the human a concrete test handoff and require
satisfactory Dev acceptance before the separately confirmed ETS release.

## Asset-specific safeguards

- **Actions:** transfer selected names, slugs, descriptions, complete code,
  input fields (including all relevant properties) and confirmation settings;
  preserve target-only actions, connections and settings. Do not treat
  within-backend helper verification as a comparison between environments.
- **Agent (only if in scope):** map every action, skill and connection explicitly;
  preserve target name, knowledge, attachments, settings and capabilities
  unless expressly selected. Stop on unresolved mappings, incomplete payload or
  unsupported publish. Agent preparation can copy selected fields without
  touching actions, or, with separately confirmed mappings, replace the action
  array with visible target actions and mapped additions. GET omits missing or
  soft-deleted action references; replacement can drop these unseen references,
  so disclose the risk and do not claim exact preservation. If unacceptable,
  stop or use a separately approved supported manual route. Before publishing,
  a human must inspect the entire draft in the
  builder, including unrelated changes and content omitted by the API; a published
  read or draft GET alone cannot establish whole-draft fidelity.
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
`sourceVerified` set to `true`, independently reviewed `expectedSourceSlugs`
for the complete ETS action inventory, `sourceDigests` (slug → independently
copied reader `transferDigest`), a complete reviewed `expectedDevActions` reader array and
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

The action requires the source slugs to exactly match the reviewed inventory and rejects known incomplete/truncated upstream inventories; these checks and `sourceVerified` cannot prove unseen upstream data. It processes every action in the ETS source baseline, not a selectable subset; review and obtain approval for the entire resulting Dev diff before running it. It compares the fresh Dev target with the reviewed snapshot, never
deletes Dev-only actions, and reports journal, uncertain writes, readback and a
pre-revert snapshot. It maps target field IDs by slug and option IDs by value,
rejecting ambiguous or missing target IDs, rather than copying source IDs;
provider identity semantics and generated IDs must still be verified live. Each
reset replaces the whole target input-field schema, but the action refuses the
entire operation before writes if a target field or option is absent from the
ETS source. Highlight such differences; intended removals require a separately
approved, supported manual operation. Stop and re-read on failure, partial or uncertain result;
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
| `promote_agent_to_staging`, `promote_skill_to_staging` | Historical names for agent and skill transfers; see invocation below. Both accept supplied-source or authorized same-key reads with reviewed target snapshots and mappings. Agent preparation and publication are separate invocations; publication applies to the whole reviewed target draft. Skill import and readback remain unverified live. Never pass unmapped IDs through or treat mock success as live proof. |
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
writing selected slugs; target-only actions are not deleted. It maps target field
IDs by field slug and option IDs by value instead of copying source IDs, refusing
missing or ambiguous identities and verifying generated IDs and retained target
identities at readback. Live provider identity semantics remain unverified. An
updated action replaces its full target input-field schema, but this transfer
refuses the entire operation before writes if a target field or option is absent
from source. Highlight such differences; intended removals require a separately
approved, supported manual operation. It
returns a journal, target identification, and readback results; a failure can still mean
some writes occurred. Comparison and writes are not atomic: avoid concurrent
target edits, which can be overwritten without readback detecting the loss. Re-read and assess before any retry or recovery; even a
successful readback is not proof of helper consistency or complete release.
The target snapshot returned by a successful or partial run is no substitute for
an independently secured pre-write recovery copy. Selection, target identity,
shared-consumer impacts and separate acceptance/confirmations remain human gates.

### Conditional agent and skill transfer interfaces (repository only)

These are historical action slugs, not evidence that the revised code is attached
or usable in a real workspace. Both require the mandatory human testing, scoped
diff, separate action-level confirmation, target identification, recovery and
readback gates above. Prod also needs human ETS acceptance and a **fresh separate
Prod confirmation**. `productionAcceptance`, `sourceVerified` and other flags
are caller assertions, not evidence of the human decision, provenance or API
completeness. Stop for incomplete source, target or mappings. Verify installed
code, permissions, environment bindings and actual provider behavior before use.

**Agent (`promote_agent_to_staging`):** the historical name covers three
operations: `inspect`, `prepare` (default), and `publish`. The action retains
its native confirmation. Configure `agentEnvironmentBindings` as JSON with
nonempty, disjoint UUID arrays for `Dev`, `Early Test Series`, and `Production`;
independently verify each bound workspace and agent identity. The ID binding is
not proof of authorization. Inspect installed code and permissions first; this is
an offline-tested repository contract, not proof it is deployed or live-compatible.

1. `inspect` reads `targetEnvironment` (Dev, ETS or Prod) and `targetAgentId`,
   using `inspectVersion` (`draft` default, or `published`) and
   `inspectIncludeIcon` (`true` default). It returns the visible `agent` snapshot;
   a read is not a release approval. Use a fresh target draft snapshot including
   icon for `expectedTargetDraft`. For an authorized same-key source read, use
   an inspection with `inspectIncludeIcon: false` to obtain `expectedSourceAgent`.
   Inspect requires configured agent bindings and reachable read access.
2. Before `prepare`, the human reviews the entire target draft in the builder,
   including unrelated edits and API-invisible content, along with the exact source,
   version, diff, target-specific settings, mappings, risks and recovery copy.
   Record satisfactory Dev testing and explicitly confirm the ETS draft write;
   for Prod first record ETS acceptance and obtain a fresh explicit Prod write
   confirmation. Pass `sourceEnvironment`, `sourceAgentId`, `sourceReadMode`
   (`supplied` with reviewed raw `sourceAgent`, or `same-key` with exact reviewed
   `expectedSourceAgent`), `sourceVerified: true`, and optional `sourceVersion`
   (`draft` or `published`; defaults to Dev draft and ETS published). In supplied
   mode `sourceVersion` is only a caller assertion and cannot verify the supplied
   bytes. Independently verify the tested version and selected content. The
   bounded default `get_agent` reader cannot select Dev draft and may return
   published; selected untruncated fields may be usable only if their version
   and completeness are independently established, not as proof of unreturned
   settings. Use an authorized version-aware read or export when needed. Pass
   target environment/ID, exact reviewed
   `expectedTargetDraft`, `targetDraftVerified: true`,
   `noConcurrentEditsConfirmed: true`, `writeConfirmed: true`, and the applicable
   nonempty `devTestAcceptance` (ETS) or `productionAcceptance` (Prod). These
   assertions do not prove consent, testing, provenance, source completeness or
   the edit freeze; the actual human gates and native confirmation remain necessary.
3. For selected fields supply `copyFields`: `instruction`, `description`,
   `emojiIcon`, `temperature`, `conversationStarters`, `model`, `webSearchEnabled`,
   `imageGenerationEnabled`, or `extendedThinking`. At least one field or action
   mapping is required. Selected null `instruction` or `description` is sent as an
   empty string to clear it; readback accepts null or empty only for a selected
   clear. Null `emojiIcon` is passed as null; incompatible values and values
   outside the supported write limits are rejected. The live representation
   after a clear is unverified. Unselected target settings and skill/knowledge
   attachments are not copied. If action changes are desired, explicitly map every
   visible source action UUID to a vetted target UUID in `actionMappings`, verify
   target action, integration, connection, permission and scope manually, set
   `actionMappingVerified: true` (a caller assertion, not proof), and separately
   approve the full replacement (`actionReplacementConfirmed: true`).
   The action constructs the replacement from all visible target actions plus
   mapped additions, keeping the stricter confirmation setting. **This is not
   exact preservation:** GET omits missing or soft-deleted action references and
   PATCH drops those unseen references. If that loss is unacceptable or its impact
   cannot be assessed, stop or choose a separately approved supported manual path.
   No source skill IDs or connections are transferred; handle desired skill or
   connection differences separately through an authorized route.
4. Check `draft_staged_not_published`, the resulting visible snapshot and reported
   differences; re-read and reconcile uncertain writes or mismatches before any
   retry. Preparation is not publication. Have the human inspect the entire
   resulting draft again in the builder. Then invoke `publish` separately with
   target environment/ID, the fresh reviewed `expectedTargetDraft`,
   `targetDraftVerified: true`, `noConcurrentEditsConfirmed: true`, and
   `publishConfirmed: true`; for ETS, supply `devTestAcceptance` after Dev
   acceptance and separately confirm the ETS publication. For Prod, supply
   `productionAcceptance` after ETS acceptance and obtain a new explicit Prod
   confirmation. An optional
   `publishDescription` is nonempty and at most 100 characters. Native confirmation
   still applies. `published_visible_fields_match` means the provider reported a
   version and visible published readback matched; it does not prove invisible
   settings or a race-free release. `no_changes`, uncertain, unavailable or
   mismatch outcomes require inspection and reconciliation, not blind retry.

The public [Agent GET](https://docs.langdock.com/en/developer/agents-api/agent-get)
documents `GET /agent/v1/get?agentId=...&version=draft`, edit access for draft,
and `{status, agent}`; default is published if present, otherwise draft. It omits
missing or soft-deleted action references, skill file templates and deleted
subagents/workflows; access describes the live version, and preselected OAuth
connections are not supported. Public [Update](https://docs.langdock.com/en/developer/agents-api/agent-update)
documents partial draft `PATCH /agent/v1/update`; supplied arrays replace and
access changes apply immediately. Public [Publish](https://docs.langdock.com/en/developer/agents-api/agent-publish)
documents `POST /agent/v1/publish` with `agentId` and optional description; it
publishes the **entire** current draft as the active version. Prose and OpenAPI
schemas differ on some skill, subagent, workflow, icon and input-field details;
missing fields are not evidence of empty values. No documented conditional
publish-by-revision or compare-and-swap exists: human review and a coordinated
edit freeze reduce but cannot eliminate concurrent-change risk. Mocks do not
establish real permissions, provider behavior or complete API fidelity.

**Skill (`promote_skill_to_staging`):** configure `skillEnvironmentBindings`
as JSON with `Dev`, `Early Test Series`, and `Production` UUID arrays, with no
ID appearing twice. Configure `skillIntegrationEnvironmentBindings` as a JSON
object with disjoint UUID arrays keyed `Dev`, `Early Test Series`, `Production`,
and `Shared`; every source integration must be in its source environment or
Shared and every mapped target must be in its target environment or Shared.
These configured lists do not prove workspace identity or intended mapping:
independently verify them. Supply `sourceEnvironment`, `sourceSkillId`, explicit `sourceMode` (`supplied`
or authorized `same-key`), complete reviewed `sourceSnapshot` in both modes,
`sourceVerified: true`,
`targetEnvironment`, `targetSkillId`, complete reviewed
`expectedTargetSnapshot`, and `integrationMappings` mapping every source
integration UUID to its intended target UUID. Target-only integration IDs and
supporting files are retained in the intended import payload.

Each supplied or reviewed snapshot has `skill: {id, name, slug, description,
instructions, integrationIds, integrationIdsAvailable: true,
integrationIdsTruncated: false}`, `rootFile: {path: "SKILL.md", sizeBytes,
sha256, content}`, `files: [{path, sizeBytes, sha256, content}]`,
`filesAvailable: true`, `filesTruncated: false`, `filesComplete: true`, and
`fileCount` equal to the full **supporting-file** array length (the root file is
separate). Read the exact root and every supporting UTF-8 file; `sizeBytes` and
SHA-256 must match their bytes. Missing, truncated, unsupported, binary,
oversized or ambiguous files stop the transfer. Same-key mode re-reads and
compares the source with the reviewed snapshot; it does not waive independent
completeness verification. The action accepts only restricted unambiguous root
frontmatter: it uses the source body and description, keeps the target identity,
preserves compatible target-only metadata and rejects conflicting or unsupported
frontmatter instead of silently discarding it. Consult the current code for
supported syntax; this is not an arbitrary YAML or byte-preserving round trip.

It checks the reviewed target against a fresh target read and requires a
complete, unambiguous visible target-slug catalog result before import, then
checks mapped integration IDs are readable via the target connection. Detail
reads reject known continuation indicators; catalog reads follow valid `nextCursor`
values up to 20 pages and reject repeated or invalid cursors, duplicate identities
and unsupported pagination signals or structures. An absent or null cursor is
terminal. Neither
visibility nor ID reachability proves global slug uniqueness, correct workspace,
intended mapping or provider import routing. Shared integration bindings are
explicit references, not edits to those integrations; review shared-consumer
impacts separately. The action reports a no-op without importing if already
matched; otherwise it imports merged content and attempts observable readback; incomplete or uncertain results are not
success and need investigation. Live file-list completeness, import/upsert,
frontmatter, hidden-setting and readback semantics and source provenance remain
unverified. A mock pass cannot establish them. No CAS is known: prevent
concurrent edits and preserve an independent recovery copy.

Do not add `_shared.js`, `require`, `import`, npm packages or actions with
caller-controlled HTTP methods, paths or upstream URLs. All writes remain
subject to the scope, approval, human acceptance and verification gates above.
