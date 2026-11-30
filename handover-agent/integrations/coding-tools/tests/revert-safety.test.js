const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { join } = require('node:path');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const runAction = new AsyncFunction('data', 'ld', fs.readFileSync(join(__dirname, '../actions/revert_to_staging.js'), 'utf8'));
const DEV = '11111111-1111-4111-8111-111111111111';
const ETS = '22222222-2222-4222-8222-222222222222';
const PROD = '33333333-3333-4333-8333-333333333333';
const authDefaults = {devIntegrationId:DEV,etsIntegrationId:ETS,productionIntegrationId:PROD};
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const D = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const E = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const F = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const clone = v => JSON.parse(JSON.stringify(v));
const action = (id, slug, code = 'return 1;') => ({ id, slug, name: slug, description: 'description', code, requiresConfirmation: false, inputFields: [{ id, slug: 'input', label: 'Input', type: 'TEXT', required: true, description: 'text', maxLength: 100 }] });
function stable(v) { if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`; if (v && typeof v === 'object') return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`; return JSON.stringify(v); }
const fields = ['slug','label','type','description','placeholder','required','order','options','allowMultiSelect','allowMultiFile','contextActionId','jsonSchema','maxLength'];
function digest(a) { const n = {name:a.name,slug:a.slug,description:a.description,code:a.code,requiresConfirmation:a.requiresConfirmation,inputFields:a.inputFields.map(f => Object.fromEntries(fields.map(k => [k, f[k] == null ? null : (k === 'options' ? f[k].map(o => ({label:o.label,value:o.value})) : f[k])])))}; return crypto.createHash('sha256').update(stable(n)).digest('hex'); }
function fixture() {
  const source = [action(A,'shared','new();'), action(B,'added','more();')];
  const before = [action(C,'shared','old();'), action(D,'dev_only')];
  const snapshot = { id: ETS, actionCount: source.length, actionsTruncated:false, actions: source.map(a => ({...clone(a), transferComplete:true})) };
  const input = { devIntegrationId:DEV, stagingIntegrationId:ETS, sourceIntegration:snapshot, sourceVerified:true, expectedSourceSlugs:source.map(a => a.slug), sourceDigests:Object.fromEntries(source.map(a => [a.slug, digest(a)])), expectedDevActions:before.map(a => ({...clone(a), transferComplete:true})) };
  return { input, before, source };
}
function mock(f, options={}) {
  let state = clone(f.before), calls = [], writes = 0, devReads = 0;
  const ld = { request: async req => {
    calls.push(req); const isDev = req.url.includes(DEV), isSource = req.url.includes(ETS);
    if (req.method === 'GET') {
      if (isSource) return {status:200,json:{integration:{id:ETS,actions:clone(f.source)}}};
      assert.ok(isDev); devReads++;
      if (devReads > 1 && options.failReadback) throw new Error('timeout');
      if (devReads > 1 && options.afterMutation) options.afterMutation(state);
      return {status:200,json:{integration:{id:options.wrongResponseId ? ETS : DEV,name:'dev',description:'dev description',actions:clone(state)}}};
    }
    assert.ok(isDev, 'writes must only use the configured Dev ID');
    writes++;
    if (options.failWrite === writes) {
      if (options.mutateBeforeFailure) state[0].code = 'uncertain';
      if (options.throwOnFailure) throw new Error('timeout');
      return {status:503};
    }
    const body = JSON.parse(req.body);
    // Synthetic server supplies destination-local identities for newly created
    // fields/options; existing destination identities sent by the action survive.
    body.inputFields = body.inputFields.map(field => ({...field, id:field.id || E,
      ...(Array.isArray(field.options) ? { options:field.options.map(option => ({...option, id:option.id || F})) } : {})}));
    if (req.method === 'PUT') {
      const id = decodeURIComponent(req.url.split('/').pop());
      const target = state.find(a => a.id === id); assert.ok(target);
      Object.assign(target,body);
      if (options.fieldSlugMismatch) target.inputFields[0].slug = 'generated';
      return {status:204};
    }
    assert.equal(req.method,'POST');
    const newAction = {id:B, slug:options.badCreateSlug ? 'different_generated' : 'added', ...body};
    state.push(newAction);
    return {status:201,json:{action:clone(newAction)}};
  }};
  return { ld, calls, state:()=>state, writes:()=>writes };
}
async function execute(f, options={}) { const m=mock(f,options); const result=await runAction({input:f.input,auth:{baseUrl:'https://test.invalid',apiKey:'test',...authDefaults}},m.ld); return {result,...m}; }
async function rejected(f, pattern, options={}, auth=authDefaults) { const m=mock(f,options); await assert.rejects(runAction({input:f.input,auth:{...auth,apiKey:'test'}},m.ld),pattern); assert.equal(m.writes(),0); }

