// Offline implementation of the documented Agents API. A fresh visible snapshot and human
// review reduce drift risk; neither is a lock or proof that GET reveals every reference.
const {operation = 'prepare', sourceEnvironment, sourceAgentId, sourceReadMode, sourceVersion,
  sourceAgent, expectedSourceAgent, sourceVerified, targetEnvironment, targetAgentId,
  expectedTargetDraft, targetDraftVerified, noConcurrentEditsConfirmed, writeConfirmed,
  publishConfirmed, publishDescription, devTestAcceptance, productionAcceptance,
  actionMappings = {}, actionReplacementConfirmed, actionMappingVerified, copyFields = [], inspectVersion = 'draft', inspectIncludeIcon = true} = data.input;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const has = (x,k) => Object.prototype.hasOwnProperty.call(x,k);
const stable = x => Array.isArray(x) ? `[${x.map(stable).join(',')}]` : object(x) ? `{${Object.keys(x).sort().map(k=>`${JSON.stringify(k)}:${stable(x[k])}`).join(',')}}` : JSON.stringify(x);
// Agent GET has no documented pagination; never accept an explicit or opaque continuation
// indicator supplied by a wrapper as a complete source or reviewed snapshot.
function continued(x) {
  if (!object(x)) return true;
  for (const k of ['hasMore','hasNextPage']) if (has(x,k) && x[k] !== false) return true;
  for (const k of ['next','nextCursor','nextPage','nextPageToken','continuationToken','nextLink','@odata.nextLink']) if (x[k] != null && x[k] !== '') return true;
  if (x.pageInfo != null) return true;
  if (x.links != null && (!object(x.links) || (x.links.next != null && x.links.next !== ''))) return true;
  if (x.pagination != null) {
    if (!object(x.pagination)) return true;
    const keys=Object.keys(x.pagination), allowed=['hasMore','hasNextPage','next','nextCursor','nextPage','nextPageToken','continuationToken','nextLink','@odata.nextLink'];
    if (!keys.length || keys.some(k=>!allowed.includes(k)) || continued(x.pagination)) return true;
  }
  return false;
}
const validId = (id,label) => {if (typeof id !== 'string' || !UUID.test(id)) throw new Error(`${label} must be a UUID`);};
const lower = x => x.toLowerCase();
const warn = 'GET omits missing or soft-deleted action IDs and deleted subagents/workflows, and does not expose file templates or preselected OAuth connections. Inspect the complete agent in the editor and prevent concurrent edits. No API compare-and-swap is documented; a change can race this operation.';
const baseUrl = (data.auth.baseUrl || 'https://api.langdock.com').replace(/\/+$/, '');
const headers = {Authorization:`Bearer ${data.auth.apiKey}`, 'Content-Type':'application/json'};
let bindings = data.auth.agentEnvironmentBindings;
if (typeof bindings === 'string') { try {bindings=JSON.parse(bindings);} catch (_) {throw new Error('Configured agent environment bindings must be a JSON object');} }
const envs=['Dev','Early Test Series','Production'], ids=new Set();
if (!object(bindings) || Object.keys(bindings).some(x=>!envs.includes(x))) throw new Error('Configure all agent environment bindings');
for (const env of envs) {
  if (!Array.isArray(bindings[env]) || !bindings[env].length) throw new Error(`Configure agent bindings for ${env}`);
  for (const id of bindings[env]) {validId(id,'Configured agent ID'); if(ids.has(lower(id))) throw new Error('Configured agent IDs must be unique across environments'); ids.add(lower(id));}
}
const bound=(env,id)=>bindings[env].some(x=>lower(x)===lower(id));
if (!['inspect','prepare','publish'].includes(operation)) throw new Error('operation must be inspect, prepare or publish');
if (!envs.includes(targetEnvironment) || (operation !== 'inspect' && targetEnvironment === 'Dev')) throw new Error('Target environment is invalid for this operation');
validId(targetAgentId,'Target agent ID');
if (!bound(targetEnvironment,targetAgentId)) throw new Error('Target agent ID does not match configured environment binding');
if (operation !== 'inspect' && targetEnvironment === 'Early Test Series' && (typeof devTestAcceptance !== 'string' || !devTestAcceptance.trim())) throw new Error('Record human Dev test acceptance before Early Test Series');
if (operation !== 'inspect' && targetEnvironment === 'Production' && (typeof productionAcceptance !== 'string' || !productionAcceptance.trim())) throw new Error('Record human Early Test acceptance before Production');
if (operation !== 'inspect' && (targetDraftVerified !== true || !object(expectedTargetDraft))) throw new Error('Provide the reviewed target draft snapshot and confirm full editor review');
if (operation !== 'inspect' && noConcurrentEditsConfirmed !== true) throw new Error('Confirm a change freeze during review and operation; the API does not provide a lock');
async function request(req) {return await ld.request(req);}
async function read(id, version, withIcon) {
  let r; try {r=await request({url:`${baseUrl}/agent/v1/get?agentId=${encodeURIComponent(id)}&version=${version}${withIcon?'&includeIcon=true':''}`,method:'GET',headers});} catch (_) {throw new Error('Agent read failed; provider details suppressed');}
  if (!r || r.status!==200 || !object(r.json) || r.json.status!=='success' || !object(r.json.agent) || typeof r.json.agent.id!=='string' || lower(r.json.agent.id)!==lower(id)) throw new Error('Agent read unavailable or invalid; provider details suppressed');
  if (continued(r.json) || continued(r.json.agent)) throw new Error('Agent response has a continuation or opaque pagination indicator');
  if (withIcon && !has(r.json.agent,'icon')) throw new Error('Target icon is unavailable for draft review');
  return r.json.agent;
}
if (operation === 'inspect') {
  if (!['draft','published'].includes(inspectVersion) || typeof inspectIncludeIcon !== 'boolean') throw new Error('Invalid inspect version or icon selection');
  const agent = await read(targetAgentId,inspectVersion,inspectIncludeIcon);
  return {success:true,outcome:'inspection',targetEnvironment,targetAgentId,version:inspectVersion,includesIcon:inspectIncludeIcon,agent,message:`Snapshot includes only fields returned by the API; review the full agent in the editor. ${warn}`};
}
const reviewCompare=(actual,expected)=>stable(actual)===stable(expected);
// API updates its timestamp; comparison still covers every other returned property, including icon.
function comparable(a) {const copy={...a}; delete copy.updatedAt; return copy;}
const readbackCompare=(actual,expected)=>stable(comparable(actual))===stable(comparable(expected));
if (operation==='publish') {
  if (publishConfirmed!==true) throw new Error('Separate explicit confirmation to publish the reviewed target draft is required');
  if (publishDescription != null && (typeof publishDescription!=='string' || !publishDescription.trim() || publishDescription.length>100)) throw new Error('publishDescription must be a non-empty string of at most 100 characters, or omitted');
  const draft=await read(targetAgentId,'draft',true);
  if (!reviewCompare(draft,expectedTargetDraft)) throw new Error('Target draft differs from reviewed snapshot; do not publish');
  const body={agentId:targetAgentId}; if(publishDescription!=null) body.description=publishDescription;
  let result; try {result=await request({url:`${baseUrl}/agent/v1/publish`,method:'POST',headers,body:JSON.stringify(body)});} catch (_) {return {success:false,outcome:'publish_uncertain',targetEnvironment,targetAgentId,message:`Publish outcome uncertain; inspect the target before retrying. ${warn}`};}
  if (result && result.status===409) return {success:false,outcome:'no_changes',targetEnvironment,targetAgentId,message:`Provider reported no draft changes; inspect the published agent before treating it as the intended release. ${warn}`};
  if (!result || result.status!==200 || !object(result.json) || result.json.status!=='success' || !object(result.json.version) || typeof result.json.version.id!=='string' || typeof result.json.version.version!=='number' || typeof result.json.version.createdAt!=='string') return {success:false,outcome:'publish_uncertain',targetEnvironment,targetAgentId,message:`Publish response was unsuccessful or incomplete; reconcile before retrying. ${warn}`};
  let published; try {published=await read(targetAgentId,'published',true);} catch (_) {return {success:false,outcome:'published_readback_unavailable',targetEnvironment,targetAgentId,version:result.json.version,message:`Provider reported publication, but published readback failed. ${warn}`};}
  if (!readbackCompare(published,draft)) return {success:false,outcome:'published_readback_mismatch',targetEnvironment,targetAgentId,version:result.json.version,message:`Provider reported publication, but visible published fields differ from the reviewed draft; inspect and reconcile. ${warn}`};
  return {success:true,outcome:'published_visible_fields_match',targetEnvironment,targetAgentId,version:result.json.version,message:`Provider reported publication and visible fields match; this is not proof of invisible settings or a race-free release. ${warn}`};
}
if (writeConfirmed!==true) throw new Error('Explicit confirmation of the proposed target draft change is required');
const requiredSource=targetEnvironment==='Production'?'Early Test Series':'Dev';
if (sourceEnvironment!==requiredSource) throw new Error('Invalid source environment for this target');
validId(sourceAgentId,'Source agent ID');
if (!bound(sourceEnvironment,sourceAgentId) || lower(sourceAgentId)===lower(targetAgentId)) throw new Error('Source agent ID does not match its distinct environment binding');
if (sourceVerified!==true) throw new Error('Human verification of source content is required');
if (!['same-key','supplied'].includes(sourceReadMode)) throw new Error('Choose explicit sourceReadMode same-key or supplied');
if (sourceReadMode==='same-key' && sourceAgent!=null) throw new Error('Do not supply sourceAgent in same-key mode');
if (sourceReadMode==='supplied' && !object(sourceAgent)) throw new Error('Supplied mode requires sourceAgent');
const version=sourceVersion || (sourceEnvironment==='Dev'?'draft':'published');
if (!['draft','published'].includes(version)) throw new Error('sourceVersion must be draft or published');
let source;
if (sourceReadMode==='same-key') {
  if (!object(expectedSourceAgent)) throw new Error('Provide reviewed expectedSourceAgent for same-key source drift check');
  source=await read(sourceAgentId,version,false);
  if (!reviewCompare(source,expectedSourceAgent)) throw new Error('Source agent differs from the reviewed snapshot');
} else source=sourceAgent;
if (typeof source.id!=='string' || lower(source.id)!==lower(sourceAgentId)) throw new Error('Source agent ID is incomplete or mismatched');
if (continued(source)) throw new Error('Source has a continuation or opaque pagination indicator');
if (source.transferComplete===false || source.truncated===true) throw new Error('Truncated source cannot be promoted');
const fieldMap={instruction:'instruction',description:'description',emojiIcon:'emoji',temperature:'creativity',conversationStarters:'conversationStarters',model:'model',webSearchEnabled:'webSearch',imageGenerationEnabled:'imageGeneration',extendedThinking:'extendedThinking'};
if (!Array.isArray(copyFields) || new Set(copyFields).size!==copyFields.length || copyFields.some(k=>!has(fieldMap,k))) throw new Error('copyFields must name unique supported source fields');
if (!object(actionMappings)) throw new Error('actionMappings must be an object');
const mappingKeys=Object.keys(actionMappings);
if (!copyFields.length && !mappingKeys.length) throw new Error('Choose at least one field or action mapping to prepare');
const patch={agentId:targetAgentId};
for (const key of copyFields) {
  if (!has(source,key) || source[`${key}Truncated`]===true || (has(source,`${key}Available`) && (source[`${key}Available`]!==true || source[`${key}Truncated`]!==false))) throw new Error(`Source ${key} is missing or truncated`);
  const v=source[key];
  if (key==='model' && typeof v!=='string' || ['instruction','description'].includes(key) && v!==null && typeof v!=='string') throw new Error(`Source ${key} must be a supported string${key==='model'?'':' or null'}`);
  if (key==='model' && v.length>256) throw new Error('Source model may have been truncated by a bounded reader');
  if (key==='instruction' && v!==null && v.length>50000 || key==='description' && v!==null && v.length>800 || key==='emojiIcon' && v!==null && (typeof v!=='string'||v.length>16) || key==='temperature' && (typeof v!=='number'||!Number.isFinite(v)||v<0||v>1) || key==='conversationStarters' && (!Array.isArray(v)||v.length>20||v.some(x=>typeof x!=='string'||x.length<1||x.length>255)) || ['webSearchEnabled','imageGenerationEnabled','extendedThinking'].includes(key) && typeof v!=='boolean') throw new Error(`Source ${key} is invalid for update`);
  // GET can return null; the documented update contract uses an empty string to clear.
  patch[fieldMap[key]]=['instruction','description'].includes(key) && v===null ? '' : v;
}
const actionsValid=(list,label)=>{
 if (!Array.isArray(list) || list.length>250) throw new Error(`${label} actions are unavailable`);
 const seen=new Set(); for(const a of list) {if(!object(a) || typeof a.requiresConfirmation!=='boolean') throw new Error(`${label} action is incomplete`); if (Object.keys(a).some(k=>!['actionId','requiresConfirmation'].includes(k) && a[k]!=null)) throw new Error(`${label} action has unsupported metadata`); validId(a.actionId,`${label} action ID`); if(seen.has(lower(a.actionId))) throw new Error(`${label} has duplicate actions`); seen.add(lower(a.actionId));}
};
let targetOnlyActions=[];
if (mappingKeys.length) {
  if (actionReplacementConfirmed!==true) throw new Error('Action replacement needs separate confirmation: GET omits missing/deleted IDs which PATCH drops');
  if (actionMappingVerified!==true) throw new Error('Human verification of mappings to the correct target environment and connections is required');
  if ((has(source,'actionsAvailable') && (source.actionsAvailable!==true || source.actionsTruncated!==false)) || source.actionsTruncated===true) throw new Error('Source actions are truncated');
  actionsValid(source.actions,'Source');
  if (mappingKeys.length!==source.actions.length) throw new Error('Map every visible source action exactly once');
  const seen=new Set(); for(const k of mappingKeys) {validId(k,'Source action mapping'); validId(actionMappings[k],'Target action mapping'); if(seen.has(lower(actionMappings[k]))) throw new Error('Action mappings must have unique targets'); seen.add(lower(actionMappings[k]));}
  if (new Set(mappingKeys.map(lower)).size!==mappingKeys.length || source.actions.some(a=>!mappingKeys.some(k=>lower(k)===lower(a.actionId)))) throw new Error('Map every visible source action exactly once');
}
const before=await read(targetAgentId,'draft',true);
if (!reviewCompare(before,expectedTargetDraft)) throw new Error('Target draft differs from reviewed snapshot; nothing changed');
if (mappingKeys.length) {
  actionsValid(before.actions,'Target draft');
  const mapped=new Set(mappingKeys.map(k=>lower(actionMappings[k])));
  targetOnlyActions=before.actions.filter(a=>!mapped.has(lower(a.actionId))).map(a=>a.actionId);
  const actions=before.actions.map(a=>({actionId:a.actionId,requiresConfirmation:a.requiresConfirmation}));
  for(const a of source.actions) {
    const id=actionMappings[mappingKeys.find(k=>lower(k)===lower(a.actionId))];
    const existing=actions.find(x=>lower(x.actionId)===lower(id));
    if(existing) existing.requiresConfirmation=existing.requiresConfirmation||a.requiresConfirmation;
    else actions.push({actionId:id,requiresConfirmation:a.requiresConfirmation});
  }
  if(actions.length>250) throw new Error('Mapped target actions exceed limit');
  patch.actions=actions;
}
let result; try {result=await request({url:`${baseUrl}/agent/v1/update`,method:'PATCH',headers,body:JSON.stringify(patch)});} catch (_) {return {success:false,outcome:'write_uncertain',targetEnvironment,targetAgentId,message:`Draft write outcome uncertain; inspect before retrying. ${warn}`};}
if (!result || result.status!==200 || !object(result.json) || result.json.status!=='success') return {success:false,outcome:'write_uncertain',targetEnvironment,targetAgentId,message:`Draft write failed or may have applied; inspect before retrying. ${warn}`};
let after; try {after=await read(targetAgentId,'draft',true);} catch (_) {return {success:false,outcome:'readback_unavailable',targetEnvironment,targetAgentId,message:`Provider reported update but draft readback is unavailable. ${warn}`};}
const expected={...before}; for(const key of copyFields) expected[key]=source[key]; if(patch.actions) expected.actions=patch.actions;
// GET permits null or string but does not specify which representation follows a clear.
const compareAfter={...after}, compareExpected={...expected};
for(const key of copyFields) if(['instruction','description'].includes(key) && (source[key]===null || source[key]==='') && has(compareAfter,key) && (compareAfter[key]===null || compareAfter[key]==='')) { compareAfter[key]=''; compareExpected[key]=''; }
if(!readbackCompare(compareAfter,compareExpected)) return {success:false,outcome:'readback_mismatch',targetEnvironment,targetAgentId,message:`Visible target draft differs from expected after update; inspect before publishing. ${warn}`};
return {success:true,outcome:'draft_staged_not_published',targetEnvironment,targetAgentId,copiedFields:copyFields,actionsReplaced:!!patch.actions,targetOnlyVisibleActionsRetained:targetOnlyActions,preservedUnavailableActionIds:result.json.preservedUnavailableActionIds || [],agent:after,publishRequired:true,message:`Visible draft readback matches; no publication was attempted. Input fields, skill attachments, knowledge, connections, and other omitted settings were not copied. Review and handle target differences manually. Action replacement drops missing/deleted IDs omitted by GET. A separate full-draft review and confirmation are required before publishing. ${warn}`};
