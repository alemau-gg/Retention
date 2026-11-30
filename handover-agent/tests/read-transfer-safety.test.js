// Offline synthetic read/edit/transfer regressions. No network or real credentials.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const DEV = '11111111-1111-4111-8111-111111111111';
const ETS = '22222222-2222-4222-8222-222222222222';
const PROD = '33333333-3333-4333-8333-333333333333';
const ACTION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FIELD = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OPTION = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const auth = { apiKey:'synthetic', baseUrl:'https://mock.invalid', devIntegrationId:DEV, etsIntegrationId:ETS, productionIntegrationId:PROD };
function execute(name, input, request) {
  const code = fs.readFileSync(path.join(__dirname, '../integrations/coding-tools/actions', `${name}.js`), 'utf8');
  return new AsyncFunction('data', 'ld', code)({ input, auth }, { request });
}
function action() {
  return { id:ACTION, name:'Save', slug:'save_answer', description:'Synthetic Ü', code:'return "✔";', requiresConfirmation:true,
    inputFields:[{ id:FIELD, slug:'choice', label:'Choice', type:'SELECT', description:'Choose', placeholder:'pick', required:true, order:0,
      options:[{ id:OPTION, label:'One', value:'one' }], allowMultiSelect:false, allowMultiFile:false, contextActionId:null, jsonSchema:null, maxLength:null }] };
}
function response(integration, extra = {}) { return {status:200,json:{ integration:{id:DEV,...integration},...extra }}; }
const keys = ['slug','label','type','description','placeholder','required','order','options','allowMultiSelect','allowMultiFile','contextActionId','jsonSchema','maxLength'];
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
function expectedDigest(a) {
  const normalized = {name:a.name,slug:a.slug,description:a.description,code:a.code,requiresConfirmation:a.requiresConfirmation,inputFields:a.inputFields.map(f => Object.fromEntries(keys.map(k => [k, f[k] == null ? null : (k === 'options' ? f[k].map(o => ({label:o.label,value:o.value})) : f[k])]))) };
  return crypto.createHash('sha256').update(stable(normalized), 'utf8').digest('hex');
}

test('both edit reads retain field and option identities with a consistent portable SHA-256 digest', async () => {
  const a = action();
  const req = async () => response({actions:[a]});
  const one = await execute('get_action', {integrationId:DEV,actionId:ACTION}, req);
  const all = await execute('get_integration', {integrationId:DEV}, req);
  for (const result of [one,all.actions[0]]) {
    assert.equal(result.inputFields[0].id,FIELD);
    assert.equal(result.inputFields[0].options[0].id,OPTION);
    assert.equal(result.transferComplete,true);
    assert.equal(result.transferDigest,expectedDigest(a));
  }
  const other = structuredClone(a);
  other.inputFields[0].id=PROD; other.inputFields[0].options[0].id=ETS;
  const differentIds = await execute('get_action', {integrationId:DEV,actionId:ACTION}, async () => response({actions:[other]}));
  assert.equal(differentIds.transferDigest, one.transferDigest, 'target-specific IDs are not portable content');
  other.inputFields[0].options[0].label='changed';
  const changed = await execute('get_action', {integrationId:DEV,actionId:ACTION}, async () => response({actions:[other]}));
  assert.notEqual(changed.transferDigest,one.transferDigest);
});

test('read output can be supplied to approved Dev field edit without dropping IDs', async () => {
  let stored=action(); const calls=[];
  const request = async req => {
    calls.push(req.method);
    if (req.method==='GET') return response({actions:[structuredClone(stored)]});
    const body=JSON.parse(req.body);
    assert.equal(body.inputFields[0].id, FIELD);
    assert.equal(body.inputFields[0].options[0].id, OPTION);
    assert.equal(body.inputFields[0].label, 'Edited');
    stored={...stored,...body}; return {status:204};
  };
  const read=await execute('get_action',{integrationId:DEV,actionId:ACTION},request);
  const replacement=JSON.parse(JSON.stringify(read.inputFields));
  replacement[0].label='Edited';
  const updated=await execute('update_action',{integrationId:DEV,actionId:ACTION,inputFields:replacement},request);
  assert.equal(updated.success,true);
  assert.deepEqual(calls,['GET','GET','PUT','GET']);
});