test('valid snapshot updates and creates only shared actions; keeps Dev-only and full backup', async () => {
  const f=fixture(), {result,calls,state}=await execute(f);
  assert.equal(result.success,true); assert.deepEqual(result.retainedDevOnly,['dev_only']);
  assert.deepEqual(result.journal.map(x=>x.result),['updated','created']);
  assert.equal(result.preRevertDev.actions[0].code,'old();');
  assert.equal(state().find(x=>x.slug==='dev_only').id,D);
  assert.ok(calls.every(c=>c.method!=='DELETE')); assert.ok(calls.every(c=>!c.url.includes(ETS)));
  const body=JSON.parse(calls.find(c=>c.method==='PUT').body);
  assert.equal(body.code,'new();'); assert.equal(body.inputFields[0].slug,'input'); assert.equal(body.inputFields[0].maxLength,100);
});
test('missing or wrong configured Dev binding rejects before reads or writes', async()=> {let f=fixture(); await rejected(f,/Configured Dev/,{},{}); f=fixture(); await rejected(f,/binding/,{}, {...authDefaults,devIntegrationId:'44444444-4444-4444-8444-444444444444'});});
test('missing source, wrong source identity and truncated list reject', async()=> {let f=fixture(); delete f.input.sourceIntegration; await rejected(f,/sourceIntegration/); f=fixture(); f.input.sourceIntegration.id=DEV; await rejected(f,/snapshot ID/); f=fixture(); f.input.sourceIntegration.actionsTruncated=true; await rejected(f,/truncation/); f=fixture(); f.input.sourceIntegration.actionCount=42; await rejected(f,/inconsistent inventory/);});
test('requires explicit attestation, complete payload, original digest and no truncated source', async()=> {
  let f=fixture(); f.input.sourceVerified=false; await rejected(f,/attest/);
  f=fixture(); delete f.input.sourceIntegration.actions[0].inputFields; await rejected(f,/incomplete/);
  f=fixture(); f.input.sourceIntegration.actions[0].transferComplete=false; await rejected(f,/complete/);
  f=fixture(); f.input.sourceIntegration.actions[0].code='truncated'; await rejected(f,/digest mismatch/);
  f=fixture(); f.input.sourceIntegration.actions[0].inputFields[0].slug='different'; await rejected(f,/digest mismatch/);
  f=fixture(); delete f.input.sourceDigests; await rejected(f,/digests/);
});
test('valid JSON strings for snapshot, digest and reviewed target accepted',async()=>{const f=fixture();for(const k of ['sourceIntegration','sourceDigests','expectedDevActions','expectedSourceSlugs']) f.input[k]=JSON.stringify(f.input[k]);assert.equal((await execute(f)).result.success,true);});
test('reviewed target must match live content and identity; incomplete destination rejects', async()=> {
  let f=fixture(); f.input.expectedDevActions[0].code='stale'; await rejected(f,/differs/);
  f=fixture(); delete f.before[0].inputFields; await rejected(f,/incomplete/);
  f=fixture(); await rejected(f,/identify/, {wrongResponseId:true});
});
test('same-key source read only on explicit flag and still uses attested digest',async()=>{const f=fixture();delete f.input.sourceIntegration;f.input.allowSameKeySourceRead=true;const x=await execute(f);assert.equal(x.result.success,true);assert.equal(x.result.sourceMode,'explicit same-key read');assert.ok(x.calls.some(c=>c.method==='GET' && c.url.includes(ETS)));assert.ok(x.calls.every(c=>c.method==='GET'||c.url.includes(DEV)));});
test('a generated action slug mismatch stops without deletion and reports uncertain state',async()=>{const f=fixture(),x=await execute(f,{badCreateSlug:true});assert.equal(x.result.success,false);assert.equal(x.result.uncertain.actualSlug,'different_generated');assert.equal(x.result.journal.length,1);assert.ok(x.result.verification.unexpected.includes('different_generated'));assert.ok(x.calls.every(c=>c.method!=='DELETE'));});
test('transport exception after partial writes returns backup, uncertain write and performs readback',async()=>{const f=fixture(),x=await execute(f,{failWrite:2,throwOnFailure:true});assert.equal(x.result.success,false);assert.equal(x.result.journal.length,1);assert.equal(x.result.uncertain.slug,'added');assert.equal(x.result.preRevertDev.actions[0].code,'old();');assert.ok(x.result.verification.mismatches.includes('added'));assert.ok(x.calls.filter(c=>c.method==='GET').length>=2);});
test('non-success HTTP is uncertain even if server changed state',async()=>{const f=fixture(),x=await execute(f,{failWrite:1,mutateBeforeFailure:true});assert.equal(x.result.success,false);assert.equal(x.result.uncertain.operation,'update');assert.ok(x.result.verification.mismatches.includes('shared'));});
test('postread mismatch including field slug and unreadable target is never success',async()=>{let x=await execute(fixture(),{fieldSlugMismatch:true});assert.equal(x.result.success,false);assert.ok(x.result.verification.mismatches.includes('shared'));x=await execute(fixture(),{failReadback:true});assert.equal(x.result.success,false);assert.equal(x.result.verification.readbackFailed,true);});
test('Dev-only content or identity loss in readback fails verification',async()=>{let x=await execute(fixture(),{afterMutation:s=>{s.find(a=>a.slug==='dev_only').code='different';}});assert.equal(x.result.success,false);assert.deepEqual(x.result.verification.changedDevOnly,['dev_only']);x=await execute(fixture(),{afterMutation:s=>s.splice(s.findIndex(a=>a.slug==='dev_only'),1)});assert.equal(x.result.success,false);assert.deepEqual(x.result.verification.missingPreviouslyPresent,['dev_only']);});

