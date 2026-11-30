// Offline safety regressions. Run: node --test handover-agent/tests/*.test.js handover-agent/integrations/coding-tools/tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const DEV = '11111111-1111-4111-8111-111111111111';
const ETS = '22222222-2222-4222-8222-222222222222';
const PROD = '33333333-3333-4333-8333-333333333333';
const ACTION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SECRET = 'SYNTHETIC_SECRET_VALUE';
const auth = { apiKey: 'synthetic', baseUrl: 'https://mock.invalid', devIntegrationId: DEV, etsIntegrationId: ETS, productionIntegrationId: PROD };
const input = { integrationId: DEV, actionId: ACTION, code: 'new code' };
const example = () => ({ id: ACTION, slug: 'save_answer', name: 'save_answer', description: 'description', code: 'old code', inputFields: [{ slug: 'x', label: 'X', type: 'TEXT', required: true, order: 0 }], requiresConfirmation: true });
function execute(name, data, request) {
  const script = fs.readFileSync(path.join(__dirname, '../integrations/coding-tools/actions', `${name}.js`), 'utf8');
  return new AsyncFunction('data', 'ld', script)({ input: data, auth }, { request });
}
async function mustNotSucceed(promise) {
  try { const r = await promise; assert.equal(r.success, false, 'must not claim success'); return JSON.stringify(r); }
  catch (e) { if (e.code === 'ERR_ASSERTION') throw e; return String(e.message); }
}
function updateMock(before, after, opts = {}) {
  const calls = [];
  return { calls, request: async req => {
    calls.push(req.method);
    if (req.method === 'PUT') {
      if (opts.throwWrite) throw new Error(`Authorization: Bearer ${SECRET}`);
      if (opts.httpFailure) return { status: 500, json: { message: `Authorization: Bearer ${SECRET}` } };
      return { status: 204 };
    }
    if (calls.length > 1 && opts.throwPostRead) throw new Error(`Authorization: Bearer ${SECRET}`);
    return { status: 200, json: { integration: { id: DEV, actions: [calls.length === 1 ? before : after] } } };
  } };
}

test('update rejects incomplete existing payload before a write', async () => {
  for (const key of ['name', 'description', 'code', 'inputFields', 'requiresConfirmation']) {
    const before = example(); delete before[key];
    const mock = updateMock(before, example());
    await mustNotSucceed(execute('update_action', input, mock.request));
    assert.deepEqual(mock.calls, ['GET'], `incomplete ${key} should not write`);
  }
});

test('update cannot report success when readback differs or omits requested or retained fields', async () => {
  for (const key of ['name', 'description', 'code', 'inputFields', 'requiresConfirmation']) {
    for (const missing of [true, false]) {
      const before = example();
      const after = { ...before, code: input.code };
      if (missing) delete after[key];
      else after[key] = key === 'inputFields' ? [{ ...before.inputFields[0], required: false }] : key === 'requiresConfirmation' ? false : `different ${key}`;
      const mock = updateMock(before, after);
      const result = await mustNotSucceed(execute('update_action', input, mock.request));
      assert.match(result, /verif|mismatch|differ|uncertain|inspect/i, `report mismatch of ${key}`);
      assert.deepEqual(mock.calls, ['GET', 'PUT', 'GET']);
    }
  }
});

test('uncertain update and verification transport failures never expose provider secrets', async () => {
  for (const option of ['throwWrite', 'httpFailure', 'throwPostRead']) {
    const mock = updateMock(example(), { ...example(), code: input.code }, { [option]: true });
    const result = await mustNotSucceed(execute('update_action', input, mock.request));
    assert.equal(result.includes(SECRET), false, option);
    assert.match(result, /uncertain|verif|failed|inspect/i);
    assert.equal(mock.calls.filter(x => x === 'PUT').length, 1, 'no blind retry');
  }
});

const readers = [
  ['get_agent', { agentId: ACTION }],
  ['get_skill', { skillId: ACTION }],
  ['get_skill_file', { skillId: ACTION, path: 'references/readme.md' }],
];
for (const [reader, parameters] of readers) {
  test(`${reader} never leaks secrets in provider responses or thrown transport errors`, async () => {
    for (const reply of [
      { status: 500, json: { message: `Authorization: Bearer ${SECRET}` } },
      { status: 403, json: { errors: [{ message: `password: ${SECRET}` }] } },
      { status: 502, text: `opaque provider error ${SECRET}` },
    ]) {
      const result = await mustNotSucceed(execute(reader, parameters, async () => reply));
      assert.equal(result.includes(SECRET), false);
    }
    const result = await mustNotSucceed(execute(reader, parameters, async () => { throw new Error(`Authorization: Bearer ${SECRET}`); }));
    assert.equal(result.includes(SECRET), false);
  });
}

