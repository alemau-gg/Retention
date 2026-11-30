# Integrations and data: administrator guide

This guide describes repository behavior, not proof of a live connection, schema, permissions, action attachment or deployment. For the actual task, discover the available tools and check the target environment; if an action or access is unavailable, say so and stop rather than inventing a result. Read the current action manifest and implementation when exact behavior matters. The reporting integration is **not** the promotion tool.

## Which integration does what?

| Asset | Purpose and boundary |
|---|---|
| **Knowledge Retention Backend** (`repackaged-integrations/latest/state-machine/`) | Employee interview state machine, scoped to the caller's interview. It reads/writes interview data and uses Microsoft Graph for SharePoint files. The backend returns `instruction`/`nextAction`; do not infer a person's current step from a report or chat. |
| **Knowledge Retention Admin** (`repackaged-integrations/latest/admin/`) | Separate, connection-gated Dataverse tools `admin_describe_schema`, `admin_query_records`, `admin_bulk_writeback`, for reporting and explicitly authorized row updates across the CKR dataset. The employee interview does not call them. |
| **Langdock / coding-tools** (`repackaged-integrations/latest/coding-tools/`) | Source inspection, in-scope Dev edits, helper checks and legacy promotion/revert actions for agent assets. It is not the Dataverse reporting integration. Inspect actual action contracts and environment before using it. The proposed cross-workspace promotion design is not verified by these reporting tools. |
| **Workflows** (`workflows/`) | Scheduled manager notification and employee reminder exports use Admin query and writeback plus SharePoint/Outlook. A query is not an email, and writeback dry-run alone does not suppress emails. See `workflows/README.md` before testing. |

Backend code maps the entity sets `ckr_interviews`, `ckr_interviewtopics`, `ckr_questions`, and `ckr_answers`. Interviews hold profile/status and folder information; topics, questions and answer versions are related records. Approved topic summaries are stored in Dataverse; backend-rendered documents and confirmed supporting files are filed in SharePoint. These are source-code examples, **not** permission to assume deployed tables, fields or choice values. Use live metadata before reporting. `tagTestFolders` controls Backend Dev/test visibility and marking; do not assume the Admin connection is similarly restricted. Admin access can cover the whole CKR dataset, including test data, depending on connection permissions.

## Backend reads and multi-step effects

Do not treat every nominal Backend read as side-effect free. The shared interview lookup used by `get_runtime_state`, `get_answers`, and `get_discovery` first searches by session stable user ID; if it instead finds a same-email legacy row with a blank, null, or omitted ID, and a session stable ID is available, it **PATCHes** that row to backfill the ID. It does not claim a row carrying a different non-empty ID. `cr32c_aisuiteid` is the repository's proposed logical name for that text column, not a verified live schema fact. This is separate from the Admin `admin_describe_schema` and `admin_query_records` reporting actions. Check current code and the selected environment; do not run Backend actions as supposedly harmless probes against live records.

Backend writes spanning Dataverse and SharePoint are not one atomic transaction. For example, folder setup creates or finds a folder and persists its URL before manager lookup and separate employee/manager invitations; invite results may be unconfirmed or fail while the folder remains ready. Topic generation can file the source transcript separately from the Word document, and final-document generation uploads the Word file before patching interview status. A later failure does not prove that earlier steps had no effect. Report the individual confirmed results and unknowns, inspect current state before retrying, and never infer effective sharing solely from folder existence or an attempted invitation.

## Report safely: schema → query → interpret

1. Confirm the administrator's reporting purpose, environment, scope, time period and intended audience. Ask only for the minimum sensitive information required. Confirm the Admin connection targets the intended Dataverse environment; do not infer access from this guide or from the Backend connection.
2. Discover the three **Knowledge Retention Admin** actions in the available tools. Call `admin_describe_schema` without `table` to discover `ckr_` entities, then call it with each relevant logical name or entity set name. The list call returns only table names if there are more than 10 CKR entities, so a table-specific call is necessary for columns. It returns field identifiers, types, allowed operators and `writable`; lookup fields also have `writeField`. Choice labels are best effort and may be absent. Unknown/ambiguous tables or missing metadata are blockers, not invitations to guess.
3. Build `admin_query_records` inputs from that table's returned fields and operators only. Always specify a narrow non-empty `select`: leaving it out **or empty** selects every attribute. Filters are an array of `{field, operator, value}` combined with AND; strings support `eq`, `ne`, `contains`, `startswith`; numbers/dates also support `gt`, `ge`, `lt`, `le`; booleans/GUIDs support `eq`, `ne`. Use the metadata for each field; lookup reads use `_logicalname_value`. `orderBy` must be a filterable field; default is `createdon` descending where present. The action validates names/types, not the business correctness of the question. Null semantics, missing rows, field permissions or an incorrect environment can affect results.
4. Review the returned `query`, `count`, rows and limitations, then interpret status values against live schema choice labels and the backend's current state semantics. Surface conflicts or absent labels; do not invent meanings. Return only necessary aggregates/details and handle CSV exports as sensitive files.

