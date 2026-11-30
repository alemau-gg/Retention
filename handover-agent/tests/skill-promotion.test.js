// Synthetic offline API only. No live Langdock calls.
// Run: node --test handover-agent/tests/skill-promotion.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const code = fs.readFileSync(path.join(__dirname, '../integrations/coding-tools/actions/promote_skill_to_staging.js'), 'utf8');
const runAction = new AsyncFunction('data', 'ld', code);
const DEV = '11111111-1111-4111-8111-111111111111';
const ETS = '22222222-2222-4222-8222-222222222222';
const PROD = '33333333-3333-4333-8333-333333333333';
const I1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const I2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const I3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const digest = value => createHash('sha256').update(value, 'utf8').digest('hex');
const file = (name, content) => ({path:name,content,sizeBytes:Buffer.byteLength(content,'utf8'),sha256:digest(content)});
const clone = x => structuredClone(x);
const skill = (id,name,slug,description,instructions,integrationIds, files) => ({skill:{id,name,slug,description,instructions,integrationIds,integrationIdsAvailable:true,integrationIdsTruncated:false},rootFile:file('SKILL.md', `---\nname: ${JSON.stringify(name)}\nslug: ${JSON.stringify(slug)}\ndescription: ${JSON.stringify(description)}\n---\n${instructions}`),files,filesAvailable:true,filesTruncated:false,filesComplete:true,fileCount:files.length});
function fixture(destination = ETS) {
  const sourceId = destination === ETS ? DEV : ETS;
  const source = skill(sourceId,'Source','source-skill','new description','New instructions.\nÄ 🦉\n',[I1],[file('references/shared.md','changed\nÜ'),file('scripts/a.js','console.log("😀");\n')]);
  const target = skill(destination,'Target','target-skill','old description','Old instructions.',[I3],[file('references/shared.md','old'),file('references/target.md','keep \r\nall bytes')]);
  const auth = {apiKey:'PRIVATE_SYNTHETIC_SECRET',baseUrl:'https://mock.invalid',skillEnvironmentBindings:JSON.stringify({'Dev':[DEV],'Early Test Series':[ETS],'Production':[PROD]}),skillIntegrationEnvironmentBindings:JSON.stringify(destination === ETS ? {'Dev':[I1],'Early Test Series':[I2],'Production':[],'Shared':[I3]} : {'Dev':[],'Early Test Series':[I1],'Production':[I2],'Shared':[I3]})};
  const input = {sourceEnvironment:destination === ETS ? 'Dev' : 'Early Test Series',sourceSkillId:sourceId,targetEnvironment:destination === ETS ? 'Early Test Series' : 'Production',targetSkillId:destination,sourceMode:'supplied',sourceVerified:true,sourceSnapshot:clone(source),expectedTargetSnapshot:clone(target),integrationMappings:{[I1]:I2},productionAcceptance:destination === PROD ? 'Human tested and accepted ETS' : undefined};
  return {source,target,auth,input};
}
function unpackMultipart(req) {
  const text = req.headers['Content-Type']; const boundary = text.split('boundary=')[1];
  const body = req.body;
  const start = body.indexOf(Buffer.from('\r\n\r\n')) + 4;
  const end = body.indexOf(Buffer.from(`\r\n--${boundary}`), start);
  assert.ok(start > 3 && end > start); const zip = body.subarray(start,end);
  const entries = {};
  for (let p = 0; p + 30 <= zip.length && zip.readUInt32LE(p) === 0x04034b50;) {
    const len = zip.readUInt32LE(p+18); const nlen = zip.readUInt16LE(p+26); const extra = zip.readUInt16LE(p+28);
    const name = zip.subarray(p+30,p+30+nlen).toString('utf8'); const contentStart = p+30+nlen+extra;
    entries[name] = zip.subarray(contentStart, contentStart+len).toString('utf8'); p=contentStart+len;
  }
  const all = body.toString('utf8');
  const integrationMatch = all.match(/name="integrationIds"\r\n\r\n([^\r\n]*)/);
  return {entries, integrationIds:JSON.parse(integrationMatch[1])};
}
function server(f, opts = {}) {
  const state = {[f.source.skill.id]:clone(f.source),[f.target.skill.id]:clone(f.target)};
  const calls = []; let wrote = false, importBody;
  async function request(req) {
    calls.push({url:req.url,method:req.method});
    const url = new URL(req.url); assert.equal(url.host,'mock.invalid');
    if (url.pathname === '/skills/v1/import') {
      assert.equal(req.method,'POST'); wrote = true; importBody = unpackMultipart(req);
      if (!opts.dropWrite) {
        const target = state[f.target.skill.id];
        const root = importBody.entries['SKILL.md'];
        const eol = root.startsWith('---\r\n') ? '\r\n' : '\n'; const separator = root.indexOf(`${eol}---${eol}`); assert.ok(separator > 0);
        const lines = root.slice(0,separator).split(eol);
        target.skill.name = JSON.parse(lines.find(l => l.startsWith('name: ')).slice(6));
        target.skill.slug = JSON.parse(lines.find(l => l.startsWith('slug: ')).slice(6));
        target.skill.description = f.source.skill.description;
        target.skill.instructions = f.source.skill.instructions;
        target.rootFile = file('SKILL.md',root);
        target.skill.integrationIds = importBody.integrationIds;
        target.files = Object.entries(importBody.entries).filter(([name]) => name !== 'SKILL.md').map(([name,content]) => file(name,content));
        target.fileCount = target.files.length;
        if (opts.alterAfter) target.files.find(x => x.path === 'references/target.md').content = 'bad';
      }
      if (opts.throwWrite) throw new Error('apiKey=PRIVATE_SYNTHETIC_SECRET');
      if (opts.badStatus) return {status:500,json:{error:'PRIVATE_SYNTHETIC_SECRET'}};
      if (opts.wrongId) return {status:201,json:{skill:{id:DEV}}};
      return {status:200,json:{skill:{id:f.target.skill.id}}};
    }
    if (url.pathname === '/skills/v1') {
      if (opts.pages) return {status:200,json:opts.pages[url.searchParams.get('cursor') || 'first']};
      if (opts.list) return {status:200,json:opts.list};
      return {status:200,json:{skills:[{id:f.target.skill.id,slug:f.target.skill.slug}],nextCursor:null}};
    }
    if (url.pathname.startsWith('/integrations/v1/')) { const integrationId=url.pathname.split('/').pop(); return opts.invalidIntegration ? {status:404} : {status:200,json:{integration:{id:integrationId}}}; }
    const match = url.pathname.match(/^\/skills\/v1\/([^/]+)(\/files)?$/);
    assert.ok(match,`unexpected endpoint ${url.pathname}`); const snap = state[match[1]];
    assert.ok(snap, 'unexpected skill');
    if (opts.failReadAfter && wrote && match[1] === f.target.skill.id) throw new Error('PRIVATE_SYNTHETIC_SECRET');
    if (match[2]) {
      const p = url.searchParams.get('path'); const value = p === 'SKILL.md' ? snap.rootFile : snap.files.find(x => x.path === p);
      if (!value) return {status:404,json:{error:'PRIVATE_SYNTHETIC_SECRET'}};
      return {status:200,json:{...value,extension:p.slice(p.lastIndexOf('.')).toLowerCase()}};
    }
    const raw = clone(snap.skill); delete raw.integrationIdsAvailable; delete raw.integrationIdsTruncated;
    if (opts.sourceMetadata && match[1] === f.source.skill.id) Object.assign(raw,opts.sourceMetadata);
    if (opts.targetMetadata && match[1] === f.target.skill.id) Object.assign(raw,opts.targetMetadata);
    const files = [...snap.files,...(opts.listRoot ? [snap.rootFile] : [])].map(({path,sizeBytes,sha256}) => ({path,sizeBytes,extension:path.slice(path.lastIndexOf('.')).toLowerCase(),hasScript:path.endsWith('.js'),sha256}));
    const result = {skill:raw,files,...(opts.filePage || {})};
    return {status:200,json:result};
  }
  return {request,calls,state,get body(){return importBody;}};
}
const run = (f, mock) => runAction({input:f.input,auth:f.auth},{request:mock.request});
const noRequest = {request:async () => {throw new Error('request forbidden');}};
test('supplied cross-workspace success preserves target-only files, integrations, target identity, source bytes and readback', async () => {
  const f=fixture(), m=server(f); const result=await run(f,m);
  assert.equal(result.success,true); assert.equal(result.readback,'matched observable fields');
  assert.deepEqual(result.retainedTargetOnlyFiles,['references/target.md']);
  assert.deepEqual(m.body.integrationIds,[I3,I2]);
  assert.equal(m.body.entries['references/shared.md'], f.source.files[0].content);
  assert.equal(m.body.entries['scripts/a.js'], f.source.files[1].content);
  assert.equal(m.body.entries['references/target.md'], f.target.files[1].content);
  assert.match(m.body.entries['SKILL.md'], /name: "Target"\nslug: "target-skill"/);
  assert.ok(m.body.entries['SKILL.md'].endsWith(f.source.skill.instructions));
  assert.ok(m.calls.every(c => !c.url.includes(DEV)),'no source workspace reads');
  assert.ok(m.calls.every(c => c.method !== 'DELETE'));
});
test('same-key path reads the source and successfully imports complete text files', async () => {
  const f=fixture(); f.input.sourceMode='same-key'; const m=server(f);
  const result=await run(f,m); assert.equal(result.success,true);
  assert.ok(m.calls.some(c=>c.url.includes(DEV))); assert.equal(m.body.entries['scripts/a.js'],f.source.files[1].content);
});
test('Production requires configured target and human acceptance in addition to action confirmation',async () => {
  const f=fixture(PROD); f.input.productionAcceptance=''; await assert.rejects(run(f,noRequest),/acceptance/i);
  f.input.productionAcceptance='Human accepted'; const m=server(f); assert.equal((await run(f,m)).success,true);
  f.input.targetSkillId=ETS; await assert.rejects(run(f,noRequest),/binding/i);
  f.auth.skillEnvironmentBindings=JSON.stringify({'Dev':[DEV],'Early Test Series':[ETS],'Production':[ETS]});
  await assert.rejects(run(f,noRequest),/distinct/i);
});
test('missing source mapping, tampered bytes, clipped and missing data stop before import',async () => {
  for (const change of [
    i => {i.integrationMappings={};},
    i => {i.sourceSnapshot.files[0].content='tampered';},
    i => {i.sourceSnapshot.filesTruncated=true;},
    i => {i.sourceSnapshot.skill.integrationIdsAvailable=false;},
    i => {i.sourceSnapshot.files[0].sha256=null;},
    i => {i.sourceSnapshot.skill.description='x'.repeat(1024);},
    i => {i.sourceSnapshot.files[0].path='../../bad.md';},
    i => {i.sourceSnapshot.files[0].path='binary.png';},
    i => {i.sourceSnapshot.rootFile.content='tampered';},
    i => {i.sourceSnapshot.skill.futureCapability=true;},
  ]) {const f=fixture(); change(f.input); const m=server(f); await assert.rejects(run(f,m)); assert.ok(m.calls.every(c=>c.method!=='POST'));}
});
test('reviewed target drift, incomplete snapshots, unknown target metadata and case collisions stop before import',async () => {
  { const f=fixture(); f.input.expectedTargetSnapshot.files.pop(); const m=server(f); await assert.rejects(run(f,m),/incomplete/i); assert.ok(m.calls.every(c=>c.method!=='POST')); }
  { const f=fixture(); f.input.expectedTargetSnapshot.skill.instructions='stale'; f.input.expectedTargetSnapshot.rootFile=file('SKILL.md',f.input.expectedTargetSnapshot.rootFile.content.replace(f.target.skill.instructions,'stale')); const m=server(f); await assert.rejects(run(f,m),/target changed/i); assert.ok(m.calls.every(c=>c.method!=='POST')); }
  { const f=fixture(); const m=server(f,{targetMetadata:{hiddenBehavior:true}}); await assert.rejects(run(f,m),/unsupported skill metadata/i); assert.ok(m.calls.every(c=>c.method!=='POST')); }
  { const f=fixture(); f.input.sourceSnapshot.files[0].path='references/SHARED.md'; const m=server(f); await assert.rejects(run(f,m),/collide/i); assert.ok(m.calls.every(c=>c.method!=='POST')); }
});
test('target slug catalog must be complete and identify exactly the intended target',async () => {
  for (const list of [
    {skills:[{id:ETS,slug:'target-skill'},{id:PROD,slug:'target-skill'}],nextCursor:null},
    {skills:[{id:PROD,slug:'target-skill'}],nextCursor:null},
    {skills:[{id:ETS,slug:'target-skill'}],nextCursor:''},
  ]) {const f=fixture(); const m=server(f,{list}); await assert.rejects(run(f,m),/catalog|ambiguous/i); assert.ok(m.calls.every(c=>c.method!=='POST'));}
});
test('same-key source metadata unsupported by importer fails closed before writes',async()=>{
  const f=fixture(); f.input.sourceMode='same-key'; const m=server(f,{sourceMetadata:{futureCapability:true}}); await assert.rejects(run(f,m),/unsupported skill metadata/i); assert.ok(m.calls.every(c=>c.method!=='POST'));
});
test('write transport failure, bad status, wrong identity, and bad readback are uncertain and never leak errors',async()=>{
  for(const opts of [{throwWrite:true},{badStatus:true},{wrongId:true},{dropWrite:true},{failReadAfter:true}]) {
    const f=fixture();const m=server(f,opts);const result=await run(f,m);
    assert.equal(result.success,false);assert.equal(result.write,'uncertain');assert.equal(JSON.stringify(result).includes('PRIVATE_SYNTHETIC_SECRET'),false);
    assert.ok(m.calls.some(c=>c.method==='POST'));assert.ok(m.calls.every(c=>c.method!=='DELETE'));
  }
});
test('readback catches altered target-only bytes even on successful import response',async()=>{
  const f=fixture(); const m=server(f,{alterAfter:true}); const result=await run(f,m);
  assert.equal(result.success,false); assert.equal(result.readback,'unavailable');
});