test('agent and skill reads reject missing content and mismatched resource identities', async () => {
  await assert.rejects(execute('get_agent', { agentId: ACTION }, async () => ({ status: 200, json: {} })), /agent/i);
  await assert.rejects(execute('get_agent', { agentId: ACTION }, async () => ({ status: 200, json: { agent: { id: DEV } } })), /match/i);
  await assert.rejects(execute('get_skill', { skillId: ACTION }, async () => ({ status: 200, json: { skill: { id: ACTION } } })), /instructions/i);
  await assert.rejects(execute('get_skill', { skillId: ACTION }, async () => ({ status: 200, json: { skill: { id: DEV, instructions: 'x' } } })), /match/i);
  await assert.rejects(execute('get_skill_file', { skillId: ACTION, path: 'references/readme.md' }, async () => ({ status: 200, json: { path: 'references/readme.md', extension: '.md' } })), /content/i);
  await assert.rejects(execute('get_skill_file', { skillId: ACTION, path: 'references/readme.md' }, async () => ({ status: 200, json: { path: 'different.md', extension: '.md', content: 'a', sizeBytes: 1 } })), /match/i);
});


test('uncertain update retains explicit phase and rollback payload without provider secrets', async () => {
  for (const option of ['throwWrite', 'httpFailure', 'throwPostRead']) {
    const before = example();
    const mock = updateMock(before, { ...before, code: input.code }, { [option]: true });
    const result = await execute('update_action', input, mock.request);
    assert.equal(result.success, false);
    assert.equal(result.outcome, 'uncertain');
    assert.equal(result.phase, option === 'throwPostRead' ? 'verification' : 'write');
    assert.equal(result.rollbackPayload.code, before.code);
    assert.deepEqual(result.rollbackPayload.inputFields, before.inputFields);
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  }
});

test('changed or missing action identity and field identity in readback cannot succeed', async () => {
  const before = example();
  before.inputFields[0].id = ETS;
  for (const after of [
    { ...before, id: ETS, code: input.code },
    { ...before, slug: 'other', code: input.code },
    { ...before, code: input.code, inputFields: [{ ...before.inputFields[0], id: PROD }] },
  ]) {
    const result = await execute('update_action', input, updateMock(before, after).request);
    assert.equal(result.success, false);
    assert.equal(result.phase, 'verification');
    assert.equal(result.outcome, 'uncertain');
    assert.equal(result.rollbackPayload.code, before.code);
  }
});

test('unknown action and field semantics are rejected before update', async () => {
  for (const before of [ { ...example(), futureBehavior: true }, { ...example(), inputFields: [{ ...example().inputFields[0], futureBehavior: true }] } ]) {
    const mock = updateMock(before, example());
    await assert.rejects(execute('update_action', input, mock.request), /unsupported|incomplete/i);
    assert.deepEqual(mock.calls, ['GET']);
  }
});

test('successful agent and skill readers preserve instruction and file content', async () => {
  const agent = await execute('get_agent', { agentId: ACTION }, async () => ({ status: 200, json: { agent: { id: ACTION, instruction: 'agent instructions' } } }));
  assert.equal(agent.instruction, 'agent instructions');
  const skill = await execute('get_skill', { skillId: ACTION }, async () => ({ status: 200, json: { skill: { id: ACTION, instructions: 'skill instructions' }, files: [] } }));
  assert.equal(skill.skill.instructions, 'skill instructions');
  const file = await execute('get_skill_file', { skillId: ACTION, path: 'references/readme.md' }, async () => ({ status: 200, json: { path: 'references/readme.md', extension: '.md', content: 'a', sizeBytes: 1 } }));
  assert.equal(file.content, 'a');
});

test('replacement refuses lost or changed IDs for retained fields and options before writing', async () => {
  const before = example();
  before.inputFields[0].id = ETS;
  before.inputFields[0].options = [{ id: PROD, label: 'One', value: 'one' }];
  for (const replacement of [
    [{ ...before.inputFields[0], id: undefined }],
    [{ ...before.inputFields[0], id: ACTION }],
    [{ ...before.inputFields[0], options: [{ label: 'One', value: 'one' }] }],
    [{ ...before.inputFields[0], options: [{ id: ACTION, label: 'One', value: 'one' }] }],
  ]) {
    const mock = updateMock(before, before);
    await assert.rejects(execute('update_action', { ...input, inputFields: replacement }, mock.request), /preserve.*ID/i);
    assert.deepEqual(mock.calls, ['GET']);
  }
});

test('explicit full replacement can remove a field or an option', async () => {
  const before = example();
  before.inputFields[0].id = ETS;
  before.inputFields[0].options = [{ id: PROD, label: 'One', value: 'one' }];
  for (const replacement of [[], [{ ...before.inputFields[0], options: [] }]]) {
    const after = { ...before, code: input.code, inputFields: replacement };
    const mock = updateMock(before, after);
    const result = await execute('update_action', { ...input, inputFields: replacement }, mock.request);
    assert.equal(result.success, true);
    assert.deepEqual(mock.calls, ['GET', 'PUT', 'GET']);
  }
});