Example shape, **only after schema confirms these identifiers, types and operators in the selected environment** (illustrative, not a live query or a complete population):

```json
{
  "table": "ckr_interviews",
  "select": ["ckr_interviewstatus", "createdon"],
  "filters": [{"field": "ckr_interviewstatus", "operator": "eq", "value": 70}],
  "orderBy": "createdon",
  "orderDirection": "desc",
  "top": 100,
  "exportAsCsv": false
}
```

The repository's state machine identifies 70 as document generated, not necessarily every conceivable definition of a completed interview; verify labels and requested semantics. A query returns at most `top` rows (default 200, clamped to 1–5000) in **one GET**, with no exposed continuation/paging interface. `hasMore` is simply `rows.length === top`: true warns of possible truncation, not proof that another row exists; false is not proof of a complete census if the service imposed a smaller page. `count` is returned rows, not a total count. For a reliable full-population report, use a separately verified method and explicitly disclose coverage; do not invent pagination. CSV mode returns a file for matching rows, or no file and a notice for zero rows.

## Explicitly requested data corrections

Do not change rows merely to make a report look right. A row update requires a specific authorized administrator request: inspect current values and state-machine impact, explain the exact rows/fields, risks and rollback, and obtain explicit confirmation before the real write. The Admin manifest itself sets `requiresConfirmation: false`; the assistant must enforce this gate. This is separate from changing Backend code or promoting versions.

Describe each table first. `admin_bulk_writeback` accepts `rows: [{table, id, values}]` for existing rows only, up to 5,000 inputs. `id` is the primary-key GUID; values use writable attribute logical names, or the schema-returned **`writeField`** for a lookup, not `_logicalname_value`. A non-null lookup value is a target GUID, and the action only binds lookups with exactly one metadata target. Null clears a field. Do not send unsupported types or primary keys as values. It validates the full payload before writing; repeated table/id rows merge unless values conflict.

Run `dryRun: true` first and review the plan, then obtain confirmation of the exact real write. Dry-run validates/plans, but does not prove a future write or all permissions will succeed. Actual writes are chunked at 1,000 per table using `UpdateMultiple`, with a batch fallback when unavailable. For a returned HTTP or parsed batch failure, the action stops subsequent chunks and can return partial results, including `appliedRowCount` for earlier successful requests. A thrown transport failure can escape without that summary: the applied count and outcome of the in-flight request are unknown, and earlier chunks may already have succeeded. Reconcile current rows and provider/run evidence before any retry or remediation; never present a partial or uncertain write as a transaction-wide success. Do not call writeback as a substitute for normal interview actions.

## Privacy, security and diagnosis

- These are potentially sensitive employee interview records and documents. Follow the administrator's authorization and data-minimization requirements; prefer counts or limited fields, avoid unnecessary names, answer text and exports, and never broaden a query merely for convenience. Schema-first is not an access-control boundary.
- The Admin manifest uses an app-only client ID/secret, tenant and Dataverse URL. Backend also uses Graph/SharePoint settings. Keep secrets and tokens out of replies, logs, examples, files and commits; never ask for them in chat. Do not infer access, permissions, recipient rights or production safety from a connection name.
- For a failure, capture the failing action and relevant status/error safely; errors can contain sensitive data. Use the `debug-agent` skill for the mandated intake and live-source diagnosis, redact secrets and unnecessary personal data, and do not execute a failing write to diagnose it. A `429` is rate limiting, not a reason to silently repeat writes. Do not bypass authorization failures.
- Treat a missing integration, unconfirmed connection, unknown field/label, or incomplete result as a limitation. Live metadata and current in-scope action code outrank this static snapshot; report discrepancies instead of silently choosing a side.

## Repository evidence

- Admin contracts and implementation: `repackaged-integrations/latest/admin/manifest.json` and the `actions/<slug>/latest/{code.js,action_manifest.json}` files for `admin_describe_schema`, `admin_query_records` and `admin_bulk_writeback`.
- Backend schema, state and access: `repackaged-integrations/latest/state-machine/manifest.json` and `actions/get_runtime_state/latest/{code.js,action_manifest.json}`; document actions use the same per-action layout.
- Architecture and edit gates: `handover-agent/how-the-agent-works.md`, `handover-agent/skills/knowledge-retention-contributing/`, `handover-agent/skills/debug-agent/`; scheduled workflow exports and safety caveats: `workflows/README.md`.
