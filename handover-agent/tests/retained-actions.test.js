// Offline regression tests for existing coding-tool behavior. No network or real credentials.
// Run: node --test handover-agent/tests/retained-actions.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const actionsDir = path.join(__dirname, '../integrations/coding-tools/actions');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const integrationId = '11111111-1111-4111-8111-111111111111';
const canonicalId = '22222222-2222-4222-8222-222222222222';
const otherId = '33333333-3333-4333-8333-333333333333';

function runAction(slug, input, request, auth = {}) {
  const code = fs.readFileSync(path.join(actionsDir, `${slug}.js`), 'utf8');
  return new AsyncFunction('data', 'ld', code)(
    { input, auth: { apiKey: 'synthetic', baseUrl: 'https://mock.invalid', devIntegrationId: integrationId, etsIntegrationId: canonicalId, productionIntegrationId: '44444444-4444-4444-8444-444444444444', ...auth } },
    { request },
  );
}
function code(slug, version = 1) {
  return `// synthetic\nconst KnowledgeRetentionUtils = {\n  ACTION_SLUG: '${slug}',\n  version: ${version},\n};\nreturn 1;`;
}
function action(id, slug, actionCode = code(slug)) {
  return { id, slug, name: slug, description: `${slug} description`, code: actionCode,
    requiresConfirmation: true, inputFields: [{ slug: 'x', label: 'X', type: 'TEXT', required: true, order: 0 }] };
}
function readOnlyMock(actions) {
  const calls = [];
  return { calls, request: async (req) => {
    calls.push(req);
    assert.equal(req.method, 'GET', 'inspection must not write');
    return { status: 200, json: { integration: { id: integrationId, actions } } };
  } };
}

test('helper sync proposes only; preserves action metadata, action slug, and code outside helper', async () => {
  const canonical = action(canonicalId, 'get_runtime_state');
  const original = action(otherId, 'save_answer', code('save_answer', 2));
  const admin = action('44444444-4444-4444-8444-444444444444', 'admin_query_records', 'admin code');
  const mock = readOnlyMock([canonical, original, admin]);
  const result = await runAction('sync_helpers', { integrationId }, mock.request);
  assert.equal(mock.calls.length, 1);
  assert.equal(result.blockers.length, 0);
  assert.equal(result.requiresConfirmationBeforeWrite, true);
  assert.equal(result.updates.length, 1);
  const update = result.updates[0];
  assert.equal(update.actionId, otherId);
  assert.equal(update.slug, 'save_answer');
  assert.equal(update.payload.code, code('save_answer'));
  assert.deepEqual(update.payload.inputFields, original.inputFields);
  assert.equal(update.payload.name, original.name);
  assert.equal(update.payload.requiresConfirmation, true);
  assert.ok(result.skipped.some((s) => s.slug === 'admin_query_records'));
});

test('helper sync reports missing helper as blocker without writing', async () => {
  const mock = readOnlyMock([action(canonicalId, 'get_runtime_state'), action(otherId, 'save_answer', 'return 1;')]);
  const result = await runAction('sync_helpers', { integrationId }, mock.request);
  assert.equal(result.updates.length, 0);
  assert.match(result.blockers.join(' '), /save_answer.*no complete/i);
});

test('helper verifier detects drift, bad slug, forbidden syntax and skips admin actions', async () => {
  const mock = readOnlyMock([
    action(canonicalId, 'get_runtime_state'),
    action(otherId, 'save_answer', code('wrong_slug', 2) + '\nrequire("bad");'),
    action('44444444-4444-4444-8444-444444444444', 'admin_query_records', 'return 1;'),
  ]);
  const result = await runAction('verify_helpers', { integrationId }, mock.request);
  assert.equal(result.ok, false);
  assert.match(result.blockers.join(' '), /ACTION_SLUG does not match/);
  assert.match(result.blockers.join(' '), /helper differs/);
  assert.match(result.blockers.join(' '), /forbidden module syntax/);
  assert.ok(result.report.some((s) => s.slug === 'admin_query_records' && s.status === 'skipped'));
});