test('listed root SKILL.md supports byte-faithful source body, metadata merge and target-only fields',async()=>{
  const f=fixture();
  f.source.rootFile=file('SKILL.md',`---\nname: Source\nslug: source-skill\ndescription: >-\n  new\n  description\nversion: "1.0"\n---\n${f.source.skill.instructions}`);
  f.target.rootFile=file('SKILL.md',`---\nname: Target\nslug: target-skill\ndescription: old description\nversion: "1.0"\nowner: target-team\n---\n${f.target.skill.instructions}`);
  f.input.sourceSnapshot=clone(f.source); f.input.expectedTargetSnapshot=clone(f.target);
  const m=server(f,{listRoot:true}); const result=await run(f,m); assert.equal(result.success,true);
  assert.match(m.body.entries['SKILL.md'],/description: >-\n  new\n  description\nversion: "1.0"/);
  assert.match(m.body.entries['SKILL.md'],/owner: target-team/);
  assert.ok(m.body.entries['SKILL.md'].endsWith(f.source.skill.instructions));
});
test('unsupported root syntax, duplicate keys and conflicting extra metadata fail without import',async()=>{
  for(const [src,tgt] of [
    ['---\nname: Source\nname: Source\ndescription: new description\n---\n',''],
    ['---\nname: &a Source\ndescription: new description\n---\n',''],
    ['---\nname: Source\ndescription: new description\nversion: 1\n---\n','---\nname: Target\ndescription: old description\nversion: 2\n---\n'],
  ]) {const f=fixture(); f.source.rootFile=file('SKILL.md',src+f.source.skill.instructions); if(tgt) f.target.rootFile=file('SKILL.md',tgt+f.target.skill.instructions); f.input.sourceSnapshot=clone(f.source);f.input.expectedTargetSnapshot=clone(f.target); const m=server(f); await assert.rejects(run(f,m)); assert.ok(m.calls.every(c=>c.method!=='POST'));}
});
test('explicit truncated/malformed provider inventory and unresolved mappings stop before import',async()=>{
  for(const opts of [{filePage:{filesTruncated:true}},{filePage:{truncated:true}},{filePage:{isTruncated:true}},{filePage:{filesTruncated:null}},{filePage:{fileCount:99}},{filePage:{fileCount:null}},{invalidIntegration:true}]) {const f=fixture(),m=server(f,opts);await assert.rejects(run(f,m),/incomplete|integration/i);assert.ok(m.calls.every(c=>c.method!=='POST'));}
});
test('same-key source drift is rejected against independently reviewed snapshot',async()=>{
  const f=fixture();f.input.sourceMode='same-key';f.input.sourceSnapshot.skill.instructions='stale'; f.input.sourceSnapshot.rootFile=file('SKILL.md',f.input.sourceSnapshot.rootFile.content.replace(f.source.skill.instructions,'stale'));const m=server(f);await assert.rejects(run(f,m),/source changed/i);assert.ok(m.calls.every(c=>c.method!=='POST'));
});