test('unsupported behavior fields and stale identity are rejected or verified as unsafe',async()=>{let f=fixture();f.input.sourceIntegration.actions[0].activeLabel='running';await rejected(f,/unsupported action/);f=fixture();f.before[0].inputFields[0].unhandledBehavior='x';await rejected(f,/unsupported input-field/);let x=await execute(fixture(),{afterMutation:s=>{s.find(a=>a.slug==='shared').id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';}});assert.equal(x.result.success,false);assert.deepEqual(x.result.verification.changedExistingIdentity,['shared']);});

test('same-key raw option metadata uses reader-compatible digest',async()=>{const f=fixture();f.source[0].inputFields[0].options=[{label:'One',value:'one',id:'different-workspace-id',createdAt:'then'}];f.input.sourceDigests.shared=digest(f.source[0]);delete f.input.sourceIntegration;f.input.allowSameKeySourceRead=true;const x=await execute(f);assert.equal(x.result.success,true);const sent=JSON.parse(x.calls.find(c=>c.method==='PUT').body);assert.deepEqual(sent.inputFields[0].options,[{label:'One',value:'one'}]);});

test('all configured environment bindings must be valid, distinct and match both input IDs',async()=>{let f=fixture();await rejected(f,/Configured Production/,{}, {devIntegrationId:DEV,etsIntegrationId:ETS});f=fixture();await rejected(f,/must be distinct/,{}, {...authDefaults,productionIntegrationId:ETS});f=fixture();await rejected(f,/Early Test binding/,{}, {...authDefaults,etsIntegrationId:'44444444-4444-4444-8444-444444444444'});});

test('created readback must retain the returned created ID',async()=>{const x=await execute(fixture(),{afterMutation:s=>{s.find(a=>a.slug==='added').id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';}});assert.equal(x.result.success,false);assert.deepEqual(x.result.verification.changedCreatedIdentity,['added']);});

test('real reader digest and payload round-trip together, including Unicode and option metadata',async()=>{const f=fixture(); f.source[0].code='const text = "Wissen 🌱";';f.source[0].inputFields[0].options=[{label:'ä',value:'α',id:'local'}]; const read=new AsyncFunction('data','ld',fs.readFileSync(join(__dirname,'../actions/get_integration.js'),'utf8')); const output=await read({input:{integrationId:ETS},auth:{apiKey:'test'}},{request:async()=>({status:200,json:{integration:{id:ETS,actions:f.source,triggers:[]}}})});assert.ok(output.actions.every(a=>a.transferComplete));f.input.sourceIntegration=output;f.input.sourceDigests=Object.fromEntries(output.actions.map(a=>[a.slug,a.transferDigest]));const x=await execute(f);assert.equal(x.result.success,true);});

test('duplicate action IDs, duplicate field slugs, invalid field slugs and unmapped context references fail closed',async()=>{
  let f=fixture();f.input.sourceIntegration.actions[1].id=A;await rejected(f,/duplicate action identity/);
  f=fixture();f.input.sourceIntegration.actions[0].inputFields.push(clone(f.input.sourceIntegration.actions[0].inputFields[0]));await rejected(f,/duplicate input field slugs/);
  f=fixture();f.input.sourceIntegration.actions[0].inputFields[0].slug='unsafe slug';await rejected(f,/incomplete input field/);
  f=fixture();f.input.sourceIntegration.actions[0].inputFields[0].contextActionId=A;await rejected(f,/contextActionId/);
  f=fixture();f.before[0].inputFields[0].contextActionId=A;f.input.expectedDevActions[0].inputFields[0].contextActionId=A;await rejected(f,/contextActionId/);
});
test('failed writes report the HTTP status but suppress provider response secrets',async()=>{
  const f=fixture(),m=mock(f);const normal=m.ld.request;m.ld.request=async req=>req.method==='PUT'?{status:403,text:'secret=do-not-show'}:normal(req);
  const result=await runAction({input:f.input,auth:{...authDefaults,apiKey:'private'}},m.ld);
  assert.equal(result.success,false);assert.match(result.failure,/HTTP 403/);assert.doesNotMatch(JSON.stringify(result),/do-not-show|private/);
});
