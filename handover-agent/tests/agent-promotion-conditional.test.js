// Synthetic Agents API contract tests only: no network or live workspace is used.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const code=fs.readFileSync(path.join(__dirname,'../integrations/coding-tools/actions/promote_agent_to_staging.js'),'utf8');
const fn=new AsyncFunction('data','ld',code);
const DEV='11111111-1111-4111-8111-111111111111', ETS='22222222-2222-4222-8222-222222222222', PROD='33333333-3333-4333-8333-333333333333';
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',C='cccccccc-cccc-4ccc-8ccc-cccccccccccc',D='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const clone=x=>structuredClone(x);
const agent=(id)=>({id,name:'agent',description:'old description',instruction:'old instruction',emojiIcon:null,icon:null,model:'target-model',temperature:0.4,conversationStarters:['hello'],inputType:'PROMPT',webSearchEnabled:false,imageGenerationEnabled:false,canvasEnabled:false,extendedThinking:false,actions:[{actionId:B,requiresConfirmation:false},{actionId:C,requiresConfirmation:true}],inputFields:[],attachments:[D],knowledgeFolderIds:[],skillIds:[D],subAgents:[],workflowIds:[],createdAt:'2025-01-01',updatedAt:'2025-01-01'});
function config(prod=false){
 const sourceId=prod?ETS:DEV,targetId=prod?PROD:ETS;
 const source={...agent(sourceId),instruction:'new instruction',description:'new description',actions:[{actionId:A,requiresConfirmation:true}]}; delete source.icon;
 const draft=agent(targetId);
 return {source,draft,auth:{apiKey:'synthetic',baseUrl:'https://mock.invalid',agentEnvironmentBindings:{Dev:[DEV],'Early Test Series':[ETS],Production:[PROD]}},input:{operation:'prepare',sourceEnvironment:prod?'Early Test Series':'Dev',sourceAgentId:sourceId,sourceReadMode:'supplied',sourceAgent:source,sourceVerified:true,targetEnvironment:prod?'Production':'Early Test Series',targetAgentId:targetId,expectedTargetDraft:clone(draft),targetDraftVerified:true,noConcurrentEditsConfirmed:true,writeConfirmed:true,devTestAcceptance:'Accepted Dev test',productionAcceptance:prod?'Accepted ETS test':undefined,copyFields:['instruction','description'],actionMappings:{[A]:B},actionReplacementConfirmed:true,actionMappingVerified:true}};
}
function server(c,opt={}){
 const calls=[];let draft=clone(c.draft), published=clone(c.draft),hiddenMissingReference=true;
 return {calls,draft:()=>clone(draft),hidden:()=>hiddenMissingReference,request:async req=>{
  calls.push(req);assert.ok(req.url.startsWith('https://mock.invalid/'));const url=new URL(req.url);
  if(req.method==='GET'){
   assert.equal(url.pathname,'/agent/v1/get');const id=url.searchParams.get('agentId'),version=url.searchParams.get('version');assert.ok(['draft','published'].includes(version));
   if(id===c.source.id && id!==c.draft.id){const a=clone(c.source);if(url.searchParams.get('includeIcon')==='true') a.icon=null;return {status:200,json:{status:'success',agent:a}};}
   if(opt.readFailure && calls.some(x=>x.method==='PATCH')) throw Error('private token');
   let a=clone(version==='draft'?draft:published);if(url.searchParams.get('includeIcon')!=='true')delete a.icon;
   if(opt.noIcon) delete a.icon;
   if(opt.readbackMismatch && calls.some(x=>x.method==='PATCH')) a.model='changed';
   if(opt.publishedMismatch && version==='published')a.instruction='unexpected';
   return {status:200,json:{status:'success',agent:a}};
  }
  if(req.method==='PATCH'){
   assert.equal(url.pathname,'/agent/v1/update');if(opt.writeThrows)throw Error('private token'); if(opt.writeError)return {status:500};
   const b=JSON.parse(req.body),mapping={emoji:'emojiIcon',creativity:'temperature',webSearch:'webSearchEnabled',imageGeneration:'imageGenerationEnabled'};
   for(const [k,v] of Object.entries(b))if(k!=='agentId')draft[mapping[k]||k]=clone(v);
   if(b.actions)hiddenMissingReference=false;draft.updatedAt='2026-01-01';
   return {status:200,json:{status:'success',message:'Agent updated successfully',agent:clone(draft),preservedUnavailableActionIds:[C]}};
  }
  assert.equal(req.method,'POST');assert.equal(url.pathname,'/agent/v1/publish');
  if(opt.publishThrows)throw Error('private token');if(opt.noChanges)return {status:409};if(opt.publishError)return {status:500};if(opt.malformedPublish)return {status:200,json:{status:'success'}};
  published=clone(draft);return {status:200,json:{status:'success',message:'Agent published successfully',version:{id:D,version:2,createdAt:'2026-01-01'}}};
 }};
}
const run=(c,m,input=c.input)=>fn({input,auth:c.auth},{request:m.request});
const pub=(c,snapshot)=>({operation:'publish',targetEnvironment:c.input.targetEnvironment,targetAgentId:c.input.targetAgentId,expectedTargetDraft:snapshot,targetDraftVerified:true,noConcurrentEditsConfirmed:true,publishConfirmed:true,productionAcceptance:c.input.productionAcceptance,devTestAcceptance:c.input.devTestAcceptance,publishDescription:'Reviewed release'});
const writes=m=>m.calls.filter(x=>x.method!=='GET');
test('inspect reads documented explicit draft, with icon, without write approvals',async()=>{const c=config(),m=server(c),o=await run(c,m,{operation:'inspect',targetEnvironment:'Early Test Series',targetAgentId:ETS});assert.equal(o.outcome,'inspection');assert.deepEqual(o.agent,c.draft);assert.equal(new URL(m.calls[0].url).searchParams.get('version'),'draft');assert.equal(new URL(m.calls[0].url).searchParams.get('includeIcon'),'true');assert.equal(writes(m).length,0);});
test('supplied content and mapped actions stage a reviewed draft; separately confirm and publish',async()=>{const c=config(),m=server(c),o=await run(c,m);assert.equal(o.outcome,'draft_staged_not_published');assert.equal(o.success,true);assert.equal(o.publishRequired,true);assert.ok(!m.calls.some(x=>x.method==='POST'));const p=JSON.parse(m.calls.find(x=>x.method==='PATCH').body);assert.deepEqual(p.actions,[{actionId:B,requiresConfirmation:true},{actionId:C,requiresConfirmation:true}]);assert.deepEqual(m.draft().attachments,[D]);assert.deepEqual(m.draft().skillIds,[D]);assert.deepEqual(o.targetOnlyVisibleActionsRetained,[C]);assert.equal(m.hidden(),false);assert.match(o.message,/missing\/deleted/);const q=await run(c,m,pub(c,o.agent));assert.equal(q.outcome,'published_visible_fields_match');assert.equal(q.version.version,2);assert.equal(writes(m).filter(x=>x.method==='POST').length,1);});
test('field-only update omits action arrays and leaves hidden and visible target references alone',async()=>{const c=config();c.input.actionMappings={};const m=server(c),o=await run(c,m),patch=JSON.parse(m.calls.find(x=>x.method==='PATCH').body);assert.equal(o.outcome,'draft_staged_not_published');assert.ok(!('actions' in patch));assert.equal(m.hidden(),true);assert.deepEqual(m.draft().actions,c.draft.actions);});
test('same-key source uses explicit selected version and reviewed source snapshot',async()=>{const c=config();c.input.sourceReadMode='same-key';delete c.input.sourceAgent;c.input.expectedSourceAgent=clone(c.source);const m=server(c),o=await run(c,m);assert.equal(o.outcome,'draft_staged_not_published');assert.equal(new URL(m.calls[0].url).searchParams.get('version'),'draft');assert.ok(!m.calls.some(x=>x.method==='POST'));});
test('same-key stale or absent reviewed source stops before any write',async()=>{for(const modify of [c=>delete c.input.expectedSourceAgent,c=>{c.input.expectedSourceAgent=clone(c.source);c.input.expectedSourceAgent.instruction='stale';}]){const c=config();c.input.sourceReadMode='same-key';delete c.input.sourceAgent;modify(c);const m=server(c);await assert.rejects(run(c,m),/expectedSourceAgent|differs/);assert.equal(writes(m).length,0);}});
test('bounded reader result supports required visible fields and actions',async()=>{const c=config();Object.assign(c.source,{actionsAvailable:true,actionsTruncated:false,conversationStartersAvailable:true,conversationStartersTruncated:false});const m=server(c),o=await run(c,m);assert.equal(o.outcome,'draft_staged_not_published');});
test('read only known source fields; do not require skill inventories, and preserve nullable nonselected values',async()=>{const c=config();delete c.source.skillIds;delete c.source.subAgents;delete c.source.workflowIds;c.source.model=null;c.draft.model=null;c.input.expectedTargetDraft.model=null;const m=server(c),o=await run(c,m);assert.equal(o.outcome,'draft_staged_not_published');assert.equal(m.draft().model,null);});
test('invalid or overlength selected fields are rejected before writes',async()=>{for(const [field,value] of [['instruction',42],['description',{}],['model',null],['instruction','x'.repeat(50001)],['description','x'.repeat(801)],['conversationStarters',Array(21).fill('x')],['temperature',1.5]]){const c=config();c.source[field]=value;c.input.copyFields=[field];const m=server(c);await assert.rejects(run(c,m));assert.equal(writes(m).length,0,field);}});
test('mapped actions require explicit confirmation and complete unique mapping',async()=>{for(const modify of [c=>delete c.input.actionReplacementConfirmed,c=>delete c.input.actionMappingVerified,c=>c.input.actionMappings={[A]:B,[C]:B},c=>{c.source.actions.push({actionId:D,requiresConfirmation:false});},c=>{c.source.actionsTruncated=true;}]){const c=config();modify(c);const m=server(c);await assert.rejects(run(c,m));assert.equal(writes(m).length,0);}});
test('missing or stale target review, write confirmation, change freeze and Dev acceptance block changes',async()=>{for(const modify of [c=>c.input.expectedTargetDraft.instruction='stale',c=>c.input.targetDraftVerified=false,c=>c.input.writeConfirmed=false,c=>c.input.noConcurrentEditsConfirmed=false,c=>c.input.devTestAcceptance='']){const c=config();modify(c);const m=server(c);await assert.rejects(run(c,m));assert.equal(writes(m).length,0);}});
test('ETS publication independently requires Dev acceptance',async()=>{const c=config(),m=server(c),p=pub(c,c.draft);p.devTestAcceptance='';await assert.rejects(run(c,m,p),/acceptance/i);assert.equal(writes(m).length,0);});
test('production needs ETS acceptance for both prepare and publication',async()=>{const c=config(true),m=server(c);c.input.productionAcceptance='';await assert.rejects(run(c,m),/acceptance/i);await assert.rejects(run(c,m,pub(c,c.draft)),/acceptance/i);assert.equal(writes(m).length,0);c.input.productionAcceptance='Accepted ETS';const o=await run(c,m);assert.equal(o.outcome,'draft_staged_not_published');const r=await run(c,m,pub(c,o.agent));assert.equal(r.outcome,'published_visible_fields_match');});
test('draft drift after staging, missing publish confirmation, or no freeze prevents publish',async()=>{for(const modify of [p=>p.expectedTargetDraft.instruction='stale',p=>p.publishConfirmed=false,p=>p.noConcurrentEditsConfirmed=false]){const c=config(),m=server(c),o=await run(c,m),p=pub(c,o.agent);modify(p);await assert.rejects(run(c,m,p));assert.ok(!m.calls.some(x=>x.method==='POST'));}});
test('publish handles 409 and failures without calling them release success',async()=>{for(const [options,outcome] of [[{noChanges:true},'no_changes'],[{publishThrows:true},'publish_uncertain'],[{publishError:true},'publish_uncertain'],[{malformedPublish:true},'publish_uncertain'],[{publishedMismatch:true},'published_readback_mismatch']]){const c=config(),m=server(c,options),o=await run(c,m,pub(c,c.draft));assert.equal(o.outcome,outcome);assert.equal(o.success,false);assert.ok(!JSON.stringify(o).includes('private token'));}});
test('write failure and failed readback stop before any publish',async()=>{for(const [options,outcome] of [[{writeThrows:true},'write_uncertain'],[{writeError:true},'write_uncertain'],[{readFailure:true},'readback_unavailable'],[{readbackMismatch:true},'readback_mismatch']]){const c=config(),m=server(c,options),o=await run(c,m);assert.equal(o.outcome,outcome);assert.equal(o.success,false);assert.ok(!m.calls.some(x=>x.method==='POST'));assert.ok(!JSON.stringify(o).includes('private token'));}});
test('requested target icon must be returned and description is bounded',async()=>{const c=config(),m=server(c,{noIcon:true});await assert.rejects(run(c,m),/icon/i);assert.equal(writes(m).length,0);const m2=server(c),p=pub(c,c.draft);p.publishDescription='a'.repeat(101);await assert.rejects(run(c,m2,p),/100/);assert.equal(m2.calls.length,0);});
test('environment IDs must be unique and match source and target bindings',async()=>{const c=config();c.input.targetAgentId=PROD;const m=server(c);await assert.rejects(run(c,m),/binding/i);assert.equal(m.calls.length,0);const c2=config();c2.auth.agentEnvironmentBindings.Production=[ETS];await assert.rejects(run(c2,server(c2)),/unique/i);});
test('mapped action update retains target-only IDs, retains stronger confirmations, and adds distinct IDs',async()=>{const c=config();c.source.actions.push({actionId:D,requiresConfirmation:false});c.input.actionMappings[D]=A;const m=server(c),o=await run(c,m);assert.equal(o.outcome,'draft_staged_not_published');const patch=JSON.parse(m.calls.find(x=>x.method==='PATCH').body);assert.deepEqual(patch.actions,[{actionId:B,requiresConfirmation:true},{actionId:C,requiresConfirmation:true},{actionId:A,requiresConfirmation:false}]);assert.deepEqual(o.targetOnlyVisibleActionsRetained,[C]);});
test('an unavailable or ambiguously bounded source action list cannot be used for replacement',async()=>{for(const state of [{actionsAvailable:false,actionsTruncated:null},{actionsAvailable:true,actionsTruncated:null},{actionsAvailable:true,actionsTruncated:true}]){const c=config();Object.assign(c.source,state);const m=server(c);await assert.rejects(run(c,m),/truncated/);assert.equal(writes(m).length,0);}});
test('same-key production source defaults to the published Early Test agent',async()=>{const c=config(true);c.input.sourceReadMode='same-key';delete c.input.sourceAgent;c.input.expectedSourceAgent=clone(c.source);const m=server(c),o=await run(c,m);assert.equal(o.outcome,'draft_staged_not_published');assert.equal(new URL(m.calls[0].url).searchParams.get('version'),'published');});
test('target visible draft capability drift and provider target identity mismatch stop before writes',async()=>{const c=config();c.input.expectedTargetDraft.skillIds=[];const m=server(c);await assert.rejects(run(c,m),/differs/);assert.equal(writes(m).length,0);const c2=config(),m2=server(c2),bad={request:async req=>{const r=await m2.request(req);if(req.method==='GET')r.json.agent.id=DEV;return r;}};await assert.rejects(run(c2,bad),/unavailable or invalid/);assert.equal(writes(m2).length,0);});