test('unavailable IDs are not fabricated; incomplete or unknown action semantics do not get a transfer digest', async () => {
  const missingIds=action(); delete missingIds.inputFields[0].id; delete missingIds.inputFields[0].options[0].id;
  const read=await execute('get_action',{integrationId:DEV,actionId:ACTION},async () => response({actions:[missingIds]}));
  assert.equal('id' in read.inputFields[0],false);
  assert.equal('id' in read.inputFields[0].options[0],false);
  const unknown=action(); unknown.inputFields[0].futureSemantics=true;
  for (const name of ['get_action','get_integration']) {
    const result=await execute(name,{integrationId:DEV,actionId:ACTION},async () => response({actions:[unknown]}));
    const item=name==='get_action'?result:result.actions[0];
    assert.equal(item.transferComplete,false);
    assert.equal(item.transferDigest,null);
  }
});

test('inventory read reports known upstream truncation and never turns absent metadata into completeness proof', async () => {
  const a=action();
  for (const [integration, extra] of [
    [{actions:[a],actionsTruncated:true},{}],
    [{actions:[a],actionCount:19},{}],
    [{actions:[a]},{actionCount:19}],
    [{actions:[a],hasMore:true},{}],
    [{actions:[a],pagination:{nextCursor:'continued'}},{}],
    [{actions:[a],actionCount:'unknown'},{}],
  ]) {
    const result=await execute('get_integration',{integrationId:DEV},async () => response(integration,extra));
    assert.equal(result.actionCount,1);
    assert.equal(result.actionsTruncated,true);
    assert.equal(result.inventoryCompleteness,'incomplete');
  }
  for (const metadata of [{}, {actionsTruncated:false}, {actionCount:1,actionsTruncated:false}]) {
    const result=await execute('get_integration',{integrationId:DEV},async () => response({actions:[a],...metadata}));
    assert.equal(result.actionsTruncated,false);
    assert.equal(result.inventoryCompleteness,'unknown');
    assert.equal(result.upstreamActionCount,metadata.actionCount ?? null);
  }
});

test('duplicate matching action identity is ambiguous, not a successful edit read', async () => {
  await assert.rejects(execute('get_action',{integrationId:DEV,actionId:ACTION},async () => response({actions:[action(),action()]})),/ambiguous/i);
});


test('provider input-field truncation or field count mismatch is surfaced and not transferable', async () => {
  for (const metadata of [{inputFieldsTruncated:true}, {inputFieldCount:12}]) {
    const source={...action(),...metadata};
    for (const name of ['get_action','get_integration']) {
      const result=await execute(name,{integrationId:DEV,actionId:ACTION},async () => response({actions:[source]}));
      const item=name==='get_action'?result:result.actions[0];
      assert.equal(item.inputFieldsTruncated,true);
      assert.equal(item.transferComplete,false);
      assert.equal(item.transferDigest,null);
    }
  }
});

test('all known pagination markers and opaque pagination fail closed before transfer', async () => {
  const indicators=[
    {nextCursor:'c'}, {nextPage:'p'}, {nextPageToken:'t'}, {continuationToken:'t'},
    {nextLink:'more'}, {'@odata.nextLink':'more'}, {hasMore:true}, {hasMore:'unknown'},
    {pagination:{nextPageToken:'t'}}, {pagination:{}}, {pagination:'opaque'},
    {pageInfo:{continuationToken:'t'}}, {pageInfo:{}}, {links:{next:'more'}}, {links:'opaque'},
  ];
  for (const marker of indicators) for (const level of ['integration','response']) {
    const request=async () => level==='integration' ? response({actions:[action()],...marker}) : response({actions:[action()]},marker);
    const list=await execute('get_integration',{integrationId:DEV},request);
    assert.equal(list.actionsTruncated,true,JSON.stringify([marker,level]));
    assert.equal(list.inventoryCompleteness,'incomplete');
    assert.equal(list.actions[0].transferComplete,false);
    assert.equal(list.actions[0].transferDigest,null);
    const single=await execute('get_action',{integrationId:DEV,actionId:ACTION},request);
    assert.equal(single.transferComplete,false,JSON.stringify([marker,level]));
    assert.equal(single.transferDigest,null);
  }
});

test('null and empty known pagination markers do not invent truncation', async () => {
  const markers={nextPageToken:'',continuationToken:null,'@odata.nextLink':null,hasMore:false,links:{next:null}};
  const request=async () => response({actions:[action()],...markers});
  const all=await execute('get_integration',{integrationId:DEV},request);
  assert.equal(all.actionsTruncated,false);
  assert.equal(all.inventoryCompleteness,'unknown');
  assert.equal(all.actions[0].transferComplete,true);
  const one=await execute('get_action',{integrationId:DEV,actionId:ACTION},request);
  assert.equal(one.transferComplete,true);
});
