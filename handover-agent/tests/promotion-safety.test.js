// Synthetic, offline tests. This exercises the local action script, not Langdock or its API.
// Run: node --test handover-agent/tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const file = path.join(__dirname, '../integrations/coding-tools/actions/promote_to_staging.js');
const DEV = '11111111-1111-4111-8111-111111111111';
const ETS = '22222222-2222-4222-8222-222222222222';
const PROD = '33333333-3333-4333-8333-333333333333';
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const D = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const E = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const clone = (x) => structuredClone(x);
const field = () => ({ slug: 'input', label: 'Input', type: 'TEXT', description: 'Required input', placeholder: 'Value', required: true, order: 0, options: null, allowMultiSelect: false, allowMultiFile: false, contextActionId: null, jsonSchema: null });
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
function digest(a) {
  const keys = ['slug','label','type','description','placeholder','required','order','options','allowMultiSelect','allowMultiFile','contextActionId','jsonSchema','maxLength'];
  const normalized = {name:a.name, slug:a.slug, description:a.description, code:a.code, requiresConfirmation:a.requiresConfirmation, inputFields:a.inputFields.map(f => Object.fromEntries(keys.map(k => [k, f[k] == null ? null : (k === 'options' ? f[k].map(o => ({label:o.label, value:o.value})) : f[k])]))) };
  return createHash('sha256').update(stable(normalized)).digest('hex');
}
function action(id, slug, body) {
  return { id, slug, name: slug, description: `${slug} description`, code: body, requiresConfirmation: true, inputFields: [{ ...field(), id }], transferComplete: true, inputFieldsTruncated: false };
}
function config(target = ETS) {
  const source = action(A, 'alpha', 'source code');
  const targetAction = action(B, 'alpha', 'old code');
  const targetOnly = action(C, 'target_only', 'keep code');
  return { source, targetAction, targetOnly, auth: { apiKey: 'synthetic', baseUrl: 'https://mock.invalid', devIntegrationId: DEV, etsIntegrationId: ETS, productionIntegrationId: PROD },
    input: { sourceEnvironment: target === ETS ? 'Dev' : 'Early Test Series', sourceIntegrationId: target === ETS ? DEV : ETS, sourceActions: [source], targetEnvironment: target === ETS ? 'Early Test Series' : 'Production', targetIntegrationId: target, expectedTargetActions: [clone(targetAction), clone(targetOnly)], sourceDigests: { alpha: digest(source) }, sourceVerified: true, productionAcceptance: target === PROD ? 'Synthetic human acceptance record' : undefined } };
}
function server(targetId, starting, opts = {}) {
  const calls = [];
  let stored = clone(starting);
  let writeCount = 0;
  return { calls, current: () => clone(stored), request: async (req) => {
    calls.push(req);
    assert.ok(req.url.startsWith(`https://mock.invalid/integrations/v1/${targetId}`), 'must never read or write source integration');
    if (req.method === 'GET') return { status: 200, json: { integration: { id: targetId, actions: clone(stored) } } };
    assert.notEqual(req.method, 'DELETE', 'promotion must not delete target-only actions');
    writeCount++;
    if (opts.failWrite === writeCount) return { status: 500, json: { message: 'synthetic failure' } };
    const body = JSON.parse(req.body);
    if (req.method === 'PUT') {
      const id = req.url.split('/').pop();
      const i = stored.findIndex((a) => a.id === id);
      assert.notEqual(i, -1);
      if (!opts.dropUpdates) stored[i] = { ...stored[i], ...body };
      if (opts.alterTargetOnly) stored.find(a => a.slug === 'target_only').code = 'unexpected change';
      if (opts.changeSelectedIdentity) stored[i].id = D;
      if (opts.extraOnWrite) stored.push(action(D, 'generated_extra', 'unexpected'));
      if (opts.throwWrite) throw new Error('apiKey=PRIVATE_SYNTHETIC_SECRET');
      return { status: 204 };
    }
    assert.equal(req.method, 'POST');
    const created = { ...body, inputFields: body.inputFields.map(f => ({ ...f, id: E })), id: D, slug: opts.badCreateSlug ? 'different_generated' : body.name };
    stored.push(created);
    return { status: 201, json: { action: created } };
  } };
}
function run(input, auth, request) {
  const code = fs.readFileSync(file, 'utf8');
  return new AsyncFunction('data', 'ld', code)({ input, auth }, { request });
}
function noRequest() { return async () => { throw new Error('unexpected network request'); }; }