test('known or opaque source continuation indicators are never treated as complete',async()=>{for(const continuation of [{hasMore:true},{nextCursor:'page2'},{pageInfo:{}},{pagination:{}},{pagination:{hasMore:'false'}},{links:{next:'page2'}}]){const c=config();Object.assign(c.source,continuation);const m=server(c);await assert.rejects(run(c,m),/pagination|continuation/);assert.equal(writes(m).length,0);}});
test('known response continuation indicators block inspected target and writes',async()=>{const c=config(),m=server(c),wrapped={request:async req=>{const r=await m.request(req);if(req.method==='GET')r.json.nextCursor='page2';return r;}};await assert.rejects(run(c,wrapped),/pagination|continuation/);assert.equal(writes(m).length,0);});

test('mapped action replacement refuses unknown target action metadata rather than dropping it',async()=>{const c=config();c.draft.actions[0].customConnection='unknown';c.input.expectedTargetDraft=clone(c.draft);const m=server(c);await assert.rejects(run(c,m),/unsupported metadata/);assert.equal(writes(m).length,0);});

test('selected nullable text uses documented clear and verifies both permitted readback representations',async()=>{
 for(const field of ['instruction','description']) for(const value of [null,'']) for(const returned of [null,'']){
  const c=config();c.source[field]=value;c.input.copyFields=[field];c.input.actionMappings={};const m=server(c);
  const wrapped={request:async req=>{const r=await m.request(req);if(req.method==='GET' && m.calls.some(x=>x.method==='PATCH')) r.json.agent[field]=returned;return r;}};
  const result=await run(c,wrapped);assert.equal(result.outcome,'draft_staged_not_published');const patch=JSON.parse(m.calls.find(x=>x.method==='PATCH').body);assert.equal(patch[field],'');assert.equal(patch[field==='instruction'?'description':'instruction'],undefined);
 }
});
test('clear readback rejects missing or nonempty selected field',async()=>{
 for(const field of ['instruction','description']) for(const returned of [undefined,'still set']) {
  const c=config();c.source[field]=null;c.input.copyFields=[field];c.input.actionMappings={};const m=server(c);
  const wrapped={request:async req=>{const r=await m.request(req);if(req.method==='GET' && m.calls.some(x=>x.method==='PATCH')) {if(returned===undefined) delete r.json.agent[field];else r.json.agent[field]=returned;}return r;}};
  const result=await run(c,wrapped);assert.equal(result.outcome,'readback_mismatch');assert.equal(result.success,false);
 }
});
