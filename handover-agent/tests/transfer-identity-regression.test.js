// Offline synthetic contract tests; these do not verify the provider's API semantics.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const id = n => `${n.repeat(8)}-${n.repeat(4)}-4${n.repeat(3)}-8${n.repeat(3)}-${n.repeat(12)}`;
const [DEV,ETS,PROD,SRC,TARGET,ONLY,SFIELD,TFIELD,SOPTION,TOPTION,NEWID,NEWOPT,GENERATED,ALTERED] = '123456789abcde'.split('').map(id);
const clone = structuredClone;
const auth = {apiKey:'synthetic',baseUrl:'https://mock.invalid',devIntegrationId:DEV,etsIntegrationId:ETS,productionIntegrationId:PROD};
function stable(v) { if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`; if (v && typeof v === 'object') return `{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`; return JSON.stringify(v); }
function digest(a) { const keys=['slug','label','type','description','placeholder','required','order','options','allowMultiSelect','allowMultiFile','contextActionId','jsonSchema','maxLength']; const v={name:a.name,slug:a.slug,description:a.description,code:a.code,requiresConfirmation:a.requiresConfirmation,inputFields:a.inputFields.map(f=>Object.fromEntries(keys.map(k=>[k,f[k]==null?null:k==='options'?f[k].map(o=>({label:o.label,value:o.value})):f[k]])))}; return createHash('sha256').update(stable(v)).digest('hex'); }
function action(actionId, fieldId, optionId, code='old') { return {id:actionId,slug:'alpha',name:'alpha',description:'description',code,requiresConfirmation:true,inputFields:[{id:fieldId,slug:'choice',label:'Choice',type:'SELECT',required:true,options:[{id:optionId,label:'One',value:'one'}]}],transferComplete:true,inputFieldsTruncated:false}; }
function setup(mode='promotion') {
  const source=action(SRC,SFIELD,SOPTION,'new');
  source.inputFields[0].options[0].label='One renamed';
  source.inputFields[0].options.push({id:GENERATED,label:'Two',value:'two'});
  source.inputFields.push({id:GENERATED,slug:'new_field',label:'New',type:'TEXT',required:false});
  const target=action(TARGET,TFIELD,TOPTION);
  const targetOnly={id:ONLY,slug:'only',name:'only',description:'only',code:'keep',requiresConfirmation:false,inputFields:[],transferComplete:true,inputFieldsTruncated:false};
  const integration=mode==='promotion'?ETS:DEV;
  const input=mode==='promotion'?{sourceEnvironment:'Dev',sourceIntegrationId:DEV,sourceActions:[source],targetEnvironment:'Early Test Series',targetIntegrationId:ETS,expectedTargetActions:[clone(target),clone(targetOnly)],sourceDigests:{alpha:digest(source)},sourceVerified:true}:
    {devIntegrationId:DEV,stagingIntegrationId:ETS,sourceIntegration:{id:ETS,actions:[source],actionCount:1,actionsTruncated:false,inventoryCompleteness:'unknown'},expectedSourceSlugs:['alpha'],expectedDevActions:[clone(target),clone(targetOnly)],sourceDigests:{alpha:digest(source)},sourceVerified:true};
  return {source,target,targetOnly,integration,input};
}
function mock(c,opts={}) {
  let stored=clone([c.target,c.targetOnly]); const calls=[];
  return {calls,get:()=>clone(stored),request:async req=>{ calls.push(req); assert.ok(req.url.startsWith('https://mock.invalid/')); const target=req.url.includes(`/integrations/v1/${c.integration}`); if(req.method==='GET') {if(!target) return {status:200,json:{integration:{id:ETS,actions:[clone(c.source)],...(opts.sourceFlags||{})}}}; return {status:200,json:{integration:{id:c.integration,actions:clone(stored)}}};} assert.ok(target); assert.notEqual(req.method,'DELETE'); const b=JSON.parse(req.body); const fields=b.inputFields.map((f,i)=>({...f,id:f.id||(i===0?TFIELD:NEWID),options:Array.isArray(f.options)?f.options.map((o,j)=>({...o,id:o.id||(j===0?TOPTION:NEWOPT)})):f.options}));
    if(opts.badField) fields[0].id=ALTERED;
    if(opts.badOption) fields[0].options[0].id=ALTERED;
    if(opts.missingField) delete fields[0].id;
    if(opts.missingOption) delete fields[0].options[0].id;
    if(opts.targetOnlyIdentity) stored[1].inputFields=[{id:ALTERED,slug:'new',label:'new',type:'TEXT',required:false}];
    if(req.method==='PUT') {stored[0]={...stored[0],...b,inputFields:fields};return {status:204};}
    const created={...b,inputFields:fields,id:ALTERED,slug:'alpha'};stored.push(created);return {status:201,json:{action:created}};
  }};
}
async function run(mode,c,m) {const name=mode==='promotion'?'promote_to_staging':'revert_to_staging';const script=fs.readFileSync(path.join(__dirname,`../integrations/coding-tools/actions/${name}.js`),'utf8');return new AsyncFunction('data','ld',script)({input:c.input,auth},{request:m.request});}
for(const mode of ['promotion','reset']) {
  test(`${mode}: maps destination IDs, never source IDs; verifies new target IDs and retains target-only`,async()=>{
    const c=setup(mode),m=mock(c),o=await run(mode,c,m); assert.equal(o.success,true,JSON.stringify(o));
    const b=JSON.parse(m.calls.find(r=>r.method==='PUT').body);assert.equal(b.inputFields[0].id,TFIELD);assert.equal(b.inputFields[0].options[0].id,TOPTION);assert.equal('id' in b.inputFields[0].options[1],false);assert.equal('id' in b.inputFields[1],false);assert.equal(JSON.stringify(b).includes(SFIELD),false);assert.equal(JSON.stringify(b).includes(SOPTION),false);assert.equal(m.get()[1].code,'keep'); assert.ok(m.calls.every(r=>r.method!=='DELETE'));
  });
  for(const flag of ['badField','badOption','missingField','missingOption','targetOnlyIdentity']) test(`${mode}: ${flag} after write cannot be reported success`,async()=>{const c=setup(mode),m=mock(c,{[flag]:true}),o=await run(mode,c,m);assert.equal(o.success,false);});
  test(`${mode}: target ID drift after review stops before writing`,async()=>{const c=setup(mode);const key=mode==='promotion'?'expectedTargetActions':'expectedDevActions';c.input[key][0].inputFields[0].id=ALTERED;const m=mock(c);await assert.rejects(run(mode,c,m),/changed|snapshot|differs/i);assert.ok(m.calls.every(r=>r.method==='GET'));});
  for(const prop of ['field','option','duplicate']) test(`${mode}: missing or ambiguous target ${prop} rejects before writes`,async()=>{const c=setup(mode);const key=mode==='promotion'?'expectedTargetActions':'expectedDevActions';if(prop==='field') delete c.input[key][0].inputFields[0].id;if(prop==='option')delete c.input[key][0].inputFields[0].options[0].id;if(prop==='duplicate')c.input[key][0].inputFields[0].options.push(clone(c.input[key][0].inputFields[0].options[0]));const m=mock(c);await assert.rejects(run(mode,c,m),/identity|ambiguous/i);assert.ok(m.calls.every(r=>r.method==='GET'));});
  test(`${mode}: creation omits all source IDs and verifies generated target IDs`,async()=>{const c=setup(mode);const key=mode==='promotion'?'expectedTargetActions':'expectedDevActions';c.input[key]=[clone(c.targetOnly)];const m=mock(c);const orig=m.request;m.request=async req=>{if(req.method==='GET')return {status:200,json:{integration:{id:c.integration,actions:m.get().filter(a=>a.slug!=='alpha'||a.code==='new')}}};return orig(req);};const o=await run(mode,c,m);assert.equal(o.success,true,JSON.stringify(o));const b=JSON.parse(m.calls.find(r=>r.method==='POST').body);assert.ok(b.inputFields.every(f=>!('id' in f)));assert.ok(b.inputFields[0].options.every(o=>!('id' in o)));});
}
test('reset: both source routes require independent exact inventory, regardless of received array count',async()=>{for(const sameKey of [false,true]){const c=setup('reset'),m=mock(c);if(sameKey){delete c.input.sourceIntegration;c.input.allowSameKeySourceRead=true;}c.input.expectedSourceSlugs=['alpha','missing'];await assert.rejects(run('reset',c,m),/inventory/i);assert.ok(m.calls.every(r=>r.method==='GET'));}});
test('reset: known truncation, pagination or mismatched count stops both source routes',async()=>{for(const flags of [{inventoryCompleteness:'incomplete'},{hasMore:true},{nextCursor:'next'},{pagination:{hasMore:true}},{actionCount:2},{upstreamActionCount:2}])for(const sameKey of [false,true]){const c=setup('reset');const m=mock(c,{sourceFlags:flags});if(sameKey){delete c.input.sourceIntegration;c.input.allowSameKeySourceRead=true;}else Object.assign(c.input.sourceIntegration,flags);await assert.rejects(run('reset',c,m),/incomplete|truncation|inventory/i);assert.ok(m.calls.every(r=>r.method==='GET'));}});
test('reset: explicit same-key source read executes a complete attested baseline',async()=>{const c=setup('reset');delete c.input.sourceIntegration;c.input.allowSameKeySourceRead=true;const m=mock(c);const o=await run('reset',c,m);assert.equal(o.success,true,JSON.stringify(o));assert.equal(o.sourceMode,'explicit same-key read');});
test('reset: entire attested two-action baseline is processed and Dev-only retained',async()=>{
  const c=setup('reset');const betaSource={...clone(c.source),id:id('f'),slug:'beta',name:'beta',inputFields:[],code:'new beta'};const betaTarget={...clone(betaSource),id:id('0'),code:'old beta'};
  c.input.sourceIntegration.actions.push(betaSource);c.input.sourceIntegration.actionCount=2;c.input.expectedSourceSlugs=['alpha','beta'];c.input.sourceDigests.beta=digest(betaSource);c.input.expectedDevActions.splice(1,0,clone(betaTarget));
  let stored=clone([c.target,betaTarget,c.targetOnly]);const calls=[];const m={request:async req=>{calls.push(req);assert.ok(req.url.includes(`/integrations/v1/${DEV}`));if(req.method==='GET')return {status:200,json:{integration:{id:DEV,actions:clone(stored)}}};assert.equal(req.method,'PUT');const target=stored.find(a=>req.url.endsWith(a.id));const body=JSON.parse(req.body);body.inputFields=body.inputFields.map((f,i)=>({...f,id:f.id||NEWID,options:Array.isArray(f.options)?f.options.map((o,j)=>({...o,id:o.id||NEWOPT})):f.options}));Object.assign(target,body);return {status:204};}};
  const out=await run('reset',c,m);assert.equal(out.success,true,JSON.stringify(out));assert.deepEqual(out.journal.map(j=>j.slug),['alpha','beta']);assert.equal(stored.find(a=>a.slug==='beta').code,'new beta');assert.equal(stored.find(a=>a.slug==='only').code,'keep');assert.deepEqual(calls.map(r=>r.method),['GET','PUT','PUT','GET']);
});
test('promotion: known target pagination never writes',async()=>{const c=setup(),m=mock(c);const request=m.request;m.request=async req=>{const r=await request(req);if(req.method==='GET')r.json.pagination={hasMore:true};return r;};await assert.rejects(run('promotion',c,m),/incomplete/i);assert.ok(m.calls.every(r=>r.method==='GET'));});
test('promotion: truncated destination action fields stop all writes',async()=>{const c=setup(),m=mock(c),request=m.request;m.request=async req=>{const r=await request(req);if(req.method==='GET')r.json.integration.actions[0].inputFieldsTruncated=true;return r;};await assert.rejects(run('promotion',c,m),/truncated/i);assert.ok(m.calls.every(r=>r.method==='GET'));});
for(const mode of ['promotion','reset'])for(const kind of ['field','option'])test(`${mode}: target-only input ${kind} stops full transfer before any write`,async()=>{
 const c=setup(mode);if(kind==='field')c.target.inputFields.push({id:GENERATED,slug:'target_extra',label:'extra',type:'TEXT',required:false});else c.target.inputFields[0].options.push({id:GENERATED,label:'extra',value:'extra'});
 const key=mode==='promotion'?'expectedTargetActions':'expectedDevActions';c.input[key][0]=clone(c.target);const m=mock(c);await assert.rejects(run(mode,c,m),/target-only.*(field|option)|target-only input/i);assert.ok(m.calls.every(r=>r.method==='GET'));
});
const opaquePaginationFlags=[{nextPageToken:'next'},{continuationToken:'next'},{nextLink:'next'},{'@odata.nextLink':'next'},{pagination:{mystery:'value'}},{pageInfo:{opaque:true}},{links:{next:'next'}},{hasMore:'unknown'}];
for(const mode of ['promotion','reset'])for(const position of ['integration','envelope'])test(`${mode}: explicit and opaque pagination in ${position} rejects before writes`,async()=>{
 for(const flags of opaquePaginationFlags){const c=setup(mode),m=mock(c),request=m.request;m.request=async req=>{const r=await request(req);if(req.method==='GET')Object.assign(position==='integration'?r.json.integration:r.json,flags);return r;};await assert.rejects(run(mode,c,m),/incomplete/i);assert.ok(m.calls.every(r=>r.method==='GET'));}
});
test('reset: explicit and opaque pagination in either source route rejects before writes',async()=>{
 for(const flags of opaquePaginationFlags)for(const sameKey of [false,true]){const c=setup('reset'),m=mock(c,{sourceFlags:flags});if(sameKey){delete c.input.sourceIntegration;c.input.allowSameKeySourceRead=true;}else Object.assign(c.input.sourceIntegration,flags);await assert.rejects(run('reset',c,m),/incomplete|truncation|inventory/i);assert.ok(m.calls.every(r=>r.method==='GET'));}
});
test('absence of pagination metadata remains an unknown inventory, not proof',async()=>{
 const c=setup('reset');const m=mock(c);const out=await run('reset',c,m);assert.equal(out.success,true,JSON.stringify(out));assert.match(out.note,/do not establish provider inventory completeness/i);assert.equal(c.input.sourceVerified,true);assert.deepEqual(c.input.expectedSourceSlugs,['alpha']);
});
test('reset: paginated same-key source envelope is rejected before target writes',async()=>{
 for(const flags of opaquePaginationFlags){const c=setup('reset'),m=mock(c),request=m.request;delete c.input.sourceIntegration;c.input.allowSameKeySourceRead=true;m.request=async req=>{const r=await request(req);if(req.method==='GET' && req.url.includes(ETS))Object.assign(r.json,flags);return r;};await assert.rejects(run('reset',c,m),/incomplete/i);assert.ok(m.calls.every(r=>r.method==='GET'));}
});
for(const mode of ['promotion','reset'])test(`${mode}: newly visible pagination at readback is not success`,async()=>{
 const c=setup(mode),m=mock(c),request=m.request;let reads=0;m.request=async req=>{const r=await request(req);if(req.method==='GET' && ++reads===2)r.json.integration.continuationToken='more';return r;};const out=await run(mode,c,m);assert.equal(out.success,false);assert.ok(m.calls.some(r=>r.method==='PUT'));
});
