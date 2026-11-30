// Cross-workspace transfer: source content is supplied by the caller; this key reads/writes only the target.
// This action does not attest that either connection or the content handoff is configured correctly.
const { sourceEnvironment, sourceIntegrationId, sourceActions, targetEnvironment, targetIntegrationId, expectedTargetActions, sourceDigests, productionAcceptance, sourceVerified } = data.input;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUG = /^[a-zA-Z0-9_-]{1,100}$/;
const maxActions = 250;
const fields = ['slug', 'label', 'type', 'description', 'placeholder', 'required', 'order', 'options', 'allowMultiSelect', 'allowMultiFile', 'contextActionId', 'jsonSchema', 'maxLength'];
const baseUrl = (data.auth.baseUrl || 'https://api.langdock.com').replace(/\/+$/, '');
const headers = { Authorization: `Bearer ${data.auth.apiKey}`, 'Content-Type': 'application/json' };
function assertUuid(value, label) { if (typeof value !== 'string' || !UUID.test(value)) throw new Error(`${label} must be a UUID`); }
assertUuid(sourceIntegrationId, 'Source integration ID');
assertUuid(targetIntegrationId, 'Target integration ID');
// Binding is administrator-configured. It cannot prove the true environment of a misconfigured ID.
assertUuid(data.auth.devIntegrationId, 'Configured Dev integration ID');
assertUuid(data.auth.etsIntegrationId, 'Configured Early Test integration ID');
assertUuid(data.auth.productionIntegrationId, 'Configured Production integration ID');
if (new Set([data.auth.devIntegrationId, data.auth.etsIntegrationId, data.auth.productionIntegrationId].map(id => id.toLowerCase())).size !== 3) throw new Error('Configured Dev, Early Test and Production integration IDs must be different');
if (!['Early Test Series', 'Production'].includes(targetEnvironment)) throw new Error('Target must be Early Test Series or Production');
const configuredTarget = targetEnvironment === 'Early Test Series' ? data.auth.etsIntegrationId : data.auth.productionIntegrationId;
if (targetIntegrationId.toLowerCase() !== configuredTarget.toLowerCase()) throw new Error('Target ID does not match the configured environment binding');
if (sourceIntegrationId.toLowerCase() === targetIntegrationId.toLowerCase()) throw new Error('Source and target integration IDs must differ');
if (targetEnvironment === 'Early Test Series' && (sourceEnvironment !== 'Dev' || sourceIntegrationId.toLowerCase() !== data.auth.devIntegrationId.toLowerCase())) throw new Error('Early Test Series requires a Dev source');
if (targetEnvironment === 'Production' && (sourceEnvironment !== 'Early Test Series' || sourceIntegrationId.toLowerCase() !== data.auth.etsIntegrationId.toLowerCase())) throw new Error('Production requires the configured Early Test Series source');
if (targetEnvironment === 'Production' && (typeof productionAcceptance !== 'string' || !productionAcceptance.trim())) throw new Error('Record human Early Test acceptance before Production promotion');
if (sourceVerified !== true) throw new Error('Complete source content must be independently verified before promotion');

