# Helper scripts

These bundled standalone helper scripts operate on supplied sources; they are not the `sync_helpers` and `verify_helpers` control-plane actions. For the live change process, use the Dev-only control-plane actions and follow the contributing gates. Never reconstruct a missing control-plane action from these scripts. If using the bundled scripts for separately authorized offline analysis, fetch complete permitted Dev sources first; they return patches and checks, not writes.

## Input

```javascript
data.input = {
  actions: {
    // every KR Backend action slug → full source text
  },
  // verify-helpers also needs:
  manifest: { /* live manifest from Langdock */ },
  authTest: "<optional>"
}
```

For a separately authorized repository-only analysis, supply each Backend `actions/<slug>/latest/code.js` as `actions[slug]` from `repackaged-integrations/latest/state-machine/`. The package root manifest is metadata-only: build the input `manifest` object in memory with its `authFields` and an `actions` array containing every `actions/<slug>/latest/action_manifest.json`; use the package `authTest.js` if checking it. Do not write a second manifest or source copy to the repository. This static analysis is not a live verification.

Both scripts require the **full** known action set (see `REQUIRED_ACTION_SLUGS` inside each file). A partial fetch cannot succeed. If you add or remove a backend action, update that list in both scripts.

`admin_describe_schema`, `admin_query_records`, and `admin_bulk_writeback` are the separate Knowledge Retention Admin integration. They are not part of `REQUIRED_ACTION_SLUGS`. The employee interview never calls them.

## When to run

| Script | When |
|---|---|
| `sync-helpers.js` | After changing the shared helper in `get_runtime_state` |
| `verify-helpers.js` | Before treating any backend code/manifest change as done |

After live Dev verification, give the human the exact changed actions, inputs, expected results and edge cases to test. Do not execute business actions as a test substitute.