test('malformed provider responses fail closed or report uncertainty according to phase', async () => {
  for (const phase of ['before', 'write', 'after']) {
    const calls = [];
    const request = async req => {
      calls.push(req.method);
      if (phase === 'before' && calls.length === 1) return undefined;
      if (phase === 'write' && req.method === 'PUT') return undefined;
      if (phase === 'after' && calls.length === 3) return { status: 200, json: {} };
      if (req.method === 'PUT') return { status: 204 };
      return { status: 200, json: { integration: { id: DEV, actions: [example()] } } };
    };
    if (phase === 'before') {
      await assert.rejects(execute('update_action', input, request), /pre-update|incomplete/i);
      assert.deepEqual(calls, ['GET']);
    } else {
      const result = await execute('update_action', input, request);
      assert.equal(result.success, false);
      assert.equal(result.phase, phase === 'write' ? 'write' : 'verification');
      assert.equal(result.outcome, 'uncertain');
      assert.equal(result.rollbackPayload.code, 'old code');
    }
  }
});

test('agent reader distinguishes missing and malformed collections from known empty collections', async () => {
  const keys = ['actions', 'inputFields', 'attachments', 'knowledgeFolderIds', 'conversationStarters'];
  const read = agent => execute('get_agent', { agentId: ACTION }, async () => ({ status: 200, json: { agent: { id: ACTION, ...agent } } }));
  for (const value of [undefined, 'not-an-array']) {
    const source = Object.fromEntries(keys.map(k => [k, value]));
    const result = await read(source);
    for (const key of keys) {
      assert.equal(result[key], null, key);
      assert.equal(result[`${key}Available`], false, key);
      assert.equal(result[`${key}Truncated`], null, key);
    }
  }
  const empty = await read(Object.fromEntries(keys.map(k => [k, []])));
  for (const key of keys) {
    assert.deepEqual(empty[key], [], key);
    assert.equal(empty[`${key}Available`], true, key);
    assert.equal(empty[`${key}Truncated`], false, key);
  }
});

test('skill reader distinguishes unknown file and integration inventories from known empty lists', async () => {
  const read = (files, integrationIds) => execute('get_skill', { skillId: ACTION }, async () => ({ status: 200, json: { skill: { id: ACTION, instructions: 'x', integrationIds }, files } }));
  for (const value of [undefined, 'not-an-array']) {
    const result = await read(value, value);
    assert.equal(result.files, null);
    assert.equal(result.filesAvailable, false);
    assert.equal(result.fileCount, null);
    assert.equal(result.filesTruncated, null);
    assert.equal(result.skill.integrationIds, null);
    assert.equal(result.skill.integrationIdsAvailable, false);
    assert.equal(result.skill.integrationIdsTruncated, null);
  }
  const empty = await read([], []);
  assert.deepEqual(empty.files, []);
  assert.equal(empty.filesAvailable, true);
  assert.equal(empty.fileCount, 0);
  assert.equal(empty.filesTruncated, false);
  assert.deepEqual(empty.skill.integrationIds, []);
  assert.equal(empty.skill.integrationIdsAvailable, true);
  assert.equal(empty.skill.integrationIdsTruncated, false);
});

test('agent and skill reader inventory limits remain visibly truncated', async () => {
  const agent = await execute('get_agent', { agentId: ACTION }, async () => ({ status: 200, json: { agent: {
    id: ACTION, actions: Array.from({ length: 251 }, () => ({ actionId: ACTION, requiresConfirmation: false })),
    inputFields: Array.from({ length: 251 }, () => ({ label: 'x', type: 'TEXT' })),
    attachments: Array.from({ length: 251 }, () => 'attachment'), knowledgeFolderIds: Array.from({ length: 251 }, () => ACTION),
    conversationStarters: Array.from({ length: 51 }, () => 'hello'),
  } } }));
  for (const key of ['actions', 'inputFields', 'attachments', 'knowledgeFolderIds', 'conversationStarters']) {
    assert.equal(agent[`${key}Available`], true, key);
    assert.equal(agent[`${key}Truncated`], true, key);
  }
  const skill = await execute('get_skill', { skillId: ACTION }, async () => ({ status: 200, json: {
    skill: { id: ACTION, instructions: 'x', integrationIds: Array.from({ length: 251 }, () => DEV) },
    files: Array.from({ length: 251 }, () => ({ path: 'a.md' })),
  } }));
  assert.equal(skill.filesAvailable, true);
  assert.equal(skill.filesTruncated, true);
  assert.equal(skill.fileCount, 251);
  assert.equal(skill.skill.integrationIdsAvailable, true);
  assert.equal(skill.skill.integrationIdsTruncated, true);
});