function checkActions(list, label, source) {
  if (!Array.isArray(list) || list.length > maxActions || (source && !list.length)) throw new Error(`${label} must be an ${source ? 'non-empty ' : ''}array of at most ${maxActions} actions`);
  const slugs = new Set();
  const ids = new Set();
  for (const a of list) {
    if (!a || typeof a !== 'object' || !UUID.test(a.id || '') || !SLUG.test(a.slug || '') || typeof a.name !== 'string' || !a.name || typeof a.description !== 'string' || typeof a.code !== 'string' || a.code.length > 150000 || typeof a.requiresConfirmation !== 'boolean' || !Array.isArray(a.inputFields) || a.inputFields.length > 250) throw new Error(`${label} contains an incomplete action`);
    const actionKeys = new Set(['id','slug','name','description','code','requiresConfirmation','inputFields','order','createdAt','updatedAt','integrationId','transferComplete','transferDigest','inputFieldsTruncated']);
    if (Object.keys(a).some(k => !actionKeys.has(k) && a[k] != null)) throw new Error(`${label} action ${a.slug} contains unsupported properties`);
    if (source && (a.transferComplete !== true || a.inputFieldsTruncated === true)) throw new Error(`Source action ${a.slug} is not marked complete; obtain a complete untruncated source read`);
    if (slugs.has(a.slug)) throw new Error(`${label} contains duplicate slug ${a.slug}`);
    slugs.add(a.slug);
    if (ids.has(a.id.toLowerCase())) throw new Error(`${label} contains duplicate action ID`);
    ids.add(a.id.toLowerCase());
    const fieldSlugs = new Set();
    for (const f of a.inputFields) {
      const allowedFieldKeys = new Set([...fields, 'id', 'createdAt', 'updatedAt', 'actionId']);
      if (f && Object.keys(f).some(k => !allowedFieldKeys.has(k) && f[k] != null)) throw new Error(`${label} action ${a.slug} contains unsupported input-field properties`);
      if (f && Array.isArray(f.options) && f.options.some(o => !o || Object.keys(o).some(k => !['label','value','id','createdAt','updatedAt'].includes(k) && o[k] != null))) throw new Error(`${label} action ${a.slug} contains unsupported option properties`);
      if (!f || typeof f !== 'object' || typeof f.label !== 'string' || typeof f.type !== 'string' || typeof f.required !== 'boolean' || !Object.prototype.hasOwnProperty.call(f, 'slug')) throw new Error(`${label} action ${a.slug} contains an incomplete input field`);
      if (!SLUG.test(f.slug || '') || fieldSlugs.has(f.slug)) throw new Error(`${label} action ${a.slug} contains an invalid or duplicate input-field slug`);
      fieldSlugs.add(f.slug);
      if (source && f.contextActionId) throw new Error(`${label} action ${a.slug} uses a contextActionId; target mapping is not verified, so promotion stopped`);
      if (f.options != null && (!Array.isArray(f.options) || f.options.length > 250)) throw new Error(`${label} action ${a.slug} has incomplete options`);
    }
  }
  return list;
}
checkActions(sourceActions, 'Source', true);
if (!sourceDigests || typeof sourceDigests !== 'object' || Array.isArray(sourceDigests)) throw new Error('Provide independently copied reader digests keyed by source action slug');
for (const action of sourceActions) if (typeof sourceDigests[action.slug] !== 'string' || sourceDigests[action.slug] !== digestAction(action)) throw new Error(`Source digest mismatch for ${action.slug}; nothing was changed`);
checkActions(expectedTargetActions, 'Reviewed target snapshot', false);
if (expectedTargetActions.some(a => a.transferComplete !== true || a.inputFieldsTruncated)) throw new Error('Reviewed target snapshot contains incomplete or clipped actions');
function fieldComparable(f) {
  const result = {};
  for (const key of fields) result[key] = f[key] == null ? null : (key === 'options' ? f[key].map(o => ({label:o.label, value:o.value})) : f[key]);
  return result;
}
function comparable(a) {
  return { name: a.name, slug: a.slug, description: a.description, code: a.code, requiresConfirmation: a.requiresConfirmation, inputFields: a.inputFields.map(fieldComparable) };
}
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
function digestAction(a) {
  const keys = ['slug','label','type','description','placeholder','required','order','options','allowMultiSelect','allowMultiFile','contextActionId','jsonSchema','maxLength'];
  const normalized = {name:a.name, slug:a.slug, description:a.description, code:a.code, requiresConfirmation:a.requiresConfirmation, inputFields:a.inputFields.map(f => Object.fromEntries(keys.map(k => [k, f[k] == null ? null : (k === 'options' ? f[k].map(o => ({label:o.label, value:o.value})) : f[k])])))};
  const str = unescape(encodeURIComponent(stable(normalized)));
  const bytes = Array.from(str, ch => ch.charCodeAt(0));
  const length = bytes.length;
  bytes.push(128); while (bytes.length % 64 !== 56) bytes.push(0);
  const hi = Math.floor(length / 0x20000000), lo = (length * 8) >>> 0;
  for (let i=3;i>=0;i--) bytes.push((hi >>> (i*8)) & 255);
  for (let i=3;i>=0;i--) bytes.push((lo >>> (i*8)) & 255);
  const k = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  let h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const rotr = (x,n) => (x >>> n) | (x << (32-n));
  for (let off=0; off<bytes.length; off+=64) {
    const w = [];
    for (let i=0;i<16;i++) w[i] = (bytes[off+4*i]<<24) | (bytes[off+4*i+1]<<16) | (bytes[off+4*i+2]<<8) | bytes[off+4*i+3];
    for (let i=16;i<64;i++) { const a=w[i-15], b=w[i-2]; w[i]=(w[i-16] + (rotr(a,7)^rotr(a,18)^(a>>>3)) + w[i-7] + (rotr(b,17)^rotr(b,19)^(b>>>10)))|0; }
    let [a,b,c,d,e,f,g,j]=h;
    for (let i=0;i<64;i++) { const t1=(j+(rotr(e,6)^rotr(e,11)^rotr(e,25))+((e&f)^((~e)&g))+k[i]+w[i])|0; const t2=((rotr(a,2)^rotr(a,13)^rotr(a,22))+((a&b)^(a&c)^(b&c)))|0; j=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0; }
    h=h.map((x,i)=>(x+[a,b,c,d,e,f,g,j][i])|0);
  }
  return h.map(x=>(x>>>0).toString(16).padStart(8,'0')).join('');
}
function snapshot(list) { return stable(list.map(a => ({ id: a.id, ...comparable(a) })).sort((a,b) => a.slug.localeCompare(b.slug))); }
function payload(a) { return { name: a.name, description: a.description, code: a.code, inputFields: a.inputFields.map(f => Object.fromEntries(fields.filter(k => Object.prototype.hasOwnProperty.call(f, k)).map(k => [k, f[k]]))), requiresConfirmation: a.requiresConfirmation }; }
function safeError(response) { return `HTTP ${response && response.status != null ? response.status : 'unknown'}`; }
async function readTarget() {
  let response;
  try { response = await ld.request({ url: `${baseUrl}/integrations/v1/${encodeURIComponent(targetIntegrationId)}`, method: 'GET', headers }); } catch (_error) { throw new Error('Target read failed; provider details suppressed'); }
  if (response.status !== 200 || !response.json || !response.json.integration || response.json.integration.id !== targetIntegrationId || !Array.isArray(response.json.integration.actions)) throw new Error(`Cannot read target integration (${safeError(response)})`);
  const integration = response.json.integration;
  if (integration.actionsTruncated === true || (integration.actionCount != null && integration.actionCount !== integration.actions.length)) throw new Error('Target integration response is incomplete');
  return checkActions(integration.actions, 'Target integration', false);
}
const before = await readTarget();
if (snapshot(before) !== snapshot(expectedTargetActions)) throw new Error('Target changed or the reviewed snapshot was incomplete; re-read and compare before confirmation. Nothing was changed.');
const bySlug = new Map(before.map(a => [a.slug, a]));
for (const source of sourceActions) {
  const target = bySlug.get(source.slug);
  if (target && target.inputFields.some(f => f.contextActionId)) throw new Error(`Target action ${source.slug} uses a contextActionId; mapping is not verified. Nothing was changed.`);
}
const journal = [];
let uncertain = null;
try {
  for (const source of sourceActions) {
    const target = bySlug.get(source.slug);
    if (target && stable(comparable(source)) === stable(comparable(target))) { journal.push({ slug: source.slug, actionId: target.id, result: 'unchanged' }); continue; }
    const endpoint = target ? `${baseUrl}/integrations/v1/${encodeURIComponent(targetIntegrationId)}/actions/${encodeURIComponent(target.id)}` : `${baseUrl}/integrations/v1/${encodeURIComponent(targetIntegrationId)}/actions/create`;
    uncertain = { slug: source.slug, actionId: target ? target.id : null, operation: target ? 'update' : 'create' };
    const response = await ld.request({ url: endpoint, method: target ? 'PUT' : 'POST', headers, body: JSON.stringify(payload(source)) });
    if (!(target ? [200, 204] : [200, 201]).includes(response.status)) throw new Error(`${uncertain.operation} of ${source.slug} failed (${safeError(response)})`);
    const created = !target && response.json && response.json.action;
    if (!target && (!created || !UUID.test(created.id || '') || created.slug !== source.slug)) {
      if (created && created.id) uncertain.actionId = created.id;
      if (created && typeof created.slug === 'string') uncertain.actualSlug = created.slug;
      throw new Error(`Create of ${source.slug} returned an unverified ID or slug; no cleanup was attempted`);
    }
    journal.push({ slug: source.slug, actionId: target ? target.id : created.id, result: target ? 'updated' : 'created' });
    uncertain = null;
  }
  const after = await readTarget();
  const afterBySlug = new Map(after.map(a => [a.slug, a]));
  const mismatches = sourceActions.filter(a => !afterBySlug.has(a.slug) || stable(comparable(a)) !== stable(comparable(afterBySlug.get(a.slug)))).map(a => a.slug);
  const removed = before.filter(a => !afterBySlug.has(a.slug)).map(a => a.slug);
  const sourceSlugs = new Set(sourceActions.map(a => a.slug));
  const alteredTargetOnly = before.filter(a => !sourceSlugs.has(a.slug)).filter(a => !afterBySlug.has(a.slug) || snapshot([a]) !== snapshot([afterBySlug.get(a.slug)])).map(a => a.slug);
  const changedIdentity = journal.filter(entry => !afterBySlug.has(entry.slug) || afterBySlug.get(entry.slug).id !== entry.actionId).map(entry => entry.slug);
  const allowedSlugs = new Set([...before.map(a => a.slug), ...sourceActions.map(a => a.slug)]);
  const unexpected = after.filter(a => !allowedSlugs.has(a.slug)).map(a => a.slug);
  if (mismatches.length || removed.length || alteredTargetOnly.length || unexpected.length || changedIdentity.length) return { success: false, targetEnvironment, targetIntegrationId, journal, uncertain: null, verification: { mismatches, missingPreviouslyPresent: removed, alteredTargetOnly, unexpected, changedIdentity }, message: 'Readback differs; stop and inspect the target. Do not retry blindly.', preTransferTargetActions: before };
  return { success: true, sourceEnvironment, sourceIntegrationId, targetEnvironment, targetIntegrationId, journal, retainedTargetOnly: before.filter(a => !sourceActions.some(s => s.slug === a.slug)).map(a => a.slug), preTransferTargetActions: before, note: 'Readback matched the supplied content. This does not prove source handoff integrity, helper consistency, or end-to-end release success.' };
} catch (_error) {
  let observedTargetActions = null;
  try { observedTargetActions = await readTarget(); } catch (_ignored) { /* report unavailable without leaking provider details */ }
  return { success: false, targetEnvironment, targetIntegrationId, journal, uncertain, observedTargetActions, message: 'A write or readback failed or is uncertain. Provider details suppressed; inspect the target and do not retry blindly.', preTransferTargetActions: before };
}