test('helper check is consistency only: a missing unrelated expected action is not detected', async () => {
  const mock = readOnlyMock([action(canonicalId, 'get_runtime_state')]);
  const result = await runAction('verify_helpers', { integrationId }, mock.request);
  assert.equal(result.ok, true);
  assert.equal(result.actionCount, 1); // Not proof of a complete backend or successful release.
});

test('Dev action update preserves omitted fields, returns rollback data, then re-reads stored action', async () => {
  const before = action(otherId, 'save_answer');
  const calls = [];
  let stored = structuredClone(before);
  const request = async (req) => {
    calls.push(req);
    if (req.method === 'GET') return { status: 200, json: { integration: { id: integrationId, actions: [structuredClone(stored)] } } };
    assert.equal(req.method, 'PUT');
    assert.ok(req.url.endsWith(`/integrations/v1/${integrationId}/actions/${otherId}`));
    const body = JSON.parse(req.body);
    assert.deepEqual(body, { name: before.name, description: before.description, code: 'return 2;', inputFields: before.inputFields, requiresConfirmation: true });
    stored = { ...stored, ...body };
    return { status: 204 };
  };
  const result = await runAction('update_action', { integrationId, actionId: otherId, code: 'return 2;' }, request);
  assert.deepEqual(calls.map((r) => r.method), ['GET', 'PUT', 'GET']);
  assert.equal(result.success, true);
  assert.equal(result.updatedAction.code, 'return 2;');
  assert.equal(result.previousAction.code, before.code);
  assert.equal(result.rollbackPayload.code, before.code);
  assert.deepEqual(result.rollbackPayload.inputFields, before.inputFields);
});

test('Dev action update reports verification failure after a successful write', async () => {
  let count = 0;
  const request = async (req) => {
    count++;
    if (count === 1) return { status: 200, json: { integration: { id: integrationId, actions: [action(otherId, 'save_answer')] } } };
    if (req.method === 'PUT') return { status: 204 };
    return { status: 503, json: { message: 'unavailable' } };
  };
  const result = await runAction('update_action', { integrationId, actionId: otherId, code: 'return 2;' }, request);
  assert.equal(result.success, false);
  assert.equal(result.phase, 'verification');
  assert.equal(result.outcome, 'uncertain');
  assert.equal(result.rollbackPayload.code, code('save_answer'));
  assert.match(result.message, /could not be verified/i);
  assert.equal(count, 3);
});

test('read actions find slug or ID, return complete code and refuse wrong integration', async () => {
  const source = action(otherId, 'save_answer');
  const mock = readOnlyMock([source]);
  const bySlug = await runAction('get_action', { integrationId, actionSlug: source.slug }, mock.request);
  const byId = await runAction('get_action', { integrationId, actionId: source.id }, mock.request);
  assert.equal(bySlug.code, source.code);
  assert.equal(byId.id, source.id);
  assert.deepEqual(bySlug.inputFields.map((f) => f.slug), ['x']);
  await assert.rejects(runAction('get_action', { integrationId, actionId: source.id, actionSlug: source.slug }, mock.request), /exactly one/i);
  await assert.rejects(runAction('get_integration', { integrationId }, async () => ({ status: 200, json: { integration: { id: otherId, actions: [source] } } })), /did not match/i);
});


test('Dev update rejects missing or mismatched bindings and cannot target Early Test or Production', async () => {
  const noRequest = async () => { throw new Error('unexpected network request'); };
  const input = { integrationId, actionId: otherId, code: 'return 2;' };
  await assert.rejects(runAction('update_action', input, noRequest, { devIntegrationId: undefined }), /valid and distinct|binding/i);
  await assert.rejects(runAction('update_action', { ...input, integrationId: canonicalId }, noRequest), /binding/i);
  await assert.rejects(runAction('update_action', { ...input, integrationId: '44444444-4444-4444-8444-444444444444' }, noRequest), /binding/i);
  await assert.rejects(runAction('update_action', input, noRequest, { etsIntegrationId: integrationId }), /distinct|must not match/i);
  await assert.rejects(runAction('update_action', input, noRequest, { productionIntegrationId: integrationId }), /distinct|must not match/i);
});