test('CRLF frontmatter and non-ASCII body/supporting files preserve byte sequences',async()=>{
 const f=fixture();
 for (const snapshot of [f.source,f.target]) snapshot.rootFile=file('SKILL.md',snapshot.rootFile.content.replace(/\n/g,'\r\n').replace(snapshot.skill.instructions.replace(/\n/g,'\r\n'),snapshot.skill.instructions));
 f.input.sourceSnapshot=clone(f.source);f.input.expectedTargetSnapshot=clone(f.target); const m=server(f,{listRoot:true});const out=await run(f,m);assert.equal(out.success,true);assert.ok(m.body.entries['SKILL.md'].endsWith(f.source.skill.instructions));assert.equal(m.body.entries['references/target.md'],f.target.files[1].content);assert.equal(m.body.entries['scripts/a.js'],f.source.files[1].content);
});
test('strict target integration identity match and single quotes in frontmatter',async()=>{
 const f=fixture();f.source.rootFile=file('SKILL.md',`---\nname: 'Source'\nslug: source-skill\ndescription: 'new description'\n---\n${f.source.skill.instructions}`);f.input.sourceSnapshot=clone(f.source);const m=server(f);const out=await run(f,m);assert.equal(out.success,true);
});

test('mapped source/target integrations must match disjoint configured environment or explicit shared binding',async()=>{
 for(const bindings of [
   {'Dev':[I1],'Early Test Series':[],'Production':[I2],'Shared':[I3]},
   {'Dev':[I1,I2],'Early Test Series':[I2],'Production':[],'Shared':[I3]},
   {'Dev':[],'Early Test Series':[I1,I2],'Production':[],'Shared':[I3]},
 ]) {const f=fixture();f.auth.skillIntegrationEnvironmentBindings=JSON.stringify(bindings);const m=server(f);await assert.rejects(run(f,m),/binding|distinct/i);assert.ok(m.calls.every(c=>c.method!=='POST'));}
});
test('YAML implicit scalars and unescaped internal single quote are rejected',async()=>{
 for(const value of ['true','null','2024-01-01',"'unescaped'string'"]) {
  const f=fixture(); f.source.skill.name=value.startsWith("'") ? "unescaped'string" : value;
  f.source.rootFile=file('SKILL.md',`---\nname: ${value}\nslug: source-skill\ndescription: new description\n---\n${f.source.skill.instructions}`); f.input.sourceSnapshot=clone(f.source);
  const m=server(f);await assert.rejects(run(f,m),/scalar/i);assert.ok(m.calls.every(c=>c.method!=='POST'));
 }
});
test('repeat promotion is a no-op after readback matches',async()=>{
 const f=fixture(),m=server(f);assert.equal((await run(f,m)).success,true);const after=clone(m.state[ETS]); f.input.expectedTargetSnapshot=after; m.calls.length=0; const result=await run(f,m);assert.equal(result.success,true);assert.equal(result.unchanged,true);assert.ok(m.calls.every(c=>c.method!=='POST'));
});