test('Early Test transfer only writes the configured target, preserves target-only actions, and verifies readback', async () => {
  const c = config();
  const mock = server(ETS, c.input.expectedTargetActions);
  const out = await run(c.input, c.auth, mock.request);
  assert.equal(out.success, true);
  assert.equal(out.targetEnvironment, 'Early Test Series');
  assert.equal(out.targetIntegrationId, ETS);
  assert.deepEqual(mock.calls.map((r) => r.method), ['GET', 'PUT', 'GET']);
  const body = JSON.parse(mock.calls[1].body);
  assert.deepEqual(body, { name: c.source.name, description: c.source.description, code: c.source.code, inputFields: [{ ...c.source.inputFields[0], id: c.targetAction.inputFields[0].id }], requiresConfirmation: true });
  assert.deepEqual(out.retainedTargetOnly, ['target_only']);
  assert.equal(mock.current().find((a) => a.slug === 'target_only').code, 'keep code');
  assert.equal(mock.current().find((a) => a.slug === 'alpha').id, B);
  assert.equal(out.preTransferTargetActions.find((a) => a.slug === 'alpha').code, 'old code');
});

test('Production requires separate target binding and documented human acceptance', async () => {
  const c = config(PROD);
  const withoutAcceptance = { ...c.input, productionAcceptance: '' };
  await assert.rejects(run(withoutAcceptance, c.auth, noRequest()), /acceptance/i);
  const mock = server(PROD, c.input.expectedTargetActions);
  const out = await run(c.input, c.auth, mock.request);
  assert.equal(out.success, true);
  assert.equal(out.targetEnvironment, 'Production');
  assert.equal(out.targetIntegrationId, PROD);
});

test('missing, duplicate, or mismatched environment bindings fail before any request', async () => {
  const c = config();
  await assert.rejects(run(c.input, { ...c.auth, etsIntegrationId: undefined }, noRequest()), /configured/i);
  await assert.rejects(run(c.input, { ...c.auth, productionIntegrationId: ETS }, noRequest()), /different/i);
  await assert.rejects(run({ ...c.input, targetIntegrationId: PROD }, c.auth, noRequest()), /binding/i);
  await assert.rejects(run({ ...c.input, sourceEnvironment: 'Dev', targetEnvironment: 'Production', targetIntegrationId: PROD, productionAcceptance: 'yes' }, c.auth, noRequest()), /source/i);
});

test('unverified or truncated source and unmapped context references are rejected before writes', async () => {
  const c = config();
  await assert.rejects(run({ ...c.input, sourceVerified: false }, c.auth, noRequest()), /verified/i);
  await assert.rejects(run({ ...c.input, sourceActions: [{ ...c.source, transferComplete: false }] }, c.auth, noRequest()), /complete|truncated/i);
  await assert.rejects(run({ ...c.input, sourceActions: [{ ...c.source, inputFieldsTruncated: true }] }, c.auth, noRequest()), /complete|truncated/i);
  await assert.rejects(run({ ...c.input, sourceActions: [{ ...c.source, inputFields: [{ ...field(), contextActionId: A }] }] }, c.auth, noRequest()), /contextActionId/i);
  const incomplete = { ...c.source }; delete incomplete.code;
  await assert.rejects(run({ ...c.input, sourceActions: [incomplete] }, c.auth, noRequest()), /incomplete/i);
});

test('a stale or incomplete reviewed target snapshot prevents all writes', async () => {
  const c = config();
  const mock = server(ETS, [c.targetAction, c.targetOnly]);
  await assert.rejects(run({ ...c.input, expectedTargetActions: [c.targetAction] }, c.auth, mock.request), /snapshot|changed/i);
  assert.deepEqual(mock.calls.map((r) => r.method), ['GET']);
});