test('all explicit or unsupported nested pagination indicators block before import',async()=>{
 for(const page of [{hasMore:true},{hasMore:'false'},{hasMore:0},{hasMore:{}},{nextPage:2},{nextPageToken:'more'},{continuationToken:'more'},{'@odata.nextLink':'https://mock.invalid/next'},{pagination:{next:'more'}},{pageInfo:{hasNextPage:true}},{links:{next:'more'}}]) {
  let f=fixture(),m=server(f,{filePage:page}); await assert.rejects(run(f,m),/incomplete/i);assert.ok(m.calls.every(c=>c.method!=='POST'));
  f=fixture();m=server(f,{list:{skills:[{id:ETS,slug:'target-skill'}],nextCursor:null,...page}});await assert.rejects(run(f,m),/catalog/i);assert.ok(m.calls.every(c=>c.method!=='POST'));
 }
});

test('documented skill response without synthetic flags and terminal absent cursor works', async()=>{
 const f=fixture(),m=server(f,{list:{skills:[{id:ETS,slug:'target-skill'}]}}); const result=await run(f,m);assert.equal(result.success,true);
});
test('catalog follows documented cursor across pages and rejects loops, malformed cursors, or duplicate target slugs', async()=>{
 {const f=fixture(),m=server(f,{pages:{first:{skills:[],nextCursor:'opaque+/cursor'},'opaque+/cursor':{skills:[{id:ETS,slug:'target-skill'}]}}}); const result=await run(f,m);assert.equal(result.success,true);assert.ok(m.calls.some(c=>new URL(c.url).searchParams.get('cursor')==='opaque+/cursor'));}
 for(const pages of [
  {first:{skills:[],nextCursor:'repeat'},repeat:{skills:[],nextCursor:'repeat'}},
  {first:{skills:[],nextCursor:42}},
  {first:{skills:[{id:ETS,slug:'target-skill'}],nextCursor:'next'},next:{skills:[{id:PROD,slug:'target-skill'}]}},
  {first:{skills:[{id:ETS,slug:'target-skill'}],nextCursor:'next'},next:{skills:[{id:ETS,slug:'target-skill'}]}}
 ]) {const f=fixture(),m=server(f,{pages});await assert.rejects(run(f,m),/catalog|ambiguous/i);assert.ok(m.calls.every(c=>c.method!=='POST'));}
});
test('sql files transfer as UTF-8 bytes and keep target-only sql', async()=>{
 const f=fixture();f.source.files.push(file('scripts/schema.sql',"SELECT 'ä😀';\r\n"));f.source.fileCount=f.source.files.length;f.target.files.push(file('references/local.sql','-- retained\n'));f.target.fileCount=f.target.files.length;f.input.sourceSnapshot=clone(f.source);f.input.expectedTargetSnapshot=clone(f.target);const m=server(f);const out=await run(f,m);assert.equal(out.success,true);assert.equal(m.body.entries['scripts/schema.sql'],f.source.files.at(-1).content);assert.equal(m.body.entries['references/local.sql'],f.target.files.at(-1).content);
});