test('partial write failure reports applied and uncertain operations without deleting or claiming success', async () => {
  const c = config();
  c.input.sourceActions.push(action(D, 'beta', 'beta source'));
  c.input.sourceDigests.beta = digest(c.input.sourceActions[1]);
  const mock = server(ETS, c.input.expectedTargetActions, { failWrite: 2 });
  const out = await run(c.input, c.auth, mock.request);
  assert.equal(out.success, false);
  assert.deepEqual(out.journal.map((j) => [j.slug, j.result]), [['alpha', 'updated']]);
  assert.equal(out.uncertain.slug, 'beta');
  assert.match(out.message, /re-read|retry/i);
  assert.equal(mock.current().find((a) => a.slug === 'target_only').code, 'keep code');
  assert.ok(mock.calls.every((r) => r.method !== 'DELETE'));
});

test('a successful API response with a mismatching stored action is not reported as success', async () => {
  const c = config();
  const mock = server(ETS, c.input.expectedTargetActions, { dropUpdates: true });
  const out = await run(c.input, c.auth, mock.request);
  assert.equal(out.success, false);
  assert.ok(out.verification.mismatches.includes('alpha'));
});


test('reader flags clipped or unknown metadata and emits a correct digest for complete Unicode content', async () => {
  const source = action(A, 'alpha', 'source code ä😀');
  delete source.transferComplete; delete source.inputFieldsTruncated;
  const read = async (item) => {
    const code = fs.readFileSync(path.join(__dirname, '../integrations/coding-tools/actions/get_action.js'), 'utf8');
    return new AsyncFunction('data', 'ld', code)(
      { input: { integrationId: DEV, actionId: A }, auth: { apiKey: 'synthetic', baseUrl: 'https://mock.invalid' } },
      { request: async () => ({ status: 200, json: { integration: { id: DEV, actions: [item] } } }) },
    );
  };
  const complete = await read(source);
  assert.equal(complete.transferComplete, true);
  assert.equal(complete.transferDigest, digest(source));
  const clipped = await read({ ...source, description: 'x'.repeat(2049) });
  assert.equal(clipped.transferComplete, false);
  assert.equal(clipped.transferDigest, null);
  assert.equal((await read({ ...source, unsupportedBehavior: true })).transferComplete, false);
  assert.equal((await read({ ...source, inputFields: [{ ...field(), jsonSchema: 'x'.repeat(20001) }] })).transferComplete, false);
});

test('tampered source digest, incomplete reviewed snapshot, and unknown fields prevent requests', async () => {
  const c = config();
  await assert.rejects(run({ ...c.input, sourceActions: [{ ...c.source, code: 'changed in handoff' }] }, c.auth, noRequest()), /digest mismatch/i);
  await assert.rejects(run({ ...c.input, expectedTargetActions: [{ ...c.targetAction, transferComplete: false }] }, c.auth, noRequest()), /incomplete|clipped/i);
  await assert.rejects(run({ ...c.input, sourceActions: [{ ...c.source, inputFields: [{ ...field(), futureBehavior: true }] }] }, c.auth, noRequest()), /unsupported/i);
  await assert.rejects(run({ ...c.input, expectedTargetActions: [{ ...c.targetAction, futureBehavior: true }] }, c.auth, noRequest()), /unsupported/i);
});

test('unexpected target-only alteration fails verification even if selected actions match', async () => {
  const c = config();
  const mock = server(ETS, c.input.expectedTargetActions, { alterTargetOnly: true });
  const out = await run(c.input, c.auth, mock.request);
  assert.equal(out.success, false);
  assert.deepEqual(out.verification.alteredTargetOnly, ['target_only']);
});

test('manifest requires native confirmation for every promotion, revert, and Dev action write', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../integrations/coding-tools/manifest.json'), 'utf8'));
  for (const slug of ['promote_to_staging', 'promote_agent_to_staging', 'promote_skill_to_staging', 'revert_to_staging', 'update_action']) {
    assert.equal(manifest.actions.find((a) => a.slug === slug)?.requiresConfirmation, true, `${slug} must require native confirmation`);
  }
});

test('agent and skill transfers reject missing required input without requests', async () => {
  for (const slug of ['promote_agent_to_staging', 'promote_skill_to_staging']) {
    const code = fs.readFileSync(path.join(__dirname, `../integrations/coding-tools/actions/${slug}.js`), 'utf8');
    const f = new AsyncFunction('data', 'ld', code);
    const calls = [];
    await assert.rejects(f({ input: {}, auth: {} }, { request: async (req) => { calls.push(req); throw new Error('unexpected network request'); } }));
    assert.equal(calls.length, 0, `${slug} must not request a provider with missing input`);
  }
});


test('all three configured environment IDs must be distinct', async () => {
  const c = config();
  await assert.rejects(run(c.input, { ...c.auth, devIntegrationId: PROD }, noRequest()), /different|distinct/i);
  await assert.rejects(run(c.input, { ...c.auth, devIntegrationId: ETS }, noRequest()), /different|distinct/i);
});

test('duplicate action IDs and invalid or duplicate input slugs fail closed', async () => {
  const c = config();
  const sameId = action(A, 'beta', 'other');
  await assert.rejects(run({ ...c.input, sourceActions: [c.source, sameId] }, c.auth, noRequest()), /duplicate action ID/i);
  await assert.rejects(run({ ...c.input, sourceActions: [{ ...c.source, inputFields: [{ ...field(), slug: '' }] }] }, c.auth, noRequest()), /input-field slug/i);
  await assert.rejects(run({ ...c.input, sourceActions: [{ ...c.source, inputFields: [field(), field()] }] }, c.auth, noRequest()), /input-field slug/i);
});

test('selected action identity changing at readback is not a successful promotion', async () => {
  const c = config();
  const mock = server(ETS, c.input.expectedTargetActions, { changeSelectedIdentity: true });
  const out = await run(c.input, c.auth, mock.request);
  assert.equal(out.success, false);
  assert.deepEqual(out.verification.changedIdentity, ['alpha']);
});


test('generated wrong slug stops without cleanup and exposes uncertain created action', async () => {
  const c = config();
  c.input.sourceActions.push(action(D, 'beta', 'beta source'));
  c.input.sourceDigests.beta = digest(c.input.sourceActions[1]);
  const mock = server(ETS, c.input.expectedTargetActions, { badCreateSlug: true });
  const out = await run(c.input, c.auth, mock.request);
  assert.equal(out.success, false);
  assert.equal(out.uncertain.slug, 'beta');
  assert.equal(out.uncertain.actualSlug, 'different_generated');
  assert.ok(out.observedTargetActions.some(a => a.slug === 'different_generated'));
  assert.ok(mock.calls.every(r => r.method !== 'DELETE'));
});

test('unexpected extra target action is flagged during readback', async () => {
  const c = config();
  const mock = server(ETS, c.input.expectedTargetActions, { extraOnWrite: true });
  const out = await run(c.input, c.auth, mock.request);
  assert.equal(out.success, false);
  assert.deepEqual(out.verification.unexpected, ['generated_extra']);
});

test('transport exception after an uncertain write is redacted and triggers fresh target read', async () => {
  const c = config();
  const mock = server(ETS, c.input.expectedTargetActions, { throwWrite: true });
  const out = await run(c.input, c.auth, mock.request);
  assert.equal(out.success, false);
  assert.equal(out.uncertain.slug, 'alpha');
  assert.ok(out.observedTargetActions.some(a => a.slug === 'alpha' && a.code === 'source code'));
  assert.deepEqual(mock.calls.map(r => r.method), ['GET', 'PUT', 'GET']);
  assert.equal(JSON.stringify(out).includes('PRIVATE_SYNTHETIC_SECRET'), false);
});


test('target read explicitly marked truncated or with mismatched count fails closed', async () => {
  const c = config();
  for (const flags of [{ actionsTruncated: true }, { actionCount: 3 }]) {
    const calls = [];
    await assert.rejects(run(c.input, c.auth, async req => {
      calls.push(req.method);
      return { status: 200, json: { integration: { id: ETS, actions: clone(c.input.expectedTargetActions), ...flags } } };
    }), /incomplete/i);
    assert.deepEqual(calls, ['GET']);
  }
});

test('initial target transport failure suppresses provider error secrets', async () => {
  const c = config();
  await assert.rejects(run(c.input, c.auth, async () => { throw new Error('PRIVATE_SYNTHETIC_SECRET'); }), e => /provider details suppressed/i.test(e.message) && !e.message.includes('PRIVATE_SYNTHETIC_SECRET'));
});
